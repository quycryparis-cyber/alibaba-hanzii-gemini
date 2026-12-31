/**
 * Tier 1 + Tier 2 (0-API-Key) — HanCidian v7.0.0 HSK 3.0 Exam Room i18n & Dynamic Content Translator
 * Pure ES Module · 0 external dependencies · Browser & Node.js compatible.
 *
 * Responsibilities:
 *  1. Complete static bilingual dictionary (`EXAM_UI_I18N`) & `examT(key, showVi, vars)` covering
 *     100% of HSK Exam Room UI chrome, ALL Listening Audio Controls, Part titles/instructions,
 *     Writing 2-phase controls, Scorecard, 4-criteria Rubric & Anti-Gaming flags.
 *  2. Dynamic Chinese -> Vietnamese batch translator (`translateExamTextsBatch`, `getCachedExamTranslation`)
 *     backed by an LRU cache (15 exams / 3,000 strings), Cloudflare Edge Worker `/api/translate`
 *     (`POST` with `{ direction: 'zh-vi', items: [...] }`, chunked <= 12 items for strict 1:1 parity),
 *     and instant 0ms offline fallback via `autoTranslateText(..., { direction: 'zh-vi', forceOffline: true })`.
 *  3. Clean display-preference subscription bridge (`subscribeExamDisplayPrefs`) so the Exam Room
 *     reacts to global Vietnamese/Pinyin toggles while keeping the default exam view 100% pure Chinese.
 */

import { resolveEffectiveTranslateUrl } from '../core/runtime_config.js';
import { autoTranslateText } from './auto_translate_engine.js';
import { getDisplayPrefs, subscribeDisplayPrefs } from './display_prefs.js';

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const STRUCTURED_PY_RE = /\{\{py:[^}]*\}\}/g;

export const EXAM_TRANS_MAX_EXAMS = 15;
export const EXAM_TRANS_MAX_STRINGS = 3000;
export const EXAM_TRANS_BATCH_CHUNK_SIZE = 12;

// =============================================================================
// 1. COMPLETE STATIC BILINGUAL DICTIONARY (100% Exam Room & Audio Controls)
// =============================================================================
export const EXAM_UI_I18N = Object.freeze({
  // --- Timer Bar & Top Navigation ---
  back_to_library: Object.freeze({
    zh: '← 返回',
    vi: '← Quay lại',
  }),
  exam_title: Object.freeze({
    zh: 'HSK 3.0 {level}级 模拟试卷 #{no}',
    vi: 'Đề thi thử HSK 3.0 Cấp {level} · Đề số {no}',
  }),
  timer_paused_suffix: Object.freeze({
    zh: '（已暂停）',
    vi: ' (Đã tạm dừng)',
  }),
  pause_timer: Object.freeze({
    zh: '⏸ 暂停',
    vi: '⏸ Tạm dừng',
  }),
  resume_timer: Object.freeze({
    zh: '▶ 继续',
    vi: '▶ Tiếp tục',
  }),
  submit_exam: Object.freeze({
    zh: '✓ 交卷',
    vi: '✓ Nộp bài',
  }),
  retry_exam: Object.freeze({
    zh: '↺ 再做一套',
    vi: '↺ Làm đề khác',
  }),
  reset_exam: Object.freeze({
    zh: '↺ 重新作答',
    vi: '↺ Làm lại đề này',
  }),
  next_exam: Object.freeze({
    zh: '➡ 再做一套（第{no}套）',
    vi: '➡ Làm đề khác (Đề {no})',
  }),
  toggle_vi_btn: Object.freeze({
    zh: '🌐 显示越南语',
    vi: '🌐 Ẩn Tiếng Việt (Thuần Trung)',
  }),

  // --- Section Tabs, Step Nav & Answer Sheet ---
  tab_listening: Object.freeze({
    zh: '一、听力 ({done}/{total})',
    vi: 'I. Nghe ({done}/{total})',
  }),
  tab_reading: Object.freeze({
    zh: '二、阅读 ({done}/{total})',
    vi: 'II. Đọc ({done}/{total})',
  }),
  tab_writing: Object.freeze({
    zh: '三、书写 ({done}/{total})',
    vi: 'III. Viết ({done}/{total})',
  }),
  nav_to_reading: Object.freeze({
    zh: '二、阅读 →',
    vi: 'II. Đọc →',
  }),
  nav_back_listening: Object.freeze({
    zh: '← 一、听力',
    vi: '← I. Nghe',
  }),
  nav_to_writing: Object.freeze({
    zh: '三、书写 →',
    vi: 'III. Viết →',
  }),
  nav_back_reading: Object.freeze({
    zh: '← 二、阅读',
    vi: '← II. Đọc',
  }),
  answer_sheet: Object.freeze({
    zh: '答题卡',
    vi: 'Phiếu trả lời',
  }),
  done_count: Object.freeze({
    zh: '已答：{done}/{total}',
    vi: 'Đã làm: {done}/{total}',
  }),
  question_num: Object.freeze({
    zh: '第{num}题',
    vi: 'Câu {num}',
  }),
  section_listening_count: Object.freeze({
    zh: '一、听力 ({count})',
    vi: 'I. Nghe ({count})',
  }),
  section_reading_count: Object.freeze({
    zh: '二、阅读 ({count})',
    vi: 'II. Đọc ({count})',
  }),
  section_writing_count: Object.freeze({
    zh: '三、书写 ({count})',
    vi: 'III. Viết ({count})',
  }),
  section_short_listening: Object.freeze({
    zh: '听力',
    vi: 'Nghe',
  }),
  section_short_reading: Object.freeze({
    zh: '阅读',
    vi: 'Đọc',
  }),
  section_short_writing: Object.freeze({
    zh: '书写',
    vi: 'Viết',
  }),

  // --- EVERY Listening Audio Control ---
  voice_label_default: Object.freeze({
    zh: '🎙️ AI双语音（女晓晓 · 男云希）',
    vi: '🎙️ Giọng đôi AI (Nữ Xiaoxiao · Nam Yunxi)',
  }),
  voice_label_pair: Object.freeze({
    zh: '🎙️ AI双语音（女{female} · 男{male}）',
    vi: '🎙️ Giọng đôi AI (Nữ {female} · Nam {male})',
  }),
  official_speed_badge: Object.freeze({
    zh: '官方语速',
    vi: 'Tốc độ chuẩn',
  }),
  speed_badge: Object.freeze({
    zh: '语速：{speed}×',
    vi: 'Tốc độ: {speed}×',
  }),
  speed_badge_official: Object.freeze({
    zh: '官方语速 · 语速：{speed}×',
    vi: 'Tốc độ chuẩn · Tốc độ: {speed}×',
  }),
  read_times_2: Object.freeze({
    zh: '读两遍',
    vi: 'Đọc 2 lượt',
  }),
  read_times_1: Object.freeze({
    zh: '读一遍',
    vi: 'Đọc 1 lượt',
  }),
  read_times_n: Object.freeze({
    zh: '读{n}遍',
    vi: 'Đọc {n} lượt',
  }),
  mode_exit_real: Object.freeze({
    zh: '🔓 退出真实考试模式',
    vi: '🔓 Chế độ luyện nghe tự do',
  }),
  mode_back_real: Object.freeze({
    zh: '🔒 返回真实考试模式',
    vi: '🔒 Về chế độ thi thật',
  }),
  btn_start_listening: Object.freeze({
    zh: '▶ 开始听力考试',
    vi: '▶ Bắt đầu thi Nghe',
  }),
  btn_start_free_practice: Object.freeze({
    zh: '▶ 开始听力考试',
    vi: '▶ Bắt đầu luyện nghe tự do',
  }),
  btn_pause_listening: Object.freeze({
    zh: '⏸ 暂停听力',
    vi: '⏸ Tạm dừng Nghe',
  }),
  btn_resume_listening: Object.freeze({
    zh: '▶ 继续听力',
    vi: '▶ Tiếp tục Nghe',
  }),
  btn_stop_listening: Object.freeze({
    zh: '⏹ 停止',
    vi: '⏹ Dừng phát',
  }),
  btn_prev_q: Object.freeze({
    zh: '⏮ 上一题',
    vi: '⏮ Câu trước',
  }),
  btn_seek_back_5: Object.freeze({
    zh: '⏪ -5秒',
    vi: '⏪ Tua lùi 5 giây',
  }),
  btn_seek_fwd_5: Object.freeze({
    zh: '⏩ +5秒',
    vi: '⏩ Tua tới 5 giây',
  }),
  btn_next_q: Object.freeze({
    zh: '⏭ 下一题',
    vi: '⏭ Câu sau',
  }),
  jump_intro: Object.freeze({
    zh: '开场音乐与导语',
    vi: 'Nhạc dạo & Hướng dẫn mở đầu',
  }),
  jump_question: Object.freeze({
    zh: '第{num}题',
    vi: 'Câu {num}',
  }),
  aria_audio_pos: Object.freeze({
    zh: '音频位置',
    vi: 'Vị trí âm thanh',
  }),
  aria_jump_q: Object.freeze({
    zh: '选择题目位置',
    vi: 'Chọn câu muốn nghe',
  }),
  aria_speed_slider: Object.freeze({
    zh: '播放速度',
    vi: 'Tốc độ phát âm thanh',
  }),
  speed_bar_label: Object.freeze({
    zh: '⏩ 播放速度 (0.5×–2.0×)：',
    vi: '⏩ Tốc độ âm thanh (0.5×–2.0×):',
  }),
  btn_reset_speed: Object.freeze({
    zh: '恢复标准语速',
    vi: 'Về tốc độ chuẩn',
  }),

  // --- Phase Status Badges ---
  phase_ready: Object.freeze({
    zh: '准备就绪 · 点击“开始听力考试”',
    vi: 'Sẵn sàng · Nhấn "Bắt đầu thi Nghe"',
  }),
  phase_prelude: Object.freeze({
    zh: '开场音乐',
    vi: 'Nhạc dạo đầu',
  }),
  phase_intro: Object.freeze({
    zh: '考试导语',
    vi: 'Lời chào mở đầu (Nữ → Nam)',
  }),
  phase_question: Object.freeze({
    zh: '第{num}题 · {speaker}',
    vi: 'Câu {num} · {speaker}',
  }),
  phase_question_pass: Object.freeze({
    zh: '第{num}题 · {speaker} · 第{pass}遍',
    vi: 'Câu {num} · {speaker} · Lượt {pass}',
  }),
  phase_pause: Object.freeze({
    zh: '第{num}题 · 答题时间（{sec}秒）',
    vi: 'Câu {num} · Thời gian chọn đáp án ({sec} giây)',
  }),
  phase_ending: Object.freeze({
    zh: '听力结束',
    vi: 'Kết thúc phần Nghe',
  }),
  phase_done: Object.freeze({
    zh: '听力结束',
    vi: 'Kết thúc phần Nghe',
  }),

  // --- Speaker Labels & Transcript ---
  speaker_F: Object.freeze({
    zh: '女声',
    vi: 'Giọng Nữ',
  }),
  speaker_M: Object.freeze({
    zh: '男声',
    vi: 'Giọng Nam',
  }),
  speaker_N: Object.freeze({
    zh: '播音',
    vi: 'Phát thanh',
  }),
  speaker_default: Object.freeze({
    zh: '播放中',
    vi: 'Đang phát',
  }),
  turn_F: Object.freeze({
    zh: '女：',
    vi: 'Nữ:',
  }),
  turn_M: Object.freeze({
    zh: '男：',
    vi: 'Nam:',
  }),
  turn_Q: Object.freeze({
    zh: '问：',
    vi: 'Hỏi:',
  }),
  turn_N: Object.freeze({
    zh: '播音：',
    vi: 'Phát thanh:',
  }),

  // --- Question Actions & Options ---
  btn_replay_q: Object.freeze({
    zh: '🔊 重听本题',
    vi: '🔊 Nghe lại câu này',
  }),
  btn_replaying: Object.freeze({
    zh: '🔊 播放中…',
    vi: '🔊 Đang phát…',
  }),
  btn_show_transcript: Object.freeze({
    zh: '📄 查看听力原文',
    vi: '📄 Xem lời thoại (Transcript)',
  }),
  btn_hide_transcript: Object.freeze({
    zh: '📄 隐藏听力原文',
    vi: '📄 Ẩn lời thoại',
  }),
  tf_true: Object.freeze({
    zh: '对',
    vi: 'Đúng',
  }),
  tf_false: Object.freeze({
    zh: '错',
    vi: 'Sai',
  }),
  badge_correct: Object.freeze({
    zh: '✓ 正确',
    vi: '✓ Đúng',
  }),
  badge_wrong: Object.freeze({
    zh: '✗ 错误',
    vi: '✗ Sai',
  }),
  ref_answer_prefix: Object.freeze({
    zh: '参考答案：',
    vi: 'Đáp án đúng: ',
  }),
  ref_answer_correct_prefix: Object.freeze({
    zh: '✓ 正确 · 参考答案：',
    vi: '✓ Đúng · Đáp án chuẩn: ',
  }),
  ref_answer_wrong_prefix: Object.freeze({
    zh: '✗ 参考答案：',
    vi: '✗ Đáp án chuẩn: ',
  }),
  ref_correction_prefix: Object.freeze({
    zh: '参考改法：',
    vi: 'Gợi ý sửa câu: ',
  }),
  your_answer_prefix: Object.freeze({
    zh: '您的作答：',
    vi: 'Bài làm của bạn: ',
  }),
  unanswered: Object.freeze({
    zh: '（未作答）',
    vi: '(Chưa trả lời)',
  }),
  see_sample: Object.freeze({
    zh: '（见参考范文）',
    vi: '(Xem bài văn mẫu)',
  }),

  // --- Writing Controls & HSK 6 Suoxie 2-Phase ---
  wo_placeholder: Object.freeze({
    zh: '请依次点击下方词语连词成句…',
    vi: 'Hãy bấm lần lượt các từ bên dưới để sắp xếp thành câu…',
  }),
  wo_input_placeholder: Object.freeze({
    zh: '点击上方词语或直接输入完整句子…',
    vi: 'Bấm các từ phía trên hoặc gõ trực tiếp câu hoàn chỉnh…',
  }),
  btn_undo: Object.freeze({
    zh: '↶ 撤销',
    vi: '↶ Hoàn tác',
  }),
  btn_reset: Object.freeze({
    zh: '↺ 重置',
    vi: '↺ Làm lại',
  }),
  pinyin_badge: Object.freeze({
    zh: '拼音：{py}',
    vi: 'Pinyin: {py}',
  }),
  hanzi_write_placeholder: Object.freeze({
    zh: '请输入汉字（{count}字）…',
    vi: 'Nhập chữ Hán ({count} chữ)…',
  }),
  hanzi_write_counter: Object.freeze({
    zh: '已输入：{n} / {target} 字',
    vi: 'Đã nhập: {n} / {target} chữ',
  }),
  kw_badge_prefix: Object.freeze({
    zh: '词语：',
    vi: 'Từ khóa: ',
  }),
  kw_placeholder: Object.freeze({
    zh: '请用“{kw}”写一个完整的句子（不少于{min}个汉字）…',
    vi: 'Hãy viết một câu hoàn chỉnh với từ "{kw}" (tối thiểu {min} chữ Hán)…',
  }),
  kw_counter: Object.freeze({
    zh: '字数：{n}（不少于 {min} 字）',
    vi: 'Số chữ: {n} (tối thiểu {min} chữ)',
  }),
  kw_included: Object.freeze({
    zh: '✓ 已包含“{kw}”',
    vi: '✓ Đã có từ "{kw}"',
  }),
  kw_missing: Object.freeze({
    zh: '待包含“{kw}”',
    vi: 'Cần dùng từ "{kw}"',
  }),
  score_label: Object.freeze({
    zh: '得分：{score}/100',
    vi: 'Điểm: {score}/100',
  }),
  ref_sentence_prefix: Object.freeze({
    zh: ' · 参考例句：',
    vi: ' · Câu mẫu tham khảo: ',
  }),
  essay80_badge: Object.freeze({
    zh: '约80字（70–110字）',
    vi: 'Khoảng 80 chữ (70–110 chữ)',
  }),
  essay80_required_kw: Object.freeze({
    zh: '必用词语：',
    vi: 'Từ bắt buộc dùng:',
  }),
  essay80_placeholder: Object.freeze({
    zh: '请写一段80字左右的短文（推荐 70–110 字）…',
    vi: 'Viết đoạn văn khoảng 80 chữ Hán (khuyến nghị 70–110 chữ)…',
  }),
  essay80_counter: Object.freeze({
    zh: '字数：{n} / 80（推荐 70–110 字）',
    vi: 'Số chữ: {n} / 80 (khuyến nghị 70–110 chữ)',
  }),
  essay80_short: Object.freeze({
    zh: '还差约 {diff} 字',
    vi: 'Còn thiếu khoảng {diff} chữ',
  }),
  essay80_ok: Object.freeze({
    zh: '✓ 字数符合要求',
    vi: '✓ Độ dài đạt yêu cầu',
  }),
  essay80_over: Object.freeze({
    zh: '略超推荐字数（> 110字）',
    vi: 'Hơi vượt độ dài khuyến nghị (> 110 chữ)',
  }),
  essay80_kw_hit: Object.freeze({
    zh: ' · 关键词 {hit}/{total}',
    vi: ' · Từ khóa {hit}/{total}',
  }),
  writing_score_line: Object.freeze({
    zh: '书写得分：{score} / 100',
    vi: 'Điểm phần Viết: {score} / 100',
  }),
  suoxie_phase_read: Object.freeze({
    zh: '第一阶段：阅读原文（10分钟）',
    vi: 'Giai đoạn 1: Đọc bài gốc (10 phút)',
  }),
  suoxie_phase_write: Object.freeze({
    zh: '第二阶段：缩写（35分钟）',
    vi: 'Giai đoạn 2: Viết tóm tắt (35 phút)',
  }),
  suoxie_read_timer: Object.freeze({
    zh: '⏱ 剩余阅读时间：{clock}',
    vi: '⏱ Thời gian đọc còn lại: {clock}',
  }),
  suoxie_to_write_top: Object.freeze({
    zh: '✍️ 隐藏原文，开始缩写 →',
    vi: '✍️ Ẩn bài gốc, bắt đầu tóm tắt →',
  }),
  suoxie_to_write_bottom: Object.freeze({
    zh: '✍️ 阅读完毕 — 隐藏原文并开始缩写（约400字）',
    vi: '✍️ Đã đọc xong — Ẩn bài gốc và bắt đầu tóm tắt (~400 chữ)',
  }),
  suoxie_masked_notice: Object.freeze({
    zh: '🔒 原文（{chars} 字）已按 HSK 6 缩写规定隐藏。',
    vi: '🔒 Bài gốc ({chars} chữ) đã được ẩn theo đúng quy định thi tóm tắt HSK 6.',
  }),
  suoxie_peek_hide: Object.freeze({
    zh: '🙈 隐藏原文',
    vi: '🙈 Ẩn bài gốc',
  }),
  suoxie_peek_show: Object.freeze({
    zh: '👁 查看原文（练习模式）',
    vi: '👁 Xem lại bài gốc (chế độ luyện tập)',
  }),
  suoxie_placeholder: Object.freeze({
    zh: '第一行：自拟短文标题（不加句号）\n第二行起：请用自己的语言将原文缩写成400字左右的短文（推荐 320–460 字，分2–3段）…',
    vi: 'Dòng 1: Tự đặt tiêu đề ngắn gọn (không dấu chấm)\nTừ dòng 2: Tóm tắt bài gốc bằng lời văn của bạn (~400 chữ Hán, khuyến nghị 320–460 chữ, chia 2–3 đoạn)…',
  }),
  suoxie_counter: Object.freeze({
    zh: '字数：{n} / 400（推荐 320–460 字）',
    vi: 'Số chữ: {n} / 400 (khuyến nghị 320–460 chữ)',
  }),
  suoxie_ok: Object.freeze({
    zh: '✓ 字数符合缩写要求',
    vi: '✓ Độ dài đạt yêu cầu bài tóm tắt',
  }),
  suoxie_over: Object.freeze({
    zh: '略超推荐字数（{n} > 460）',
    vi: 'Hơi vượt độ dài khuyến nghị ({n} > 460)',
  }),
  suoxie_score_line: Object.freeze({
    zh: '缩写得分：{score} / 100',
    vi: 'Điểm viết tóm tắt: {score} / 100',
  }),

  // --- Scorecard, 4-Criteria Rubric & Anti-Gaming Flags ---
  result_pass_kicker: Object.freeze({
    zh: '🎉 合格（>= 180）',
    vi: '🎉 ĐẠT CHUẨN (>= 180)',
  }),
  result_fail_kicker: Object.freeze({
    zh: '💪 未达标（< 180）',
    vi: '💪 CHƯA ĐẠT (< 180)',
  }),
  result_total: Object.freeze({
    zh: '总分：{score} / 300',
    vi: 'Tổng điểm: {score} / 300',
  }),
  result_obj_summary: Object.freeze({
    zh: '客观题正确：{correct}/{total} 题 · 合格标准：>= {passScore} / 300',
    vi: 'Trắc nghiệm đúng: {correct}/{total} câu · Ngưỡng đạt: >= {passScore} / 300',
  }),
  box_listening: Object.freeze({
    zh: '听力：{score} / 100',
    vi: 'Nghe: {score} / 100',
  }),
  box_reading: Object.freeze({
    zh: '阅读：{score} / 100',
    vi: 'Đọc: {score} / 100',
  }),
  box_writing: Object.freeze({
    zh: '书写：{score} / 100',
    vi: 'Viết: {score} / 100',
  }),
  box_total: Object.freeze({
    zh: '总分：{score} / 300',
    vi: 'Tổng điểm: {score} / 300',
  }),
  box_item_stat: Object.freeze({
    zh: '正确 {correct}/{total} 题 · 每题 {perQ} 分',
    vi: 'Đúng {correct}/{total} câu · {perQ} điểm/câu',
  }),
  box_writing_sub: Object.freeze({
    zh: '书写评分（满分 100 分）',
    vi: 'Chấm điểm kỹ năng Viết (thang 100)',
  }),
  box_pass_badge: Object.freeze({
    zh: '合格 >= 180 ✓',
    vi: 'Đạt chuẩn >= 180 ✓',
  }),
  box_fail_badge: Object.freeze({
    zh: '未达标 < 180',
    vi: 'Chưa đạt < 180',
  }),
  rubric_heading: Object.freeze({
    zh: '✍️ 书写评分细则（四项标准与防作弊检测）',
    vi: '✍️ Chi tiết chấm điểm Viết (4 tiêu chí & phát hiện gian lận)',
  }),
  task_suoxie: Object.freeze({
    zh: '缩写（约400字）',
    vi: 'Viết tóm tắt (~400 chữ)',
  }),
  task_essay80: Object.freeze({
    zh: '短文（约80字）',
    vi: 'Viết đoạn văn (~80 chữ)',
  }),
  task_sentence: Object.freeze({
    zh: '看词造句',
    vi: 'Đặt câu với từ khóa',
  }),
  rubric_score_badge: Object.freeze({
    zh: '{score} / 100 分 · {chars} 字',
    vi: '{score} / 100 điểm · {chars} chữ',
  }),
  rubric_suoxie_1: Object.freeze({
    zh: '1. 核心要点：{v}/45',
    vi: '1. Ý chính cốt lõi: {v}/45',
  }),
  rubric_suoxie_2: Object.freeze({
    zh: '2. 字数（320–460）：{v}/20',
    vi: '2. Độ dài (320–460 chữ): {v}/20',
  }),
  rubric_suoxie_3: Object.freeze({
    zh: '3. 标题与结构：{v}/15',
    vi: '3. Tiêu đề & bố cục: {v}/15',
  }),
  rubric_suoxie_4: Object.freeze({
    zh: '4. 连贯与词汇：{v}/20',
    vi: '4. Mạch lạc & từ vựng: {v}/20',
  }),
  rubric_essay_1: Object.freeze({
    zh: '1. 关键词/要点：{v}/40',
    vi: '1. Từ khóa & ý chính: {v}/40',
  }),
  rubric_essay_2: Object.freeze({
    zh: '2. 字数（70–110）：{v}/20',
    vi: '2. Độ dài (70–110 chữ): {v}/20',
  }),
  rubric_essay_3: Object.freeze({
    zh: '3. 句式与词汇：{v}/20',
    vi: '3. Cấu trúc câu & từ vựng: {v}/20',
  }),
  rubric_essay_4: Object.freeze({
    zh: '4. 关联词与语法：{v}/20',
    vi: '4. Từ nối & ngữ pháp: {v}/20',
  }),
  rubric_copy_ratio: Object.freeze({
    zh: '原文重合率：{pct}%',
    vi: 'Tỷ lệ trùng bài gốc: {pct}%',
  }),
  btn_show_sample: Object.freeze({
    zh: '📖 查看参考范文',
    vi: '📖 Xem bài văn mẫu',
  }),
  btn_hide_sample: Object.freeze({
    zh: '🙈 隐藏参考范文',
    vi: '🙈 Ẩn bài văn mẫu',
  }),
  review_heading: Object.freeze({
    zh: '📋 答题详情与参考答案',
    vi: '📋 Chi tiết bài làm & Đáp án tham khảo',
  }),
  review_all: Object.freeze({
    zh: '全部 ({count})',
    vi: 'Tất cả ({count})',
  }),
  review_wrong: Object.freeze({
    zh: '错题 ({count})',
    vi: 'Câu sai ({count})',
  }),
  review_perfect: Object.freeze({
    zh: '🎉 全部正确，没有错题！',
    vi: '🎉 Xuất sắc! Đúng toàn bộ, không có câu sai!',
  }),
  flag_EMPTY: Object.freeze({
    zh: '未输入有效作答内容。',
    vi: 'Chưa nhập nội dung bài làm hợp lệ.',
  }),
  flag_REPETITION_PASTE_CAP_25: Object.freeze({
    zh: '防作弊检测（A项）：检测到异常重复粘贴片段，书写最高限分 25 / 100。',
    vi: 'Cảnh báo chống gian lận (Mục A): Phát hiện lặp đoạn/dán lặp bất thường, điểm Viết bị giới hạn tối đa 25 / 100.',
  }),
  flag_VERBATIM_COPY_CAP_40: Object.freeze({
    zh: '防作弊检测（B项）：原文照抄率超过 75%，缩写最高限分 40 / 100。',
    vi: 'Cảnh báo chống gian lận (Mục B): Chép nguyên văn bài gốc trên 75%, điểm tóm tắt giới hạn tối đa 40 / 100.',
  }),
  flag_PARTIAL_COPY_PENALTY_20: Object.freeze({
    zh: '防作弊检测（B项）：原文照抄率处于 50%–75%，扣减 20 分。',
    vi: 'Cảnh báo chống gian lận (Mục B): Chép nguyên văn bài gốc từ 50%–75%, bị trừ 20 điểm.',
  }),
  flag_DEFAULT: Object.freeze({
    zh: '防作弊检测提示',
    vi: 'Cảnh báo kiểm tra tính trung thực bài viết',
  }),
  wf_empty: Object.freeze({
    zh: '未作答。',
    vi: 'Chưa làm bài.',
  }),
  wf_hanzi_count: Object.freeze({
    zh: '汉字数：{hz} 字',
    vi: 'Số chữ Hán: {hz} chữ',
  }),
  wf_points: Object.freeze({
    zh: '要点/关键词覆盖：{cov}/{tot}',
    vi: 'Độ phủ ý chính/từ khóa: {cov}/{tot}',
  }),
  wf_copy_ratio: Object.freeze({
    zh: '原文重合率：{pct}%',
    vi: 'Tỷ lệ trùng bài gốc: {pct}%',
  }),
  wf_pass: Object.freeze({
    zh: '评价：达标 ✓',
    vi: 'Đánh giá: Đạt yêu cầu ✓',
  }),
  wf_improve: Object.freeze({
    zh: '评价：建议继续完善结构与关键词覆盖。',
    vi: 'Đánh giá: Nên bổ sung thêm bố cục và từ khóa cho đầy đủ hơn.',
  }),
  toast_pass: Object.freeze({
    zh: '合格',
    vi: 'Đạt chuẩn',
  }),
  toast_fail: Object.freeze({
    zh: '未达标',
    vi: 'Chưa đạt',
  }),
  translating_hint: Object.freeze({
    zh: '',
    vi: 'Đang dịch…',
  }),
});

export const PART_TITLE_I18N = Object.freeze({
  '第一部分': 'Phần 1',
  '第二部分': 'Phần 2',
  '第三部分': 'Phần 3',
  '第四部分': 'Phần 4',
});

export const PART_INSTRUCTION_I18N = Object.freeze({
  '判断对错': 'Nghe và phán đoán Đúng / Sai',
  '根据听到的句子选择正确答案': 'Nghe câu và chọn đáp án đúng',
  '根据听到的对话选择正确答案': 'Nghe hội thoại và chọn đáp án đúng',
  '根据听到的对话或短文选择正确答案': 'Nghe hội thoại hoặc đoạn văn và chọn đáp án đúng',
  '根据听到的长对话或短文选择正确答案': 'Nghe hội thoại dài hoặc đoạn văn và chọn đáp án đúng',
  '根据听到的短文选择与内容相符的一项': 'Nghe đoạn văn và chọn phương án khớp với nội dung',
  '根据听到的访谈选择正确答案': 'Nghe bài phỏng vấn và chọn đáp án đúng',
  '根据听到的讲座或短文选择正确答案': 'Nghe bài giảng hoặc đoạn văn và chọn đáp án đúng',
  '根据句子选择正确的回答': 'Chọn câu trả lời phù hợp với câu cho sẵn',
  '根据句子选择匹配的回应': 'Chọn câu phản hồi khớp với câu cho sẵn',
  '选词填空': 'Chọn từ điền vào chỗ trống',
  '根据对话选择正确答案': 'Đọc hội thoại và chọn đáp án đúng',
  '根据短文选择正确答案': 'Đọc đoạn văn và chọn đáp án đúng',
  '根据短文选择与内容一致的一项': 'Đọc đoạn văn và chọn phương án khớp với nội dung',
  '排列顺序': 'Sắp xếp thứ tự câu (A · B · C)',
  '选出下列四个句子中有语病的一项': 'Chọn câu có lỗi ngữ pháp trong 4 câu sau',
  '选句填空': 'Chọn câu điền vào chỗ trống trong đoạn văn',
  '连词成句': 'Sắp xếp từ thành câu hoàn chỉnh',
  '看拼音写汉字': 'Nhìn Pinyin viết chữ Hán',
  '根据语境选填词语': 'Điền chữ/từ phù hợp theo ngữ cảnh',
  '看词造句': 'Đặt câu với từ cho sẵn',
  '根据所给词语写一段80字左右的短文': 'Viết đoạn văn khoảng 80 chữ dùng các từ cho sẵn',
  '缩写': 'Đọc bài gốc (10 phút) và viết tóm tắt (~400 chữ trong 35 phút)',
});

const STATIC_SHORTCUT_TRANSLATIONS = Object.freeze({
  '对': 'Đúng',
  '错': 'Sai',
  ...PART_TITLE_I18N,
  ...PART_INSTRUCTION_I18N,
});

/**
 * Interpolate a key from `EXAM_UI_I18N` in pure Chinese (`showVi === false`) or Vietnamese (`showVi === true`).
 */
export function examT(key, showVi = false, vars = null) {
  const entry = EXAM_UI_I18N[key];
  if (!entry) return String(key ?? '');
  const tpl = showVi ? entry.vi : entry.zh;
  if (!vars || typeof vars !== 'object') return tpl;
  return tpl.replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, k) =>
    Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null
      ? String(vars[k])
      : '',
  );
}

export function formatExamTitle(exam, showVi = false) {
  if (!exam) return '';
  if (!showVi) {
    return exam.title_cn || examT('exam_title', false, { level: exam.level, no: exam.examNo });
  }
  return examT('exam_title', true, { level: exam.level, no: exam.examNo });
}

export function translatePartTitle(rawCn, partNum, showVi = false) {
  const cn = String(rawCn || `第${partNum || 1}部分`).trim();
  if (!showVi) return cn;
  if (PART_TITLE_I18N[cn]) return `${PART_TITLE_I18N[cn]} (${cn})`;
  return `Phần ${partNum || 1} (${cn})`;
}

export function translatePartInstruction(rawCn, showVi = false) {
  const cn = String(rawCn || '').trim();
  if (!cn || !showVi) return cn;
  return PART_INSTRUCTION_I18N[cn] || cn;
}

export function translateAntiGamingFlag(flag, showVi = false) {
  const key = `flag_${String(flag || '')}`;
  if (Object.prototype.hasOwnProperty.call(EXAM_UI_I18N, key)) {
    return examT(key, showVi);
  }
  return examT('flag_DEFAULT', showVi);
}

export function formatReadTimesLabel(readTimes, showVi = false) {
  const n = Number(readTimes) || 1;
  if (n === 2) return examT('read_times_2', showVi);
  if (n === 1) return examT('read_times_1', showVi);
  return examT('read_times_n', showVi, { n });
}

// =============================================================================
// 2. LRU CACHE (15 EXAMS / 3,000 STRINGS) + DYNAMIC BATCH TRANSLATOR
// =============================================================================
const translationLru = new Map(); // normalizedCn -> { vi: string, quality: 'online'|'offline', examId: string }
const examKeyLru = new Map(); // examId -> Set<normalizedCn>

export function normalizeExamSourceText(rawText) {
  return String(rawText ?? '')
    .replace(STRUCTURED_PY_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function touchExamKey(examId, cnKey) {
  const id = String(examId || '_default');
  let set = examKeyLru.get(id);
  if (set) {
    examKeyLru.delete(id);
  } else {
    set = new Set();
  }
  set.add(cnKey);
  examKeyLru.set(id, set);

  while (examKeyLru.size > EXAM_TRANS_MAX_EXAMS) {
    const oldestExamId = examKeyLru.keys().next().value;
    const oldestSet = examKeyLru.get(oldestExamId);
    examKeyLru.delete(oldestExamId);
    if (oldestSet) {
      for (const k of oldestSet) {
        const rec = translationLru.get(k);
        if (rec && rec.examId === oldestExamId) {
          translationLru.delete(k);
        }
      }
    }
  }
}

function setCachedTranslation(cnKey, viText, quality = 'offline', examId = '_default') {
  const key = normalizeExamSourceText(cnKey);
  const vi = String(viText || '').trim();
  if (!key || !vi) return;

  const existing = translationLru.get(key);
  // Never downgrade an online translation to an offline gloss
  if (existing && existing.quality === 'online' && quality !== 'online') {
    translationLru.delete(key);
    translationLru.set(key, existing);
    return;
  }

  if (existing) translationLru.delete(key);
  translationLru.set(key, { vi, quality, examId: String(examId || '_default') });
  touchExamKey(examId, key);

  while (translationLru.size > EXAM_TRANS_MAX_STRINGS) {
    const oldestKey = translationLru.keys().next().value;
    translationLru.delete(oldestKey);
  }
}

/**
 * Synchronous LRU lookup for cached Vietnamese translation of an HSK exam string.
 * Returns empty string `''` on cache miss.
 */
export function getCachedExamTranslation(cnText) {
  const key = normalizeExamSourceText(cnText);
  if (!key) return '';
  if (Object.prototype.hasOwnProperty.call(STATIC_SHORTCUT_TRANSLATIONS, key)) {
    return STATIC_SHORTCUT_TRANSLATIONS[key];
  }
  const hit = translationLru.get(key);
  if (!hit) return '';
  // Refresh LRU recency
  translationLru.delete(key);
  translationLru.set(key, hit);
  return hit.vi;
}

export function hasOnlineExamTranslation(cnText) {
  const key = normalizeExamSourceText(cnText);
  if (!key) return false;
  if (Object.prototype.hasOwnProperty.call(STATIC_SHORTCUT_TRANSLATIONS, key)) return true;
  const hit = translationLru.get(key);
  return Boolean(hit && hit.quality === 'online');
}

export function clearExamTranslationCache() {
  translationLru.clear();
  examKeyLru.clear();
}

export function getExamTranslationCacheStats() {
  return {
    strings: translationLru.size,
    exams: examKeyLru.size,
    maxStrings: EXAM_TRANS_MAX_STRINGS,
    maxExams: EXAM_TRANS_MAX_EXAMS,
  };
}

function isNavigatorOnline() {
  if (typeof navigator === 'undefined') return true;
  if (typeof navigator.onLine === 'boolean') return navigator.onLine;
  return true;
}

async function fetchBatchWithTimeout(url, body, timeoutMs, fetchImpl) {
  const fnFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : typeof fetch === 'function'
        ? fetch
        : null;
  if (!fnFetch) return null;

  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), Math.max(1500, Number(timeoutMs) || 8500)) : null;
  try {
    const resp = await fnFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(ac ? { signal: ac.signal } : {}),
    });
    if (!resp || !resp.ok) return null;
    const data = await resp.json();
    if (!data || !data.ok || !Array.isArray(data.translations)) return null;
    return data.translations;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function offlineFallbackOne(cnKey, examId) {
  const cached = getCachedExamTranslation(cnKey);
  if (cached) return cached;
  try {
    const res = await autoTranslateText(cnKey, {
      direction: 'zh-vi',
      forceOffline: true,
      applyNaturalStyle: true,
    });
    const vi = String(res?.translation || '').trim();
    if (vi) {
      setCachedTranslation(cnKey, vi, 'offline', examId);
      return vi;
    }
  } catch {
    // ignore offline errors
  }
  return '';
}

/**
 * Batch-translates an array of Chinese exam strings to Vietnamese (1:1 guaranteed length).
 *
 * Strategy:
 *  - Returns static shortcuts (`对`/`错`, part titles/instructions) & cached online entries immediately.
 *  - When `forceOffline: true` or offline, translates instantly via `autoTranslateText(..., { direction: 'zh-vi', forceOffline: true })`.
 *  - When online, sends chunked `POST /api/translate` (`<= 12` items/call, `{ direction: 'zh-vi', items }`)
 *    via `resolveEffectiveTranslateUrl`, upgrading the LRU cache and invoking optional `onChunkReady(chunkMap)`.
 *  - Any failed chunk or empty item seamlessly falls back to offline `autoTranslateText`.
 *
 * @param {string[]} texts
 * @param {object} [opts] - `{ examId, workerUrl, disableDefaultWorker, forceOffline, timeoutMs, fetchImpl, onChunkReady }`
 * @returns {Promise<{ ok: boolean, translations: string[], map: Map<string, string>, source: string, chunkCount: number }>}
 */
export async function translateExamTextsBatch(texts = [], opts = {}) {
  const list = Array.isArray(texts) ? texts : [];
  const examId = String(opts.examId || '_default');
  const forceOffline = Boolean(opts.forceOffline);
  const onChunkReady = typeof opts.onChunkReady === 'function' ? opts.onChunkReady : null;
  const timeoutMs = Number(opts.timeoutMs) || 8500;
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : null;

  const normalizedInputs = list.map((t) => normalizeExamSourceText(t));
  const resultMap = new Map();
  const uniquePending = [];
  const seenPending = new Set();

  for (let i = 0; i < normalizedInputs.length; i += 1) {
    const key = normalizedInputs[i];
    if (!key) continue;
    if (!HANZI_RE.test(key)) {
      resultMap.set(key, '');
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(STATIC_SHORTCUT_TRANSLATIONS, key)) {
      resultMap.set(key, STATIC_SHORTCUT_TRANSLATIONS[key]);
      continue;
    }
    if (hasOnlineExamTranslation(key)) {
      resultMap.set(key, getCachedExamTranslation(key));
      continue;
    }
    if (forceOffline) {
      const existing = getCachedExamTranslation(key);
      if (existing) {
        resultMap.set(key, existing);
        continue;
      }
    }
    if (!seenPending.has(key)) {
      seenPending.add(key);
      uniquePending.push(key);
    }
  }

  let usedOnline = false;
  let usedOffline = false;
  let chunkCount = 0;

  const endpoint = resolveEffectiveTranslateUrl(opts.workerUrl || '', {
    disableDefault: Boolean(opts.disableDefaultWorker),
  });
  const canTryOnline =
    !forceOffline &&
    Boolean(endpoint) &&
    (Boolean(fetchImpl) || isNavigatorOnline());

  if (uniquePending.length > 0 && canTryOnline) {
    for (let start = 0; start < uniquePending.length; start += EXAM_TRANS_BATCH_CHUNK_SIZE) {
      const chunk = uniquePending.slice(start, start + EXAM_TRANS_BATCH_CHUNK_SIZE);
      chunkCount += 1;
      const chunkMap = new Map();
      const onlineList = await fetchBatchWithTimeout(
        endpoint,
        { direction: 'zh-vi', items: chunk },
        timeoutMs,
        fetchImpl,
      );

      if (Array.isArray(onlineList) && onlineList.length === chunk.length) {
        for (let j = 0; j < chunk.length; j += 1) {
          const srcKey = chunk[j];
          const translated = String(onlineList[j] || '').trim();
          if (translated) {
            setCachedTranslation(srcKey, translated, 'online', examId);
            resultMap.set(srcKey, translated);
            chunkMap.set(srcKey, translated);
            usedOnline = true;
          } else {
            const fb = await offlineFallbackOne(srcKey, examId);
            resultMap.set(srcKey, fb);
            if (fb) chunkMap.set(srcKey, fb);
            usedOffline = true;
          }
        }
      } else {
        for (let j = 0; j < chunk.length; j += 1) {
          const srcKey = chunk[j];
          const fb = await offlineFallbackOne(srcKey, examId);
          resultMap.set(srcKey, fb);
          if (fb) chunkMap.set(srcKey, fb);
          usedOffline = true;
        }
      }

      if (onChunkReady && chunkMap.size > 0) {
        try {
          onChunkReady(chunkMap);
        } catch {
          // isolate UI callback errors
        }
      }
    }
  } else if (uniquePending.length > 0) {
    const chunkMap = new Map();
    for (let i = 0; i < uniquePending.length; i += 1) {
      const srcKey = uniquePending[i];
      const fb = await offlineFallbackOne(srcKey, examId);
      resultMap.set(srcKey, fb);
      if (fb) chunkMap.set(srcKey, fb);
      usedOffline = true;
    }
    if (onChunkReady && chunkMap.size > 0) {
      try {
        onChunkReady(chunkMap);
      } catch {
        // isolate UI callback errors
      }
    }
  }

  const translations = normalizedInputs.map((key) => {
    if (!key) return '';
    if (resultMap.has(key)) return resultMap.get(key) || '';
    return getCachedExamTranslation(key);
  });

  const source = usedOnline
    ? 'worker_batch'
    : usedOffline
      ? 'offline_dict'
      : 'cache';

  return {
    ok: true,
    translations,
    map: resultMap,
    source,
    chunkCount,
  };
}

// =============================================================================
// 3. GLOBAL DISPLAY PREFERENCES BRIDGE FOR HSK EXAM ROOM
// =============================================================================
/**
 * Subscribes to global `display_prefs.js` changes and reports clean transitions
 * (`globalHidVi` / `globalShowedVi`) so the HSK Exam Room can stay 100% pure Chinese
 * by default while still honoring global Vietnamese show/hide clicks when inside an exam.
 */
export function subscribeExamDisplayPrefs(onChange) {
  if (typeof onChange !== 'function') return () => {};
  let lastHideVi = Boolean(getDisplayPrefs().hideVietnamese);

  return subscribeDisplayPrefs((prefs) => {
    const nextHideVi = Boolean(prefs?.hideVietnamese);
    const globalHidVi = !lastHideVi && nextHideVi;
    const globalShowedVi = lastHideVi && !nextHideVi;
    lastHideVi = nextHideVi;

    try {
      onChange({
        prefs,
        hideVi: nextHideVi,
        globalHidVi,
        globalShowedVi,
      });
    } catch {
      // isolate callback errors
    }
  });
}
