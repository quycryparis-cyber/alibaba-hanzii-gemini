/**
 * Tier 1 (0-Token) — Vietnamese Naturalness & ISO 24495-1 Engine (< 15 KB, < 0.2 ms/para)
 * Pure ES Module · 0 external deps · Browser & Node 20+.
 */

const HANZI_DATA_RE = /https?:\/\/\S+|[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+|\d+(?:[.,:/-]\d+)*%?/g;
const DICT_META_RE = /(?<!\p{L})(?:biến thể(?:\s+cũ|\s+khác)?\s+của|chữ cũ(?:\s+của)?|cách viết(?:\s+cũ|\s+khác)?\s+của|dị thể(?:\s+của)?|viết tắt(?:\s+của)?|cũng viết là|xem thêm|tham khảo)(?!\p{L})|\[[a-züv\s]+[1-5]\]|\bCL\s*:/giu;
const PY_NUM_RE = /\[\s*[a-züvA-ZÜV']+(?:\s+[a-züvA-ZÜV']+)*\s*[1-5](?:\s*[a-züvA-ZÜV']+[1-5])*\s*\]/g;
const POS_TAG_RE = /\(\s*(?:danh từ|động từ|tính từ|phó từ|lượng từ|giới từ|liên từ|trợ từ|thán từ|đại từ|số từ|cũ|khẩu ngữ|văn viết|khẩu|từ cũ|nghĩa bóng|nghĩa đen)\s*\)/gi;
const BRACKET_META_RE = /\[\s*(?:cũ|khẩu|văn viết|từ cổ|địa phương|nghĩa cổ|cách viết cũ|biến thể)\s*\]/gi;

// Unified cliché rules: [regex, weight, issueLabel, naturalReplacement]
const RULES = [
  [/đóng vai trò (?:vô cùng |hết sức |đặc biệt |rất )?quan trọng trong việc\s*/gi, 16, 'cụm "đóng vai trò quan trọng trong việc"', 'rất quan trọng khi '],
  [/đóng vai trò then chốt trong việc\s*/gi, 15, 'cụm "đóng vai trò then chốt"', 'giữ vai trò chính khi '],
  [/một cách (?:vô cùng|hết sức|đặc biệt)\s+/gi, 12, 'cụm dài "một cách vô cùng"', 'rất '],
  [/một cách (toàn diện|sâu sắc|rõ rệt|hiệu quả|tự nhiên|nhanh chóng|dễ dàng|chính xác|linh hoạt|trôi chảy|rõ ràng)/gi, 11, 'cụm "một cách + tính từ"', '$1'],
  [/tổng kết lại,?\s*(?:ta\s+)?có thể (?:thấy|khẳng định|nhận thấy)(?: rằng)?,?\s*/gi, 15, 'câu kết sáo "tổng kết lại có thể thấy"', 'Tóm lại, '],
  [/nhìn chung,?\s*(?:ta\s+)?có thể (?:thấy|khẳng định)(?: rằng)?,?\s*/gi, 14, 'câu kết sáo "nhìn chung có thể thấy"', 'Nhìn chung, '],
  [/trong bối cảnh (?:hiện nay|ngày nay|phát triển),?\s*/gi, 12, 'mở bài máy "trong bối cảnh hiện nay"', 'Hiện nay, '],
  [/bên cạnh đó,?\s*không thể không nhắc đến\s*/gi, 15, 'chuyển ý sáo "không thể không nhắc đến"', 'Ngoài ra, còn có '],
  [/góp phần không nhỏ (?:vào|trong) việc\s*/gi, 13, 'cụm sáo "góp phần không nhỏ"', 'giúp '],
  [/mang lại những giá trị (?:to lớn|vô giá|thiết thực)/gi, 14, 'cụm sáo "mang lại những giá trị to lớn"', 'mang lại nhiều lợi ích'],
  [/mở ra (?:cánh cửa|chân trời|một kỷ nguyên) mới/gi, 14, 'ẩn dụ AI "mở ra cánh cửa mới"', 'tạo thêm nhiều cơ hội mới'],
  [/hơn thế nữa,?\s*/gi, 10, 'từ nối đệm "hơn thế nữa"', 'Thêm nữa, '],
  [/(?:thật đáng chú ý là|có thể nói rằng)\s*/gi, 10, 'từ đệm kiểu AI', ''],
  [/về cơ bản mà nói,?\s*/gi, 10, 'cụm đệm "về cơ bản mà nói"', 'Nhìn chung, '],
  [/(?<!\p{L})(?:nhằm|với) mục đích\s+/giu, 9, 'cụm rườm "nhằm mục đích"', 'để '],
  [/(?<!\p{L})được sử dụng để\s+/giu, 8, 'bị động dịch máy ("được sử dụng để")', 'dùng để '],
  [/không (?:chỉ|những)([^.!?\n]{2,55})mà còn/gi, 10, 'cấu trúc lặp "không chỉ... mà còn..."', 'vừa$1vừa'],
];

const EXTRA_REWRITES = [
  [/(?<!\p{L})tiến hành thực hiện\s+/giu, 'thực hiện '],
  [/(?<!\p{L})thực hiện việc\s+/giu, ''],
  [/(?<!\p{L})sự tồn tại của việc\s+/giu, 'việc '],
  [/(?<!\p{L})rất là\s+/giu, 'rất '],
];

const BADGES = {
  'Tự nhiên': ['Văn phong tự nhiên', 'good', '#15803d', '#dcfce7', '#86efac', '✓'],
  'Khá mượt': ['Khá mượt', 'ok', '#1d4ed8', '#dbeafe', '#93c5fd', '•'],
  'Còn hơi máy': ['Còn hơi máy', 'warn', '#b45309', '#fef3c7', '#fcd34d', '!'],
  'Mùi AI cao': ['Mùi AI cao', 'bad', '#b91c1c', '#fee2e2', '#fca5a5', '⚠'],
};

function stripUnbalancedBrackets(str) {
  let out = String(str || '').replace(/\(\s*\)|\[\s*\]|（\s*）|【\s*】/g, ' ');
  for (const [o, c] of [['(', ')'], ['[', ']'], ['（', '）']]) {
    const st = [];
    const drop = new Set();
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] === o) st.push(i);
      else if (out[i] === c) st.length ? st.pop() : drop.add(i);
    }
    for (const idx of st) drop.add(idx);
    if (drop.size) {
      let s = '';
      for (let i = 0; i < out.length; i += 1) if (!drop.has(i)) s += out[i];
      out = s;
    }
  }
  return out;
}

function normPunct(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])([^\s\d"'”’)\]])/g, '$1 $2')
    .replace(/,{2,}/g, ',')
    .replace(/;{2,}/g, ';')
    .replace(/,\s*;|;\s*,/g, ';')
    .replace(/^\s*[,;:./\-–—]+\s*|\s*[,;:/\-–—]+\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const capStarts = (s) => s.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_, p, c) => p + c.toUpperCase());
const countWords = (s) => (String(s || '').match(/[\p{L}\d]+/gu) || []).length;

export function cleanDictGlossNatural(rawVi) {
  const orig = String(rawVi ?? '').trim();
  if (!orig) return '';
  const cleaned = orig.replace(/<[^>]+>/g, ' ').replace(PY_NUM_RE, ' ').replace(BRACKET_META_RE, ' ').replace(POS_TAG_RE, ' ').replace(/\b(?:CL|lượng từ)\s*:[^;,.()]+/gi, ' ');
  const clauses = cleaned.split(/[;；]+/).map((c) => c.trim()).filter(Boolean);
  const kept = [];
  const seen = new Set();
  for (let c of clauses) {
    c = normPunct(stripUnbalancedBrackets(
      c.replace(/^(?:biến thể(?:\s+cũ|\s+khác|\s+giản thể|\s+phồn thể)?\s+của|chữ cũ(?:\s+của)?|cách viết(?:\s+cũ|\s+khác)?\s+của|dị thể(?:\s+của)?|viết tắt(?:\s+của)?|cũng viết là)\s*[^,.:;()]*[,.:]?\s*/gi, '')
        .replace(/^(?:xem thêm|xem|tham khảo)\s+[^,;]+$/gi, '')
        .replace(/\(\s*(?:biến thể|chữ cũ|cách viết|dị thể|xem\s)[^)]*\)/gi, ' ')
        .replace(/(?<!\p{L})được sử dụng để(?!\p{L})/giu, 'dùng để')
        .replace(/(?<!\p{L})một loại của(?!\p{L})/giu, 'một loại')
        .replace(/(?<!\p{L})liên quan tới việc(?!\p{L})/giu, 'liên quan đến'),
    ));
    if (!c || (/^(?:của|xem|giống)\s+[\u3400-\u9FFF\w\s]{1,12}$/i.test(c) && clauses.length > 1)) continue;
    const key = c.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(c);
    }
  }
  return kept.join('; ') || normPunct(stripUnbalancedBrackets(orig.replace(PY_NUM_RE, ' ').replace(/\bCL\s*:[^;,.()]+/gi, ' ')));
}

/** 6-dimension lightweight Vietnamese naturalness & ISO 24495-1 readability auditor. */
export function auditVietnameseNaturalness(text) {
  const raw = String(text ?? '').trim();
  const wordCount = countWords(raw);
  if (!raw || wordCount === 0) {
    return { aiRiskScore: 0, readabilityScore: 100, grade: 'Tự nhiên', wordCount: 0, dimensions: { aiCliche: 0, rhythmUniformity: 0, lexicalRepetition: 0, readabilityLength: 0, roboticPunctuation: 0, dictMetaLeak: 0 }, issues: [], suggestions: [] };
  }

  const issues = [];
  const suggestions = [];
  const sents = raw.split(/(?<=[.!?。！？])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const lens = sents.map(countWords).filter((n) => n > 0);

  // D1: AI-cliché phrases
  let aiCliche = 0;
  let hits = 0;
  for (const [re, w, label] of RULES) {
    const m = raw.match(re);
    if (m?.length) {
      hits += m.length;
      aiCliche += w * Math.min(m.length, 3);
      if (issues.length < 6) issues.push(`Có ${label} (${m.length} lần).`);
    }
  }
  aiCliche = Math.min(100, aiCliche);
  if (hits) suggestions.push('Thay các cụm mở/chuyển ý sáo rỗng bằng diễn đạt ngắn gọn.');

  // D2: Sentence rhythm uniformity
  let rhythmUniformity = 0;
  if (lens.length >= 3) {
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const cv = mean > 0 ? Math.sqrt(lens.reduce((a, n) => a + (n - mean) ** 2, 0) / lens.length) / mean : 1;
    if (cv < 0.16 && mean >= 10) {
      rhythmUniformity = Math.min(100, Math.round((0.18 - cv) * 420));
      issues.push('Độ dài các câu đều tăm tắp, nhịp đọc hơi máy.');
      suggestions.push('Xen kẽ câu ngắn (8–12 từ) với câu vừa để nhịp tự nhiên hơn.');
    }
  }

  // D3: Lexical repetition
  let lexicalRepetition = 0;
  const words = raw.toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length >= 16) {
    const bg = new Map();
    let rep = 0;
    for (let i = 0; i < words.length - 1; i += 1) {
      const k = `${words[i]} ${words[i + 1]}`;
      const c = (bg.get(k) || 0) + 1;
      bg.set(k, c);
      if (c === 3) rep += 1;
    }
    lexicalRepetition = Math.min(100, Math.round((rep / Math.max(1, words.length / 15)) * 30));
    if (lexicalRepetition >= 30) {
      issues.push('Một số cụm từ bị lặp lại nhiều lần trong đoạn.');
      suggestions.push('Đổi cách diễn đạt ở các cụm từ lặp.');
    }
  }

  // D4: Sentence length & readability (ISO 24495-1)
  const avgLen = lens.length ? wordCount / lens.length : wordCount;
  const maxLen = lens.length ? Math.max(...lens) : wordCount;
  const lenPen = (avgLen > 24 ? Math.min(45, (avgLen - 24) * 2.8) : 0) + (maxLen > 38 ? Math.min(30, (maxLen - 38) * 1.6) : 0);
  const readabilityLength = Math.min(100, Math.round(lenPen));
  if (avgLen > 26 || maxLen > 40) {
    issues.push(`Câu khá dài (TB ${Math.round(avgLen)} từ/câu, dài nhất ${maxLen} từ).`);
    suggestions.push('Tách câu dài trên 30 từ thành 2 câu ngắn gọn.');
  }

  // D5: Robotic punctuation
  const em = (raw.match(/—|--/g) || []).length;
  const col = (raw.match(/:/g) || []).length;
  const exc = (raw.match(/!/g) || []).length;
  const par = (raw.match(/\(/g) || []).length;
  const nS = Math.max(1, lens.length);
  const roboticPunctuation = Math.min(
    100,
    (em >= 2 ? Math.min(45, em * 16) : 0) + (col >= 3 && col / nS > 0.7 ? 22 : 0) + (exc >= 3 ? 18 : 0) + (par >= 4 && par / nS > 0.8 ? 20 : 0),
  );
  if (roboticPunctuation >= 25) {
    issues.push('Lạm dụng dấu gạch ngang dài (—), dấu hai chấm hoặc ngoặc đơn.');
    suggestions.push('Thay bớt gạch ngang dài và ngoặc đơn bằng dấu phẩy hoặc tách câu.');
  }

  // D6: Dictionary-meta / jargon leaks
  const dictMetaLeak = Math.min(100, (raw.match(DICT_META_RE) || []).length * 32 + (stripUnbalancedBrackets(raw) !== raw ? 24 : 0));
  if (dictMetaLeak > 0) {
    issues.push('Còn sót metadata từ điển hoặc dấu ngoặc không cân.');
    suggestions.push('Dọn sạch ghi chú từ điển trước khi hiển thị.');
  }

  const aiRiskScore = Math.max(0, Math.min(100, Math.round(aiCliche * 0.42 + dictMetaLeak * 0.2 + roboticPunctuation * 0.14 + rhythmUniformity * 0.1 + lexicalRepetition * 0.08 + readabilityLength * 0.06 + (hits >= 2 ? Math.min(24, hits * 7) : 0))));
  const readabilityScore = Math.max(0, Math.min(100, Math.round(100 - lenPen * 0.65 - dictMetaLeak * 0.22 - roboticPunctuation * 0.18 - aiCliche * 0.15)));
  const grade = aiRiskScore <= 20 && readabilityScore >= 70 ? 'Tự nhiên' : aiRiskScore <= 38 ? 'Khá mượt' : aiRiskScore <= 60 ? 'Còn hơi máy' : 'Mùi AI cao';
  return { aiRiskScore, readabilityScore, grade, wordCount, dimensions: { aiCliche, rhythmUniformity, lexicalRepetition, readabilityLength, roboticPunctuation, dictMetaLeak }, issues, suggestions };
}

/** Naturalizes Vietnamese prose while preserving 100% of Hanzi, numbers, and URLs. */
export function naturalizeVietnameseText(text) {
  const input = String(text ?? '');
  if (!input.trim()) return '';

  const saved = [];
  let w = input.replace(HANZI_DATA_RE, (m) => `\uE000${saved.push(m) - 1}\uE001`);
  w = w.replace(PY_NUM_RE, ' ').replace(BRACKET_META_RE, ' ');
  for (const [re, , , rep] of RULES) w = w.replace(re, rep);
  for (const [re, rep] of EXTRA_REWRITES) w = w.replace(re, rep);
  if ((w.match(/—|--/g) || []).length >= 2) w = w.replace(/\s*(?:—|--)\s*/g, ', ');

  const out = w
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return '';
      return capStarts(
        stripUnbalancedBrackets(t)
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\s+([,.;:!?])/g, '$1')
          .replace(/,{2,}/g, ',')
          .replace(/,\s*\./g, '.')
          .replace(/^\s*[,;]+\s*/, '')
          .trim(),
      );
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return out.replace(/\uE000(\d+)\uE001/g, (_, i) => saved[Number(i)] ?? '');
}

/** Ultra-fast (< 0.1 ms) polisher for 720,000+ exercise examples & explanations. */
export function polishExerciseSentenceVi(text, wordHint = '') {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  let s = normPunct(
    stripUnbalancedBrackets(
      raw
        .replace(PY_NUM_RE, ' ')
        .replace(BRACKET_META_RE, ' ')
        .replace(/\bCL\s*:[^;,.()]+/gi, ' ')
        .replace(/(?<!\p{L})được sử dụng để(?!\p{L})/giu, 'dùng để')
        .replace(/(?<!\p{L})nhằm mục đích(?!\p{L})/giu, 'để')
        .replace(/(?<!\p{L})rất là(?!\p{L})/giu, 'rất')
        .replace(/(?<!\p{L})của cái(?!\p{L})/giu, 'của'),
    ),
  );
  if (!s) return raw;
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (countWords(s) >= 4 && !/[.!?。！？:)"”»]$/.test(s)) s += '.';
  return wordHint && s.length < 2 ? `${s} (${String(wordHint).trim()})` : s;
}

/** Returns compact badge display metadata for UI components. */
export function getNaturalnessBadgeInfo(scoreObj) {
  const isObj = scoreObj && typeof scoreObj === 'object';
  const aiRiskScore = isObj ? Number(scoreObj.aiRiskScore ?? 0) : Number(scoreObj ?? 0);
  const readabilityScore = isObj ? Number(scoreObj.readabilityScore ?? 85) : 85;
  const grade =
    isObj && scoreObj.grade
      ? scoreObj.grade
      : aiRiskScore <= 20 ? 'Tự nhiên' : aiRiskScore <= 38 ? 'Khá mượt' : aiRiskScore <= 60 ? 'Còn hơi máy' : 'Mùi AI cao';
  const [label, tone, color, bgColor, borderColor, icon] = BADGES[grade] || BADGES['Mùi AI cao'];
  return { label, grade, tone, color, bgColor, borderColor, icon, aiRiskScore, readabilityScore, tooltip: `Mùi AI ${aiRiskScore}/100 · Dễ hiểu ${readabilityScore}/100 (${grade})` };
}

// Compatibility aliases
export const cleanDictionaryGloss = cleanDictGlossNatural;
export const auditVietnameseStyle = auditVietnameseNaturalness;
export const humanizeVietnameseText = naturalizeVietnameseText;
export const naturalizeVietnameseSentence = naturalizeVietnameseText;
