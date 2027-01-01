/**
 * Tier 1 (0-Token) — Single Source of Truth for AlibabaHanziiGemini v3.0.0 Contracts
 * Pure ES Module · 0 external dependencies · Browser & Node 20+ compatible.
 *
 * All storage keys are strictly additive (never touch v1/v2 keys such as
 * `alibaba_hanzii_vocab_v1`, `alibaba_hanzii_settings_v1`, etc.).
 */

export const V3_SCHEMA_VERSION = '3.0.0';

export const SCRIPT_MODES = Object.freeze({
  SIMPLIFIED: 'simplified',
  TRADITIONAL: 'traditional',
  BOTH: 'both',
});

export const SCRIPT_MODE_LIST = Object.freeze(Object.values(SCRIPT_MODES));

export const EXERCISE_V3_COUNTS = Object.freeze({
  EXAMPLES: 10,
  MC_QUIZZES: 10,
  TRANSLATION_DRILLS: 10,
  WORD_ORDER_PUZZLES: 4,
  EXTRA_DRILLS_MIN: 5,
});

export const QUESTIONS_PER_WORD_V7 = 100;
export const TOTAL_PROCEDURAL_QUESTIONS = 7_200_000;

// Additive HanCidian v8.0.0 constants (R2 WebP Vault & 10+ examples/sense)
export const V8_VOCAB_IMAGE_PATH = '/api/vocab-image';
export const V8_VOCAB_IMAGE_DIMENSIONS = Object.freeze({ width: 320, height: 200 });
export const V8_MIN_EXAMPLES_PER_SENSE = 10;

export const V3_STORAGE_KEYS = Object.freeze({
  DISPLAY_PREFS: 'alibaba_display_prefs_v3',
  WEB_IMAGE_CACHE: 'alibaba_web_image_cache_v3',
});

// Alias kept for compatibility with architecture docs
export const STORAGE_KEYS_V3 = V3_STORAGE_KEYS;

export const WEB_IMAGE_ALLOWED_PREFIX = 'https://upload.wikimedia.org/';

export const WEB_IMAGE_ALLOWED_HOSTS = Object.freeze([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
  'live.staticflickr.com',
  'images.unsplash.com',
  'cdn.pixabay.com',
  'pixabay.com',
  'api.openverse.org',
  'hancidian-edge.quycryparis.workers.dev',
]);

export const V3_EXTRA_DRILL_TYPES = Object.freeze([
  'true_false',
  'matching_4x4',
  'spot_error',
  'audio_quiz',
  'image_guess',
]);

/**
 * 10 POS profiles for the 720,000+ procedural exercise engine so every single
 * entry in the 72,000-word dictionary (including surnames, geographic names,
 * archaic references, function words, and 4-char idioms) gets grammatically
 * natural examples and unambiguous drills.
 */
export const POS_PROFILES = Object.freeze({
  PROPER_SURNAME: 'proper_surname',
  PROPER_GEO_NAME: 'proper_geo_name',
  SEE_ALSO_ARCHAIC: 'see_also_archaic',
  FUNCTION_WORD: 'function_word',
  IDIOM_4CHAR: 'idiom_4char',
  MEASURE_WORD: 'measure_word',
  VERB_ACTION: 'verb_action',
  ADJ_STATE: 'adj_state',
  NOUN_CONCRETE: 'noun_concrete',
  NOUN_ABSTRACT: 'noun_abstract',
});

export const WORD_PROFILES = Object.freeze(Object.values(POS_PROFILES));

export const POS_PROFILE_META = Object.freeze({
  [POS_PROFILES.PROPER_SURNAME]: Object.freeze({
    id: POS_PROFILES.PROPER_SURNAME,
    label_vi: 'Họ người (Danh từ riêng)',
    supports_web_image: false,
    default_mw: '位',
  }),
  [POS_PROFILES.PROPER_GEO_NAME]: Object.freeze({
    id: POS_PROFILES.PROPER_GEO_NAME,
    label_vi: 'Địa danh / Tên riêng',
    supports_web_image: true,
    default_mw: '个',
  }),
  [POS_PROFILES.SEE_ALSO_ARCHAIC]: Object.freeze({
    id: POS_PROFILES.SEE_ALSO_ARCHAIC,
    label_vi: 'Chữ cổ / Dị thể tham chiếu',
    supports_web_image: false,
    default_mw: '个',
  }),
  [POS_PROFILES.FUNCTION_WORD]: Object.freeze({
    id: POS_PROFILES.FUNCTION_WORD,
    label_vi: 'Hư từ / Liên từ / Trợ từ',
    supports_web_image: false,
    default_mw: '个',
  }),
  [POS_PROFILES.IDIOM_4CHAR]: Object.freeze({
    id: POS_PROFILES.IDIOM_4CHAR,
    label_vi: 'Thành ngữ 4 chữ',
    supports_web_image: false,
    default_mw: '句',
  }),
  [POS_PROFILES.MEASURE_WORD]: Object.freeze({
    id: POS_PROFILES.MEASURE_WORD,
    label_vi: 'Lượng từ',
    supports_web_image: false,
    default_mw: '个',
  }),
  [POS_PROFILES.VERB_ACTION]: Object.freeze({
    id: POS_PROFILES.VERB_ACTION,
    label_vi: 'Động từ hành động',
    supports_web_image: true,
    default_mw: '次',
  }),
  [POS_PROFILES.ADJ_STATE]: Object.freeze({
    id: POS_PROFILES.ADJ_STATE,
    label_vi: 'Tính từ / Trạng thái',
    supports_web_image: false,
    default_mw: '种',
  }),
  [POS_PROFILES.NOUN_CONCRETE]: Object.freeze({
    id: POS_PROFILES.NOUN_CONCRETE,
    label_vi: 'Danh từ cụ thể',
    supports_web_image: true,
    default_mw: '个',
  }),
  [POS_PROFILES.NOUN_ABSTRACT]: Object.freeze({
    id: POS_PROFILES.NOUN_ABSTRACT,
    label_vi: 'Danh từ trừu tượng',
    supports_web_image: false,
    default_mw: '种',
  }),
});

export const DEFAULT_DISPLAY_PREFS = Object.freeze({
  hidePinyin: false,
  hideVietnamese: false,
  scriptMode: SCRIPT_MODES.SIMPLIFIED,
});

export const PRACTICE_V3_DEFAULTS = Object.freeze({
  seed: 0,
  exampleCount: EXERCISE_V3_COUNTS.EXAMPLES,
  mcCount: EXERCISE_V3_COUNTS.MC_QUIZZES,
  translationCount: EXERCISE_V3_COUNTS.TRANSLATION_DRILLS,
  wordOrderCount: EXERCISE_V3_COUNTS.WORD_ORDER_PUZZLES,
  includeVariants: true,
  includeVisualCard: true,
  relatedChainLimit: 6,
});

const POS_PROFILE_SET = new Set(WORD_PROFILES);
const EXTRA_DRILL_TYPE_SET = new Set(V3_EXTRA_DRILL_TYPES);
const UNSAFE_SCRIPT_RE = /<\s*script\b|javascript:|on\w+\s*=/i;

/**
 * Normalizes script mode values including short aliases ('simp', 'trad').
 */
export function normalizeScriptMode(mode, fallback = SCRIPT_MODES.SIMPLIFIED) {
  const raw = String(mode ?? '').trim().toLowerCase();
  if (raw === 'simplified' || raw === 'simp' || raw === 'sc' || raw === 'cn') {
    return SCRIPT_MODES.SIMPLIFIED;
  }
  if (raw === 'traditional' || raw === 'trad' || raw === 'tc' || raw === 'tw') {
    return SCRIPT_MODES.TRADITIONAL;
  }
  if (raw === 'both' || raw === 'dual' || raw === 'simp+trad') {
    return SCRIPT_MODES.BOTH;
  }
  return fallback;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function sameTokenMultiset(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const counts = new Map();
  for (const token of a) {
    const k = String(token);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (const token of b) {
    const k = String(token);
    const left = counts.get(k) || 0;
    if (left <= 0) return false;
    counts.set(k, left - 1);
  }
  return true;
}

/**
 * Validates a v3 Practice Pack object against the locked v3.0.0 schema.
 * Supports both `variants` object (5 keyed groups) and `extra_drills` array.
 * @param {object} pack
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validatePracticePackV3(pack) {
  const errors = [];

  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    return { ok: false, errors: ['pack must be a non-null plain object'] };
  }

  const headword = pack.w ?? pack.word ?? pack.hanzi;
  if (!isNonEmptyString(headword)) {
    errors.push('Missing non-empty headword (`w`)');
  }

  if (pack.profile !== undefined && !POS_PROFILE_SET.has(pack.profile)) {
    errors.push(`Invalid POS profile: ${String(pack.profile)}`);
  }

  if (pack.seed !== undefined) {
    if (typeof pack.seed !== 'number' || !Number.isInteger(pack.seed) || pack.seed < 0) {
      errors.push(`seed must be a non-negative integer, got ${String(pack.seed)}`);
    }
  }

  // 1. Examples (>= 10)
  if (!Array.isArray(pack.examples)) {
    errors.push('examples must be an array');
  } else {
    if (pack.examples.length < EXERCISE_V3_COUNTS.EXAMPLES) {
      errors.push(`examples count ${pack.examples.length} < ${EXERCISE_V3_COUNTS.EXAMPLES}`);
    }
    for (let i = 0; i < pack.examples.length; i += 1) {
      const ex = pack.examples[i];
      if (!ex || !isNonEmptyString(ex.cn) || !isNonEmptyString(ex.py) || !isNonEmptyString(ex.vi)) {
        errors.push(`examples[${i}] must have non-empty cn, py, vi`);
        break;
      }
    }
  }

  // 2. Multiple-choice quizzes (>= 10)
  if (!Array.isArray(pack.mc_quizzes)) {
    errors.push('mc_quizzes must be an array');
  } else {
    if (pack.mc_quizzes.length < EXERCISE_V3_COUNTS.MC_QUIZZES) {
      errors.push(`mc_quizzes count ${pack.mc_quizzes.length} < ${EXERCISE_V3_COUNTS.MC_QUIZZES}`);
    }
    for (let i = 0; i < pack.mc_quizzes.length; i += 1) {
      const q = pack.mc_quizzes[i];
      if (!q || !isNonEmptyString(q.question_vi)) {
        errors.push(`mc_quizzes[${i}] missing question_vi`);
        break;
      }
      if (!Array.isArray(q.options) || q.options.length !== 4) {
        errors.push(`mc_quizzes[${i}] must have exactly 4 options`);
        break;
      }
      const uniqueOpts = new Set(q.options.map((o) => String(o ?? '').trim()).filter(Boolean));
      if (uniqueOpts.size !== 4) {
        errors.push(`mc_quizzes[${i}] options must be 4 distinct non-empty strings`);
        break;
      }
      if (!q.options.includes(q.answer)) {
        errors.push(`mc_quizzes[${i}] answer must match one of options`);
        break;
      }
    }
  }

  // 3. Translation drills (>= 10)
  if (!Array.isArray(pack.translation_drills)) {
    errors.push('translation_drills must be an array');
  } else {
    if (pack.translation_drills.length < EXERCISE_V3_COUNTS.TRANSLATION_DRILLS) {
      errors.push(
        `translation_drills count ${pack.translation_drills.length} < ${EXERCISE_V3_COUNTS.TRANSLATION_DRILLS}`,
      );
    }
    for (let i = 0; i < pack.translation_drills.length; i += 1) {
      const tr = pack.translation_drills[i];
      if (!tr || !isNonEmptyString(tr.vietnamese_prompt) || !isNonEmptyString(tr.reference_cn)) {
        errors.push(`translation_drills[${i}] must have non-empty vietnamese_prompt and reference_cn`);
        break;
      }
    }
  }

  // 4. Word-order puzzles (>= 4)
  if (!Array.isArray(pack.word_order_puzzles)) {
    errors.push('word_order_puzzles must be an array');
  } else {
    if (pack.word_order_puzzles.length < EXERCISE_V3_COUNTS.WORD_ORDER_PUZZLES) {
      errors.push(
        `word_order_puzzles count ${pack.word_order_puzzles.length} < ${EXERCISE_V3_COUNTS.WORD_ORDER_PUZZLES}`,
      );
    }
    for (let i = 0; i < pack.word_order_puzzles.length; i += 1) {
      const p = pack.word_order_puzzles[i];
      if (
        !p ||
        !Array.isArray(p.tokens_answer) ||
        p.tokens_answer.length < 3 ||
        !Array.isArray(p.tokens_shuffled) ||
        !sameTokenMultiset(p.tokens_answer, p.tokens_shuffled)
      ) {
        errors.push(`word_order_puzzles[${i}] has invalid tokens_answer/tokens_shuffled`);
        break;
      }
    }
  }

  // 5. Extra drills (>= 5) — supports `extra_drills` array OR `variants` 5-key object
  const hasExtraArray = Array.isArray(pack.extra_drills);
  const hasVariantsObj = Boolean(
    pack.variants && typeof pack.variants === 'object' && !Array.isArray(pack.variants),
  );

  if (!hasExtraArray && !hasVariantsObj) {
    errors.push('Pack must include either extra_drills (>= 5) or variants (5 drill families)');
  } else if (hasExtraArray) {
    if (pack.extra_drills.length < EXERCISE_V3_COUNTS.EXTRA_DRILLS_MIN) {
      errors.push(
        `extra_drills count ${pack.extra_drills.length} < ${EXERCISE_V3_COUNTS.EXTRA_DRILLS_MIN}`,
      );
    }
    for (let i = 0; i < pack.extra_drills.length; i += 1) {
      const d = pack.extra_drills[i];
      if (!d || !EXTRA_DRILL_TYPE_SET.has(d.type)) {
        errors.push(`extra_drills[${i}] has unknown type: ${String(d?.type)}`);
        break;
      }
    }
  } else if (hasVariantsObj) {
    const v = pack.variants;
    const tf = v.true_false_context ?? v.true_false;
    const match = v.matching_4x4;
    const spot = v.error_spotting ?? v.spot_error;
    const audio = v.listening_choice ?? v.audio_quiz;
    const img = v.image_guess;

    let presentFamilies = 0;
    if (Array.isArray(tf) ? tf.length > 0 : Boolean(tf && typeof tf === 'object')) presentFamilies += 1;
    else errors.push('variants missing true_false_context / true_false');

    if (match && Array.isArray(match.pairs) && match.pairs.length >= 4) presentFamilies += 1;
    else errors.push('variants.matching_4x4 must contain at least 4 pairs');

    if (Array.isArray(spot) ? spot.length > 0 : Boolean(spot && typeof spot === 'object')) presentFamilies += 1;
    else errors.push('variants missing error_spotting / spot_error');

    if (Array.isArray(audio) ? audio.length > 0 : Boolean(audio && typeof audio === 'object')) presentFamilies += 1;
    else errors.push('variants missing listening_choice / audio_quiz');

    if (img && typeof img === 'object') {
      presentFamilies += 1;
      const svg = typeof img.blind_clue_svg === 'string' ? img.blind_clue_svg : '';
      if (svg) {
        if (UNSAFE_SCRIPT_RE.test(svg)) {
          errors.push('variants.image_guess.blind_clue_svg contains unsafe script/event markup');
        }
        if (isNonEmptyString(headword) && svg.includes(String(headword).trim())) {
          errors.push('variants.image_guess.blind_clue_svg must not leak target headword');
        }
      }
    } else {
      errors.push('variants missing image_guess');
    }

    if (presentFamilies < EXERCISE_V3_COUNTS.EXTRA_DRILLS_MIN) {
      errors.push(`variants families ${presentFamilies} < ${EXERCISE_V3_COUNTS.EXTRA_DRILLS_MIN}`);
    }
  }

  // Optional SVG XSS check on visual_card
  if (pack.visual_card && typeof pack.visual_card === 'object') {
    for (const key of ['illustration_svg', 'decomp_svg', 'blind_clue_svg']) {
      const svg = pack.visual_card[key];
      if (typeof svg === 'string' && UNSAFE_SCRIPT_RE.test(svg)) {
        errors.push(`visual_card.${key} contains unsafe script/event markup`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
