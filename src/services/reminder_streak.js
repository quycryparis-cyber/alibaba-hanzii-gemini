/**
 * Tier 1 (0-Token) — User Profile, Daily Study Streak (T2..CN) & Daily Reminder + RFC-5545 .ics
 * Pure ES Module (0 external dependencies), safe in both Browser & Node 20+.
 */

const STORAGE_KEYS = {
  PROFILE: 'alibaba_user_profile_v1',
  STREAK: 'alibaba_streak_state_v1',
  REMINDER: 'alibaba_reminder_config_v1',
};

const DEFAULT_PROFILE = Object.freeze({
  name: 'Bơ',
  avatar: '🥑',
  theme: 'dark',
});

const DEFAULT_REMINDER = Object.freeze({
  enabled: true,
  time: '20:00',
  label: 'Ôn từ sổ tay alibaba & làm bài tập tiếng Trung',
});

const WEEK_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

// Node-safe in-memory storage fallback
const memoryStore = new Map();

function readJson(key, fallback) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const raw = globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    }
  } catch {
    // fall through
  }
  return memoryStore.has(key) ? memoryStore.get(key) : fallback;
}

function writeJson(key, val) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(key, JSON.stringify(val));
      return true;
    }
  } catch {
    // fall through
  }
  memoryStore.set(key, val);
  return true;
}

export function _resetReminderStreakForTests() {
  memoryStore.clear();
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(STORAGE_KEYS.PROFILE);
      globalThis.localStorage.removeItem(STORAGE_KEYS.STREAK);
      globalThis.localStorage.removeItem(STORAGE_KEYS.REMINDER);
    }
  } catch {
    // ignore
  }
}

/**
 * Formats a Date into local YYYY-MM-DD (avoids UTC timezone shift bugs in UTC+7).
 */
export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftLocalDate(date, deltaDays) {
  const d = date instanceof Date ? date : new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays);
}

function parseDateKeyToLocal(key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function computeLongestStreak(sortedUniqueDates) {
  if (!Array.isArray(sortedUniqueDates) || sortedUniqueDates.length === 0) return 0;
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedUniqueDates.length; i += 1) {
    const prev = parseDateKeyToLocal(sortedUniqueDates[i - 1]);
    const curr = parseDateKeyToLocal(sortedUniqueDates[i]);
    if (!prev || !curr) continue;
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86400000);
    if (diffDays === 1) {
      run += 1;
      if (run > longest) longest = run;
    } else if (diffDays > 1) {
      run = 1;
    }
  }
  return longest;
}

function readRawStreak() {
  const saved = readJson(STORAGE_KEYS.STREAK, null);
  const studiedDates = Array.isArray(saved?.studied_dates)
    ? Array.from(new Set(saved.studied_dates.map(String).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)))).sort()
    : [];
  const restoredDates = Array.isArray(saved?.restored_dates)
    ? Array.from(new Set(saved.restored_dates.map(String))).sort()
    : [];
  const activities = saved?.activities && typeof saved.activities === 'object' ? { ...saved.activities } : {};
  const longestStored = Number(saved?.longest_streak) || 0;
  const computedLongest = computeLongestStreak(studiedDates);

  return {
    studied_dates: studiedDates,
    restored_dates: restoredDates,
    activities,
    longest_streak: Math.max(longestStored, computedLongest),
  };
}

/**
 * User Profile (`Bơ`, `🥑`, `dark`/`light`)
 */
export function getUserProfile() {
  const saved = readJson(STORAGE_KEYS.PROFILE, {});
  const theme = saved?.theme === 'light' ? 'light' : 'dark';
  return {
    name: String(saved?.name || DEFAULT_PROFILE.name).trim() || DEFAULT_PROFILE.name,
    avatar: String(saved?.avatar || DEFAULT_PROFILE.avatar).trim() || DEFAULT_PROFILE.avatar,
    theme,
  };
}

export function saveUserProfile({ name, avatar, theme } = {}) {
  const current = getUserProfile();
  const next = {
    name: name !== undefined ? (String(name).trim() || DEFAULT_PROFILE.name) : current.name,
    avatar: avatar !== undefined ? (String(avatar).trim() || DEFAULT_PROFILE.avatar) : current.avatar,
    theme: theme !== undefined ? (theme === 'light' ? 'light' : 'dark') : current.theme,
  };
  writeJson(STORAGE_KEYS.PROFILE, next);
  return next;
}

/**
 * Computes current streak, longest streak, 7-day Monday-to-Sunday checklist (T2..CN),
 * and whether a broken streak from yesterday can be restored.
 */
export function loadStreakState(now = new Date()) {
  const refDate = now instanceof Date ? now : new Date(now);
  const raw = readRawStreak();
  const studiedSet = new Set(raw.studied_dates);
  const todayKey = toLocalDateKey(refDate);
  const yesterdayKey = toLocalDateKey(shiftLocalDate(refDate, -1));
  const twoDaysAgoKey = toLocalDateKey(shiftLocalDate(refDate, -2));

  const studiedToday = studiedSet.has(todayKey);

  // Current streak counts consecutive days ending today (or ending yesterday if today isn't studied yet)
  let currentStreak = 0;
  let cursor = studiedToday ? refDate : studiedSet.has(yesterdayKey) ? shiftLocalDate(refDate, -1) : null;
  while (cursor && studiedSet.has(toLocalDateKey(cursor))) {
    currentStreak += 1;
    cursor = shiftLocalDate(cursor, -1);
  }

  // Monday-to-Sunday week checklist for the week containing refDate
  // JS getDay(): 0=Sun, 1=Mon, ..., 6=Sat -> Monday offset = (day + 6) % 7
  const mondayOffset = (refDate.getDay() + 6) % 7;
  const mondayDate = shiftLocalDate(refDate, -mondayOffset);

  const weekDays = WEEK_LABELS.map((label, idx) => {
    const d = shiftLocalDate(mondayDate, idx);
    const key = toLocalDateKey(d);
    return {
      label,
      date: key,
      done: studiedSet.has(key),
      is_today: key === todayKey,
      is_future: key > todayKey,
    };
  });

  const canRestore = !studiedSet.has(yesterdayKey) && studiedSet.has(twoDaysAgoKey);
  const longestStreak = Math.max(raw.longest_streak, currentStreak);
  const lastStudiedDate = raw.studied_dates.length > 0 ? raw.studied_dates[raw.studied_dates.length - 1] : null;

  return {
    current_streak: currentStreak,
    longest_streak: longestStreak,
    studied_today: studiedToday,
    can_restore: canRestore,
    today_key: todayKey,
    last_studied_date: lastStudiedDate,
    studied_dates: raw.studied_dates.slice(),
    restored_dates: raw.restored_dates.slice(),
    today_activities: Array.isArray(raw.activities[todayKey]) ? raw.activities[todayKey].slice() : [],
    week_days: weekDays,
    week_completed_count: weekDays.filter((d) => d.done).length,
  };
}

/**
 * Marks today as studied, records activity label, persists & returns updated streak state.
 */
export function markTodayStudied(activityLabel = 'homework', now = new Date()) {
  const refDate = now instanceof Date ? now : new Date(now);
  const todayKey = toLocalDateKey(refDate);
  const raw = readRawStreak();

  if (!raw.studied_dates.includes(todayKey)) {
    raw.studied_dates.push(todayKey);
    raw.studied_dates.sort();
  }

  const label = String(activityLabel || 'homework').trim() || 'homework';
  const prevActs = Array.isArray(raw.activities[todayKey]) ? raw.activities[todayKey] : [];
  if (!prevActs.includes(label)) {
    raw.activities[todayKey] = [...prevActs, label];
  }

  raw.longest_streak = Math.max(raw.longest_streak, computeLongestStreak(raw.studied_dates));
  writeJson(STORAGE_KEYS.STREAK, raw);
  return loadStreakState(refDate);
}

/**
 * Restores a missed yesterday to recover a broken streak (like Hanzii "Khôi phục chuỗi").
 */
export function restoreStreak(now = new Date()) {
  const refDate = now instanceof Date ? now : new Date(now);
  const yesterdayKey = toLocalDateKey(shiftLocalDate(refDate, -1));
  const raw = readRawStreak();

  if (raw.studied_dates.includes(yesterdayKey)) {
    const state = loadStreakState(refDate);
    return { ...state, restored: false, restored_date: null };
  }

  raw.studied_dates.push(yesterdayKey);
  raw.studied_dates.sort();
  if (!raw.restored_dates.includes(yesterdayKey)) {
    raw.restored_dates.push(yesterdayKey);
    raw.restored_dates.sort();
  }
  raw.longest_streak = Math.max(raw.longest_streak, computeLongestStreak(raw.studied_dates));
  writeJson(STORAGE_KEYS.STREAK, raw);

  const nextState = loadStreakState(refDate);
  return {
    ...nextState,
    restored: true,
    restored_date: yesterdayKey,
  };
}

function normalizeTimeHHMM(rawTime) {
  const s = String(rawTime || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return DEFAULT_REMINDER.time;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return DEFAULT_REMINDER.time;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Daily Reminder Configuration
 */
export function loadReminderConfig() {
  const saved = readJson(STORAGE_KEYS.REMINDER, {});
  return {
    enabled: saved?.enabled !== undefined ? Boolean(saved.enabled) : DEFAULT_REMINDER.enabled,
    time: normalizeTimeHHMM(saved?.time ?? DEFAULT_REMINDER.time),
    label: String(saved?.label || DEFAULT_REMINDER.label).trim() || DEFAULT_REMINDER.label,
  };
}

export function saveReminderConfig({ enabled, time, label } = {}) {
  const current = loadReminderConfig();
  const next = {
    enabled: enabled !== undefined ? Boolean(enabled) : current.enabled,
    time: time !== undefined ? normalizeTimeHHMM(time) : current.time,
    label: label !== undefined ? (String(label).trim() || DEFAULT_REMINDER.label) : current.label,
  };
  writeJson(STORAGE_KEYS.REMINDER, next);
  return next;
}

/**
 * Returns { due: boolean, message: string, ... } when reminder is enabled,
 * current local time >= configured time, and today has NOT been studied yet.
 */
export function checkDueReminder(now = new Date()) {
  const refDate = now instanceof Date ? now : new Date(now);
  const config = loadReminderConfig();
  const streak = loadStreakState(refDate);

  const [hh, mm] = config.time.split(':').map(Number);
  const targetMinutes = hh * 60 + mm;
  const nowMinutes = refDate.getHours() * 60 + refDate.getMinutes();

  const due = Boolean(config.enabled) && !streak.studied_today && nowMinutes >= targetMinutes;

  let message = '';
  if (due) {
    message = streak.current_streak > 0
      ? `Đã đến giờ học ${config.time}! ${config.label} — học 5 phút để giữ chuỗi ${streak.current_streak} ngày nhé!`
      : `Đã đến giờ học ${config.time}! ${config.label} — bắt đầu chuỗi học hôm nay nào!`;
  } else if (streak.studied_today) {
    message = `Tuyệt vời! Hôm nay bạn đã hoàn thành buổi học (chuỗi ${streak.current_streak} ngày).`;
  } else if (!config.enabled) {
    message = 'Nhắc học hằng ngày đang tắt.';
  } else {
    message = `Lịch nhắc hôm nay lúc ${config.time}: ${config.label}.`;
  }

  return {
    due,
    message,
    time: config.time,
    label: config.label,
    studied_today: streak.studied_today,
    current_streak: streak.current_streak,
  };
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatUtcStamp(date) {
  const d = date instanceof Date ? date : new Date(date);
  return (
    String(d.getUTCFullYear()) +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0') +
    'T' +
    String(d.getUTCHours()).padStart(2, '0') +
    String(d.getUTCMinutes()).padStart(2, '0') +
    String(d.getUTCSeconds()).padStart(2, '0') +
    'Z'
  );
}

function formatFloatingLocalStamp(date) {
  return (
    String(date.getFullYear()) +
    String(date.getMonth() + 1).padStart(2, '0') +
    String(date.getDate()).padStart(2, '0') +
    'T' +
    String(date.getHours()).padStart(2, '0') +
    String(date.getMinutes()).padStart(2, '0') +
    '00'
  );
}

/**
 * Generates a valid RFC-5545 `.ics` file with `RRULE:FREQ=DAILY` so chị Hướng can
 * tap 1 button on iPhone/Android to add a real daily repeating Calendar reminder.
 */
export function buildReminderIcs(config = null, startDate = new Date()) {
  const cfg = config ? { ...loadReminderConfig(), ...config } : loadReminderConfig();
  const timeStr = normalizeTimeHHMM(cfg.time);
  const label = String(cfg.label || DEFAULT_REMINDER.label).trim() || DEFAULT_REMINDER.label;
  const [hh, mm] = timeStr.split(':').map(Number);

  const base = startDate instanceof Date ? startDate : new Date(startDate);
  const dtStart = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hh, mm, 0);
  const dtEnd = new Date(dtStart.getTime() + 20 * 60 * 1000); // 20-minute daily session

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AlibabaHanziiGemini//Daily Study Reminder//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    'UID:alibaba-hanzii-daily-reminder@alibabahanziigemini.app',
    `DTSTAMP:${formatUtcStamp(base)}`,
    `DTSTART:${formatFloatingLocalStamp(dtStart)}`,
    `DTEND:${formatFloatingLocalStamp(dtEnd)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeIcsText(`🥑 ${label}`)}`,
    `DESCRIPTION:${escapeIcsText(`Nhắc học tiếng Trung hằng ngày lúc ${timeStr}: ${label}. Mở app AlibabaHanziiGemini để giữ chuỗi T2–CN!`)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT5M',
    `DESCRIPTION:${escapeIcsText(`Còn 5 phút tới giờ học tiếng Trung: ${label}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ];

  return lines.join('\r\n');
}
