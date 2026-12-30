/**
 * Tier-1 (0-Token) Mandarin Speech Synthesis (TTS) & Speech Recognition (STT)
 * Works natively on Desktop Chrome/Edge/Safari and iPhone/Android Mobile browsers.
 */

export function speakChinese(text, rate = 0.92) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.' };
  }
  const clean = String(text || '').trim();
  if (!clean) return { ok: false, error: 'Không có nội dung để đọc.' };

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = 'zh-CN';
  utter.rate = Math.max(0.6, Math.min(1.3, Number(rate) || 0.92));

  const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
  const zhVoice =
    voices.find((v) => /^zh[-_]CN/i.test(v.lang) && /Microsoft|Google|Ting|Meijia|Xiaoxiao/i.test(v.name)) ||
    voices.find((v) => /^zh/i.test(v.lang));
  if (zhVoice) utter.voice = zhVoice;

  window.speechSynthesis.speak(utter);
  return { ok: true };
}

export function isSpeechRecognitionSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startChineseListening({ onInterim, onFinal, onError, onEnd }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    onError?.('Trình duyệt hiện tại chưa hỗ trợ thu âm trực tiếp — chị có thể gõ câu trả lời tiếng Trung hoặc Pinyin bên dưới nhé.');
    return null;
  }

  const recog = new SR();
  recog.lang = 'zh-CN';
  recog.continuous = false;
  recog.interimResults = true;
  recog.maxAlternatives = 1;

  let finalText = '';

  recog.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
      const piece = ev.results[i][0]?.transcript || '';
      if (ev.results[i].isFinal) finalText += piece;
      else interim += piece;
    }
    if (interim) onInterim?.(finalText + interim);
    if (finalText) onFinal?.(finalText.trim());
  };

  recog.onerror = (ev) => {
    const code = ev?.error || 'unknown';
    const msgMap = {
      'not-allowed': 'Chưa cấp quyền micro cho trình duyệt — hãy cho phép Micro rồi thử lại.',
      'no-speech': 'Chưa nghe thấy giọng nói — chị nói rõ hơn gần micro rồi thử lại nhé.',
      network: 'Lỗi kết nối khi nhận diện giọng nói — chị có thể gõ trực tiếp bên dưới.',
    };
    onError?.(msgMap[code] || `Lỗi nhận diện giọng nói (${code}).`);
  };

  recog.onend = () => onEnd?.();

  try {
    recog.start();
  } catch (err) {
    onError?.(err?.message || String(err));
    return null;
  }
  return recog;
}
