/**
 * Content Script on https://hanzii.net/*
 * Combines passive JSON captures + intelligent DOM extraction for notebook "alibaba".
 */
(function () {
  const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
  const PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/;
  const capturedPayloads = [];

  window.addEventListener('message', function (ev) {
    if (ev.source !== window || !ev.data || ev.data.type !== 'ALIBABA_HANZII_CAPTURE') return;
    capturedPayloads.push({ url: ev.data.url, payload: ev.data.payload, at: Date.now() });
    if (capturedPayloads.length > 25) capturedPayloads.shift();
  });

  function normHanzi(raw) {
    return String(raw || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, '').trim();
  }

  function extractFromObjectArray(arr, notebookName) {
    const out = [];
    if (!Array.isArray(arr)) return out;
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const hanzi = normHanzi(item.word || item.hanzi || item.simplified || item.term || item.cn || '');
      if (!hanzi || !HANZI_RE.test(hanzi) || hanzi.length > 24) continue;
      const pinyin = String(item.pinyin || item.phonetic || item.py || '').trim();
      let meaning = '';
      if (typeof item.mean === 'string') meaning = item.mean;
      else if (typeof item.meaning === 'string') meaning = item.meaning;
      else if (typeof item.meaning_vi === 'string') meaning = item.meaning_vi;
      else if (Array.isArray(item.content) && item.content[0]?.means) {
        meaning = item.content[0].means.map((m) => m.mean || '').filter(Boolean).slice(0, 3).join('; ');
      }
      out.push({
        hanzi_key: hanzi,
        hanzi: hanzi,
        pinyin: pinyin,
        meaning_vi: String(meaning || '').trim(),
        notebook: notebookName,
        source: 'hanzii_web_api',
      });
    }
    return out;
  }

  function scanCapturedPayloads(notebookName) {
    const found = [];
    const targetLower = String(notebookName || 'alibaba').toLowerCase();
    for (let i = capturedPayloads.length - 1; i >= 0; i--) {
      const p = capturedPayloads[i].payload;
      const candidates = [];
      if (Array.isArray(p)) candidates.push(p);
      else if (p && typeof p === 'object') {
        ['data', 'result', 'words', 'items', 'list', 'notebooks'].forEach((k) => {
          if (Array.isArray(p[k])) candidates.push(p[k]);
          else if (p[k] && typeof p[k] === 'object') {
            ['words', 'items', 'list', 'data'].forEach((k2) => {
              if (Array.isArray(p[k][k2])) candidates.push(p[k][k2]);
            });
          }
        });
      }

      for (const arr of candidates) {
        // Check if this is a list of notebooks containing a matching notebook name
        const matchingNotebook = arr.find(
          (nb) => nb && typeof nb === 'object' && String(nb.name || nb.title || '').toLowerCase().includes(targetLower) && Array.isArray(nb.items || nb.words)
        );
        if (matchingNotebook) {
          found.push(...extractFromObjectArray(matchingNotebook.items || matchingNotebook.words, notebookName));
        } else {
          found.push(...extractFromObjectArray(arr, notebookName));
        }
      }
    }
    return found;
  }

  function scanDomFallback(notebookName) {
    const results = [];
    const selectors = [
      '[class*="word-item"]',
      '[class*="vocab-item"]',
      '[class*="notebook"] li',
      '[class*="note-item"]',
      'table tbody tr',
      '[class*="card-word"]',
      '[class*="list-item"]',
    ];
    const nodes = new Set();
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => nodes.add(el));
    });

    nodes.forEach((el) => {
      const text = (el.innerText || '').trim();
      if (!text || !HANZI_RE.test(text) || text.length > 500) return;
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return;

      const hanziLine = lines.find((l) => HANZI_RE.test(l) && l.replace(/\s+/g, '').length <= 18);
      if (!hanziLine) return;
      const hanzi = normHanzi(hanziLine.replace(/[A-Za-z0-9\[\]\(\)\/\|:：\-–—]/g, ''));
      if (!hanzi || !HANZI_RE.test(hanzi)) return;

      const pinyinLine = lines.find((l) => l !== hanziLine && (PINYIN_TONE_RE.test(l) || /^\[?[a-zA-Z\s'’1-5]+\]?$/.test(l))) || '';
      const meaningLines = lines.filter((l) => l !== hanziLine && l !== pinyinLine && !/^(xóa|sửa|lưu|nghe|edit|delete)$/i.test(l));

      results.push({
        hanzi_key: hanzi,
        hanzi: hanzi,
        pinyin: pinyinLine.replace(/^\[|\]$/g, '').trim(),
        meaning_vi: meaningLines.slice(0, 2).join('; ').trim(),
        notebook: notebookName,
        source: 'hanzii_web_dom',
      });
    });

    return results;
  }

  function dedupWords(list) {
    const map = new Map();
    for (const w of list) {
      if (!w || !w.hanzi_key) continue;
      const prev = map.get(w.hanzi_key);
      if (!prev) map.set(w.hanzi_key, w);
      else {
        map.set(w.hanzi_key, {
          ...prev,
          pinyin: prev.pinyin || w.pinyin,
          meaning_vi: prev.meaning_vi || w.meaning_vi,
        });
      }
    }
    return Array.from(map.values());
  }

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg || msg.type !== 'EXTRACT_HANZII_VOCAB') return;
    const notebook = String(msg.notebook || 'alibaba').trim() || 'alibaba';
    const apiWords = scanCapturedPayloads(notebook);
    const domWords = scanDomFallback(notebook);
    const merged = dedupWords([...apiWords, ...domWords]);
    sendResponse({
      ok: true,
      url: location.href,
      notebook: notebook,
      counts: { api: apiWords.length, dom: domWords.length, total: merged.length },
      words: merged,
    });
  });
})();
