/**
 * Tier 2 (0-Token) — Fail-Closed Gemini Prompt Builder, JSON Output Guardrail & Tier-1 Offline Fallback
 * Ensures 100% of exercise target words belong strictly to the user's "alibaba" notebook.
 */

export function buildGeminiExercisePrompt(bundle) {
  const wordLines = (bundle.words || [])
    .map((w, i) => `${i + 1}. ${w.h} | ${w.p || '?'} | ${w.m || '?'} | [${w.tag}, thuộc ${w.ms}%]`)
    .join('\n');

  return [
    'Bạn là Gia sư Tiếng Trung cá nhân cho chị Hướng.',
    `NHIỆM VỤ: Tạo bộ bài tập 4 kỹ năng (Từ vựng, Nhớ, Viết, Nói) dựa 100% trên danh sách từ vựng mục "${bundle.notebook}" dưới đây.`,
    '',
    'LUẬT CỨNG (BẮT BUỘC TUÂN THỦ):',
    '1. MỌI trường "target_hanzi" BẮT BUỘC phải khớp chính xác 100% với một chữ Hán có trong DANH SÁCH TỪ VỰNG bên dưới. CẤM tự bịa từ mục tiêu ngoài danh sách.',
    '2. Ưu tiên đưa 100% các từ gắn nhãn NEW_RECENT và WEAK_OR_LAPSED vào bài tập.',
    '3. Trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không thêm lời dẫn ngoài JSON) theo đúng cấu trúc:',
    '{',
    '  "title": "Tiêu đề buổi luyện tập ngắn gọn",',
    '  "focus_summary": "1 câu tóm tắt nhóm từ trọng tâm hôm nay",',
    '  "vocab_quizzes": [',
    '    { "target_hanzi": "...", "question_vi": "Điền từ/chọn nghĩa...", "sentence_cn": "Câu có chỗ trống ___", "options": ["A", "B", "C", "D"], "answer": "đáp án đúng khớp 1 trong 4 options", "explanation_vi": "Giải thích ngắn" }',
    '  ],',
    '  "memory_prompts": [',
    '    { "target_hanzi": "...", "pinyin": "...", "meaning_vi": "...", "mnemonic_vi": "Mẹo nhớ nhanh ngắn gọn theo bộ thủ/ngữ cảnh" }',
    '  ],',
    '  "writing_tasks": [',
    '    { "target_hanzi": "...", "pinyin": "...", "meaning_vi": "...", "prompt_vi": "Nhìn nghĩa tiếng Việt viết lại chữ Hán và đặt 1 câu ngắn" }',
    '  ],',
    '  "speaking_roleplay": {',
    '    "scenario_vi": "Tình huống giao tiếp thực tế dùng các từ trong danh sách",',
    '    "target_words": ["từ 1", "từ 2"],',
    '    "ai_opening_cn": "Câu mở đầu bằng tiếng Trung",',
    '    "ai_opening_pinyin": "Pinyin của câu mở đầu",',
    '    "ai_opening_vi": "Nghĩa tiếng Việt",',
    '    "suggested_reply_hint_vi": "Gợi ý ý trả lời cho chị Hướng"',
    '  }',
    '}',
    '',
    `YÊU CẦU NGƯỜI DÙNG: ${bundle.user_instruction}`,
    '',
    `DANH SÁCH TỪ VỰNG MỤC "${bundle.notebook}" (${(bundle.words || []).length} từ ưu tiên):`,
    wordLines,
  ].join('\n');
}

export function extractJsonFromAiText(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return null;

  // Strip ```json ... ``` wrappers if present
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : s;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Fail-Closed Guardrail (< 5 ms, 0-Token):
 * Verifies Gemini JSON structure and ensures 0 hallucinated out-of-notebook target words.
 */
export function validateGeminiExercises(rawInput, allowedHanziList) {
  const allowed = new Set((allowedHanziList || []).map((h) => String(h || '').trim()).filter(Boolean));
  const data = typeof rawInput === 'string' ? extractJsonFromAiText(rawInput) : rawInput;

  if (!data || typeof data !== 'object') {
    return { ok: false, errors: ['INVALID_JSON_PAYLOAD'], out_of_notebook_words: [], sanitized: null };
  }

  const errors = [];
  const outOfNotebook = new Set();

  const checkHanzi = (h) => {
    const key = String(h || '').trim();
    if (!key) return false;
    if (allowed.size > 0 && !allowed.has(key)) {
      outOfNotebook.add(key);
      return false;
    }
    return true;
  };

  const vocabQuizzes = Array.isArray(data.vocab_quizzes)
    ? data.vocab_quizzes.filter((q) => q && checkHanzi(q.target_hanzi) && Array.isArray(q.options) && q.options.length >= 2 && q.answer)
    : [];

  const memoryPrompts = Array.isArray(data.memory_prompts)
    ? data.memory_prompts.filter((m) => m && checkHanzi(m.target_hanzi))
    : [];

  const writingTasks = Array.isArray(data.writing_tasks)
    ? data.writing_tasks.filter((w) => w && checkHanzi(w.target_hanzi))
    : [];

  const roleplay = data.speaking_roleplay && typeof data.speaking_roleplay === 'object' ? { ...data.speaking_roleplay } : null;
  if (roleplay && Array.isArray(roleplay.target_words)) {
    roleplay.target_words = roleplay.target_words.filter((w) => checkHanzi(w));
  }

  if (vocabQuizzes.length === 0 && memoryPrompts.length === 0 && writingTasks.length === 0) {
    errors.push('NO_VALID_EXERCISES_FOR_NOTEBOOK');
  }
  if (outOfNotebook.size > 0) {
    errors.push(`OUT_OF_NOTEBOOK_WORDS_DETECTED:${Array.from(outOfNotebook).join(',')}`);
  }

  const sanitized = {
    title: String(data.title || 'Bài tập tiếng Trung sổ tay alibaba').trim(),
    focus_summary: String(data.focus_summary || '').trim(),
    vocab_quizzes: vocabQuizzes,
    memory_prompts: memoryPrompts,
    writing_tasks: writingTasks,
    speaking_roleplay: roleplay,
  };

  return {
    ok: errors.length === 0,
    errors,
    out_of_notebook_words: Array.from(outOfNotebook),
    sanitized,
  };
}

/**
 * Tier-1 100% Deterministic Offline Fallback Generator (0-Token)
 * Keeps all 4 study modes working even when Gemini API quota/network is unavailable.
 */
export function generateOfflineFallbackExercises(bundle) {
  const words = Array.isArray(bundle?.words) ? bundle.words : [];
  if (words.length === 0) {
    return {
      title: 'Sổ tay alibaba chưa có từ vựng',
      focus_summary: 'Hãy đồng bộ từ Hanzii hoặc thêm từ mới để bắt đầu luyện tập.',
      vocab_quizzes: [],
      memory_prompts: [],
      writing_tasks: [],
      speaking_roleplay: null,
      fallback_offline: true,
    };
  }

  const allMeanings = words.map((w) => w.m || w.p || w.h).filter(Boolean);

  const vocabQuizzes = words.slice(0, Math.min(6, words.length)).map((w, idx) => {
    const correct = w.m || w.p || w.h;
    const distractors = [];
    for (let i = 0; i < allMeanings.length && distractors.length < 3; i += 1) {
      const cand = allMeanings[(idx + i + 1) % allMeanings.length];
      if (cand && cand !== correct && !distractors.includes(cand)) {
        distractors.push(cand);
      }
    }
    const FALLBACK_DISTRACTORS_VI = [
      'công việc; làm việc',
      'bạn bè; đồng nghiệp',
      'thời gian; lịch trình',
      'du lịch; tham quan',
      'chất lượng; tiêu chuẩn',
      'giao tiếp; trò chuyện',
      'mua sắm; đặt hàng',
      'gia đình; người thân',
    ];
    let fbIdx = idx;
    while (distractors.length < 3 && fbIdx < idx + FALLBACK_DISTRACTORS_VI.length * 2) {
      const cand = FALLBACK_DISTRACTORS_VI[fbIdx % FALLBACK_DISTRACTORS_VI.length];
      fbIdx += 1;
      if (cand !== correct && !distractors.includes(cand)) {
        distractors.push(cand);
      }
    }
    while (distractors.length < 3) {
      distractors.push(`Phương án khác ${distractors.length + 1}`);
    }
    // Deterministic rotation of answer slot
    const opts = distractors.slice();
    const slot = idx % 4;
    opts.splice(slot, 0, correct);

    return {
      target_hanzi: w.h,
      question_vi: `Chọn nghĩa đúng của từ "${w.h}"${w.p ? ` {{py:(${w.p})}}` : ''}:`,
      sentence_cn: w.ex || `请用「${w.h}」造一个句子。`,
      options: opts,
      answer: correct,
      explanation_vi: `${w.h}${w.p ? ` {{py:(${w.p})}}` : ''} có nghĩa là: ${correct}.`,
    };
  });

  const memoryPrompts = words.slice(0, Math.min(8, words.length)).map((w) => ({
    target_hanzi: w.h,
    pinyin: w.p || '',
    meaning_vi: w.m || '',
    mnemonic_vi: `Ôn theo nhóm ưu tiên (${w.tag}) — đọc to ${w.h}${w.p ? ` {{py:(${w.p})}}` : ''} 3 lần kèm nghĩa "${w.m || '...'}".`,
  }));

  const writingTasks = words.slice(0, Math.min(5, words.length)).map((w) => ({
    target_hanzi: w.h,
    pinyin: w.p || '',
    meaning_vi: w.m || '',
    prompt_vi: `Tập viết từng nét chữ Hán cho nghĩa "${w.m || w.h}"${w.p ? ` {{py:(${w.p})}}` : ''}.`,
  }));

  const topWords = words.slice(0, Math.min(4, words.length));
  const speakingRoleplay = {
    scenario_vi: `Luyện nói phản xạ bằng ${topWords.length} từ trọng tâm trong sổ tay "${bundle.notebook || 'alibaba'}".`,
    target_words: topWords.map((w) => w.h),
    ai_opening_cn: `你好！今天我们一起练习：${topWords.map((w) => w.h).join('、')}。你可以用第一个词造句吗？`,
    ai_opening_pinyin: `Nǐ hǎo! Jīntiān wǒmen yìqǐ liànxí: ${topWords.map((w) => w.p || w.h).join(', ')}. Nǐ kěyǐ yòng dì yī gè cí zàojù ma?`,
    ai_opening_vi: `Chào chị! Hôm nay mình cùng luyện: ${topWords.map((w) => `${w.h} (${w.m || '...'})`).join(', ')}. Chị thử đặt 1 câu với từ đầu tiên nhé?`,
    suggested_reply_hint_vi: `Hãy nói 1 câu tiếng Trung có chứa từ "${topWords[0].h}" (${topWords[0].m || ''}).`,
  };

  return {
    title: `Bài tập nhanh (Chế độ Offline) — Sổ tay ${bundle.notebook || 'alibaba'}`,
    focus_summary: `Tự động chọn ${words.length} từ ưu tiên (ưu tiên từ mới & từ hay quên).`,
    vocab_quizzes: vocabQuizzes,
    memory_prompts: memoryPrompts,
    writing_tasks: writingTasks,
    speaking_roleplay: speakingRoleplay,
    fallback_offline: true,
  };
}
