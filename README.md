# Cekak Engine — Browser Extension (PC)

AUTO PLAY untuk bot chess.com. Panel ♞ muncul **default** di halaman game —
kontrol langsung klik panelnya (toggle CEKAK, BULLET 1+0, AUTO PLAY, SPEED,
tombol − untuk minimize jadi ♞ yang bisa digeser). Tidak ada shortcut keyboard.

Ada gate: tidak start sebelum move ke-6, cooldown 20–90 detik setelah game selesai,
maksimal 6 game per sesi. Semua global halaman memakai satu handle acak per load
(`window[window.__bkey]`), tidak ada `window.AP` / `window.CEKAK_UI` lagi.

## Pasang (Chrome / Edge / Brave)
1. Buka `chrome://extensions` (atau `edge://extensions`)
2. Aktifkan **Developer mode** (pojok kanan atas)
3. Klik **Load unpacked** → pilih folder `windows\extension` ini
4. Ikon ♞ muncul di toolbar

## Pakai
1. Buka game **bot** chess.com (contoh: Play vs Bot)
2. Extension otomatis inject engine + autopilot + panel ♞ di pojok kanan atas
3. Klik baris ♞ CEKAK / AUTO PLAY untuk START-STOP, BULLET untuk mode 1+0,
   SPEED untuk movetime, tombol − untuk minimize. Kotak hijau = asal, kuning = tujuan.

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
