(function () {
  const DEFAULT_BRIDGE_URL =
    'https://script.google.com/macros/s/AKfycby8-lUc3ACveAuTkNnhv1ONQob58cN-wDY9bv067m-Ud7Y-LqhFKGRcdOjsq1nfM1W0PA/exec';
  const $ = (id) => document.getElementById(id);
  let lastExtracted = [];

  function setStatus(msg, cls = '') {
    const el = $('scanStatus');
    el.textContent = msg;
    el.className = 'status' + (cls ? ' ' + cls : '');
  }

  function renderPreview(words) {
    lastExtracted = words;
    $('wordCount').textContent = String(words.length);
    const ul = $('wordPreview');
    ul.innerHTML = '';
    words.slice(0, 40).forEach((w) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.className = 'w-hanzi';
      left.textContent = w.hanzi;
      const right = document.createElement('span');
      right.className = 'w-meta';
      right.textContent = [w.pinyin, w.meaning_vi].filter(Boolean).join(' — ') || '(chưa có nghĩa)';
      li.appendChild(left);
      li.appendChild(right);
      ul.appendChild(li);
    });
    if (words.length > 40) {
      const li = document.createElement('li');
      li.textContent = `... và ${words.length - 40} từ khác`;
      ul.appendChild(li);
    }
    $('previewCard').classList.toggle('hidden', words.length === 0);
  }

  chrome.storage.local.get(['bridgeUrl', 'bridgePin', 'notebook'], (res) => {
    $('bridgeUrl').value = res.bridgeUrl || DEFAULT_BRIDGE_URL;
    if (res.bridgePin) $('bridgePin').value = res.bridgePin;
    if (res.notebook) $('notebookInput').value = res.notebook;
  });

  $('btnSaveCfg').addEventListener('click', () => {
    const bridgeUrl = $('bridgeUrl').value.trim();
    const bridgePin = $('bridgePin').value.trim();
    const notebook = $('notebookInput').value.trim() || 'alibaba';
    chrome.storage.local.set({ bridgeUrl, bridgePin, notebook }, () => {
      setStatus('Đã lưu cấu hình cầu nối dữ liệu.', 'ok');
    });
  });

  $('btnScan').addEventListener('click', async () => {
    const notebook = $('notebookInput').value.trim() || 'alibaba';
    setStatus('Đang quét từ vựng trên trang Hanzii...');
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id || !String(tab.url || '').includes('hanzii.net')) {
        setStatus('Hãy mở trang https://hanzii.net mục Sổ tay "alibaba" trước khi bấm Quét.', 'err');
        return;
      }
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_HANZII_VOCAB', notebook });
      if (!resp || !resp.ok) {
        setStatus('Chưa đọc được trang Hanzii. Hãy tải lại trang (F5) rồi thử lại.', 'err');
        return;
      }
      renderPreview(resp.words || []);
      if (resp.words.length === 0) {
        setStatus('Chưa thấy từ vựng nào trên màn hình hiện tại. Hãy bấm vào đúng mục "alibaba" và cuộn qua danh sách rồi Quét lại.', 'err');
      } else {
        setStatus(`Quét thành công ${resp.words.length} từ trong mục "${notebook}"!`, 'ok');
      }
    } catch (err) {
      setStatus('Lỗi kết nối trang Hanzii: ' + (err && err.message ? err.message : String(err)), 'err');
    }
  });

  $('btnDownloadJson').addEventListener('click', () => {
    if (!lastExtracted.length) return;
    const blob = new Blob(
      [JSON.stringify({ notebook: $('notebookInput').value.trim() || 'alibaba', exported_at: new Date().toISOString(), words: lastExtracted }, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hanzii_alibaba_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $('btnSync').addEventListener('click', async () => {
    if (!lastExtracted.length) return;
    const bridgeUrl = $('bridgeUrl').value.trim();
    const bridgePin = $('bridgePin').value.trim();
    const notebook = $('notebookInput').value.trim() || 'alibaba';
    if (!bridgeUrl) {
      setStatus('Chưa nhập đường dẫn Web App Apps Script trong mục Cài đặt bên dưới.', 'err');
      return;
    }
    setStatus(`Đang đồng bộ ${lastExtracted.length} từ lên kho Alibaba...`);
    try {
      const resp = await fetch(bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'sync_upsert',
          pin: bridgePin,
          notebook,
          source: 'hanzii_chrome_extension',
          words: lastExtracted,
        }),
      });
      const data = await resp.json();
      if (!data.ok) {
        setStatus('Đồng bộ chưa thành công: ' + (data.error || 'Lỗi không xác định'), 'err');
        return;
      }
      setStatus(
        `Đã đồng bộ xong! Thêm mới: ${data.added}, cập nhật: ${data.updated}, tổng kho: ${data.total_active} từ (Gemini Doc: ${data.drive_doc_synced ? 'đã cập nhật' : 'chờ đồng bộ'}).`,
        'ok'
      );
    } catch (err) {
      setStatus('Lỗi mạng khi đồng bộ: ' + (err && err.message ? err.message : String(err)), 'err');
    }
  });
})();
