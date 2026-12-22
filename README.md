# Cekak Engine — Browser Extension (PC)

AUTO PLAY untuk bot chess.com. Panel ♞ muncul **default** di halaman game —
panel disusun vertikal dengan scroll manual di sisi kanan, pencarian fitur,
dan kategori CORE/ENGINE/TIMING/ADVANCED. Panel bisa digeser dari header
dan posisi terakhir disimpan. Kontrol langsung klik panelnya (toggle CEKAK,
BULLET 1+0, AUTO PLAY, RANDOM SPEED,
SMART PICK, AUTO INTELLIGENCE (NORMAL/SUPER SMART), BLUNDER GUARD,
OPENING BOOK, ENDGAME BOOST, LIVE STATUS, AUTO REARM, TOP 3 SUGGESTIONS,
CLOCK GUARD, HUMAN DELAY, SHOW SCORE, SPEED 1–30 detik, serta gaya suggestion).
Tombol − untuk
minimize jadi ♞ yang bisa digeser. Tidak ada shortcut keyboard.

Pengaturan toggle, BULLET, dan SPEED disimpan realtime di browser dan tetap
dipakai setelah halaman di-refresh. AUTO REARM hanya melanjutkan saat game
berikutnya sudah terbuka/aktif di halaman; tidak mencari atau mengklik lawan
manusia baru secara otomatis.

AUTO PLAY tidak dibatasi jumlah game atau cooldown. Semua global halaman memakai satu handle acak per load
(`window[window.__bkey]`), tidak ada `window.AP` / `window.CEKAK_UI` lagi.

## Pasang (Chrome / Edge / Brave)
1. Buka `chrome://extensions` (atau `edge://extensions`)
2. Aktifkan **Developer mode** (pojok kanan atas)
3. Klik **Load unpacked**
4. Pilih folder **root repo** `TOOLS-CATUR-main` — folder yang langsung
   berisi `manifest.json`, `background.js`, dan `miniwasm.wasm`
5. Jangan pilih file ZIP atau folder induk yang berisi `TOOLS-CATUR-main`
6. Ikon ♞ muncul di toolbar

Jika Chrome menampilkan **Manifest file is missing or unreadable**, pastikan
`manifest.json` ada langsung di dalam folder yang dipilih. Kalau Anda
mengunduh ZIP dari GitHub, ekstrak dulu ZIP-nya lalu pilih folder hasil ekstrak
yang berisi `manifest.json`.

## Pakai
1. Buka game **bot** chess.com (contoh: Play vs Bot)
2. Extension otomatis inject engine + autopilot + panel ♞ di pojok kanan atas
3. Klik baris ♞ CEKAK / AUTO PLAY untuk START-STOP, BULLET untuk mode 1+0,
   RANDOM SPEED untuk variasi waktu per langkah, SPEED untuk movetime 1–30 detik,
   SMART PICK untuk pilihan kandidat yang lebih aman, AUTO INTELLIGENCE untuk
   memilih NORMAL atau SUPER SMART, BLUNDER GUARD untuk
   memperketat kandidat berisiko, OPENING BOOK untuk membuka book engine,
   ENDGAME BOOST untuk menambah waktu berpikir saat buah tersisa sedikit,
   LIVE STATUS untuk menampilkan engine, clock, moves, dan status thinking,
   AUTO REARM untuk lanjut otomatis setelah game selesai, TOP 3 untuk
   menampilkan tiga kandidat, CLOCK GUARD untuk membatasi search berdasarkan
   sisa waktu, HUMAN DELAY untuk jeda langkah lebih natural, SHOW SCORE untuk
   menampilkan skor kandidat, dan pilihan style untuk mengubah visual saran.
   Tombol − untuk minimize.

## Catatan penting
- Tidak ada `web_accessible_resources`: WASM diambil service worker lalu
  dikirim sebagai base64 ke MAIN world, jadi halaman tidak bisa mem-probe
  keberadaan extension lewat resource URL.
- **Bot only** — jangan dipakai lawan manusia (melanggar aturan chess.com).
- AUTO PLAY di Juan berjalan tanpa cek halaman (perlu gameplay bot).
- Engine di-inject lewat `chrome.scripting.executeScript` di MAIN world
  (inline `<script>` diblokir CSP chess.com — itu sebabnya versi pertama tidak jalan).
- WASM (`miniwasm.wasm`) di-copy dari `rust/target/.../release/` — **kalau Rust
  diubah, copy ulang file ini** ke folder extension.
- Kalau engine tidak jalan, refresh halaman game (F5).

## Struktur
- `manifest.json` — MV3, host permission chess.com
- `content.js` — inject WASM + engine + autopilot + ui.js ke halaman
- `ui.js` — panel UI (tiru HP) + backend AP
- `background.js` — inject engine via chrome.scripting (auto saat halaman load)
- `content.js` — jembatan pesan (tidak dipakai UI)
- `engine-mini.js`, `autopilot.js`, `miniwasm.wasm` — engine PC
