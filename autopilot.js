/* =========================================================================
 * autopilot.js — "mesin" untuk main catur otonom di chess.com
 * -------------------------------------------------------------------------
 * PRINSIP: LLM TIDAK ikut main di hot-path. Semua keputusan + eksekusi
 * happen di dalam halaman, jadi satu tool call bisa Handlescape game utuh.
 *
 * 3 bagian:
 *   1. ADAPTER  : baca state dari chess.com (window.game) & kirim pion
 *                 lewat synthetic pointer event (tap-tap).
 *   2. ENGINE   : MiniEngine v2 (engine kita sendiri, in-page, tanpa Stockfish).
 *   3. LOOP     : poll giliran -> cari move -> tap -> tunggu lawan -> ulangi.
 *
 * API (dipanggil dari luar via browser.evaluate):
 *   AP.start({movetime, depth, maxMoves})   -> mulai loop otonom
 *   AP.stop()                                -> hentikan
 *   AP.status()                              -> ringkasan + log
 *   AP.log                                   -> array log
 *   AP.playOnce()                            -> satu langkah saja (test)
 * ========================================================================= */
(function () {
  'use strict';

  var CTX_KEY = window.__bkey || (window.__bkey = ('k' + Math.random().toString(36).slice(2, 10)));
  var CTX = window[CTX_KEY] || (window[CTX_KEY] = {});
  if (CTX.AP) return;

  const DEBUG = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = (base, spread) => sleep(Math.max(0, base + (Math.random() * 2 - 1) * spread));
  const humanGap = (a, b) => sleep(a + Math.random() * (b - a));
  const moveGap = (a, b) => (S.opts && S.opts.humanDelay === false) ? sleep(0) : humanGap(a, b);
  const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const LOG = [];
  const say = (msg, data) => {
    const e = { t: new Date().toISOString().slice(11, 23), msg, data: data === undefined ? null : data };
    LOG.push(e);
    if (DEBUG) { try { console.log('[AP] ' + msg, data ?? ''); } catch (_) {} }
    return e;
  };

  // =======================================================================
  // 1. ADAPTER — baca & tulis board
  // =======================================================================
  // Di /play/computer ada window.game; di halaman live game (/game/<id>)
  // objeknya hanya ada sebagai properti custom element <wc-chess-board>.
  const g0 = () => {
    if (window.game && typeof window.game.getFEN === 'function') return window.game;
    const el = document.querySelector('wc-chess-board');
    if (el && el.game && typeof el.game.getFEN === 'function') return el.game;
    return null;
  };
  const host = () => document.querySelector('wc-chess-board');

  /** class square chess.com: square-<fileIndex+1><rank>, mis. e2 -> square-52 */
  const sqClass = (sq) => 'square-' + (sq.charCodeAt(0) - 96) + sq[1];

  /** Geometri papan + orientasi.
   * Orientasi ditentukan dari relasi class `square-<file><rank>` sebuah piece
   * dengan posisi pikselnya — TIDAK bergantung ke posisi raja (yang bisa
   * jalan ke mana-mana dan dulu bikin deteksi flip salah). */
  function geom() {
    const el = host();
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cell = r.width / 8;
    let flipped = false;
    const p = el.querySelector('.piece[class*="square-"]');
    if (p && cell > 0) {
      const m = String(p.className).match(/square-(\d)(\d)/);
      if (m) {
        const f = +m[1], rk = +m[2];
        const b = p.getBoundingClientRect();
        const col = (b.left - r.left) / cell;
        const row = (b.top - r.top) / cell;
        const normal = Math.abs(col - (f - 1)) + Math.abs(row - (8 - rk));   // putih di bawah
        const flip = Math.abs(col - (8 - f)) + Math.abs(row - (rk - 1));     // hitam di bawah
        flipped = flip < normal;
      }
    }
    return { rect: r, cell, flipped, el };
  }

  /** titik tengah square di koordinat viewport */
  function pointOf(gm, sq) {
    const f = sq.charCodeAt(0) - 97;      // 0..7
    const rk = sq.charCodeAt(1) - 49;     // 0..7
    const col = gm.flipped ? 7 - f : f;
    const row = gm.flipped ? rk : 7 - rk;
    return {
      x: gm.rect.left + col * gm.cell + gm.cell / 2,
      y: gm.rect.top + row * gm.cell + gm.cell / 2,
    };
  }

  function fire(node, type, x, y, buttons) {
    node.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, view: window,
      clientX: x, clientY: y, screenX: x, screenY: y,
      pointerId: 1, pointerType: 'mouse', isPrimary: true,
      button: 0, buttons: buttons || 0,
    }));
  }

  /** ketuk piece di square (klik-tayang: Chess.com menerima tap-tap) */
  async function tapSquare(sq, gm) {
    const p0 = pointOf(gm, sq);
    // Jitter di dalam petak + jeda down/up seperti ketukan manusia (bukan tembak instan).
    const j = (gm.cell || 40) * 0.16;
    const p = { x: p0.x + (Math.random() * 2 - 1) * j, y: p0.y + (Math.random() * 2 - 1) * j };
    const el = host();
    const piece = el.querySelector('.piece.' + sqClass(sq));
    const target = piece || el;
    fire(target, 'pointerdown', p.x, p.y, 1);
    await moveGap(S.opts && S.opts.bullet ? 25 : 40, S.opts && S.opts.bullet ? 70 : 110);
    fire(target, 'pointerup', p.x, p.y, 0);
  }

  /** kirim satu move {from,to,promo} ke chess.com */
  async function applyMove(mv) {
    // Scroll hanya kalau papan benar-benar keluar viewport (tidak tiap move).
    const el = host();
    if (!el) return { ok: false, err: 'no-board' };
    const r0 = el.getBoundingClientRect();
    if (r0.top < 0 || r0.bottom > innerHeight || r0.left < 0 || r0.right > innerWidth) {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
      await raf2();
    }
    // Tunggu animasi via RAF, bukan sleep(80) metronomik.
    for (let i = 0; i < 60; i++) {
      let anim = false;
      try { const g3 = g0(); anim = !!(g3 && g3.isAnimating && g3.isAnimating()); } catch (_) {}
      if (!anim) break;
      await raf2();
    }
    const gm = geom();
    if (!gm) return { ok: false, err: 'no-geom' };
    // GUARD: kedua titik harus benar-benar di dalam papan (jangan sampai kena
    // tombol UI seperti "Menyerah" di luar papan)
    const p1 = pointOf(gm, mv.from), p2 = pointOf(gm, mv.to);
    const inside = (p) => p.x >= gm.rect.left + 1 && p.x <= gm.rect.right - 1 &&
                          p.y >= gm.rect.top + 1 && p.y <= gm.rect.bottom - 1;
    if (!inside(p1) || !inside(p2)) {
      say('tap-out-of-board', { mv, p1, p2, rect: { l: gm.rect.left, t: gm.rect.top, r: gm.rect.right, b: gm.rect.bottom } });
      return { ok: false, err: 'out-of-board' };
    }
    await tapSquare(mv.from, gm);
    await moveGap(S.opts && S.opts.bullet ? 15 : 60, S.opts && S.opts.bullet ? 60 : 180);
    const gm2 = geom();
    await tapSquare(mv.to, gm2);
    if (mv.promo) {
      const picked = await pickPromotion(mv.promo);
      if (!picked.ok) return { ok: false, err: 'promo:' + picked.err };
    }
    return { ok: true };
  }

  /** pilih piece promo di picker chess.com.
   * DOM picker: div.promotion-window--visible > div.promotion-piece.wq/.wr/.wn/.wb
   * (huruf kedua = jenis: q=ratu, r=tower, n=kuda, b=gajah)
   * Picker hanya menerima POINTER event; .click() TIDAK berefek. */
  async function pickPromotion(pref) {
    const want = pref || 'q';
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const cands = [...document.querySelectorAll('.promotion-piece')];
      for (const el of cands) {
        const cls = (el.className || '').toString();
        const m = cls.match(/promotion-piece\s+([wb])([qrnb])/);
        if (m && m[2] === want) {
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          const fire = (type) => el.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, composed: true, view: window,
            clientX: x, clientY: y, screenX: x, screenY: y,
            pointerId: 1, pointerType: 'mouse', isPrimary: true,
            button: 0, buttons: type === 'pointerdown' ? 1 : 0,
          }));
          fire('pointerdown'); await moveGap(S.opts && S.opts.bullet ? 25 : 40, S.opts && S.opts.bullet ? 70 : 110); fire('pointerup');
          say('promo-picked', { cls, want });
          await moveGap(90, 180);
          return { ok: true };
        }
      }
      await moveGap(90, 180);
    }
    say('promo-picker-not-found', { want });
    return { ok: false, err: 'no-picker' };
  }

  // =======================================================================
  // 2. ENGINE — MiniEngine kita sendiri, jalan di WEB WORKER
  //    (supaya halaman tetap 60fps: search tidak memblokir main thread)
  // =======================================================================
  const WORKER_GLUE = `
// engine-mini.js menulis ke window; di Worker tidak ada window -> alias ke self
var window = self;
self.onmessage = function (e) {
  var d = e.data;
  try {
    var r = MiniEngine.bestMove(d.fen, { movetime: d.movetime, depth: d.depth || 0, topN: d.topN || 0 });
    self.postMessage({ id: d.id, ok: true, move: r.move, score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms, candidates: r.candidates || null });
  } catch (err) {
    self.postMessage({ id: d.id, ok: false, err: String((err && err.message) || err) });
  }
};
`;

  // Worker untuk engine WASM (Rust) — search jalan di thread terpisah
  const WASM_WORKER_SRC = `
var E = null;
function sqName(i){ return 'abcdefgh'[i & 7] + ((i >> 4) + 1); }
self.onmessage = function (ev) {
  var d = ev.data;
  if (d.type === 'init') {
    var bytes = new Uint8Array(d.bytes);
    WebAssembly.instantiate(bytes, { env: { now_ms: function(){ return performance.now(); } } })
      .then(function (w) { E = w.instance.exports; E.init(); self.postMessage({ type: 'ready' }); })
      .catch(function (e) { self.postMessage({ type: 'error', err: String((e && e.message) || e) }); });
    return;
  }
  if (d.type === 'setbook') {
    try { if (E.set_book_enabled) E.set_book_enabled(d.value ? 1 : 0); } catch (e) {}
    return;
  }
  if (d.type === 'search') {
    try {
      var mem = function(){ return new Uint8Array(E.memory.buffer); };
      var enc = new TextEncoder().encode(d.fen);
      var p = E.alloc(enc.length);
      mem().set(enc, p);
      var rp, cands = null;
      if (d.topN > 1 && E.search_candidates) {
        var cp = Number(E.search_candidates(p, enc.length, d.movetime, d.depth || 0, d.topN));
        var dv0 = new DataView(E.memory.buffer);
        var nn = dv0.getUint32(cp, true);
        cands = [];
        for (var ci = 0; ci < nn && ci < 8; ci++) {
          var o = cp + 8 + ci * 8;
          var pr = dv0.getUint8(o + 2);
          cands.push({
            move: { from: sqName(dv0.getUint8(o)), to: sqName(dv0.getUint8(o + 1)), promo: pr ? 'pnbrqk'[pr] : '' },
            score: dv0.getInt32(o + 4, true) });
        }
        rp = Number(E.result_ptr());
      } else {
        rp = Number(E.search(p, enc.length, d.movetime, d.depth || 0));
      }
      var dv = new DataView(E.memory.buffer);
      var from = dv.getUint8(rp), to = dv.getUint8(rp + 1), promo = dv.getUint8(rp + 2);
      self.postMessage({ type: 'result', id: d.id,
        move: { from: sqName(from), to: sqName(to), promo: promo ? 'pnbrqk'[promo] : '' },
        score: dv.getInt32(rp + 4, true), depth: dv.getInt32(rp + 8, true),
        nodes: Number(dv.getBigUint64(rp + 16, true)), candidates: cands });
    } catch (err) {
      self.postMessage({ type: 'result', id: d.id, error: String((err && err.message) || err) });
    }
  }
};
`;

  /** buat worker WASM (Rust engine) */
  async function makeWasmEngine() {
    const bytes = CTX.wasmBytes;
    if (!bytes || !bytes.length) return null;
    const url = URL.createObjectURL(new Blob([WASM_WORKER_SRC], { type: 'application/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    let initTimer = null;
    await new Promise((res, rej) => {
      initTimer = setTimeout(() => {
        w.terminate();
        rej(new Error('wasm-worker-timeout'));
      }, 20000);
      w.onmessage = (e) => {
        if (e.data.type === 'ready') { clearTimeout(initTimer); res(); }
        else if (e.data.type === 'error') {
          clearTimeout(initTimer);
          w.terminate();
          rej(new Error(e.data.err));
        }
      };
      w.onerror = (e) => {
        clearTimeout(initTimer);
        w.terminate();
        rej(new Error(e.message || 'wasm-worker-error'));
      };
      const buf = bytes.buffer.slice(0);
      w.postMessage({ type: 'init', bytes: buf }, [buf]);
    });
    // Book gate: hanya /play/computer dan /analysis yang boleh pakai book.
    // opts.useBook (dari AP.start) bisa override secara eksplisit.
    const useBook = (S.opts && S.opts.useBook !== undefined) ? !!S.opts.useBook
      : /\/play\/computer|\/analysis/.test(location.pathname);
    try { w.postMessage({ type: 'setbook', value: useBook ? 1 : 0 }); } catch (_) {}
    say('book-gate', { useBook });
    const eng = { worker: w, seq: 0, pending: new Map(), wasm: true, name: 'MiniEngine v2 WASM (worker)' };
    w.onmessage = (ev) => {
      const d = ev.data;
      if (d.type !== 'result') return;
      const p = eng.pending.get(d.id);
      if (!p) return;
      eng.pending.delete(d.id);
      if (d.error) p.reject(new Error(d.error)); else p.resolve({ ok: true, move: d.move, score: d.score, depth: d.depth, nodes: d.nodes, candidates: d.candidates || null });
    };
    w.onerror = (err) => {
      say('engine-worker-error', { err: err.message || String(err) });
      eng.pending.forEach((p) => p.reject(new Error('worker-error')));
      eng.pending.clear();
    };
    say('engine-ready', { engine: eng.name, thread: 'worker', wasm: true });
    return eng;
  }

  async function makeEngine() {
    // 1) WASM (Rust) di worker — tercepat
    try {
      const wasm = await makeWasmEngine();
      if (wasm) return wasm;
    } catch (e) {
      say('engine-wasm-failed', { err: e.message });
    }
    // 2) MiniEngine JS di worker
    // Sumber engine (teks) diset saat injeksi: CTX.engineSrc (opsional).
    if (CTX.engineSrc) {
      try {
        const url = URL.createObjectURL(new Blob([CTX.engineSrc + WORKER_GLUE], { type: 'application/javascript' }));
        const w = new Worker(url);
        const eng = { worker: w, seq: 0, pending: new Map(), name: 'MiniEngine v2 JS (worker)' };
        w.onmessage = (ev) => {
          const d = ev.data;
          const p = eng.pending.get(d.id);
          if (!p) return;
          eng.pending.delete(d.id);
          if (d.ok) p.resolve(d); else p.reject(new Error(d.err || 'engine-error'));
        };
        w.onerror = (err) => {
          say('engine-worker-error', { err: err.message || String(err) });
          eng.pending.forEach((p) => p.reject(new Error('worker-error')));
          eng.pending.clear();
        };
        // handshake
        await new Promise((res, rej) => {
          const t0 = Date.now();
          const iv = setInterval(() => {
            if (Date.now() - t0 > 8000) { clearInterval(iv); rej(new Error('worker-timeout')); }
          }, 100);
          const orig = w.onmessage;
          w.onmessage = (ev) => {
            if (ev.data && ev.data.id === 0) { clearInterval(iv); w.onmessage = orig; res(); return; }
            orig(ev);
          };
          w.postMessage({ id: 0, fen: '8/8/8/8/8/8/8/8 w - - 0 1', movetime: 1, depth: 1 });
        });
        say('engine-ready', { engine: eng.name, thread: 'worker' });
        return eng;
      } catch (e) {
        say('engine-worker-failed', { err: e.message });
      }
    }
    // 3) fallback: main thread
    if (!CTX.MiniEngine) throw new Error('MiniEngine belum di-inject');
    say('engine-ready', { engine: 'MiniEngine v2 (main-thread)', thread: 'main' });
    return { main: true, name: 'MiniEngine v2 (main-thread)' };
  }

  /** panggil engine (worker atau main thread) */
  function engineBestMoveRaw(fen, movetime, depth, topN) {
    const eng = S.engine;
    if (!eng) return Promise.reject(new Error('no-engine'));
    if (eng.main) {
      try {
        const r = CTX.MiniEngine.bestMove(fen, { movetime, depth, topN: topN || 0 });
        return Promise.resolve({ ok: true, move: r.move, score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms, candidates: r.candidates || null });
      } catch (e) { return Promise.reject(e); }
    }
    const id = ++eng.seq;
    return new Promise((resolve, reject) => {
      eng.pending.set(id, { resolve, reject });
      if (eng.wasm) eng.worker.postMessage({ type: 'search', id, fen, movetime, depth, topN: topN || 0 });
      else eng.worker.postMessage({ id, fen, movetime, depth, topN: topN || 0 });
      setTimeout(() => {
        if (eng.pending.has(id)) { eng.pending.delete(id); reject(new Error('engine-timeout')); }
      }, 120000);
    });
  }

  // =======================================================================
  // 3. LOOP — siklus main otonom
  // =======================================================================
  const S = {
    running: false, stop: false, engine: null, opts: null,
    myColor: null, moves: 0, lastFen: null, startedAt: null, result: null,
    thinking: false, topStreak: 0,
  };

  // =======================================================================
  // POLICY — pilih move dari kandidat engine supaya tidak selalu best-move.
  // Softmax atas defisit centipawn + streak cap + blunder draw terkontrol.
  // Complexity adalah heuristik FEN+gap (bukan move-gen penuh) — tunable di sini.
  // =======================================================================
  const Policy = {
    fenComplexity(fen) {
      const board = (fen || '').split(' ')[0] || '';
      const pieces = board.replace(/[^a-zA-Z]/g, '').length;
      const mid = pieces >= 28 ? 0.55 : pieces >= 16 ? 1.0 : pieces >= 10 ? 0.7 : 0.45;
      return Math.max(0, Math.min(1, mid));
    },
    complexity(fen, cands) {
      let c = this.fenComplexity(fen);
      if (cands && cands.length > 1) {
        const gap = cands[0].score - cands[1].score;
        const g = gap >= 200 ? 0.15 : gap >= 80 ? 0.4 : gap >= 25 ? 0.65 : 0.85;
        c = 0.6 * c + 0.4 * g;
      }
      return Math.max(0, Math.min(1, c));
    },
    budgetMs(base, complexity, bullet, ply, clockMs, randomSpeed, clockGuard,
      intelligence, endgameBoost, fen) {
      const z = randomSpeed === false ? 0 : (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
      let v = base * (0.55 + 0.9 * complexity) * Math.exp(z * 0.4);
      if (bullet) {
        // Bank waktu menipis seiring permainan: decay agar tidak timeout di ujung.
        const decay = ply > 70 ? 0.55 : ply > 45 ? 0.75 : 1.0;
        v = Math.max(180, Math.min(950, v * decay));
      }
      else v = Math.max(250, Math.min(Math.max(800, base * 2), v));
      if (intelligence === 'super') v *= 1.18;
      if (endgameBoost) {
        const pieces = ((fen || '').split(' ')[0] || '').replace(/[^a-zA-Z]/g, '').length;
        if (pieces < 10) v *= 1.25;
      }
      // Cap berbasis sisa waktu nyata: jangan bakar lebih dari 1/12 (bullet) atau
      // 1/8 (normal) sisa jam kita untuk satu langkah.
      if (clockGuard !== false && clockMs != null && clockMs >= 0) {
        const lim = bullet ? Math.max(100, clockMs / 12) : Math.max(300, clockMs / 8);
        v = Math.min(v, lim);
      }
      return Math.round(v);
    },
    plyOfFen(fen) {
      const parts = (fen || '').split(' ');
      const full = parseInt(parts[5] || '1', 10) || 1;
      return (full - 1) * 2 + (parts[1] === 'b' ? 1 : 0);
    },
    isLivePage() {
      try { return !/\/play\/computer|\/analysis/.test(location.pathname); } catch (_) { return true; }
    },
    pieceAt(fen, sq) {
      const rows = ((fen || '').split(' ')[0] || '').split('/');
      if (rows.length !== 8 || !sq || sq.length < 2) return '';
      const f = sq.charCodeAt(0) - 97;
      const row = rows[8 - (sq.charCodeAt(1) - 48)] || '';
      let file = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') file += +ch;
        else { if (file === f) return ch; file++; }
      }
      return '';
    },
    isKingMove(cand, fen) {
      const from = cand.move ? cand.move.from : (cand.uci ? cand.uci.slice(0, 2) : '');
      const to = cand.move ? cand.move.to : (cand.uci ? cand.uci.slice(2, 4) : '');
      if (!from || !to) return false;
      const pc = this.pieceAt(fen, from);
      if (pc !== 'K' && pc !== 'k') return false;
      const castle = (from === 'e1' && (to === 'g1' || to === 'c1')) || (from === 'e8' && (to === 'g8' || to === 'c8'));
      return !castle;
    },
    kingGuardActive(fen) {
      const board = (fen || '').split(' ')[0] || '';
      const hasQueen = /[Qq]/.test(board);
      const pieces = board.replace(/[^a-zA-Z]/g, '').length;
      return hasQueen && pieces >= 16;
    },
    selectMove(cands, fen, opts) {
      if (!cands || !cands.length) return null;
      const top = cands[0];
      const superMode = opts && opts.intelligence === 'super';
      if (cands.length === 1) { S.topStreak = (S.topStreak || 0) + 1; return top; }
      const forced = (top.score - cands[1].score) >= (superMode ? 90 : 120);
      if (forced) { S.topStreak = (S.topStreak || 0) + 1; return top; }
      // Skor tiga teratas IDENTIK = bound PVS yang belum ter-search ulang
      // (anggaran kandidat habis). Defisit semu 0cp -> jangan sampling acak,
      // ambil apa adanya. Kasus nyata: semua -101 termasuk f5 yang gantung menteri.
      if (cands.length >= 3 && cands[1].score === top.score && cands[2].score === top.score) {
        S.topStreak = (S.topStreak || 0) + 1; return top;
      }
      const cx = this.complexity(fen, cands);
      // Deficit cap: langkah >N cp di bawah terbaik tidak pernah dipilih sampling.
      const guard = opts && opts.blunderGuard !== false;
      const maxDef = superMode ? ((opts && opts.bullet) ? 8 : 12)
        : guard ? ((opts && opts.bullet) ? 10 : 14)
        : ((opts && opts.bullet) ? 16 : 22);
      // KING GUARD: raja jalan ke tengah (non-rokade) dikeluarkan dari kandidat
      // selama queen masih ada, asalkan ada alternatif sehat dalam batas defisit.
      let pool = cands;
      if (this.kingGuardActive(fen)) {
        const safe = cands.filter(c => !this.isKingMove(c, fen));
        if (safe.length && (top.score - safe[0].score) <= maxDef) pool = safe;
      }
      const poolTop = pool[0];
      const eligible = pool.filter(c => (poolTop.score - c.score) <= maxDef);
      if (eligible.length <= 1) { S.topStreak = eligible[0] === top ? (S.topStreak || 0) + 1 : 0; return eligible[0] || poolTop; }
      // streak cap: setelah 4x top-move berturut-turut, paksa variasi
      if ((S.topStreak || 0) >= 3 && eligible.length > 1 && (poolTop.score - eligible[1].score) <= 45) { S.topStreak = 0; return eligible[1]; }
      // blunder draw terkontrol, lebih sering di posisi kompleks
      // Pembukaan live: variasi diperlebar (tau x1.7 + blunder draw naik, kecuali bullet).
      const opening = this.plyOfFen(fen) < 12 && this.isLivePage();
      const pBlunderBase = (guard || superMode) ? 0
        : 0.008 + 0.018 * cx + (opening && !(opts && opts.bullet) ? 0.01 : 0);
      const pBlunder = (opts && opts.bullet) ? pBlunderBase * 0.35 : pBlunderBase;
      if (eligible.length > 2 && Math.random() < pBlunder) {
        const pool = eligible.slice(2, Math.min(5, eligible.length));
        S.topStreak = 0;
        return pool[(Math.random() * pool.length) | 0];
      }
      const tau = (superMode ? 38 : (guard ? 52 : 72)) *
        (0.7 + 0.9 * cx) * (opening ? 1.35 : 1);
      const upto = Math.min(5, eligible.length);
      let sum = 0; const w = [];
      for (let i = 0; i < upto; i++) { const wi = Math.exp(-(poolTop.score - eligible[i].score) / tau); w.push(wi); sum += wi; }
      let x = Math.random() * sum, pick = poolTop;
      for (let i = 0; i < upto; i++) { x -= w[i]; if (x <= 0) { pick = eligible[i]; break; } }
      S.topStreak = pick === top ? (S.topStreak || 0) + 1 : 0;
      return pick;
    },
  };
  CTX.Policy = Policy;

  // Semua jalur (step AUTO + AP.think mode saran) lewat wrapper ini,
  // supaya flag thinking selalu akurat untuk indikator LOADING di UI.
  function engineBestMove(fen, movetime, depth, topN) {
    S.thinking = true;
    return engineBestMoveRaw(fen, movetime, depth, topN).then(
      function (r) { S.thinking = false; return r; },
      function (e) { S.thinking = false; throw e; }
    );
  }

  const colorLetter = (c) => (c === 1 ? 'w' : 'b'); // 1 = white, 2 = black
  function normColor(c) {
    if (c === 1 || c === '1' || c === 'white' || c === 'w') return 'w';
    if (c === 2 || c === '2' || c === 'black' || c === 'b') return 'b';
    return null;
  }

  // Sisa waktu kita dari DOM clock chess.com ("m:ss" atau "m:ss.t"), null kalau tidak ada.
  function readClockMs(g) {
    try {
      const mine = normColor(g.getPlayingAs ? g.getPlayingAs() : null);
      if (!mine) return null;
      const el = document.querySelector('.clock-component' + (mine === 'w' ? '.clock-white' : '.clock-black'));
      const m = ((el && el.textContent) || '').match(/(\d+):(\d{2})(?:\.(\d))?/);
      if (!m) return null;
      return (+m[1]) * 60000 + (+m[2]) * 1000 + (m[3] ? (+m[3]) * 100 : 0);
    } catch (_) { return null; }
  }

  function currentState() {
    const g = g0();
    if (!g) return null;
    const out = {
      mode: null, fen: null, turn: null, mine: null, over: false, result: null, hist: 0, clockMs: null,
    };
    try { out.mode = g.getMode().name; } catch (_) {}
    try { out.fen = g.getFEN(); } catch (_) {}
    try { out.turn = g.getTurn(); } catch (_) {}
    try { out.mine = g.getPlayingAs(); } catch (_) {}
    try { out.over = g.isGameOver(); } catch (_) {}
    try { out.result = g.getResult(); } catch (_) {}
    try { out.hist = g.getHistorySANs().length; } catch (_) {}
    try { out.clockMs = readClockMs(g); } catch (_) {}
    return out;
  }

  /** satu langkah: baca fen -> engine -> tap -> verifikasi */
  async function step(gen) {
    const g = g0();
    const st = currentState();
    if (!st) return { skipped: 'no-game' };
    if (st.mode !== 'playing') return { skipped: 'mode=' + st.mode };
    if (st.over) return { over: true, result: st.result };

    // warna engine: normalisasi ke 'w'/'b' (chess.com bisa angka atau string)
    var mineN = normColor(st.mine), turnN = normColor(st.turn);
    if (mineN) S.myColor = mineN;
    if (!S.myColor || !turnN) return { skipped: 'no-color' };
    if (turnN !== S.myColor) return { skipped: 'not-my-turn' };

    const fen = st.fen;
    const t0 = performance.now();
    let mv;
    try {
      const mt = Policy.budgetMs(S.opts.movetime, Policy.fenComplexity(fen), S.opts.bullet,
        Policy.plyOfFen(fen), st.clockMs, S.opts.randomSpeed, S.opts.clockGuard,
        S.opts.intelligence, S.opts.endgameBoost, fen);
      const topN = S.opts.intelligence === 'super' ? 8 : 5;
      const r = await engineBestMove(fen, mt, S.opts.depth || 0, S.opts.policy !== false ? topN : 0);
      mv = r.move;
      if (S.opts.policy !== false && r.candidates && r.candidates.length > 1) {
        const picked = Policy.selectMove(r.candidates, fen, {
          bullet: !!S.opts.bullet,
          blunderGuard: S.opts.blunderGuard !== false,
          intelligence: S.opts.intelligence
        });
        if (picked && picked.move) mv = picked.move;
      }
      const mvUci = mv && (mv.from + mv.to + (mv.promo || ''));
      S.suggestion = { move: mvUci, fen: fen, score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms };
      say('engine', {
        engine: S.engine.name || 'MiniEngine v2', move: mvUci, fen: fen,
        score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms,
      });
    } catch (e) {
      say('engine-error', { err: e.message });
      return { err: 'engine:' + e.message };
    }
    if (gen != null && (S.stop || S.gen !== gen)) {
      return { skipped: 'stopped' };
    }
    if (!mv) return { err: 'no-move' };

    const histBefore = st.hist;
    const tApply = performance.now();
    const ap = await applyMove(mv);
    if (!ap.ok) { say('apply-failed', ap); return { err: 'apply' }; }

    // VERIFIKASI KETAT: move terakhir di papan harus benar-benar move kita.
    // (Jangan cuma cek "history nambah" — move lawan yang datang belakangan
    //  bisa membuat verifikasi lolos palsu.)
    // Verifikasi sekali setelah dua RAF + jeda bervariasi (bukan poll 24x100ms).
    let ok = false, seen = null;
    await raf2();
    await (S.opts && S.opts.bullet ? moveGap(10, 50) : moveGap(80, 220));
    const g2 = g0();
    if (g2) {
      try {
        const last = g2.getLastMove();
        if (last && last.from === mv.from && last.to === mv.to) {
          const colN = normColor(last.color);
          if (colN === S.myColor || colN === null) { ok = true; seen = last; }
        } else { seen = last; }
      } catch (e) { /* fallback di bawah */ }
    }
    if (!ok) {
      // fallback: history bertambah DAN giliran berpindah ke lawan
      const now = currentState();
      if (now) {
        // Bullet: lawan (bot) membalas lebih cepat dari jendela verifikasi.
        // hist +2 = langkah kita + balasan lawan sama-sama teregister; lawan
        // tidak mungkin jalan sebelum langkah kita sah. Tanpa ini, verifikasi
        // salah menandai sukses sebagai gagal -> abort -> kehabisan waktu.
        if (now.hist >= histBefore + 2) ok = true;
        else if (now.hist > histBefore && normColor(now.turn) !== S.myColor) ok = true;
      }
    }
    const applyMs = Math.round(performance.now() - tApply);
    if (!ok) {
      S.fails = (S.fails || 0) + 1;
      say('move-not-registered', { mv, fails: S.fails });
      if (S.fails >= 5) { S.stop = true; say('abort-too-many-fails', { fails: S.fails }); }
      return { err: 'not-registered' };
    }
    S.fails = 0;
    S.moves++;
    S.lastFen = currentState().fen;
    say('move', { n: S.moves, mv: mv.from + mv.to + (mv.promo || ''), applyMs, fen: S.lastFen });
    return { ok: true, mv };
  }

  async function loop(gen) {
    const opts = S.opts;
    S.startedAt = Date.now();
    say('autopilot-start', { opts: JSON.parse(JSON.stringify(opts)) });
    while (!S.stop && S.gen === gen) {
      const st = currentState();
      if (!st) { await jitter(250, 120); continue; }
      if (st.over) {
        S.result = st.result;
        say('game-over', { result: st.result, moves: S.moves });
        break;
      }
      if (st.mode !== 'playing') { await jitter(300, 140); continue; }
      var mineL = normColor(st.mine), turnL = normColor(st.turn);
      if (mineL) S.myColor = mineL;
      if (!S.myColor || !turnL || turnL !== S.myColor) { await jitter(120, 70); continue; }  // lawan sedang mikir / belum siap
      if (opts.maxMoves && S.moves >= opts.maxMoves) { say('max-moves'); break; }
      const r = await step(gen);
      if (r && r.err) { say('step-error', r); await jitter(opts && opts.bullet ? 60 : 300, opts && opts.bullet ? 40 : 140); }
    }
    if (S.gen === gen) {
      S.running = false;
      say('autopilot-stop', { moves: S.moves, result: S.result });
    }
  }

  // =======================================================================
  // PUBLIC API
  // =======================================================================
  CTX.AP = {
    state: S,
    currentState,

    start(opts = {}) {
      // Jangan kena 'already-running' kalau loop sebenarnya tidak jalan
      // (bug lama: stop() saat makeEngine loading -> running nyangkut true).
      S.opts = Object.assign({
        movetime: 300, depth: 0, maxMoves: 0, randomSpeed: true, clockGuard: true,
        humanDelay: true,
        intelligence: 'normal'
      }, opts);
      if (S.opts.useBook === undefined) {
        S.opts.useBook = /\/play\/computer|\/analysis/.test(location.pathname);
      }
      if (S.engine && S.engine.wasm) {
        S.engine.worker.postMessage({ type: 'setbook', value: S.opts.useBook ? 1 : 0 });
      }
      S.stop = false; S.running = true; S.moves = 0; S.result = null; S.myColor = null; S.topStreak = 0;
      var gen = (S.gen || 0) + 1; S.gen = gen;
      // engine dimuat di background supaya start() instan
      (async () => {
        try {
          if (!S.engine) S.engine = await makeEngine(S.opts);
          if (!S.stop && S.gen === gen) loop(gen);
          else if (S.gen === gen) S.running = false; // dibatalkan stop
        } catch (e) {
          say('start-error', { err: e.message });
          if (S.gen === gen) S.running = false;
        }
      })();
      return { started: true, opts: S.opts };
    },

    stop() {
      S.stop = true;
      S.running = false;       // jangan biarkan nyangkut true
      S.gen = (S.gen || 0) + 1; // batalkan pending start
      say('stop-requested');
      return { stopping: true };
    },

    async playOnce() {
      if (!S.opts) S.opts = { movetime: 300, depth: 0 };
      if (!S.engine) S.engine = await makeEngine(S.opts);
      return step();
    },

    status() {
      const st = currentState();
      return {
        running: S.running, thinking: !!S.thinking, moves: S.moves, result: S.result,
        engine: S.engine ? (S.engine.name || 'MiniEngine v2') : null,
        board: st,
      };
    },

    /** reset state (mis. setelah game baru) */
    reset() { S.moves = 0; S.myColor = null; S.result = null; S.lastFen = null; return { reset: true }; },

    /** akses engine (untuk testing) */
    engine: () => S.engine,
    /** panggil engine langsung (untuk testing) */
    think: async (fen, movetime, depth, bullet, policyOverride,
      blunderGuardOverride, useBookOverride, intelligenceOverride) => {
      if (typeof useBookOverride === 'boolean') {
        S.opts = Object.assign({}, S.opts || {}, { useBook: useBookOverride });
        if (S.engine && S.engine.wasm) {
          S.engine.worker.postMessage({ type: 'setbook', value: useBookOverride ? 1 : 0 });
        }
      }
      if (!S.engine) S.engine = await makeEngine();
      const usePolicy = typeof policyOverride === 'boolean'
        ? policyOverride
        : (!S.opts || S.opts.policy !== false);
      const intelligence = intelligenceOverride === 'super' ? 'super'
        : (intelligenceOverride === 'normal' ? 'normal'
          : (S.opts && S.opts.intelligence === 'super' ? 'super' : 'normal'));
      const r = await engineBestMove(fen, movetime || 300, depth || 0,
        usePolicy ? (intelligence === 'super' ? 8 : 5) : 0);
      // Mode saran: kotak menampilkan hasil Policy (bervariasi), bukan best mentah.
      if (r.candidates && r.candidates.length > 1 && usePolicy) {
        const picked = Policy.selectMove(r.candidates, fen, {
          bullet: !!bullet,
          blunderGuard: typeof blunderGuardOverride === 'boolean'
            ? blunderGuardOverride
            : true,
          intelligence
        });
        if (picked && picked.move) { r.move = picked.move; r.policyPick = true; }
      }
      return r;
    },
  };

  say('autopilot-loaded');
})();
