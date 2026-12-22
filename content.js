(function () {
  // Isolated world: tidak menyimpan flag di window. Bridge dua arah lewat DOM event.
  var lastState = null;

  window.addEventListener('cekak-state', function (e) {
    lastState = e.detail || null;
  });

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.type === 'cekak-cmd') {
      window.dispatchEvent(new CustomEvent('cekak-command', { detail: msg }));
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'cekak-status') {
      sendResponse(Object.assign({ ok: true, injected: !!lastState }, lastState || {}));
      return true;
    }
  });
})();
