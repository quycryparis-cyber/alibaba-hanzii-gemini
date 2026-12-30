/**
 * Runs in MAIN world on https://hanzii.net/*
 * Passively mirrors authenticated notebook JSON responses into a local window buffer
 * so the user can export/sync their own "alibaba" notebook with 1 click (0 credential access).
 */
(function () {
  if (window.__ALIBABA_HANZII_HOOKED__) return;
  window.__ALIBABA_HANZII_HOOKED__ = true;
  window.__ALIBABA_HANZII_CAPTURED__ = [];

  function looksLikeVocabList(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const arr = Array.isArray(payload)
      ? payload
      : (payload.data || payload.result || payload.words || payload.items || payload.list || payload.notebooks);
    if (!Array.isArray(arr) || arr.length === 0) return false;
    const sample = arr[0];
    if (!sample || typeof sample !== 'object') return false;
    return Boolean(
      sample.word || sample.hanzi || sample.simplified || sample.pinyin ||
      sample.mean || sample.meaning || sample.name || sample.items
    );
  }

  function recordCapture(url, payload) {
    try {
      if (!looksLikeVocabList(payload)) return;
      window.__ALIBABA_HANZII_CAPTURED__.push({
        url: String(url || ''),
        capturedAt: Date.now(),
        payload: payload,
      });
      if (window.__ALIBABA_HANZII_CAPTURED__.length > 25) {
        window.__ALIBABA_HANZII_CAPTURED__.shift();
      }
      window.postMessage({ type: 'ALIBABA_HANZII_CAPTURE', url: String(url || ''), payload: payload }, '*');
    } catch (_err) {
      // silent fail-safe
    }
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function () {
      const url = typeof arguments[0] === 'string' ? arguments[0] : (arguments[0] && arguments[0].url) || '';
      return origFetch.apply(this, arguments).then(function (resp) {
        try {
          if (resp && resp.ok && /notebook|note|vocab|word|study|personal|folder|book/i.test(url)) {
            resp.clone().json().then(function (json) { recordCapture(url, json); }).catch(function () {});
          }
        } catch (_e) {}
        return resp;
      });
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__alibabaUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', function () {
      try {
        const u = this.__alibabaUrl || '';
        if (this.status >= 200 && this.status < 300 && /notebook|note|vocab|word|study|personal|folder|book/i.test(u)) {
          const json = JSON.parse(this.responseText);
          recordCapture(u, json);
        }
      } catch (_e) {}
    });
    return origSend.apply(this, arguments);
  };
})();
