/**
 * Tier 1 (0-Token) — Bidirectional Vietnamese & Chinese Naturalness Engine (ZH<->VI)
 * ISO 24495-1 Readability + Machine-Translation Calque Smoothing · Pure ES Module · 0 external deps
 * Browser & Node 20+ compatible.
 */

const HANZI_DATA_RE = /https?:\/\/\S+|[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+|\d+(?:[.,:/-]\d+)*%?/g;
const DICT_META_RE = /(?<!\p{L})(?:biến thể(?:\s+cũ|\s+khác)?\s+của|chữ cũ(?:\s+của)?|cách viết(?:\s+cũ|\s+khác)?\s+của|dị thể(?:\s+của)?|viết tắt(?:\s+của)?|cũng viết là|xem thêm|tham khảo)(?!\p{L})|\[[a-züv\s]+[1-5]\]|\bCL\s*:/giu;
const PY_NUM_RE = /\[\s*[a-züvA-ZÜV']+(?:\s+[a-züvA-ZÜV']+)*\s*[1-5](?:\s*[a-züvA-ZÜV']+[1-5])*\s*\]/g;
const POS_TAG_RE = /\(\s*(?:danh từ|động từ|tính từ|phó từ|lượng từ|giới từ|liên từ|trợ từ|thán từ|đại từ|số từ|cũ|khẩu ngữ|văn viết|khẩu|từ cũ|nghĩa bóng|nghĩa đen)\s*\)/gi;
const BRACKET_META_RE = /\[\s*(?:cũ|khẩu|văn viết|từ cổ|địa phương|nghĩa cổ|cách viết cũ|biến thể)\s*\]/gi;

// Unified Vietnamese AI-cliché & ZH->VI MT rules: [regex, weight, issueLabel, naturalReplacement]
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
  // ZH -> VI Google Translate calque rules
  [/(?<!\p{L})tiến hành\s+(kiểm tra|thảo luận|phân tích|nghiên cứu|đàm phán|giao dịch|sản xuất|thanh toán|sửa chữa|điều chỉnh|hợp tác|cải thiện|tổng kết|đánh giá|trao đổi|xử lý|chuẩn bị|báo cáo|học tập|luyện tập|thực hiện|mua sắm|vận chuyển|giao lưu|so sánh)(?!\p{L})/giu, 11, 'cấu trúc dịch máy "tiến hành + động từ"', '$1'],
  [/(?<!\p{L})bị\s+(khen ngợi|khen thưởng|khen|biểu dương|tuyên dương|yêu thích|yêu mến|quý mến|tôn trọng|tin tưởng|công nhận|chấp thuận|phê duyệt|đánh giá cao|tặng thưởng|thăng chức|hoan nghênh|chào đón|ủng hộ)(?!\p{L})/giu, 14, 'ngược sắc thái bị động ("bị" đi với nghĩa tích cực)', 'được $1'],
  [/(?<!\p{L})được\s+(phê bình|chỉ trích|trách mắng|phạt|xử phạt|kỷ luật|sa thải|đuổi việc|khiển trách|cảnh cáo|hiểu lầm|từ chối)(?!\p{L})/giu, 14, 'ngược sắc thái bị động ("được" đi với nghĩa tiêu cực)', 'bị $1'],
  [/(?<!\p{L})của tôi bạn bè(?!\p{L})/giu, 15, 'đảo ngữ dịch từng chữ ("của tôi bạn bè")', 'bạn của tôi'],
  [/(?<!\p{L})của\s+(tôi|bạn|anh ấy|cô ấy|chúng tôi|họ)\s+(bạn bè|gia đình|công ty|bố mẹ|mẹ|bố|thầy giáo|cô giáo|đồng nghiệp|khách hàng|điện thoại|máy tính|ý kiến|kế hoạch|nhà)(?!\p{L})/giu, 14, 'đảo ngữ sở hữu kiểu tiếng Trung ("của + đại từ + danh từ")', '$2 của $1'],
  [/(?<!\p{L})ở trong nhà ăn cơm(?!\p{L})/giu, 13, 'trật tự trạng ngữ nơi chốn dịch máy ("ở trong nhà ăn cơm")', 'ăn cơm ở nhà'],
  [/(?<!\p{L})ở (?:trong )?nhà (ăn cơm|nghỉ ngơi|làm việc|học bài|xem phim|nấu ăn|đọc sách)(?!\p{L})/giu, 11, 'trật tự nơi chốn kiểu Trung ("ở nhà + động từ")', '$1 ở nhà'],
  [/(?<!\p{L})ở (công ty|trường|siêu thị|nhà hàng|thư viện) (làm việc|học tập|học bài|mua đồ|mua sắm|ăn cơm|ăn tối|ăn trưa|đọc sách|ôn bài)(?!\p{L})/giu, 10, 'trật tự nơi chốn kiểu Trung ("ở [nơi] + động từ")', '$2 ở $1'],
  [/(?<!\p{L})có một (?:chút|ít) không thoải mái(?!\p{L})/giu, 12, 'cụm dịch từng chữ ("có một chút không thoải mái")', 'hơi khó chịu'],
  [/(?<!\p{L})làm một cái (kế hoạch|quyết định|ví dụ|bảng|báo cáo|tổng kết|thử nghiệm|chuyến đi)(?!\p{L})/giu, 11, 'cụm dịch máy ("làm một cái...")', 'lập một $1'],
  [/(?<!\p{L})làm một cái\s+/giu, 10, 'cụm dịch máy "làm một cái..."', 'làm một '],
];

const EXTRA_REWRITES = [
  [/(?<!\p{L})tiến hành thực hiện\s+/giu, 'thực hiện '],
  [/(?<!\p{L})thực hiện việc\s+/giu, ''],
  [/(?<!\p{L})sự tồn tại của việc\s+/giu, 'việc '],
  [/(?<!\p{L})rất là\s+/giu, 'rất '],
  [/(?<!\p{L})có một (?:chút|ít) (mệt|bận|lo lắng|căng thẳng|buồn|ngại|khó|đắt|lạnh|nóng|chậm|xa|gần|lạ|khó chịu|khó hiểu|phức tạp|thất vọng|ngạc nhiên|do dự)(?!\p{L})/giu, 'hơi $1'],
  [/(?<!\p{L})lập một quyết định(?!\p{L})/giu, 'đưa ra quyết định'],
  [/(?<!\p{L})lập một ví dụ(?!\p{L})/giu, 'lấy một ví dụ'],
  [/(?<!\p{L})lập một chuyến đi(?!\p{L})/giu, 'lên một chuyến đi'],
  [/(?<!\p{L})không có cách nào để\s+/giu, 'không thể '],
  [/(?<!\p{L})không có biện pháp nào để\s+/giu, 'không thể '],
  [/(?<!\p{L})đợi một chút(?!\p{L})/giu, 'đợi một lát'],
  [/(?<!\p{L})tôi cảm thấy rất vui vẻ(?!\p{L})/giu, 'tôi thấy rất vui'],
  [/(?<!\p{L})cảm ơn sự giúp đỡ của bạn(?!\p{L})/giu, 'cảm ơn bạn đã giúp đỡ'],
  [/(?<!\p{L})vô cùng rất\s+/giu, 'rất '],
  [/(?<!\p{L})rất vô cùng\s+/giu, 'rất '],
  [/(?<!\p{L})một cái bạn bè(?!\p{L})/giu, 'một người bạn'],
  [/(?<!\p{L})một cái người(?!\p{L})/giu, 'một người'],
  [/(?<!\p{L})một cái vấn đề(?!\p{L})/giu, 'một vấn đề'],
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

  // D1: AI-cliché & ZH->VI MT-calque phrases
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
  if (hits) suggestions.push('Thay các cụm sáo rỗng hoặc dịch từng chữ bằng diễn đạt tiếng Việt tự nhiên.');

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

// ============================================================================
// VI -> ZH Chinese Naturalness Auditor & Polisher (v6.0.0)
// ============================================================================

const ZH_PROTECT_RE = /https?:\/\/\S+|[A-Za-z0-9][A-Za-z0-9._:/%+-]*/g;
const ZH_HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g;

// [regex, weight, issueLabel, replacement, changeDescription]
const ZH_CALQUE_RULES = [
  [
    /在(今天|明天|昨天|后天|前天|今年|明年|去年|现在|早上|上午|中午|下午|晚上|周末|下周|上周|下个月|上个月)(我们|你们|他们|她们|大家|我|你|您|他|她|它)/g,
    24,
    'dư giới từ "在" trước trạng từ thời gian ("在明天我...")',
    '$2$1',
    'Chuyển trật tự chủ ngữ + thời gian chuẩn tiếng Trung (bỏ "在" thừa trước thời gian)',
  ],
  [
    /(^|[，。！？；\n\s])在(今天|明天|昨天|后天|前天|今年|明年|去年|现在|下周|上周|下个月|上个月)/g,
    18,
    'dư giới từ "在" trước từ chỉ thời gian',
    '$1$2',
    'Bỏ "在" thừa trước danh từ thời gian',
  ],
  [
    /去([\u4e00-\u9fff]{1,4})在([\u4e00-\u9fff]{1,8})(?=[，。！？、；\s]|$)/g,
    26,
    'đảo trật tự địa điểm kiểu tiếng Việt ("去...在...")',
    '去$2$1',
    'Đưa địa điểm lên trước động từ ("去 + địa điểm + hành động")',
  ],
  [
    /(非常|很|特别|十分|挺|太|最)?喜欢去(吃|喝|看|买|玩|学|做|听|读|写|说|唱|跳|睡|运动|旅游|逛街|聊天|唱歌|看书|喝茶|喝咖啡)/g,
    18,
    'dư động từ "去" sau "喜欢" ("很喜欢去吃...")',
    (_, deg, verb) => `${deg || ''}喜欢${verb}`,
    'Lược bỏ "去" thừa sau "喜欢" cho tự nhiên',
  ],
  [
    /(大|小|多|少|高|矮|长|短|快|慢|好|坏|贵|便宜|难|容易|重|轻|热|冷|远|近|新|旧|忙|累|强|弱|亮|暗|深|浅|宽|窄|厚|薄|漂亮|方便|舒服|重要|清楚|简单|复杂)很多/g,
    20,
    'so sánh dịch từng chữ ("...很多" thay vì "...得多")',
    '$1得多',
    'Đổi "...很多" thành "...得多" đúng ngữ pháp so sánh tiếng Trung',
  ],
  [
    /(我们|你们|他们|她们|公司|我|你|您|他|她)有((?:一[个位名家所间套])?[\u4e00-\u9fff]{1,5})在([\u4e00-\u9fff]{1,8})(?=[，。！？、；\s]|$)/g,
    24,
    'đảo trật tự "有 + tân ngữ + 在 + địa điểm" kiểu tiếng Việt',
    '$1在$3有$2',
    'Đảo về trật tự chuẩn "Chủ ngữ + 在 + địa điểm + 有 + tân ngữ"',
  ],
  [
    /(?:非常很|很非常|特别很|很特别地|十分很|很十分|极其很|太很|很太|比较很|最很|非常非常)/g,
    22,
    'lặp phó từ mức độ thừa ("非常很" / "很非常")',
    '非常',
    'Gộp phó từ mức độ lặp thành "非常"',
  ],
  [
    /不很([\u4e00-\u9fff]{1,3})/g,
    15,
    'dịch từng chữ "không rất" ("不很...")',
    '不太$1',
    'Đổi "不很" sang "不太" tự nhiên hơn',
  ],
  [
    /(?:可以能|能够可以)/g,
    16,
    'lặp động từ năng nguyện ("可以能")',
    '可以',
    'Lược lặp động từ năng nguyện "可以能" -> "可以"',
  ],
  [
    /必须要/g,
    12,
    'lặp từ bắt buộc ("必须要")',
    '必须',
    'Rút gọn "必须要" -> "必须"',
  ],
  [
    /应该要/g,
    12,
    'lặp từ nên ("应该要")',
    '应该',
    'Rút gọn "应该要" -> "应该"',
  ],
  [
    /想要去(买|吃|喝|看|学|找|做)/g,
    14,
    'cụm động từ rườm ("想要去...")',
    '想$1',
    'Rút gọn "想要去..." -> "想..."',
  ],
];

const ZH_FORMAL_UPGRADES = [
  [/谢谢你/g, '非常感谢您', 'Nâng mức trang trọng "谢谢你" -> "非常感谢您"'],
  [/不好意思/g, '十分抱歉', 'Nâng mức trang trọng "不好意思" -> "十分抱歉"'],
  [/没关系/g, '不必客气', 'Nâng mức trang trọng "没关系" -> "不必客气"'],
  [/帮我/g, '请协助我', 'Nâng mức trang trọng "帮我" -> "请协助我"'],
  [/但是/g, '然而', 'Đổi liên từ văn viết "但是" -> "然而"'],
  [/所以/g, '因此', 'Đổi liên từ văn viết "所以" -> "因此"'],
  [/我觉得/g, '我认为', 'Đổi văn viết "我觉得" -> "我认为"'],
  [/马上/g, '立即', 'Đổi văn viết "马上" -> "立即"'],
  [/你(?!们|好)/g, '您', 'Đổi đại từ trang trọng "你" -> "您"'],
];

/**
 * Audit naturalness & Vietnamese-to-Chinese calque risk of a Chinese sentence/paragraph.
 * Returns `{ aiRiskScore, readabilityScore, grade, charCount, sentenceCount, dimensions, issues, suggestions }`.
 */
export function auditChineseNaturalness(zhText) {
  const raw = String(zhText ?? '').trim();
  const hanziCount = (raw.match(ZH_HANZI_RE) || []).length;
  if (!raw) {
    return {
      aiRiskScore: 0,
      readabilityScore: 100,
      grade: 'Tự nhiên',
      charCount: 0,
      sentenceCount: 0,
      dimensions: { calqueErrors: 0, redundancy: 0, punctuationSpacing: 0, readabilityLength: 0 },
      issues: [],
      suggestions: [],
    };
  }

  const issues = [];
  const suggestions = [];
  let calqueErrors = 0;
  let calqueHits = 0;

  for (const [re, weight, label] of ZH_CALQUE_RULES) {
    const matches = raw.match(re);
    if (matches?.length) {
      calqueHits += matches.length;
      calqueErrors += weight * Math.min(matches.length, 3);
      if (issues.length < 6) issues.push(`Phát hiện ${label} (${matches.length} lần).`);
    }
  }
  calqueErrors = Math.min(100, calqueErrors);
  if (calqueHits > 0) {
    suggestions.push('Sắp xếp lại trật tự Thời gian / Địa điểm / Động từ theo chuẩn tiếng Trung tự nhiên.');
  }

  // Redundancy check: duplicate intensifiers or repeated consecutive Chinese chars like 的的 / 了了
  const dupFuncMatches = raw.match(/(的的|了了|在在|很很|是是|有有)/g) || [];
  const redundancy = Math.min(100, dupFuncMatches.length * 28);
  if (dupFuncMatches.length > 0) {
    issues.push(`Lặp hư từ tiếng Trung (${dupFuncMatches.slice(0, 3).join(', ')}).`);
    suggestions.push('Xóa các hư từ lặp như "的的", "了了", "很很".');
  }

  // Spacing between Hanzi & repeated/mixed punctuation
  const spaceBetweenHanzi = (raw.match(/[\u3400-\u9FFF][ \t]+[\u3400-\u9FFF]/g) || []).length;
  const dupPunct = (raw.match(/[，。！？；：、]{2,}|[,.!?;:]{2,}/g) || []).length;
  const halfWidthMixed = (raw.match(/[\u3400-\u9FFF][,!?]|[,!?][\u3400-\u9FFF]/g) || []).length;
  const punctuationSpacing = Math.min(
    100,
    spaceBetweenHanzi * 22 + dupPunct * 24 + halfWidthMixed * 14,
  );
  if (punctuationSpacing > 0) {
    issues.push('Có khoảng trắng thừa giữa chữ Hán hoặc dấu câu lặp/lẫn nửa độ rộng.');
    suggestions.push('Xóa khoảng trắng giữa chữ Hán và dùng dấu câu tiếng Trung chuẩn (，。！？).');
  }

  // Clause length readability
  const clauses = raw.split(/[。！？；\n]+/).map((s) => s.trim()).filter(Boolean);
  const maxClauseLen = clauses.reduce((mx, c) => Math.max(mx, c.length), 0);
  const lenPen = maxClauseLen > 45 ? Math.min(45, (maxClauseLen - 45) * 1.6) : 0;
  const readabilityLength = Math.min(100, Math.round(lenPen));
  if (maxClauseLen > 48) {
    issues.push(`Câu tiếng Trung khá dài (${maxClauseLen} ký tự liên tiếp chưa ngắt câu).`);
    suggestions.push('Ngắt câu bằng dấu phẩy (，) hoặc dấu chấm (。) để dễ đọc hơn.');
  }

  const aiRiskScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        calqueErrors * 0.55 +
        punctuationSpacing * 0.2 +
        redundancy * 0.15 +
        readabilityLength * 0.1 +
        (calqueHits >= 2 ? Math.min(20, calqueHits * 6) : 0),
      ),
    ),
  );
  const readabilityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(100 - lenPen * 0.55 - punctuationSpacing * 0.22 - calqueErrors * 0.2 - redundancy * 0.15),
    ),
  );
  const grade =
    aiRiskScore <= 20 && readabilityScore >= 70
      ? 'Tự nhiên'
      : aiRiskScore <= 38
        ? 'Khá mượt'
        : aiRiskScore <= 60
          ? 'Còn hơi máy'
          : 'Mùi AI cao';

  return {
    aiRiskScore,
    readabilityScore,
    grade,
    charCount: hanziCount,
    sentenceCount: clauses.length,
    dimensions: {
      calqueErrors,
      redundancy,
      punctuationSpacing,
      readabilityLength,
    },
    issues,
    suggestions,
  };
}

/**
 * Naturalize Chinese text translated from Vietnamese (`style: 'natural' | 'formal'`).
 * Fixes common VI->ZH word-order calques, redundant degree adverbs, stray Hanzi spaces & duplicate punctuation.
 *
 * Returns `{ original, naturalized, changed, changes, style, audit }`.
 */
export function naturalizeChineseText(zhText, style = 'natural') {
  const original = String(zhText ?? '');
  const normalizedStyle = style === 'formal' ? 'formal' : 'natural';
  if (!original.trim()) {
    return {
      original,
      naturalized: '',
      changed: false,
      changes: [],
      style: normalizedStyle,
      audit: auditChineseNaturalness(''),
    };
  }

  const saved = [];
  let w = original.replace(ZH_PROTECT_RE, (m) => `\uE002${saved.push(m) - 1}\uE003`);
  const changes = [];
  const seenChange = new Set();
  const pushChange = (desc) => {
    if (desc && !seenChange.has(desc)) {
      seenChange.add(desc);
      changes.push(desc);
    }
  };

  // 1. Remove stray spaces between Hanzi characters first so grammar patterns match cleanly
  const beforeSpaces = w;
  while (/([\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])[ \t]+([\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])/.test(w)) {
    w = w.replace(/([\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])[ \t]+([\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])/g, '$1$2');
  }
  if (w !== beforeSpaces) {
    pushChange('Xóa khoảng trắng thừa giữa các chữ Hán');
  }

  // 2. Apply VI->ZH calque & word-order repair rules
  for (const [re, , , rep, desc] of ZH_CALQUE_RULES) {
    const next = w.replace(re, rep);
    if (next !== w) {
      w = next;
      pushChange(desc);
    }
  }

  // 3. Remove duplicate consecutive function words (的的 -> 的, 了了 -> 了, etc.)
  const beforeDup = w;
  w = w.replace(/(的|了|在|很|是|有)\1+/g, '$1');
  if (w !== beforeDup) {
    pushChange('Lược bỏ hư từ lặp liền nhau');
  }

  // 4. Apply formal register upgrades when requested
  if (normalizedStyle === 'formal') {
    for (const [re, rep, desc] of ZH_FORMAL_UPGRADES) {
      const next = w.replace(re, rep);
      if (next !== w) {
        w = next;
        pushChange(desc);
      }
    }
  }

  // 5. Normalize Chinese punctuation & remove duplicate/half-width artifacts around Hanzi
  const beforePunct = w;
  w = w
    .replace(/([\u3400-\u9FFF]),/g, '$1，')
    .replace(/,([\u3400-\u9FFF])/g, '，$1')
    .replace(/([\u3400-\u9FFF])\?/g, '$1？')
    .replace(/([\u3400-\u9FFF])!/g, '$1！')
    .replace(/([\u3400-\u9FFF]);/g, '$1；')
    .replace(/([\u3400-\u9FFF]):/g, '$1：')
    .replace(/([，。！？；：、])\1+/g, '$1')
    .replace(/[ \t]*([，。！？；：、])[ \t]*/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (w !== beforePunct) {
    pushChange('Chuẩn hóa dấu câu tiếng Trung và xóa dấu câu lặp');
  }

  const naturalized = w.replace(/\uE002(\d+)\uE003/g, (_, idx) => saved[Number(idx)] ?? '');
  const audit = auditChineseNaturalness(naturalized);

  return {
    original,
    naturalized,
    changed: naturalized !== original.trim(),
    changes,
    style: normalizedStyle,
    audit,
  };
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

// Compatibility aliases (v3/v4/v6)
export const getVanPhongBadgeMeta = getNaturalnessBadgeInfo;
export const cleanDictionaryGloss = cleanDictGlossNatural;
export const auditVietnameseStyle = auditVietnameseNaturalness;
export const humanizeVietnameseText = naturalizeVietnameseText;
export const naturalizeVietnameseSentence = naturalizeVietnameseText;
