// Inject engine ke MAIN world lewat extension API (lolos CSP chess.com).
// Panel UI disuntikkan ke MAIN world; content.js hanya menjadi bridge status.
// Satu handle random per load: window[window.__bkey] = { AP, UI, MiniEngine, wasmBytes }.

var injecting = {};
var sessionKeys = {};

function newKey() {
  var a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return 'k' + a[0].toString(36) + a[1].toString(36);
}

async function injectMain(tabId) {
  var key = sessionKeys[tabId] || (sessionKeys[tabId] = newKey());

  // Guard global: UI dari key sesi mana pun yang sudah terpasang di halaman
  // membuat inject ulang tidak perlu (cegah panel ganda setelah SW restart).
  try {
    var mounted = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      world: 'MAIN',
      func: function () { return !!window.__cekakUIMounted; }
    });
    if (mounted && mounted[0] && mounted[0].result) return true;
  } catch (e) {}

  var probe = await chrome.scripting.executeScript({
    target: { tabId: tabId },
    world: 'MAIN',
    func: function (k) { return !!(window[k] && window[k].ready); },
    args: [key]
  });
  if (probe && probe[0] && probe[0].result) return true;

  // Fetch WASM di service worker (bukan dari page world), lalu kirim sebagai
  // base64 string (arg executeScript harus JSON-serializable). Ini menutup
  // vektor fingerprint web_accessible_resources.
  var buf = await (await fetch(chrome.runtime.getURL('miniwasm.wasm'))).arrayBuffer();
  var bytes = new Uint8Array(buf);
  var bin = '';
  var CH = 0x8000;
  for (var i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  var b64 = btoa(bin);

  await chrome.scripting.executeScript({
    target: { tabId: tabId },
    world: 'MAIN',
    func: function (k, b64s) {
      var bin2 = atob(b64s);
      var u8 = new Uint8Array(bin2.length);
      for (var j = 0; j < bin2.length; j++) u8[j] = bin2.charCodeAt(j);
      window.__bkey = k;
      window[k] = { ready: false, wasmBytes: u8 };
    },
    args: [key, b64]
  });

  await chrome.scripting.executeScript({
    target: { tabId: tabId },
    world: 'MAIN',
    files: ['engine-mini.js', 'autopilot.js', 'ui.js']
  });
  return true;
}

async function ensureInjected(tabId) {
  if (injecting[tabId]) return injecting[tabId];
  injecting[tabId] = injectMain(tabId).finally(function () { delete injecting[tabId]; });
  return injecting[tabId];
}

function isChessTab(tab) {
  try {
    var u = new URL(tab.url);
    return u.hostname === 'chess.com' || u.hostname.endsWith('.chess.com');
  } catch (e) {
    return false;
  }
}

chrome.tabs.onUpdated.addListener(function (tabId, info, tab) {
  if (info.status === 'complete' && isChessTab(tab)) {
    ensureInjected(tabId).catch(function () {});
  }
});

chrome.tabs.onRemoved.addListener(function (tabId) { delete sessionKeys[tabId]; });
