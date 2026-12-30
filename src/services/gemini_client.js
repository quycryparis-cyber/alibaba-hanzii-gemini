/**
 * Tier-3 Gemini API Client (Free Tier Ready: gemini-2.5-flash -> gemini-2.5-flash-lite fallback)
 * Wrapped inside Tier-2 Anti-Forgetting Context Bundler & Fail-Closed Guardrail.
 */

import {
  buildGeminiExercisePrompt,
  extractJsonFromAiText,
  generateOfflineFallbackExercises,
  validateGeminiExercises,
} from '../core/gemini_guard.js';

const MODEL_FALLBACK_CHAIN = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];

async function callGeminiRaw(apiKey, model, promptText, temperature = 0.4) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = resp.status;
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
  return text.trim();
}

async function callGeminiWithFallback(apiKey, preferredModel, promptText, temperature = 0.4) {
  const models = [preferredModel, ...MODEL_FALLBACK_CHAIN].filter(
    (m, i, arr) => m && arr.indexOf(m) === i
  );
  let lastErr = null;
  for (const m of models) {
    try {
      const text = await callGeminiRaw(apiKey, m, promptText, temperature);
      if (text) return { text, model: m };
    } catch (err) {
      lastErr = err;
      // Retry next lightweight model on 404/429/503
      if (![400, 404, 429, 500, 503].includes(err.status)) break;
    }
  }
  throw lastErr || new Error('Gemini API không phản hồi');
}

/**
 * Generates 4-skill exercises from the compact Tier-2 bundle,
 * validates 100% against "alibaba" allowed words, and falls back to Tier-1 Offline if needed.
 */
export async function generateStudyExercises(bundle, settings) {
  const apiKey = String(settings?.geminiApiKey || '').trim();
  if (!apiKey) {
    return {
      source: 'offline_tier1',
      model: 'local-0-token',
      guard: { ok: true, out_of_notebook_words: [] },
      exercises: generateOfflineFallbackExercises(bundle),
      notice: 'Đang chạy chế độ Offline 0-Token (chưa nhập Gemini API Key miễn phí trong mục Cài đặt).',
    };
  }

  const prompt = buildGeminiExercisePrompt(bundle);
  try {
    const { text, model } = await callGeminiWithFallback(apiKey, settings.geminiModel, prompt, 0.35);
    const guard = validateGeminiExercises(text, bundle.allowed_hanzi);

    if (guard.sanitized && (guard.sanitized.vocab_quizzes.length > 0 || guard.sanitized.writing_tasks.length > 0)) {
      return {
        source: 'gemini_live',
        model,
        guard,
        exercises: guard.sanitized,
        notice: guard.out_of_notebook_words.length
          ? `Gemini đã tạo bài tập (${model}); bộ lọc Tầng 2 đã tự chặn ${guard.out_of_notebook_words.length} từ ngoài sổ alibaba.`
          : `Gemini (${model}) đã tạo bộ bài tập 4 kỹ năng chuẩn 100% từ sổ tay "${bundle.notebook}".`,
      };
    }

    return {
      source: 'offline_fallback_after_guard',
      model,
      guard,
      exercises: generateOfflineFallbackExercises(bundle),
      notice: 'Phản hồi AI chưa đủ cấu trúc chuẩn — đã chuyển sang bộ bài tập Tầng 1 an toàn.',
    };
  } catch (err) {
    return {
      source: 'offline_fallback_on_error',
      model: 'local-0-token',
      guard: { ok: false, errors: [err?.message || String(err)], out_of_notebook_words: [] },
      exercises: generateOfflineFallbackExercises(bundle),
      notice: `Gemini tạm bận (${err?.message || 'lỗi mạng'}) — đã tự chuyển sang bài tập Offline 0-Token để chị học liền mạch.`,
    };
  }
}

/**
 * Evaluates chị Hướng's spoken/typed Chinese reply in Speaking Roleplay mode.
 */
export async function evaluateSpeakingTurn({ roleplay, userReply, bundle, settings }) {
  const apiKey = String(settings?.geminiApiKey || '').trim();
  const targetWords = (roleplay?.target_words || bundle?.allowed_hanzi?.slice(0, 5) || []);

  if (!apiKey) {
    const used = targetWords.filter((w) => String(userReply || '').includes(w));
    return {
      source: 'offline_tier1',
      score_10: used.length > 0 ? 8 : 6,
      pronunciation_tip_vi: 'Gợi ý: hãy đọc chậm từng thanh điệu (thanh 1 ngang cao, thanh 2 lên, thanh 3 xuống rồi lên, thanh 4 dứt khoát).',
      correction_cn: userReply,
      correction_vi: used.length > 0
        ? `Rất tốt! Chị đã dùng được từ mục tiêu: ${used.join(', ')}. Nhập Gemini API Key miễn phí để AI sửa câu chi tiết như người bản xứ nhé.`
        : `Chị thử lồng thêm 1 trong các từ mục tiêu: ${targetWords.join(', ')} vào câu trả lời nhé!`,
      next_ai_cn: `很好！你可以再用「${targetWords[0] || '这个词'}」说一句话吗？`,
      next_ai_pinyin: 'Hěn hǎo! Nǐ kěyǐ zài yòng zhège cí shuō yī jù huà ma?',
      next_ai_vi: `Tốt lắm! Chị thử dùng từ "${targetWords[0] || 'này'}" nói thêm một câu nữa nhé?`,
    };
  }

  const prompt = [
    'Bạn là giáo viên luyện nói tiếng Trung bản xứ cho chị Hướng.',
    `Tình huống: ${roleplay?.scenario_vi || 'Luyện hội thoại từ sổ tay alibaba'}`,
    `Từ mục tiêu bắt buộc ưu tiên: ${targetWords.join(', ')}`,
    `Câu AI vừa hỏi: ${roleplay?.ai_opening_cn || ''}`,
    `Câu chị Hướng vừa nói/gõ: ${userReply}`,
    'Trả về DUY NHẤT 1 JSON:',
    '{',
    '  "score_10": 8,',
    '  "used_target_words": ["..."],',
    '  "correction_cn": "Câu tiếng Trung tự nhiên hơn (nếu đã đúng thì giữ nguyên)",',
    '  "correction_pinyin": "Pinyin của câu sửa",',
    '  "correction_vi": "Nhận xét ngắn gọn bằng tiếng Việt (khen điểm đúng + chỉ rõ lỗi dùng từ/ngữ pháp nếu có)",',
    '  "pronunciation_tip_vi": "Lưu ý thanh điệu/phát âm quan trọng cho câu này",',
    '  "next_ai_cn": "Câu hỏi tiếp theo để duy trì hội thoại (lồng thêm từ mục tiêu)",',
    '  "next_ai_pinyin": "Pinyin câu hỏi tiếp theo",',
    '  "next_ai_vi": "Nghĩa tiếng Việt câu hỏi tiếp theo"',
    '}',
  ].join('\n');

  const { text } = await callGeminiWithFallback(apiKey, settings.geminiModel, prompt, 0.4);
  const parsed = extractJsonFromAiText(text);
  if (!parsed) throw new Error('Không đọc được JSON nhận xét từ Gemini');
  return { source: 'gemini_live', ...parsed };
}

/**
 * Optional 1-click auto-enrich when chị Hướng only enters bare Hanzi on Mobile.
 */
export async function enrichBareHanziWithGemini(hanzi, settings) {
  const apiKey = String(settings?.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Cần nhập Gemini API Key miễn phí trong mục Cài đặt để tự điền Pinyin & Nghĩa.');
  }
  const prompt = [
    `Cho từ tiếng Trung: "${hanzi}".`,
    'Trả về DUY NHẤT 1 JSON:',
    '{ "pinyin": "pinyin có dấu thanh", "meaning_vi": "nghĩa tiếng Việt ngắn gọn, chuẩn xác", "example_cn": "1 câu ví dụ ngắn thực tế", "example_vi": "dịch nghĩa câu ví dụ" }',
  ].join('\n');

  const { text } = await callGeminiWithFallback(apiKey, settings.geminiModel, prompt, 0.2);
  const parsed = extractJsonFromAiText(text);
  if (!parsed || !parsed.pinyin) throw new Error('Không trích xuất được thông tin từ vựng');
  return parsed;
}
