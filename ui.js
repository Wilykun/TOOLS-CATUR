(function () {
  var CTX_KEY = window.__bkey || (window.__bkey = ('k' + Math.random().toString(36).slice(2, 10)));
  var CTX = window[CTX_KEY] || (window[CTX_KEY] = {});
  if (CTX.UI) return;
  // Cegah panel ganda: bila service worker restart, key sesi bisa berganti dan
  // ui.js ter-inject ulang di halaman yang sama -> dua panel + dua tick loop.
  if (window.__cekakUIMounted) return;
  window.__cekakUIMounted = true;
  var AP = CTX.AP || null;

  const SHOW_UI = true;           // panel default muncul (klik langsung, tanpa Alt)
  var gamesThisSession = 0;       // statistik saja (tidak lagi memblokir AUTO)
  var pendingArm = false, armMsg = '';   // status arm untuk panel

  var MIN_SPEED = 1, MAX_SPEED = 30, SPEED_STEP = 0.5;
  var state = {
    on: false,          // CEKAK engine aktif (boleh tanpa auto play)
    auto: false,        // AUTO PLAY aktif (boleh tanpa engine? tidak — auto butuh engine)
    bullet: false, minimized: false, showUi: false,
    movetime: 3000,
    randomSpeed: true,
    smart: true,
    autoIntelligence: 'normal', // 'normal' | 'super'
    autoRearm: true,
    top3: true,
    clockGuard: true,
    humanDelay: true,
    showScore: true,
    blunderGuard: true,
    openingBook: true,
    endgameBoost: true,
    liveStatus: true,
    overlayStyle: 'box',     // 'box' | 'dot' | 'arrow' | 'dotarrow' | 'boxdot' | 'boxarrow'
    overlayOpacity: 1.0,     // 0.01..1.0 kecerahan overlay saran
    panelCategory: 'all',
    panelSearch: '',
    panelPos: null,
    fabMoved: false,
    panelDragCleanup: null,
    panel: null, svg: null, boxFrom: null, boxTo: null, fab: null,
    hidden: false, hideSpot: null,
    moves: [],   // saran-3: daftar langkah saran (maks 3, urut skor)
    moveScores: [], // skor kandidat sejajar state.moves (untuk keterangan)
    move: null, suggestFen: null, lastStatus: '', lastEngineMs: 0, lastEngineNodes: 0
  };
  // Preferensi overlay persisten antar reload halaman.
  try {
    var _os = localStorage.getItem('cekak.overlayStyle');
    if (_os === 'box' || _os === 'dot' || _os === 'arrow' || _os === 'dotarrow' ||
        _os === 'boxdot' || _os === 'boxarrow') state.overlayStyle = _os;
    var _op = parseFloat(localStorage.getItem('cekak.overlayOpacity'));
    if (isFinite(_op) && _op >= 0.01 && _op <= 1) state.overlayOpacity = _op;
    var _rs = localStorage.getItem('cekak.randomSpeed');
    if (_rs === '0' || _rs === '1') state.randomSpeed = _rs === '1';
    var _sm = localStorage.getItem('cekak.smart');
    if (_sm === '0' || _sm === '1') state.smart = _sm === '1';
    var _ai = localStorage.getItem('cekak.autoIntelligence');
    if (_ai === 'normal' || _ai === 'super') state.autoIntelligence = _ai;
    var _ar = localStorage.getItem('cekak.autoRearm');
    if (_ar === '0' || _ar === '1') state.autoRearm = _ar === '1';
    var _t3 = localStorage.getItem('cekak.top3');
    if (_t3 === '0' || _t3 === '1') state.top3 = _t3 === '1';
    var _cg = localStorage.getItem('cekak.clockGuard');
    if (_cg === '0' || _cg === '1') state.clockGuard = _cg === '1';
    var _hd = localStorage.getItem('cekak.humanDelay');
    if (_hd === '0' || _hd === '1') state.humanDelay = _hd === '1';
    var _ss = localStorage.getItem('cekak.showScore');
    if (_ss === '0' || _ss === '1') state.showScore = _ss === '1';
    var _bg = localStorage.getItem('cekak.blunderGuard');
    if (_bg === '0' || _bg === '1') state.blunderGuard = _bg === '1';
    var _ob = localStorage.getItem('cekak.openingBook');
    if (_ob === '0' || _ob === '1') state.openingBook = _ob === '1';
    var _eg = localStorage.getItem('cekak.endgameBoost');
    if (_eg === '0' || _eg === '1') state.endgameBoost = _eg === '1';
    var _ls = localStorage.getItem('cekak.liveStatus');
    if (_ls === '0' || _ls === '1') state.liveStatus = _ls === '1';
    var _bt = localStorage.getItem('cekak.bullet');
    if (_bt === '0' || _bt === '1') state.bullet = _bt === '1';
    var _mv = parseInt(localStorage.getItem('cekak.movetime'), 10);
    if (isFinite(_mv) && _mv >= MIN_SPEED * 1000 && _mv <= MAX_SPEED * 1000) {
      state.movetime = _mv;
    }
  } catch (e) {}
  try {
    var _pp = JSON.parse(localStorage.getItem('cekak.panelPos') || 'null');
    if (_pp && isFinite(_pp.left) && isFinite(_pp.top)) state.panelPos = _pp;
  } catch (e) {}
  function saveOverlayPrefs() {
    try {
      localStorage.setItem('cekak.overlayStyle', state.overlayStyle);
      localStorage.setItem('cekak.overlayOpacity', String(state.overlayOpacity));
      localStorage.setItem('cekak.randomSpeed', state.randomSpeed ? '1' : '0');
      localStorage.setItem('cekak.smart', state.smart ? '1' : '0');
      localStorage.setItem('cekak.autoIntelligence', state.autoIntelligence);
      localStorage.setItem('cekak.autoRearm', state.autoRearm ? '1' : '0');
      localStorage.setItem('cekak.top3', state.top3 ? '1' : '0');
      localStorage.setItem('cekak.clockGuard', state.clockGuard ? '1' : '0');
      localStorage.setItem('cekak.humanDelay', state.humanDelay ? '1' : '0');
      localStorage.setItem('cekak.showScore', state.showScore ? '1' : '0');
      localStorage.setItem('cekak.blunderGuard', state.blunderGuard ? '1' : '0');
      localStorage.setItem('cekak.openingBook', state.openingBook ? '1' : '0');
      localStorage.setItem('cekak.endgameBoost', state.endgameBoost ? '1' : '0');
      localStorage.setItem('cekak.liveStatus', state.liveStatus ? '1' : '0');
      localStorage.setItem('cekak.bullet', state.bullet ? '1' : '0');
      localStorage.setItem('cekak.movetime', String(state.movetime));
    } catch (e) {}
  }
  CTX.UI = state;

  // state internal untuk mode SARAN (CEKAK ON, AUTO OFF)
  var hintBusy = false, hintFen = '', hintGen = 0, lastHist = -1;

  // ===== backend: autopilot =====
  // CEKAK ON  = engine aktif, kasih SARAN (kotak) — TIDAK main sendiri
  // AUTO ON   = engine aktif + move langsung dimainkan (AP.start)
  // Keduanya toggle terpisah. AUTO menyala otomatis-start engine, tapi
  // mematikan AUTO tidak mematikan CEKAK (tinggal mode saran).
  function syncAuto() {
    if (!CTX.AP) { render(); return; }
    AP = CTX.AP;
    if (state.auto && state.on) {
      // Gate sesi/cooldown DIHAPUS (17 Des): keduanya memblokir AUTO diam-diam
      // (batas 6 game + jeda 20-90 dtk) sehingga terasa "kadang tidak jalan".
      pendingArm = false; armMsg = '';
      var running = !!(AP.state && AP.state.running);
      var curOpts = (AP.state && AP.state.opts) || null;
      // Mode (bullet/normal) berubah saat AUTO sudah jalan -> wajib restart,
      // kalau tidak budget lama (3s) tetap dipakai dan bullet terasa tidak jalan.
      var modeChanged = running && curOpts && (!!curOpts.bullet !== !!state.bullet);
      var randomChanged = running && curOpts &&
        ((curOpts.randomSpeed !== false) !== !!state.randomSpeed);
      var smartChanged = running && curOpts && ((curOpts.policy !== false) !== !!state.smart);
      var guardChanged = running && curOpts && ((curOpts.clockGuard !== false) !== !!state.clockGuard);
      var delayChanged = running && curOpts && ((curOpts.humanDelay !== false) !== !!state.humanDelay);
      var bookChanged = running && curOpts && ((curOpts.useBook !== false) !== !!state.openingBook);
      var blunderChanged = running && curOpts &&
        ((curOpts.blunderGuard !== false) !== !!state.blunderGuard);
      var endgameChanged = running && curOpts &&
        ((curOpts.endgameBoost !== false) !== !!state.endgameBoost);
      var intelligenceChanged = running && curOpts &&
        (curOpts.intelligence || 'normal') !== state.autoIntelligence;
      var movetimeChanged = running && curOpts &&
        Number(curOpts.baseMovetime || 0) !== state.movetime;
      if (!running) {
        AP.start({ movetime: state.bullet ? 380 : state.movetime, depth: 0, bullet: state.bullet,
          baseMovetime: state.movetime,
          randomSpeed: state.randomSpeed, policy: state.smart, clockGuard: state.clockGuard,
          humanDelay: state.humanDelay, useBook: state.openingBook,
          blunderGuard: state.blunderGuard, endgameBoost: state.endgameBoost,
          intelligence: state.autoIntelligence });
      } else if (modeChanged || randomChanged || smartChanged || guardChanged || delayChanged ||
                 bookChanged || blunderChanged || endgameChanged || intelligenceChanged ||
                 movetimeChanged) {
        AP.stop();
        AP.start({ movetime: state.bullet ? 380 : state.movetime, depth: 0, bullet: state.bullet,
          baseMovetime: state.movetime,
          randomSpeed: state.randomSpeed, policy: state.smart, clockGuard: state.clockGuard,
          humanDelay: state.humanDelay, useBook: state.openingBook,
          blunderGuard: state.blunderGuard, endgameBoost: state.endgameBoost,
          intelligence: state.autoIntelligence });
      }
    } else {
      pendingArm = false; armMsg = '';
      AP.stop();
    }
    render();
  }
  function toggleCekak() {
    state.on = !state.on;
    if (!state.on) {
      state.auto = false;
      state.move = null;
      state.thinking = false;       // matikan LOADING juga
      hintBusy = false; hintFen = ''; hintGen++;
      hideBoxes();
    }
    syncAuto();
  }
  function invalidateHint() {
    hintBusy = false;
    hintFen = '';
    hintGen++;
    state.thinking = false;
    state.move = null;
    state.moves = [];
    state.moveScores = [];
    state.suggestFen = null;
    hideBoxes();
  }
  function toggleAuto() {
    // AUTO PLAY membawa CEKAK aktif; keduanya tetap dapat dimatikan terpisah.
    if (!state.on) state.on = true;
    state.auto = !state.auto;
    invalidateHint();
    syncAuto();
  }
  function toggleRandomSpeed() {
    state.randomSpeed = !state.randomSpeed;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function toggleSmart() {
    state.smart = !state.smart;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function setAutoIntelligence(mode) {
    if (mode !== 'normal' && mode !== 'super') return;
    state.autoIntelligence = mode;
    if (mode === 'super') state.smart = true;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function toggleHumanDelay() {
    state.humanDelay = !state.humanDelay;
    saveOverlayPrefs();
    syncAuto();
  }
  function toggleShowScore() {
    state.showScore = !state.showScore;
    saveOverlayPrefs();
    render();
  }
  function toggleBlunderGuard() {
    state.blunderGuard = !state.blunderGuard;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function toggleOpeningBook() {
    state.openingBook = !state.openingBook;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function toggleEndgameBoost() {
    state.endgameBoost = !state.endgameBoost;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function toggleLiveStatus() {
    state.liveStatus = !state.liveStatus;
    saveOverlayPrefs();
    render();
  }
  function toggleAutoRearm() {
    state.autoRearm = !state.autoRearm;
    saveOverlayPrefs();
    if (!state.autoRearm) state._needRearm = false;
    render();
  }
  function toggleTop3() {
    state.top3 = !state.top3;
    saveOverlayPrefs();
    invalidateHint();
    render(); updateBoxes();
  }
  function toggleClockGuard() {
    state.clockGuard = !state.clockGuard;
    saveOverlayPrefs();
    invalidateHint();
    syncAuto();
  }
  function adaptiveTime() {
    // Budget berbasis kompleksitas posisi (heuristik jumlah buah), bukan angka tetap.
    var stA = CTX.AP ? CTX.AP.status() : null;
    var fen = (stA && stA.board) ? stA.board.fen : '';
    var board = (fen || '').split(' ')[0] || '';
    var pieces = board.replace(/[^a-zA-Z]/g, '').length || 32;
    var cx = pieces >= 28 ? 0.55 : pieces >= 16 ? 1.0 : pieces >= 10 ? 0.7 : 0.45;
    // Bullet 1+0: landasan ~500ms agar tidak kalah timeout; lalu divariasikan.
    var base = state.bullet ? 380 : state.movetime;
    var z = state.randomSpeed ? (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 : 0;
    var v = base * (0.55 + 0.9 * cx) * Math.exp(z * 0.4);
    if (state.endgameBoost && pieces < 10) v *= 1.25;
    var outV;
    if (state.bullet) {
      var fm = parseInt((fen || '').split(' ')[5] || '1', 10) || 1;
      var decay = fm > 35 ? 0.55 : fm > 22 ? 0.75 : 1.0;
      outV = Math.max(180, Math.min(950, v * decay));
    } else {
      outV = Math.max(250, Math.min(Math.max(800, base * 2), v));
    }
    var clockMs = stA && stA.board ? stA.board.clockMs : null;
    if (state.clockGuard && clockMs != null && clockMs >= 0) {
      var lim = state.bullet ? Math.max(100, clockMs / 12) : Math.max(300, clockMs / 8);
      outV = Math.min(outV, lim);
    }
    return Math.round(outV);
  }

  // ===== kotak asal/tujuan (pengganti panah) =====
  function ensureSvg() {
    if (!SHOW_UI && !state.showUi) return;
    if (state.svg) return;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('style', 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483646;pointer-events:none');
    svg.innerHTML =
      '<defs>' +
        '<filter id="cekakGPCGlow" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#00ff88" flood-opacity="1"/><feDropShadow dx="0" dy="0" stdDeviation="2" flood-color="#00ff88" flood-opacity="1"/></filter>' +
        '<filter id="cekakGPCGlowY" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#ffd500" flood-opacity="1"/><feDropShadow dx="0" dy="0" stdDeviation="2" flood-color="#ffd500" flood-opacity="1"/></filter>' +
        '<filter id="cekakGPCGlowB" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#40c4ff" flood-opacity="1"/><feDropShadow dx="0" dy="0" stdDeviation="2" flood-color="#40c4ff" flood-opacity="1"/></filter>' +
        '<filter id="cekakGPCGlowO" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#ff9100" flood-opacity="1"/><feDropShadow dx="0" dy="0" stdDeviation="2" flood-color="#ff9100" flood-opacity="1"/></filter>' +
      '</defs>' +
      // ASAL (hijau): outline gelap + isi lebih solid + garis tebal + glow dobel
      '<rect id="cekakPCFromEdge" fill="none" stroke="#00391f" stroke-width="7" rx="5"/>' +
      '<rect id="cekakPCFrom" fill="none" stroke="#00ff88" stroke-width="4" rx="5" filter="url(#cekakGPCGlow)"/>' +
      '<rect id="cekakPCFromCore" fill="none" stroke="#eafff0" stroke-width="1.5" rx="5"/>' +
      // TUJUAN (kuning): outline gelap + isi lebih solid + garis tebal + glow dobel
      '<rect id="cekakPCToEdge" fill="none" stroke="#4a3800" stroke-width="7" rx="5"/>' +
      '<rect id="cekakPCTo" fill="none" stroke="#ffe660" stroke-width="4" rx="5" filter="url(#cekakGPCGlowY)"/>' +
      '<rect id="cekakPCToCore" fill="none" stroke="#fffde7" stroke-width="1.5" rx="5"/>' +
      // DOT: titik tengah petak asal & tujuan (keduanya hijau)
      '<circle id="cekakPCDotFrom" fill="#00ff88" stroke="#00391f" stroke-width="3" filter="url(#cekakGPCGlow)" style="display:none"/>' +
      '<circle id="cekakPCDotTo" fill="#00ff88" stroke="#00391f" stroke-width="3" filter="url(#cekakGPCGlow)" style="display:none"/>' +
      // PANAH: garis + kepala panah asal -> tujuan
      '<line id="cekakPCArrow" stroke="#b6ff00" stroke-linecap="round" filter="url(#cekakGPCGlow)" style="display:none"/>' +
      '<polygon id="cekakPCArrowHead" fill="#b6ff00" stroke="#00391f" stroke-width="2" filter="url(#cekakGPCGlow)" style="display:none"/>';
    document.body.appendChild(svg);
    state.svg = svg;
    // semua lapisan per kotak (edge + isi + core) — harus di-update & disembunyikan bersama
    state.fromLayers = [
      svg.querySelector('#cekakPCFromEdge'),
      svg.querySelector('#cekakPCFrom'),
      svg.querySelector('#cekakPCFromCore')
    ];
    state.toLayers = [
      svg.querySelector('#cekakPCToEdge'),
      svg.querySelector('#cekakPCTo'),
      svg.querySelector('#cekakPCToCore')
    ];
    state.boxFrom = svg.querySelector('#cekakPCFrom');
    state.boxTo = svg.querySelector('#cekakPCTo');
    state.dotFrom = svg.querySelector('#cekakPCDotFrom');
    state.dotTo = svg.querySelector('#cekakPCDotTo');
    state.arrowLine = svg.querySelector('#cekakPCArrow');
    state.arrowHead = svg.querySelector('#cekakPCArrowHead');
    // Saran-3: grup elemen per peringkat (0 = bawaan di atas,
    // 1 = biru, 2 = oranye). Dibuat programatis menyusul innerHTML di atas.
    state.rankEls = [{
      fromLayers: state.fromLayers, toLayers: state.toLayers,
      dotFrom: state.dotFrom, dotTo: state.dotTo,
      arrowHead: state.arrowHead, arrowLine: state.arrowLine
    }];
    var rankCols = [
      null,
      { from: '#40c4ff', fromEdge: '#002a3a', to: '#40c4ff', toEdge: '#002a3a', glow: 'url(#cekakGPCGlowB)' },
      { from: '#ff9100', fromEdge: '#3a1c00', to: '#ff9100', toEdge: '#3a1c00', glow: 'url(#cekakGPCGlowO)' }
    ];
    for (var ri = 1; ri < 3; ri++) {
      (function (c) {
        function mk(tag, attrs) {
          var e = document.createElementNS(ns, tag);
          Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
          e.style.display = 'none';
          svg.appendChild(e);
          return e;
        }
        var g = {
          fromLayers: [
            mk('rect', { fill: 'none', stroke: c.fromEdge, 'stroke-width': 7, rx: 5 }),
            mk('rect', { fill: 'none', stroke: c.from, 'stroke-width': 4, rx: 5, filter: c.glow })
          ],
          toLayers: [
            mk('rect', { fill: 'none', stroke: c.toEdge, 'stroke-width': 7, rx: 5 }),
            mk('rect', { fill: 'none', stroke: c.to, 'stroke-width': 4, rx: 5, filter: c.glow })
          ],
          dotFrom: mk('circle', { fill: c.from, stroke: c.fromEdge, 'stroke-width': 3, filter: c.glow }),
          dotTo: mk('circle', { fill: c.to, stroke: c.toEdge, 'stroke-width': 3, filter: c.glow }),
          label: mk('text', { fill: c.to, stroke: c.toEdge, 'stroke-width': 3, 'paint-order': 'stroke', 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': 'bold' }),
          arrowHead: mk('polygon', { fill: c.to, stroke: c.toEdge, 'stroke-width': 2, filter: c.glow }),
          arrowLine: mk('line', { stroke: c.to, 'stroke-linecap': 'round' })
        };
        state.rankEls.push(g);
      })(rankCols[ri]);
    }
    // Badge nomor untuk peringkat 1 (grup bawaan rankEls[0])
    var badge = document.createElementNS(ns, 'text');
    badge.setAttribute('fill', '#ffe660');
    badge.setAttribute('stroke', '#4a3800');
    badge.setAttribute('stroke-width', 3);
    badge.setAttribute('paint-order', 'stroke');
    badge.setAttribute('text-anchor', 'middle');
    badge.setAttribute('font-family', 'monospace');
    badge.setAttribute('font-weight', 'bold');
    badge.style.display = 'none';
    svg.appendChild(badge);
    state.rankEls[0].label = badge;
  }
  function overlayAllEls() {
    var els = [];
    (state.rankEls || []).forEach(function (g) {
      [g.fromLayers, g.toLayers].forEach(function (a) { if (a) els = els.concat(a); });
      [g.dotFrom, g.dotTo, g.arrowLine, g.arrowHead, g.label].forEach(function (e) { if (e) els.push(e); });
    });
    return els;
  }
  // Tampilkan elemen sesuai gaya terpilih + terapkan kecerahan (opacity).
  // Saran-3: grup hanya tampil bila peringkatnya ada di state.moves.
  function applyOverlayVisibility() {
    var sty = state.overlayStyle || 'box';
    var showBox = sty === 'box' || sty === 'boxdot' || sty === 'boxarrow';
    var showDot = sty === 'dot' || sty === 'dotarrow' || sty === 'boxdot';
    var showArrow = sty === 'arrow' || sty === 'dotarrow' || sty === 'boxarrow';
    var count = (state.moves && state.moves.length) ? state.moves.length : (state.move ? 1 : 0);
    (state.rankEls || []).forEach(function (g, i) {
      var vis = i < count;
      (g.fromLayers || []).forEach(function (b) { if (b) b.style.display = vis && showBox ? 'block' : 'none'; });
      (g.toLayers || []).forEach(function (b) { if (b) b.style.display = vis && showBox ? 'block' : 'none'; });
      if (g.dotFrom) g.dotFrom.style.display = vis && showDot ? 'block' : 'none';
      if (g.dotTo) g.dotTo.style.display = vis && showDot ? 'block' : 'none';
      if (g.arrowLine) g.arrowLine.style.display = 'none'; // panah = segitiga saja
      if (g.arrowHead) g.arrowHead.style.display = vis && showArrow ? 'block' : 'none';
      if (g.label) g.label.style.display = vis ? 'block' : 'none'; // keterangan nomor selalu ikut overlay
    });
    var op = String(state.overlayOpacity != null ? state.overlayOpacity : 1);
    overlayAllEls().forEach(function (e) { e.setAttribute('opacity', op); });
  }
  function hideBoxes() {
    overlayAllEls().forEach(function (b) { if (b) b.style.display = 'none'; });
  }
  function boardInfo() {
    var el = document.querySelector('wc-chess-board');
    if (!el || !el.game) return null;
    return { el: el, game: el.game, rect: el.getBoundingClientRect() };
  }
  function fenKey(fen) {
    // Identitas posisi = board + side + castling. EP & clock diabaikan
    // (chess.com & AP bisa beda format ep, jangan sampai bikin validasi gagal).
    return fen ? fen.split(' ').slice(0, 3).join(' ') : '';
  }
  function updateBoxes() {
    if (!SHOW_UI && !state.showUi) { hideBoxes(); return; }
    var b = boardInfo();
    if (!b || !state.move || !state.on) { hideBoxes(); return; }
    // HANYA tampilkan kotak kalau papan sekarang MASIH posisi saat saran dihitung.
    // Kalau lawan sudah balas / move sudah jalan -> saran basi -> sembunyikan.
    var curFen = fenKey(b.game.getFEN ? b.game.getFEN() : '');
    if (state.suggestFen && curFen && curFen !== state.suggestFen) { state.move = null; hideBoxes(); return; }
    var r = b.rect;
    if (r.width < 20) { hideBoxes(); return; }
    try {
      var orient = 'white';
      try {
        var o = b.game.getOrientation && b.game.getOrientation();
        if (o === 'black' || o === 2 || o === '2' || o === 'b') orient = 'black';
        else if (o === 'white' || o === 1 || o === '1' || o === 'w') orient = 'white';
        else {
          // getOrientation kosong (live): pakai sisi main kita.
          var pa = b.game.getPlayingAs && b.game.getPlayingAs();
          if (pa === 2 || pa === '2' || pa === 'black' || pa === 'b') orient = 'black';
          else if (pa === 1 || pa === '1' || pa === 'white' || pa === 'w') orient = 'white';
          else {
            // Fallback terakhir: geometri piksel satu bidak vs petak logisnya
            // (cara yang sama dengan geom() di autopilot — bukan rank logis).
            var cell0 = r.width / 8;
            var p0 = b.el.querySelector('.piece[class*="square-"]');
            if (p0 && cell0 > 0) {
              var sm0 = String(p0.className).match(/square-(\d)(\d)/);
              if (sm0) {
                var f0 = +sm0[1], rk0 = +sm0[2];
                var pb = p0.getBoundingClientRect();
                var col0 = (pb.left - r.left) / cell0;
                var row0 = (pb.top - r.top) / cell0;
                var normal0 = Math.abs(col0 - (f0 - 1)) + Math.abs(row0 - (8 - rk0));
                var flip0 = Math.abs(col0 - (8 - f0)) + Math.abs(row0 - (rk0 - 1));
                orient = flip0 < normal0 ? 'black' : 'white';
              }
            }
          }
        }
      } catch (e) {}
      var cell = r.width / 8, pad = cell * 0.06, s = cell - 2 * pad;
      function center(sqName) {
        var f = sqName.charCodeAt(0) - 97, rank = parseInt(sqName[1], 10) - 1;
        return orient === 'black'
          ? { x: r.left + ((7 - f) + 0.5) * cell, y: r.top + (rank + 0.5) * cell }
          : { x: r.left + (f + 0.5) * cell, y: r.top + ((7 - rank) + 0.5) * cell };
      }
      // Saran-3: gambar hingga 3 langkah (state.moves), tiap peringkat
      // memakai grup elemen+warna sendiri (state.rankEls).
      var moveList = state.move
        ? ((state.moves && state.moves.length) ? state.moves : [state.move])
        : [];
      ensureSvg();
      moveList.slice(0, 3).forEach(function (mvStr, idx) {
        var g = state.rankEls && state.rankEls[idx];
        if (!g) return;
        var from = center(mvStr.substr(0, 2));
        var toName = mvStr.substr(2, 2);
        if (mvStr[0] === 'e' && (mvStr[1] === '1' || mvStr[1] === '8') &&
            (mvStr[2] === 'g' || mvStr[2] === 'c') && mvStr[1] === mvStr[3]) {
          toName = (mvStr[2] === 'g' ? 'h' : 'a') + mvStr[1];
        }
        var to = center(toName);
        [[g.fromLayers, from], [g.toLayers, to]].forEach(function (pair) {
          if (!pair[0]) return;
          pair[0].forEach(function (b) {
            if (!b) return;
            b.setAttribute('x', pair[1].x - cell / 2 + pad);
            b.setAttribute('y', pair[1].y - cell / 2 + pad);
            b.setAttribute('width', s);
            b.setAttribute('height', s);
            b.style.display = 'block';
          });
        });
        // DOT: titik tujuan di tengah; titik asal di POJOK petak (kiri-atas)
        if (g.dotFrom) {
          g.dotFrom.setAttribute('cx', from.x - cell * 0.34); g.dotFrom.setAttribute('cy', from.y - cell * 0.34);
          g.dotFrom.setAttribute('r', Math.max(2, cell * 0.07));
        }
        if (g.dotTo) {
          g.dotTo.setAttribute('cx', to.x); g.dotTo.setAttribute('cy', to.y);
          g.dotTo.setAttribute('r', Math.max(3, cell * 0.10));
        }
        // PANAH: HANYA segitiga penunjuk di petak tujuan — tanpa garis/batang.
        if (g.arrowHead) {
          var dx = to.x - from.x, dy = to.y - from.y;
          var len = Math.sqrt(dx * dx + dy * dy) || 1;
          var ux = dx / len, uy = dy / len;
          if (g.arrowLine) g.arrowLine.style.display = 'none';
          var tx = to.x, ty = to.y;
          var px = -uy, py = ux, hw = cell * 0.20, bl = cell * 0.34;
          var bx = tx - ux * bl, by = ty - uy * bl;
          g.arrowHead.setAttribute('points',
            tx + ',' + ty + ' ' + (bx + px * hw) + ',' + (by + py * hw) +
            ' ' + (bx - px * hw) + ',' + (by - py * hw));
          g.arrowHead.style.display = 'block';
        }
        // Keterangan: badge nomor peringkat di pojok kiri-atas petak tujuan
        if (g.label) {
          g.label.setAttribute('x', to.x - cell * 0.36);
          g.label.setAttribute('y', to.y - cell * 0.30);
          g.label.setAttribute('font-size', Math.max(10, cell * 0.30));
          g.label.textContent = String(idx + 1);
        }
      });
      applyOverlayVisibility();
    } catch (e) { hideBoxes(); }
  }

  // ===== panel UI =====
  function switchHtml(on) {
    return '<span style="display:inline-flex;vertical-align:middle;width:40px;height:20px;border-radius:10px;margin:0 8px;background:' + (on ? '#69f0ae' : '#555') + ';position:relative;transition:background .18s ease">' +
      '<span style="position:absolute;top:3px;left:' + (on ? '22px' : '3px') + ';width:14px;height:14px;border-radius:50%;background:#111;transition:left .18s ease,background .18s ease"></span></span>';
  }
  function loadingHtml() {
    return '<span class="cekak-thinking" style="display:inline-flex;align-items:center;gap:6px;color:#ffd54f;margin-left:4px">' +
      '<span class="cekak-spinner" style="display:inline-block"></span>' +
      '<span style="font-size:11px;letter-spacing:.7px">THINKING</span>' +
      '</span>';
  }
  function renderRow(id, html) {
    if (!state.panel) return;
    var el = state.panel.querySelector('#' + id);
    if (!el) return;
    var cache = state._rowCache || (state._rowCache = {});
    var prev = cache[id];
    if (!prev || prev.el !== el || prev.html !== html) {
      el.innerHTML = html;
      cache[id] = { el: el, html: html };
    }
  }
  function iconSvg(kind) {
    var common = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
    var paths = {
      knight: '<path d="M8 20h9M7 17h11l-1-6-4-2 1-4-3 1-3 4v7z"/><path d="M9 10l3-2"/>',
      bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
      play: '<path d="M8 5l11 7-11 7z"/>',
      chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4"/>',
      speed: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
      brain: '<path d="M9 5a3 3 0 0 0-3 3v1a3 3 0 0 0 0 6 3 3 0 0 0 3 3M15 5a3 3 0 0 1 3 3v1a3 3 0 0 1 0 6 3 3 0 0 1-3 3M9 5v13M15 5v13M9 9h6M9 15h6"/>',
      loop: '<path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 1-2-5"/>',
      stack: '<path d="M12 3l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',
      shield: '<path d="M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z"/><path d="M9 12l2 2 4-5"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      chart: '<path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 2 5-6"/>',
      book: '<path d="M4 5a3 3 0 0 1 3-2h5v16H7a3 3 0 0 0-3 2zM20 5a3 3 0 0 0-3-2h-5v16h5a3 3 0 0 1 3 2z"/>'
    };
    return '<svg ' + common + ' aria-hidden="true">' + (paths[kind] || paths.chip) + '</svg>';
  }
  function featureRowHtml(icon, label, on, color) {
    var active = on ? (color || '#69f0ae') : '#8b949e';
    return '<span style="display:flex;align-items:center;gap:8px;min-width:0;color:' + active + '">' +
      '<span style="display:inline-flex;width:18px;height:18px">' + iconSvg(icon) + '</span>' +
      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + label + '</span>' +
      '</span>' +
      '<span style="display:flex;align-items:center;color:' + active + '">' + switchHtml(on) +
      '<span style="font-size:11px">' + (on ? 'ON' : 'OFF') + '</span></span>';
  }
  function render() {
    if (!state.panel) return;
    AP = CTX.AP || AP;
    var stNow = AP && AP.status ? AP.status() : null;
    // pakai state lokal (langsung diset UI) ATAU flag AP — supaya LOADING tetap
    // kelihatan walau engine jalan di main-thread (worker WASM gagal).
    var thinking = state.on ? !!(state.thinking || (stNow && stNow.thinking)) : false;
    var status = '<span style="display:inline-flex;align-items:center;gap:6px;color:#69f0ae">' +
      iconSvg('knight') + '<span>CEKAK V2</span></span>' + switchHtml(state.on) +
      (thinking
        ? loadingHtml()
        : (state.on ? '<span style="background:#69f0ae;color:#000;border-radius:4px;padding:0 6px">ON</span>' : '<span style="color:#888">OFF</span>'));
    renderRow('cekakTop', status);

    var bulletRow = state.panel.querySelector('#cekakBullet');
    renderRow('cekakBullet', featureRowHtml('bolt', 'BULLET 1+0', state.bullet, '#ffd54f'));

    var autoRow = state.panel.querySelector('#cekakAuto');
    renderRow('cekakAuto', featureRowHtml('play', 'AUTO PLAY', state.auto, '#69f0ae'));

    var intelligenceRow = state.panel.querySelector('#cekakIntelligence');
    if (intelligenceRow) {
      var normalActive = state.autoIntelligence === 'normal';
      renderRow('cekakIntelligence',
        '<span style="display:flex;align-items:center;gap:8px;color:#69f0ae">' +
          '<span style="display:inline-flex;width:18px;height:18px">' + iconSvg('brain') + '</span>' +
          '<span>AUTO INTELLIGENCE</span></span>' +
        '<span style="display:flex;gap:5px">' +
          '<button type="button" data-intelligence="normal" style="padding:4px 7px;border-radius:6px;' +
            'border:1px solid #69f0ae;cursor:pointer;font:bold 10px monospace;' +
            'background:' + (normalActive ? '#69f0ae' : 'transparent') + ';color:' +
            (normalActive ? '#111' : '#69f0ae') + '">NORMAL</button>' +
          '<button type="button" data-intelligence="super" style="padding:4px 7px;border-radius:6px;' +
            'border:1px solid #ffd54f;cursor:pointer;font:bold 10px monospace;' +
            'background:' + (!normalActive ? '#ffd54f' : 'transparent') + ';color:' +
            (!normalActive ? '#111' : '#ffd54f') + '">SUPER SMART</button>' +
        '</span>');
    }

    var liveRow = state.panel.querySelector('#cekakLiveStatus');
    if (liveRow) {
      renderRow('cekakLiveStatus', featureRowHtml('chart', 'LIVE STATUS', state.liveStatus, '#69f0ae'));
    }

    var randomRow = state.panel.querySelector('#cekakRandomSpeed');
    if (randomRow) {
      renderRow('cekakRandomSpeed', featureRowHtml('speed', 'RANDOM SPEED', state.randomSpeed, '#69f0ae'));
    }

    var smartRow = state.panel.querySelector('#cekakSmart');
    if (smartRow) {
      renderRow('cekakSmart', featureRowHtml('brain', 'SMART PICK', state.smart, '#69f0ae'));
    }

    var rearmRow = state.panel.querySelector('#cekakAutoRearm');
    if (rearmRow) {
      renderRow('cekakAutoRearm', featureRowHtml('loop', 'AUTO REARM', state.autoRearm, '#69f0ae'));
    }

    var top3Row = state.panel.querySelector('#cekakTop3');
    if (top3Row) {
      renderRow('cekakTop3', featureRowHtml('stack', 'TOP 3 SUGGESTIONS', state.top3, '#69f0ae'));
    }

    var guardRow = state.panel.querySelector('#cekakClockGuard');
    if (guardRow) {
      renderRow('cekakClockGuard', featureRowHtml('clock', 'CLOCK GUARD', state.clockGuard, '#69f0ae'));
    }

    var delayRow = state.panel.querySelector('#cekakHumanDelay');
    if (delayRow) {
      renderRow('cekakHumanDelay', featureRowHtml('clock', 'HUMAN DELAY', state.humanDelay, '#69f0ae'));
    }

    var scoreRow = state.panel.querySelector('#cekakShowScore');
    if (scoreRow) {
      renderRow('cekakShowScore', featureRowHtml('chart', 'SHOW SCORE', state.showScore, '#69f0ae'));
    }

    var blunderRow = state.panel.querySelector('#cekakBlunderGuard');
    if (blunderRow) {
      renderRow('cekakBlunderGuard', featureRowHtml('shield', 'BLUNDER GUARD', state.blunderGuard, '#69f0ae'));
    }

    var bookRow = state.panel.querySelector('#cekakOpeningBook');
    if (bookRow) {
      renderRow('cekakOpeningBook', featureRowHtml('book', 'OPENING BOOK', state.openingBook, '#69f0ae'));
    }

    var endgameRow = state.panel.querySelector('#cekakEndgameBoost');
    if (endgameRow) {
      renderRow('cekakEndgameBoost', featureRowHtml('brain', 'ENDGAME BOOST', state.endgameBoost, '#69f0ae'));
    }

    // USE ENGINE V2: pajangan saja — otomatis ON saat CEKAK hidup, tidak bisa
    // dimatikan (tidak ada handler klik).
    var v2Row = state.panel.querySelector('#cekakEngineV2');
    if (v2Row) {
      renderRow('cekakEngineV2', featureRowHtml('chip', 'USE ENGINE V2 [LOCK]', state.on, '#69f0ae'));
    }

    // Baris debug d/nodes/nps sengaja tidak dirender ke DOM.
    var msgEl = state.panel.querySelector('#cekakMsg');
    if (msgEl) msgEl.textContent = armMsg || '';
    var summary = state.panel.querySelector('#cekakStatusSummary');
    if (summary) {
      summary.style.display = state.liveStatus ? 'block' : 'none';
      if (state.liveStatus) {
        var board = stNow && stNow.board;
        var clock = board && board.clockMs != null ? Math.max(0, Math.round(board.clockMs / 1000)) : null;
        var clockTxt = clock == null ? '--' : (clock >= 60 ? Math.floor(clock / 60) + ':' +
          String(clock % 60).padStart(2, '0') : clock + 's');
        var engine = stNow && stNow.engine ? stNow.engine.replace(/ \(worker\)/, '') : 'WAIT';
        summary.innerHTML =
          '<span style="color:#69f0ae">ENGINE</span> ' + engine +
          '<span style="color:#4d5962"> • </span>' +
          '<span style="color:#ffd54f">CLOCK</span> ' + clockTxt +
          '<span style="color:#4d5962"> • </span>' +
          '<span style="color:#69f0ae">MOVES</span> ' + (stNow ? stNow.moves : 0) +
          '<span style="color:#4d5962"> • </span>' +
          '<span style="color:' + (stNow && stNow.thinking ? '#ffd54f' : '#8b949e') + '">' +
          (stNow && stNow.thinking ? 'THINKING' : 'IDLE') + '</span>';
      }
    }
    var sv = state.panel.querySelector('#cekakSpeedVal');
    if (state.bullet) {
      sv.textContent = 'FAST'; // tanpa countdown
    } else {
      sv.textContent = (state.movetime / 1000).toFixed(1).replace(/\.0$/, '') + 's';
    }
    var slider = state.panel.querySelector('#cekakSpeed');
    if (slider) { slider.disabled = state.bullet; slider.style.opacity = state.bullet ? '0.4' : '1'; }

    // Tombol gaya overlay: aktif = latar hijau
    var obtns = state.panel.querySelectorAll('#cekakOverlayBtns button');
    for (var bi = 0; bi < obtns.length; bi++) {
      var active = obtns[bi].getAttribute('data-overlay-style') === state.overlayStyle;
      obtns[bi].style.background = active ? '#69f0ae' : 'transparent';
      obtns[bi].style.color = active ? '#111' : '#69f0ae';
    }
    var bv = state.panel.querySelector('#cekakBrightVal');
    if (bv) bv.textContent = Math.round((state.overlayOpacity || 1) * 100) + '%';
    var bs = state.panel.querySelector('#cekakBright');
    if (bs && document.activeElement !== bs) bs.value = String(Math.round((state.overlayOpacity || 1) * 100));
    // Legenda 3 saran: nomor berwarna + langkah + skor (hanya saat saran tampil)
    var sl = state.panel.querySelector('#cekakSuggestList');
    if (sl) {
      var rankColsTxt = ['#ffe660', '#40c4ff', '#ff9100'];
      var html = '';
      if (state.on && state.moves && state.moves.length) {
        for (var mi = 0; mi < state.moves.length && mi < 3; mi++) {
          var sc = state.showScore && state.moveScores && state.moveScores[mi] != null
            ? ' (' + state.moveScores[mi] + ')' : '';
          html += '<div><span style="color:' + rankColsTxt[mi] + ';font-weight:bold">' + (mi + 1) + '.</span> ' +
            '<span style="color:#eee">' + state.moves[mi] + '</span>' +
            '<span style="color:#888">' + sc + '</span></div>';
        }

      }
      if (html !== state._legendCache) { state._legendCache = html; sl.innerHTML = html; }
    }
  }

  function filterPanel() {
    if (!state.panel) return;
    var query = String(state.panelSearch || '').trim().toLowerCase();
    var cards = state.panel.querySelectorAll('[data-panel-category]');
    cards.forEach(function (card) {
      var category = card.getAttribute('data-panel-category');
      var categoryMatch = state.panelCategory === 'all' || category === state.panelCategory;
      var visible = 0;
      card.querySelectorAll('[data-search]').forEach(function (item) {
        var text = String(item.getAttribute('data-search') || '').toLowerCase();
        var match = categoryMatch && (!query || text.indexOf(query) !== -1);
        item.style.display = match ? '' : 'none';
        if (match) visible++;
      });
      card.style.display = categoryMatch && visible ? '' : 'none';
    });
  }

  // ===== HIDE total: panel hilang tanpa jejak; klik titik tak terlihat di
  // pojok kanan-atas bekas panel untuk memunculkannya lagi. =====
  function hidePanel() {
    if (!state.panel || state.hidden) return;
    var r = state.panel.getBoundingClientRect();
    state.panel.style.display = 'none';
    var fab = document.getElementById('cekakPCFab');
    if (fab) fab.style.display = 'none';
    // Overlay saran TETAP tampil — HIDE hanya menyembunyikan panelnya.
    var spot = document.createElement('div');
    spot.id = 'cekakHideSpot';
    spot.style.cssText = 'position:fixed;z-index:2147483646;left:' + Math.max(0, r.right - 48) + 'px;top:' + Math.max(0, r.top) +
      'px;width:48px;height:48px;opacity:0;background:transparent;cursor:default';
    spot.addEventListener('click', showPanelFromHide);
    document.body.appendChild(spot);
    state.hideSpot = spot;
    state.hidden = true;
  }
  function showPanelFromHide() {
    if (state.hideSpot) { state.hideSpot.remove(); state.hideSpot = null; }
    state.hidden = false;
    if (state.panel) state.panel.style.display = '';
    var fab = document.getElementById('cekakPCFab');
    if (fab) fab.style.display = 'none'; // panel dan FAB tidak pernah tampil bersamaan
    render(); updateBoxes();
  }

  function setMinimized(v) {
    state.minimized = v;
    var fab = document.getElementById('cekakPCFab');
    if (fab && v && state.panel) {
      savePanelPosition();
      state.fabMoved = false;
      // baca posisi SELBELUM panel disembunyikan (display:none -> rect 0,0 = kiri)
      var r = state.panel.getBoundingClientRect();
      fab.style.left = Math.max(0, Math.min(innerWidth - 48, r.left)) + 'px';
      fab.style.top = Math.max(0, Math.min(innerHeight - 48, r.top)) + 'px';
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
    if (state.panel) state.panel.style.display = v ? 'none' : '';
    if (!v) {
      if (state.fabMoved) positionPanelNearFab();
      else restorePanelPosition();
      render();
    }
    if (fab) fab.style.display = v ? 'flex' : 'none';
  }

  function positionPanelNearFab() {
    var panel = state.panel;
    var fab = document.getElementById('cekakPCFab');
    if (!panel || !fab || fab.style.display === 'none') return;
    var pr = panel.getBoundingClientRect();
    var fr = fab.getBoundingClientRect();
    var gap = 10;
    var left = fr.left - pr.width - gap;
    if (left < 8) left = fr.right + gap;
    left = Math.max(8, Math.min(innerWidth - pr.width - 8, left));
    var top = Math.max(8, Math.min(innerHeight - pr.height - 8, fr.top));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
  }

  function clampPanelPosition(pos) {
    var panel = state.panel;
    if (!panel) return pos;
    var pw = panel.offsetWidth || 430;
    var ph = panel.offsetHeight || 720;
    var margin = 14;
    var maxLeft = Math.max(margin, innerWidth - pw - margin);
    var maxTop = Math.max(margin, innerHeight - ph - margin);
    return {
      left: Math.max(margin, Math.min(maxLeft, Number(pos.left))),
      top: Math.max(margin, Math.min(maxTop, Number(pos.top)))
    };
  }

  function applyPanelPosition(pos) {
    if (!state.panel || !pos) return;
    var clamped = clampPanelPosition(pos);
    state.panel.style.left = clamped.left + 'px';
    state.panel.style.top = clamped.top + 'px';
    state.panel.style.right = 'auto';
    state.panel.style.bottom = 'auto';
  }

  function savePanelPosition() {
    if (!state.panel) return;
    var r = state.panel.getBoundingClientRect();
    if (!r.width || !r.height) return;
    state.panelPos = clampPanelPosition({ left: r.left, top: r.top });
    try { localStorage.setItem('cekak.panelPos', JSON.stringify(state.panelPos)); } catch (e) {}
  }

  function restorePanelPosition() {
    if (!state.panel) return;
    if (state.panelPos) applyPanelPosition(state.panelPos);
  }

  function setupPanelDrag(panel) {
    var handle = panel.querySelector('#cekakDragHandle');
    if (!handle) return;
    var dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
    function isControl(target) {
      return !!(target && target.closest &&
        target.closest('#cekakHide,#cekakMin'));
    }
    function down(e) {
      if (isControl(e.target) || state.minimized || state.hidden) return;
      var t = e.touches ? e.touches[0] : e;
      dragging = true; moved = false;
      sx = t.clientX; sy = t.clientY;
      var r = panel.getBoundingClientRect();
      ox = r.left; oy = r.top;
      handle.style.cursor = 'grabbing';
      if (e.cancelable) e.preventDefault();
    }
    function move(e) {
      if (!dragging) return;
      var t = e.touches ? e.touches[0] : e;
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      applyPanelPosition({ left: ox + dx, top: oy + dy });
      if (e.cancelable) e.preventDefault();
    }
    function up() {
      if (!dragging) return;
      dragging = false;
      handle.style.cursor = 'move';
      if (moved) {
        state._suppressTopClick = true;
        savePanelPosition();
        setTimeout(function () { state._suppressTopClick = false; }, 0);
      }
    }
    function resize() { restorePanelPosition(); }
    handle.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    handle.addEventListener('touchstart', down, { passive: false });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', up);
    window.addEventListener('resize', resize);
    state.panelDragCleanup = function () {
      handle.removeEventListener('mousedown', down);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      handle.removeEventListener('touchstart', down);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up);
      window.removeEventListener('resize', resize);
    };
  }

  function setupFab() {
    if (document.getElementById('cekakPCFab')) return;
    var fab = document.createElement('div');
    fab.id = 'cekakPCFab';
    fab.textContent = '♞';
    fab.title = 'Tampilkan panel CEKAK V2 (geser untuk pindah)';
    fab.style.cssText = 'position:fixed;top:14px;right:14px;z-index:2147483647;width:48px;height:48px;border-radius:50%;background:rgba(17,17,17,0.92);color:#69f0ae;border:2px solid #69f0ae;font-size:28px;line-height:44px;text-align:center;user-select:none;touch-action:none;cursor:grab;box-shadow:0 3px 16px rgba(0,0,0,0.6);display:none;align-items:center;justify-content:center';
    state.fab = fab;
    document.body.appendChild(fab);
    var dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
    function down(e) {
      dragging = true; moved = false;
      var t = e.touches ? e.touches[0] : e; sx = t.clientX; sy = t.clientY;
      var r = fab.getBoundingClientRect(); ox = r.left; oy = r.top;
      fab.style.cursor = 'grabbing';
    }
    function move(e) {
      if (!dragging) return;
      var t = e.touches ? e.touches[0] : e;
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      state.fabMoved = moved;
      fab.style.left = Math.max(0, Math.min(innerWidth - 48, ox + dx)) + 'px';
      fab.style.top = Math.max(0, Math.min(innerHeight - 48, oy + dy)) + 'px';
      fab.style.right = 'auto';
    }
    function up() {
      if (!dragging) return;
      dragging = false; fab.style.cursor = 'grab';
      if (!moved) setMinimized(false);
    }
    fab.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    fab.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', up);
  }

  function buildPanel() {
    if (!SHOW_UI && !state.showUi) return;   // default: tidak ada panel di live play
    if (state.panel) return;
    var d = document.createElement('div');
    d.id = 'cekakPCPanel';
    d.className = 'cekak-panel';
    d.style.cssText = 'position:fixed;top:14px;right:14px;z-index:2147483647;background:linear-gradient(145deg,rgba(20,28,27,.99),rgba(7,11,11,.99));color:#69f0ae;font:bold 14px/1.45 monospace;padding:14px;width:min(430px,calc(100vw - 28px));height:min(720px,calc(100vh - 28px));max-width:calc(100vw - 28px);overflow-y:auto;overflow-x:hidden;box-sizing:border-box;border-radius:16px;border:1px solid rgba(105,240,174,.7);user-select:none;box-shadow:0 16px 42px rgba(0,0,0,.68),0 0 22px rgba(105,240,174,.13);scrollbar-gutter:stable';
    d.innerHTML =
      '<style>' +
        '@keyframes cekakSpin{to{transform:rotate(360deg)}}' +
        '@keyframes cekakBreathe{0%,100%{opacity:.55}50%{opacity:1}}' +
        '.cekak-spinner{width:12px;height:12px;border:2px solid rgba(255,213,79,.25);border-top-color:#ffd54f;border-radius:50%;animation:cekakSpin .8s linear infinite;will-change:transform}' +
        '.cekak-thinking{animation:cekakBreathe 1.2s ease-in-out infinite}' +
        '.cekak-panel{scrollbar-width:thin;scrollbar-color:rgba(105,240,174,.75) rgba(255,255,255,.04);overscroll-behavior:contain}.cekak-panel::-webkit-scrollbar{width:10px}.cekak-panel::-webkit-scrollbar-track{background:rgba(255,255,255,.04);border-radius:8px}.cekak-panel::-webkit-scrollbar-thumb{background:rgba(105,240,174,.75);border:2px solid transparent;background-clip:padding-box;border-radius:8px}' +
        '.cekak-grid{display:flex!important;flex-direction:column}.cekak-grid>*{min-width:0;width:100%;box-sizing:border-box}.cekak-advanced{display:grid;grid-template-columns:minmax(0,1fr)!important}.cekak-advanced>*{min-width:0}' +
        '.cekak-category-btn.active{background:#69f0ae!important;color:#111!important}.cekak-search{outline:none}.cekak-search:focus{border-color:#69f0ae!important;box-shadow:0 0 0 2px rgba(105,240,174,.12)}' +
      '</style>' +
      '<div id="cekakDragHandle" title="Geser panel" style="display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:move;touch-action:none">' +
        '<div id="cekakTop" style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:16px"></div>' +
        '<div style="display:flex;align-items:center;gap:2px">' +
          '<div id="cekakHide" title="Hide panel (click the top-right corner spot to show again)" style="cursor:pointer;font-size:10px;color:#69f0ae;padding:0 4px">HIDE</div>' +
          '<div id="cekakMin" title="Minimize" style="cursor:pointer;font-size:18px;color:#69f0ae;padding:0 6px">−</div>' +
        '</div>' +
      '</div>' +
      '<div style="position:sticky;top:-14px;z-index:2;margin:10px -14px 0;padding:10px 14px;background:rgba(7,11,11,.97);border-top:1px solid rgba(105,240,174,.12);border-bottom:1px solid rgba(105,240,174,.12)">' +
        '<input id="cekakSearch" class="cekak-search" type="search" placeholder="Cari fitur..." aria-label="Cari fitur" style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid rgba(105,240,174,.35);border-radius:8px;background:#111;color:#e8fff4;font:12px monospace">' +
        '<div id="cekakCategories" style="display:flex;gap:6px;margin-top:8px;overflow-x:auto;padding-bottom:2px">' +
          '<button type="button" class="cekak-category-btn active" data-category="all" style="padding:5px 9px;border:1px solid #69f0ae;border-radius:7px;background:#69f0ae;color:#111;font:bold 10px monospace;cursor:pointer;white-space:nowrap">SEMUA</button>' +
          '<button type="button" class="cekak-category-btn" data-category="core" style="padding:5px 9px;border:1px solid #69f0ae;border-radius:7px;background:transparent;color:#69f0ae;font:bold 10px monospace;cursor:pointer;white-space:nowrap">CORE</button>' +
          '<button type="button" class="cekak-category-btn" data-category="engine" style="padding:5px 9px;border:1px solid #69f0ae;border-radius:7px;background:transparent;color:#69f0ae;font:bold 10px monospace;cursor:pointer;white-space:nowrap">ENGINE</button>' +
          '<button type="button" class="cekak-category-btn" data-category="timing" style="padding:5px 9px;border:1px solid #69f0ae;border-radius:7px;background:transparent;color:#69f0ae;font:bold 10px monospace;cursor:pointer;white-space:nowrap">TIMING</button>' +
          '<button type="button" class="cekak-category-btn" data-category="advanced" style="padding:5px 9px;border:1px solid #69f0ae;border-radius:7px;background:transparent;color:#69f0ae;font:bold 10px monospace;cursor:pointer;white-space:nowrap">ADVANCED</button>' +
        '</div>' +
      '</div>' +
      '<div id="cekakBody" class="cekak-grid" style="display:flex;flex-direction:column;gap:10px;margin-top:10px">' +
        '<div id="cekakMsg" style="grid-column:1 / -1;font-size:11px;color:#ffd54f"></div>' +
        '<div id="cekakStatusSummary" style="display:none;grid-column:1 / -1;padding:6px 8px;border-radius:7px;background:rgba(105,240,174,.055);border:1px solid rgba(105,240,174,.13);font-size:10px;line-height:1.5"></div>' +
        '<div data-panel-category="core" style="display:grid;gap:4px;padding:8px;border:1px solid rgba(105,240,174,.14);border-radius:10px;background:rgba(105,240,174,.025)">' +
          '<div style="padding-bottom:5px;border-bottom:1px solid rgba(105,240,174,.18);color:#8b949e;font-size:10px;letter-spacing:1.4px">CORE</div>' +
          '<div id="cekakBullet" data-search="bullet 1+0 fast mode" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakAuto" data-search="auto play autopilot main sendiri" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakLiveStatus" data-search="live status engine clock moves" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
        '</div>' +
        '<div data-panel-category="engine" style="display:grid;gap:4px;padding:8px;border:1px solid rgba(105,240,174,.14);border-radius:10px;background:rgba(105,240,174,.025)">' +
          '<div style="padding-bottom:5px;border-bottom:1px solid rgba(105,240,174,.18);color:#8b949e;font-size:10px;letter-spacing:1.4px">ENGINE</div>' +
          '<div id="cekakIntelligence" data-search="auto intelligence normal super smart" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;padding:3px 4px;border-radius:7px"></div>' +
          '<div id="cekakSmart" data-search="smart pick pilihan aman" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakBlunderGuard" data-search="blunder guard aman risiko" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
        '</div>' +
        '<div data-panel-category="timing" style="display:grid;gap:4px;padding:8px;border:1px solid rgba(105,240,174,.14);border-radius:10px;background:rgba(105,240,174,.025)">' +
          '<div style="padding-bottom:5px;border-bottom:1px solid rgba(105,240,174,.18);color:#8b949e;font-size:10px;letter-spacing:1.4px">TIMING</div>' +
          '<div id="cekakClockGuard" data-search="clock guard waktu clock" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div data-search="speed waktu berpikir movetime" style="display:flex;align-items:center;gap:8px;padding:6px 4px">' +
            '<span style="color:#ffd54f;font-size:14px">SPEED</span>' +
            '<input id="cekakSpeed" type="range" min="' + MIN_SPEED + '" max="' + MAX_SPEED + '" step="' + SPEED_STEP + '" value="8" style="width:140px;accent-color:#69f0ae;cursor:pointer">' +
            '<span id="cekakSpeedVal" style="color:#ffd54f;font-size:14px">3s</span>' +
          '</div>' +
          '<div data-search="suggestion style overlay box dot arrow brightness" style="padding:6px 4px">' +
            '<span style="color:#ffd54f;font-size:14px">SUGGESTION STYLE</span>' +
            '<div id="cekakOverlayBtns" style="display:flex;gap:5px;margin-top:5px"></div>' +
            '<div style="display:flex;align-items:center;gap:8px;margin-top:6px">' +
              '<span style="color:#ffd54f;font-size:12px">BRIGHTNESS</span>' +
              '<input id="cekakBright" type="range" min="1" max="100" step="1" value="100" style="flex:1;min-width:60px;accent-color:#ffd54f;cursor:pointer">' +
              '<span id="cekakBrightVal" style="color:#ffd54f;font-size:14px">100%</span>' +
            '</div>' +
            '<div id="cekakSuggestList" style="margin-top:6px;font-size:12px;line-height:1.5"></div>' +
          '</div>' +
        '</div>' +
        '<div class="cekak-advanced" data-panel-category="advanced" style="grid-column:1 / -1;display:grid;gap:6px;padding:8px;border:1px solid rgba(105,240,174,.14);border-radius:10px;background:rgba(105,240,174,.025)">' +
          '<div style="grid-column:1 / -1;padding-bottom:5px;border-bottom:1px solid rgba(105,240,174,.18);color:#8b949e;font-size:10px;letter-spacing:1.4px">ADVANCED</div>' +
          '<div id="cekakEngineV2" data-search="engine v2 locked" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:default"></div>' +
          '<div id="cekakRandomSpeed" data-search="random speed variasi waktu" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakAutoRearm" data-search="auto rearm lanjut game baru" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakTop3" data-search="top 3 suggestions kandidat" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakOpeningBook" data-search="opening book pembukaan" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakEndgameBoost" data-search="endgame boost akhir permainan" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakHumanDelay" data-search="human delay jeda natural" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
          '<div id="cekakShowScore" data-search="show score skor kandidat" style="display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding:3px 4px;border-radius:7px;cursor:pointer"></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(d);
    state.panel = d;
    restorePanelPosition();
    setupPanelDrag(d);

    d.querySelector('#cekakTop').addEventListener('click', function () {
      if (state._suppressTopClick) {
        state._suppressTopClick = false;
        return;
      }
      toggleCekak();
    });
    d.querySelector('#cekakHide').addEventListener('click', function (e) { e.stopPropagation(); hidePanel(); });
    d.querySelector('#cekakMin').addEventListener('click', function (e) { e.stopPropagation(); setMinimized(true); });
    d.querySelector('#cekakBullet').addEventListener('click', function () {
      state.bullet = !state.bullet;
      // BULLET tidak lagi memaksa AUTO PLAY: user bebas memilih auto atau
      // mode saran cepat. CEKAK tetap dinyalakan agar engine berpikir.
      if (state.bullet) {
        state.on = true;
      }
      saveOverlayPrefs();
      invalidateHint();
      syncAuto();
    });
    d.querySelector('#cekakAuto').addEventListener('click', function () {
      toggleAuto();
    });
    d.querySelector('#cekakIntelligence').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-intelligence]') : null;
      if (btn) setAutoIntelligence(btn.getAttribute('data-intelligence'));
    });
    d.querySelector('#cekakLiveStatus').addEventListener('click', function () {
      toggleLiveStatus();
    });
    d.querySelector('#cekakRandomSpeed').addEventListener('click', function () {
      toggleRandomSpeed();
    });
    d.querySelector('#cekakSmart').addEventListener('click', function () {
      toggleSmart();
    });
    d.querySelector('#cekakAutoRearm').addEventListener('click', function () {
      toggleAutoRearm();
    });
    d.querySelector('#cekakTop3').addEventListener('click', function () {
      toggleTop3();
    });
    d.querySelector('#cekakClockGuard').addEventListener('click', function () {
      toggleClockGuard();
    });
    d.querySelector('#cekakHumanDelay').addEventListener('click', function () {
      toggleHumanDelay();
    });
    d.querySelector('#cekakShowScore').addEventListener('click', function () {
      toggleShowScore();
    });
    d.querySelector('#cekakBlunderGuard').addEventListener('click', function () {
      toggleBlunderGuard();
    });
    d.querySelector('#cekakOpeningBook').addEventListener('click', function () {
      toggleOpeningBook();
    });
    d.querySelector('#cekakEndgameBoost').addEventListener('click', function () {
      toggleEndgameBoost();
    });
    var search = d.querySelector('#cekakSearch');
    search.value = state.panelSearch || '';
    search.addEventListener('input', function () {
      state.panelSearch = search.value;
      filterPanel();
    });
    d.querySelector('#cekakCategories').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-category]') : null;
      if (!btn) return;
      state.panelCategory = btn.getAttribute('data-category');
      d.querySelectorAll('.cekak-category-btn').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      filterPanel();
    });
    d.querySelectorAll('.cekak-category-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-category') === state.panelCategory);
    });
    var slider = d.querySelector('#cekakSpeed');
    slider.value = String(state.movetime / 1000);
    slider.addEventListener('input', function () {
      if (state.bullet) { slider.value = String(state.movetime / 1000); return; }
      state.movetime = Math.round(parseFloat(slider.value) * 1000);
      saveOverlayPrefs();
      invalidateHint();
      syncAuto();
      render();
    });
    // ===== gaya overlay saran: ikon visual + kecerahan =====
    var overlayStyles = [
      ['box', 'Box',
        '<svg viewBox="0 0 28 20" width="26" height="18"><rect x="3" y="3" width="10" height="14" fill="none" stroke="#00ff88" stroke-width="2.5" rx="2"/><rect x="15" y="3" width="10" height="14" fill="none" stroke="#ffe660" stroke-width="2.5" rx="2"/></svg>'],
      ['dot', 'Dot',
        '<svg viewBox="0 0 28 20" width="26" height="18"><circle cx="7" cy="10" r="2.8" fill="#00ff88" stroke="#00391f" stroke-width="1.5"/><circle cx="21" cy="10" r="3.5" fill="#00ff88" stroke="#00391f" stroke-width="1.5"/></svg>'],
      ['arrow', 'Arrow',
        '<svg viewBox="0 0 28 20" width="26" height="18"><line x1="5" y1="15" x2="19" y2="6" stroke="#b6ff00" stroke-width="2.5" stroke-linecap="round"/><polygon points="24,3 16.5,4.5 22.5,10.5" fill="#b6ff00" stroke="#00391f" stroke-width="1"/></svg>'],
      ['dotarrow', 'Dot + Arrow',
        '<svg viewBox="0 0 28 20" width="26" height="18"><line x1="9" y1="12" x2="18" y2="7" stroke="#b6ff00" stroke-width="2.5" stroke-linecap="round"/><polygon points="23,4 16,5 21,10" fill="#b6ff00" stroke="#00391f" stroke-width="1"/><circle cx="6" cy="14" r="2.4" fill="#00ff88" stroke="#00391f" stroke-width="1.2"/><circle cx="22" cy="5" r="2.6" fill="#00ff88" stroke="#00391f" stroke-width="1.2"/></svg>'],
      ['boxdot', 'Box + Dot',
        '<svg viewBox="0 0 28 20" width="26" height="18"><rect x="2" y="3" width="11" height="14" fill="none" stroke="#00ff88" stroke-width="2" rx="2"/><rect x="15" y="3" width="11" height="14" fill="none" stroke="#ffe660" stroke-width="2" rx="2"/><circle cx="7.5" cy="10" r="2" fill="#00ff88"/><circle cx="20.5" cy="10" r="2" fill="#ffe660"/></svg>'],
      ['boxarrow', 'Box + Arrow',
        '<svg viewBox="0 0 28 20" width="26" height="18"><rect x="2" y="3" width="8" height="14" fill="none" stroke="#00ff88" stroke-width="2" rx="2"/><rect x="18" y="3" width="8" height="14" fill="none" stroke="#ffe660" stroke-width="2" rx="2"/><line x1="10" y1="13" x2="18" y2="7" stroke="#b6ff00" stroke-width="2"/><polygon points="22,4 17,5 20,9" fill="#b6ff00"/></svg>']
    ];
    var obox = d.querySelector('#cekakOverlayBtns');
    obox.style.cssText = 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:5px';
    overlayStyles.forEach(function (pair) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = pair[2];
      btn.title = pair[1];
      btn.setAttribute('data-overlay-style', pair[0]);
      btn.style.cssText = 'min-width:0;height:30px;display:flex;align-items:center;justify-content:center;padding:2px;border-radius:6px;cursor:pointer;border:1px solid #69f0ae;background:transparent;color:#69f0ae';
      btn.addEventListener('click', function () {
        state.overlayStyle = pair[0];
        saveOverlayPrefs();
        ensureSvg(); applyOverlayVisibility(); updateBoxes();
        render();
      });
      obox.appendChild(btn);
    });
    var bright = d.querySelector('#cekakBright');
    bright.value = String(Math.round((state.overlayOpacity || 1) * 100));
    bright.addEventListener('input', function () {
      state.overlayOpacity = Math.max(0.01, Math.min(1, parseFloat(bright.value) / 100 || 1));
      saveOverlayPrefs();
      ensureSvg(); applyOverlayVisibility(); updateBoxes();
      render();
    });
    setupFab();
    filterPanel();
    render();
  }

  function destroyPanel() {
    if (state.panelDragCleanup) {
      state.panelDragCleanup();
      state.panelDragCleanup = null;
    }
    if (state.panel) { state.panel.remove(); state.panel = null; }
    if (state.fab) { state.fab.remove(); state.fab = null; }
    if (state.svg) { state.svg.remove(); state.svg = null; }
    if (state.hideSpot) { state.hideSpot.remove(); state.hideSpot = null; }
    state.hidden = false;
    state.fromLayers = null; state.toLayers = null;
    state.dotFrom = null; state.dotTo = null; state.arrowLine = null; state.arrowHead = null;
    state.showUi = false;
  }

  // ===== command dari keyboard / popup =====
  window.addEventListener('cekak-command', function (e) {
    var d = e.detail || {};
    var c = d.cmd;
    // Arm: niat AUTO selalu diterima; gate menunda via pendingArm + feedback panel.
    if (c === 'arm') {
      state.on = true; state.auto = true; syncAuto();
    }
    else if (c === 'halt' || c === 'stop') { state.on = false; state.auto = false; syncAuto(); }
    else if (c === 'hint') {
      // Alt+H: satu-satunya jalan panel/SVG muncul, dan hanya saat diminta.
      if (state.panel) destroyPanel();
      else { state.showUi = true; buildPanel(); }
    }
    else if (c === 'start') { state.on = true; syncAuto(); }
    else if (c === 'toggle-auto') toggleAuto();
    else if (c === 'set-intelligence') setAutoIntelligence(d.value);
    else if (c === 'toggle-random-speed') toggleRandomSpeed();
    else if (c === 'toggle-smart') toggleSmart();
    else if (c === 'toggle-auto-rearm') toggleAutoRearm();
    else if (c === 'toggle-top3') toggleTop3();
    else if (c === 'toggle-clock-guard') toggleClockGuard();
    else if (c === 'toggle-human-delay') toggleHumanDelay();
    else if (c === 'toggle-show-score') toggleShowScore();
    else if (c === 'toggle-blunder-guard') toggleBlunderGuard();
    else if (c === 'toggle-opening-book') toggleOpeningBook();
    else if (c === 'toggle-endgame-boost') toggleEndgameBoost();
    else if (c === 'toggle-live-status') toggleLiveStatus();
    else if (c === 'toggle-bullet') {
      state.bullet = !state.bullet;
      if (state.bullet) { state.on = true; }
      saveOverlayPrefs();
      invalidateHint();
      syncAuto();
    }
    else if (c === 'set-movetime') {
      if (!state.bullet) {
        state.movetime = Math.round(parseFloat(d.value) * 1000) || 3000;
        saveOverlayPrefs();
        invalidateHint();
        syncAuto();
      }
    }
    else if (c === 'minimize') setMinimized(true);
  });

  // ===== loop: jam bullet + sinkron kotak dari sar ENGINE (bukan move lawan) =====
  (function scheduleTick() {
    try {
      // TIDAK ada countdown — bullet hanya berarti waktu search cepat.
      // AUTO tidak pernah mati sendiri karena "waktu habis".
      AP = CTX.AP || AP;
      var st = AP && AP.status ? AP.status() : null;

      // SATU sumber kebenaran: FEN dari DOM papan (bukan AP, bukan cache)
      var bInfo = boardInfo();
      var curFen = bInfo && bInfo.game && bInfo.game.getFEN ? fenKey(bInfo.game.getFEN()) : '';

      // Deteksi GAME BARU: history turun / board kembali ke startpos -> reset hint state.
      var histNow = (st && st.board && st.board.hist !== undefined) ? st.board.hist : -1;
      var modeNow = st && st.board ? st.board.mode : null;
      if (histNow >= 0 && histNow < lastHist) {
        hintFen = ''; hintBusy = false; hintGen++;
        state.move = null; state.suggestFen = null;
        if (CTX.AP && AP.state) AP.state.suggestion = null;
      }
      // Game selesai: JANGAN matikan niat user (dulu state.on/auto dipaksa false
      // sehingga CEKAK terlihat "mati sendiri"). Cukup hentikan engine, lalu
      // auto-arm lagi saat game baru terdeteksi.
      if (st && st.board && st.board.over && !state._counted) {
        state._counted = true;
        gamesThisSession++;
        state._needRearm = state.autoRearm;
        // Bersihkan saran lama: jangan gambar overlay di atas dialog akhir game.
        state.move = null; state.moves = []; state.moveScores = [];
        hideBoxes();
        if (CTX.AP) CTX.AP.stop();
      } else if (!st || !st.board || !st.board.over) {
        state._counted = false;
      }
      // Game baru jalan -> arm ulang otomatis kalau user masih mau AUTO.
      if (state.autoRearm && state._needRearm && st && st.board && !st.board.over && st.board.mode === 'playing') {
        state._needRearm = false;
        if (state.on && state.auto) syncAuto();
      }
      // Self-heal: AUTO menyala tapi engine berhenti (worker gagal / loop keluar)
      // -> hidupkan ulang. Ini yang bikin "AUTO ON tapi tidak jalan".
      if (state.on && state.auto && st && st.board && !st.board.over && st.board.mode === 'playing') {
        if (!CTX.AP || !AP.state || !AP.state.running) {
          if (!state._healing) {
            state._healing = true;
            try { syncAuto(); } finally { setTimeout(function () { state._healing = false; }, 1500); }
          }
        }
      }
      if (pendingArm && state.on && state.auto) syncAuto();
      lastHist = histNow;
      window.dispatchEvent(new CustomEvent('cekak-state', { detail: {
        injected: true, running: !!state.auto, movetime: state.movetime,
        games: gamesThisSession, msg: armMsg
      } }));

      // AUTO ON: saran dari AP HANYA dipakai kalau FEN-nya masih cocok dgn papan
      if (state.auto && CTX.AP && AP.state && AP.state.suggestion) {
        var sg = AP.state.suggestion;
        var sgFen = fenKey(sg.fen);
        if (sgFen && curFen && sgFen === curFen) {
          state.move = sg.move;
          state.moves = [sg.move];   // AUTO tetap 1 saran
          state.moveScores = [sg.score];
          state.suggestFen = sgFen;
        } else {
          // saran basi (engine sudah jalan / lawan sudah balas) -> JANGAN tampilkan
          state.move = null;
          state.moves = [];
          state.moveScores = [];
        }
        state.thinking = !!(st && st.thinking);
      }

      // CEKAK ON tapi AUTO OFF = mode SARAN: AP.think(), jangan main sendiri
      function normC(c) {
        if (c === 1 || c === '1' || c === 'white' || c === 'w') return 'w';
        if (c === 2 || c === '2' || c === 'black' || c === 'b') return 'b';
        return null;
      }
      // LOADING mengikuti status engine sebenarnya, termasuk saat AUTO
      // (dulu hanya di-set di cabang saran -> indikator bisa nyangkut).
      if (state.on) state.thinking = !!(st && st.thinking);
      var mineUI = normC(st && st.board && st.board.mine);
      var turnUI = normC(st && st.board && st.board.turn);
      if (state.on && !state.auto && curFen && mineUI && turnUI) {
        // Jangan issue search baru bila worker masih sibuk (antrian orphan =
        // LOADING selamanya): AP.state.thinking adalah sumber kebenaran worker.
        if (curFen !== hintFen && !hintBusy && turnUI === mineUI && !(AP && AP.state && AP.state.thinking)) {
          hintFen = curFen; hintBusy = true; state.thinking = true; render();
          var myGen = hintGen;
          (function (f) {
            // Timeout mengikuti budget search asli (+kendor), bukan angka tetap:
            // dulu 15s < search 20-40s (slider besar) -> timeout memicu search
            // baru ke worker yang sama, antrian menumpuk, hasil selalu basi.
            var budget = adaptiveTime();
            var tmo = setTimeout(function () {
              if (myGen !== hintGen) return;
              hintGen++; hintBusy = false; hintFen = ''; state.thinking = false; render();
            }, state.bullet ? 4000 : budget + 10000);
            AP.think(f, budget, 0, state.bullet, state.smart,
              state.blunderGuard, state.openingBook, state.autoIntelligence).then(function (r) {
              clearTimeout(tmo);
              // tolak hasil dari search lama (game baru / CEKAK dimatikan saat mikir)
              if (myGen !== hintGen) return;
              var nowFen = boardInfo();
              nowFen = nowFen && nowFen.game && nowFen.game.getFEN ? fenKey(nowFen.game.getFEN()) : f;
              if (r && r.move && nowFen === f) {
                // Saran-3: ambil 3 kandidat teratas (urut skor engine)
                var cands = (r.candidates || []).filter(function (c) { return c && c.move; });
                if (cands.length) {
                  var limit = state.top3 ? 3 : 1;
                  state.moves = cands.slice(0, limit).map(function (c) {
                    return c.move.from + c.move.to + (c.move.promo || '');
                  });
                  state.moveScores = cands.slice(0, limit).map(function (c) { return c.score; });
                } else {
                  state.moves = [(typeof r.move === 'string') ? r.move : (r.move.from + r.move.to + (r.move.promo || ''))];
                  state.moveScores = [r.score];
                }
                state.move = state.moves[0] || null;
                state.suggestFen = f;
              } else {
                state.move = null;
                state.moves = [];
                state.moveScores = [];
                if (nowFen === f) hintFen = '';   // hasil tak valid: izinkan retry posisi sama
              }
              hintBusy = false; state.thinking = false; render();
            }).catch(function () {
              clearTimeout(tmo);
              if (myGen !== hintGen) return;
              hintBusy = false; hintFen = ''; state.thinking = false; render();
            });
          })(curFen);
        }
      }

      // kalau engine mati ATAU FEN tidak cocok, sembunyikan kotak
      if (!state.on || (state.suggestFen && curFen && state.suggestFen !== curFen)) {
        state.move = null; hideBoxes();
      } else updateBoxes();
      render();
    } catch (e) {}
    finally { setTimeout(scheduleTick, 140 + Math.random() * 120); }
  })();

  CTX.ready = true;
  if (SHOW_UI) buildPanel();
})();
