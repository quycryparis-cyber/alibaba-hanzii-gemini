/**
 * Tier-1 (0-Token) Interactive Chinese Writing Board (v6.0.0)
 * Default Mode ('freehand'):
 *   - Clean Tian Zi Ge (田字格) canvas with optional ghost outline (toggleable)
 *   - Smooth finger/mouse multi-stroke freehand drawing (`touch-action: none`)
 *   - Undo stroke, clear board, stroke count, on-demand stroke-order animation overlay
 *   - Fair tolerance-based freehand evaluation (`evaluateFreehand` + pure `scoreStrokeMasks`)
 *     with color-coded stroke overlay (#10B981 match / #F59E0B slight drift / #EF4444 far drift)
 * Secondary Mode ('guided'):
 *   - Hanzi Writer strict stroke-order quiz with automatic freehand fallback when offline
 *     or when a rare Traditional Hanzi has no CDN stroke data (`onLoadCharDataError`).
 */

import { SCRIPT_MODES, normalizeScriptMode } from '../core/v3_contracts.js';

const HANZI_EXTENDED_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;

export const PRACTICE_MODES = Object.freeze({
  FREEHAND: 'freehand',
  GUIDED: 'guided',
});

const EVAL_CANVAS_SIZE = 128;
const BASE_TIGHT_RADIUS_128 = 6;
const BASE_WIDE_RADIUS_128 = 11;
const INK_COLOR_DEFAULT = '#132238';
const OVERLAY_COLOR_MATCH = '#10B981';
const OVERLAY_COLOR_SLIGHT = '#F59E0B';
const OVERLAY_COLOR_FAR = '#EF4444';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizePracticeMode(mode, fallback = PRACTICE_MODES.FREEHAND) {
  if (mode === PRACTICE_MODES.GUIDED) return PRACTICE_MODES.GUIDED;
  if (mode === PRACTICE_MODES.FREEHAND) return PRACTICE_MODES.FREEHAND;
  return fallback === PRACTICE_MODES.GUIDED ? PRACTICE_MODES.GUIDED : PRACTICE_MODES.FREEHAND;
}

/**
 * Extracts all Hanzi characters (both Simplified & Traditional, including CJK Ext A–F)
 * from any Chinese string in reading order.
 * @param {string} word
 * @returns {string[]}
 */
export function extractHanziChars(word) {
  return Array.from(String(word || '')).filter((ch) => HANZI_EXTENDED_RE.test(ch));
}

/**
 * Resolves the list of Hanzi characters to practice for a given scriptMode
 * ('simplified' | 'traditional' | 'both'). In 'both' mode, defaults to Simplified
 * unless `entryTr` is explicitly requested under 'traditional'.
 * @param {string} word
 * @param {string} [scriptMode]
 * @param {string} [entryTr]
 * @param {(text: string) => string} [toTraditionalFn]
 * @returns {string[]}
 */
export function extractHanziCharsForScript(
  word,
  scriptMode = SCRIPT_MODES.SIMPLIFIED,
  entryTr = '',
  toTraditionalFn = null,
) {
  const mode = normalizeScriptMode(scriptMode, SCRIPT_MODES.SIMPLIFIED);
  const base = String(word || '');
  if (mode === SCRIPT_MODES.TRADITIONAL) {
    const trad = String(entryTr || '').trim() ||
      (typeof toTraditionalFn === 'function' ? String(toTraditionalFn(base) || base) : base);
    return extractHanziChars(trad);
  }
  return extractHanziChars(base);
}

/**
 * 1D exact squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher, O(n)).
 * Uses a large finite sentinel (1e9) to avoid Infinity - Infinity NaNs on empty rows/cols.
 */
function edt1d(f, n, out, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    let s;
    while (true) {
      const r = v[k];
      s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
      if (k > 0 && s <= z[k]) {
        k -= 1;
      } else {
        break;
      }
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    const d = q - v[k];
    out[q] = d * d + f[v[k]];
  }
}

/**
 * Computes exact squared Euclidean distance from every pixel in a `size x size` grid
 * to the nearest inked (non-zero) pixel in `binMask`.
 * @param {Uint8Array} binMask
 * @param {number} size
 * @returns {Float64Array}
 */
function computeDistanceSqField(binMask, size) {
  const total = size * size;
  const INF = 1e9;
  const tmp = new Float64Array(total);
  const distSq = new Float64Array(total);
  const f = new Float64Array(size);
  const out = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);

  // Pass 1: columns
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) {
      f[y] = binMask[y * size + x] ? 0 : INF;
    }
    edt1d(f, size, out, v, z);
    for (let y = 0; y < size; y += 1) {
      tmp[y * size + x] = out[y];
    }
  }

  // Pass 2: rows
  for (let y = 0; y < size; y += 1) {
    const rowOff = y * size;
    for (let x = 0; x < size; x += 1) {
      f[x] = tmp[rowOff + x];
    }
    edt1d(f, size, out, v, z);
    for (let x = 0; x < size; x += 1) {
      distSq[rowOff + x] = out[x];
    }
  }

  return distSq;
}

/**
 * Dilates a binary mask by Euclidean `radius` pixels (pure math, Node.js testable).
 * @param {Uint8Array|number[]} mask
 * @param {number} size
 * @param {number} radius
 * @returns {Uint8Array}
 */
export function dilateBinaryMask(mask, size, radius) {
  const s = Math.max(1, Math.floor(Number(size) || 0));
  const total = s * s;
  const bin = new Uint8Array(total);
  let hasAny = false;
  for (let i = 0; i < total; i += 1) {
    if (mask && mask[i] > 0) {
      bin[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny || radius <= 0) return bin;
  const distSq = computeDistanceSqField(bin, s);
  const rSq = radius * radius;
  const dilated = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (distSq[i] <= rSq) dilated[i] = 1;
  }
  return dilated;
}

/**
 * Internal scoring helper returning metrics plus `refDistSq` so the canvas
 * evaluation overlay can reuse the distance field without recomputing it.
 */
function scoreStrokeMasksInternal(refMask, userMask, size = EVAL_CANVAS_SIZE, options = {}) {
  const s = Math.max(1, Math.floor(Number(size) || EVAL_CANVAS_SIZE));
  const total = s * s;
  const tightRadius = Number.isFinite(options?.tightRadius)
    ? Math.max(1, options.tightRadius)
    : Math.max(1, Math.round((s * BASE_TIGHT_RADIUS_128) / 128));
  const wideRadius = Number.isFinite(options?.wideRadius)
    ? Math.max(tightRadius + 1, options.wideRadius)
    : Math.max(tightRadius + 1, Math.round((s * BASE_WIDE_RADIUS_128) / 128));

  const refBin = new Uint8Array(total);
  const userBin = new Uint8Array(total);

  let refPixels = 0;
  let userPixels = 0;
  let refSumX = 0;
  let refSumY = 0;
  let userSumX = 0;
  let userSumY = 0;

  for (let i = 0; i < total; i += 1) {
    const rOn = refMask && refMask[i] > 0 ? 1 : 0;
    const uOn = userMask && userMask[i] > 0 ? 1 : 0;
    if (rOn) {
      refBin[i] = 1;
      refPixels += 1;
      refSumX += i % s;
      refSumY += (i / s) | 0;
    }
    if (uOn) {
      userBin[i] = 1;
      userPixels += 1;
      userSumX += i % s;
      userSumY += (i / s) | 0;
    }
  }

  if (refPixels === 0 || userPixels === 0) {
    return {
      metrics: {
        score: 0,
        coveragePct: 0,
        precisionPct: 0,
        centerScore: 0,
        deviationPct: 100,
        matchPct: 0,
        refPixels,
        userPixels,
        tightRadius,
        wideRadius,
      },
      refDistSq: null,
    };
  }

  const refDistSq = computeDistanceSqField(refBin, s);
  const userDistSq = computeDistanceSqField(userBin, s);

  const wideSpan = Math.max(1, wideRadius - tightRadius);
  const weightAtDist = (d) => {
    if (d <= tightRadius) return 1.0;
    if (d <= wideRadius) {
      // Smooth partial credit between tight (~6px) and wide (~11px) tolerance
      return 0.85 - 0.55 * ((d - tightRadius) / wideSpan);
    }
    return 0;
  };

  let refCredit = 0;
  let refDistSum = 0;
  let userCredit = 0;
  let userDistSum = 0;

  for (let i = 0; i < total; i += 1) {
    if (refBin[i]) {
      const d = Math.sqrt(userDistSq[i]);
      refCredit += weightAtDist(d);
      refDistSum += d;
    }
    if (userBin[i]) {
      const d = Math.sqrt(refDistSq[i]);
      userCredit += weightAtDist(d);
      userDistSum += d;
    }
  }

  const coverageRaw = clamp((refCredit / refPixels) * 100, 0, 100);
  const precisionRaw = clamp((userCredit / userPixels) * 100, 0, 100);
  const precisionPct = Math.round(precisionRaw);

  // Centroid balance inside the character box (with small natural hand-jitter grace)
  const refCx = refSumX / refPixels;
  const refCy = refSumY / refPixels;
  const userCx = userSumX / userPixels;
  const userCy = userSumY / userPixels;
  const centerDist = Math.hypot(userCx - refCx, userCy - refCy);
  const centerGrace = s * 0.02;
  const effectiveCenterDist = Math.max(0, centerDist - centerGrace);
  const centerScore = Math.round(clamp((1 - effectiveCenterDist / (s * 0.35)) * 100, 0, 100));

  // Encouraging, balanced overall score (0..100) with sparse-dot anti-cheat gate:
  // Normal thin handwriting still has >= 22% of bold font pixels (densityGate = 1.0),
  // while a single accidental dot cannot score high via dilation radius alone.
  const densityGate = Math.min(1, Math.sqrt(userPixels / Math.max(1, refPixels * 0.22)));
  const effectiveCoverage = coverageRaw * densityGate;
  const coveragePct = Math.round(clamp(effectiveCoverage, 0, 100));
  const strokeF1 =
    effectiveCoverage + precisionRaw > 0
      ? (2 * effectiveCoverage * precisionRaw) / (effectiveCoverage + precisionRaw)
      : 0;

  // Symmetric Chamfer distance combined with mask mismatch yields intuitive 0..100 deviationPct
  const meanRefToUser = refDistSum / refPixels;
  const meanUserToRef = userDistSum / userPixels;
  const symMeanDist = 0.5 * (meanRefToUser + meanUserToRef);
  const graceDist = Math.max(0.5, (s * 1.5) / 128);
  const distDev = clamp(((Math.max(0, symMeanDist - graceDist)) / (wideRadius * 1.8)) * 100, 0, 100);
  const deviationPct = Math.round(clamp(0.65 * (100 - strokeF1) + 0.35 * distDev, 0, 100));

  const completenessGate = Math.min(1, strokeF1 / 50);
  const score = Math.round(
    clamp(0.82 * strokeF1 + 0.18 * centerScore * completenessGate, 0, 100),
  );
  const matchPct = Math.round(clamp(strokeF1, 0, 100));

  return {
    metrics: {
      score,
      coveragePct,
      precisionPct,
      centerScore,
      deviationPct,
      matchPct,
      refPixels,
      userPixels,
      tightRadius,
      wideRadius,
    },
    refDistSq,
  };
}

/**
 * Pure mathematical stroke mask evaluator (100% unit-testable in Node.js).
 * Compares a `size x size` reference glyph binary mask with a user drawing binary mask
 * using a two-tier Euclidean tolerance band (tight ~6px, wide ~11px on 128x128).
 *
 * @param {Uint8Array|number[]} refMask
 * @param {Uint8Array|number[]} userMask
 * @param {number} [size=128]
 * @param {{ tightRadius?: number, wideRadius?: number }} [options]
 * @returns {{
 *   score: number,
 *   coveragePct: number,
 *   precisionPct: number,
 *   centerScore: number,
 *   deviationPct: number,
 *   matchPct: number,
 *   refPixels: number,
 *   userPixels: number,
 *   tightRadius: number,
 *   wideRadius: number
 * }}
 */
export function scoreStrokeMasks(refMask, userMask, size = EVAL_CANVAS_SIZE, options = {}) {
  return scoreStrokeMasksInternal(refMask, userMask, size, options).metrics;
}

export class WritingBoardController {
  constructor(containerEl, statusEl, onQuizComplete, options = {}) {
    this.containerEl = containerEl;
    this.statusEl = statusEl;
    this.onQuizComplete = onQuizComplete;
    this.writer = null;
    this.currentChar = '';
    this.scriptMode = normalizeScriptMode(options?.scriptMode, SCRIPT_MODES.SIMPLIFIED);
    this.practiceMode = normalizePracticeMode(options?.practiceMode, PRACTICE_MODES.FREEHAND);
    this.showOutline = true;
    this.fallbackCanvas = null;
    this.isFallbackMode = false;
    this.strokes = [];
    this.lastEvaluation = null;
    this._canvasSize = 240;
    this._dpr = 1;
    this._wrapperEl = null;
    this._animOverlay = null;
    this._animTimer = null;
    this._animSeq = 0;
    this._mountSeq = 0;
    this._pointerUpHandler = null;
    this._pointerCancelHandler = null;
    this._lastEvalDistField = null;
    this._lastEvalTightSq = 0;
    this._lastEvalWideSq = 0;
  }

  _setStatus(msg, tone = '') {
    if (!this.statusEl) return;
    this.statusEl.textContent = msg;
    if (this.statusEl.dataset) {
      this.statusEl.dataset.tone = tone;
    }
  }

  _getHanziFontFamily() {
    return this.scriptMode === SCRIPT_MODES.TRADITIONAL
      ? '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Noto Sans SC", "Microsoft YaHei", sans-serif'
      : '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Noto Sans TC", sans-serif';
  }

  _getStrokeWidth(size = this._canvasSize) {
    return Math.max(8, Math.round(size * 0.042));
  }

  _cleanupFallbackListeners() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this._pointerUpHandler) {
        window.removeEventListener('pointerup', this._pointerUpHandler);
      }
      if (this._pointerCancelHandler) {
        window.removeEventListener('pointercancel', this._pointerCancelHandler);
      }
    }
    this._pointerUpHandler = null;
    this._pointerCancelHandler = null;
  }

  _clearAnimOverlay() {
    this._animSeq += 1;
    if (this._animTimer) {
      clearTimeout(this._animTimer);
      this._animTimer = null;
    }
    if (this._animOverlay) {
      try {
        if (this._animOverlay.parentNode) {
          this._animOverlay.parentNode.removeChild(this._animOverlay);
        }
      } catch {
        // ignore detached node
      }
      this._animOverlay = null;
    }
  }

  setScriptMode(scriptMode) {
    this.scriptMode = normalizeScriptMode(scriptMode, this.scriptMode);
    return this.scriptMode;
  }

  setPracticeMode(mode) {
    const next = normalizePracticeMode(mode, this.practiceMode);
    const changed = next !== this.practiceMode;
    this.practiceMode = next;
    if (changed && this.currentChar && this.containerEl) {
      this.mountChar(this.currentChar, {
        showOutline: this.showOutline,
        startQuiz: true,
        scriptMode: this.scriptMode,
        practiceMode: this.practiceMode,
      });
    }
    return this.practiceMode;
  }

  getPracticeMode() {
    return this.practiceMode;
  }

  getStrokeCount() {
    return this.strokes.length;
  }

  undoStroke() {
    this._clearAnimOverlay();
    if (this.writer && this.practiceMode === PRACTICE_MODES.GUIDED && !this.isFallbackMode) {
      this.startQuiz();
      return 0;
    }
    if (this.strokes.length > 0) {
      this.strokes.pop();
    }
    this.lastEvaluation = null;
    this._lastEvalDistField = null;
    this._redrawFreehandBoard();
    if (this.strokes.length === 0) {
      this._setStatus(`Đã xóa hết nét. Hãy viết tự do chữ "${this.currentChar}" vào ô vuông nhé!`);
    } else {
      this._setStatus(`Đã hoàn tác 1 nét (còn ${this.strokes.length} nét).`);
    }
    return this.strokes.length;
  }

  clearBoard() {
    this._clearAnimOverlay();
    this.strokes = [];
    this.lastEvaluation = null;
    this._lastEvalDistField = null;

    if (this.writer && this.practiceMode === PRACTICE_MODES.GUIDED && !this.isFallbackMode) {
      this.startQuiz();
      return;
    }
    if (this.fallbackCanvas) {
      this._redrawFreehandBoard();
      if (this.currentChar) {
        this._setStatus(`Đã xóa bảng viết. Hãy viết tự do chữ "${this.currentChar}" vào ô vuông rồi bấm Chấm điểm!`);
      }
    }
  }

  destroy() {
    this._mountSeq += 1;
    this._clearAnimOverlay();
    this._cleanupFallbackListeners();
    this.writer = null;
    this.fallbackCanvas = null;
    this._wrapperEl = null;
    this.strokes = [];
    this.lastEvaluation = null;
    this._lastEvalDistField = null;
  }

  mountChar(char, { showOutline = true, startQuiz = true, scriptMode, practiceMode } = {}) {
    this._mountSeq += 1;
    const seq = this._mountSeq;
    this._clearAnimOverlay();
    this._cleanupFallbackListeners();

    this.currentChar = String(char || '');
    this.showOutline = Boolean(showOutline);
    if (scriptMode !== undefined) {
      this.scriptMode = normalizeScriptMode(scriptMode, this.scriptMode);
    }
    if (practiceMode !== undefined) {
      this.practiceMode = normalizePracticeMode(practiceMode, this.practiceMode);
    }

    if (this.containerEl) {
      this.containerEl.innerHTML = '';
    }
    this.writer = null;
    this.fallbackCanvas = null;
    this._wrapperEl = null;
    this.isFallbackMode = false;
    this.strokes = [];
    this.lastEvaluation = null;
    this._lastEvalDistField = null;

    if (!this.currentChar) {
      this._setStatus('Chọn một từ vựng để bắt đầu tập viết.');
      return;
    }

    const size = Math.min(260, Math.max(200, (this.containerEl?.clientWidth || 240) - 8));
    this._canvasSize = size;
    const scriptLabel = this.scriptMode === SCRIPT_MODES.TRADITIONAL ? 'Phồn thể' : 'chữ Hán';

    if (this.practiceMode === PRACTICE_MODES.GUIDED) {
      if (typeof window !== 'undefined' && window.HanziWriter) {
        try {
          this.writer = window.HanziWriter.create(this.containerEl, this.currentChar, {
            width: size,
            height: size,
            padding: 12,
            showOutline: this.showOutline,
            showCharacter: false,
            strokeAnimationSpeed: 1.15,
            delayBetweenStrokes: 160,
            strokeColor: '#132238',
            outlineColor: '#CBD5E1',
            drawingColor: '#C83E2B',
            drawingWidth: 16,
            showHintAfterMisses: 2,
            highlightOnComplete: true,
            onLoadCharDataError: () => {
              if (seq !== this._mountSeq || this.currentChar !== String(char || '')) return;
              this.writer = null;
              if (this.containerEl) {
                this.containerEl.innerHTML = '';
              }
              this._mountFreehandCanvas(this.currentChar, size, {
                reason: 'char_data_unavailable',
                scriptLabel,
                isFallback: true,
              });
            },
          });
          if (startQuiz) this.startQuiz();
          else {
            this.writer.showCharacter();
            this._setStatus(`Đang hiển thị ${scriptLabel} "${this.currentChar}". Bấm "Xem nét mẫu" hoặc "Tập viết".`);
          }
          return;
        } catch {
          // fall through to freehand fallback canvas
        }
      }

      this._mountFreehandCanvas(this.currentChar, size, {
        reason: 'offline',
        scriptLabel,
        isFallback: true,
      });
      return;
    }

    // Default v6 mode: 'freehand' — smooth freehand Tian Zi Ge board with fair deviation scoring
    this._mountFreehandCanvas(this.currentChar, size, {
      reason: 'freehand',
      scriptLabel,
      isFallback: false,
    });
  }

  animate() {
    if (!this.currentChar) return;

    // Guided mode with active HanziWriter instance
    if (this.writer && this.practiceMode === PRACTICE_MODES.GUIDED && !this.isFallbackMode) {
      this._setStatus(`Đang mô phỏng thứ tự nét chữ "${this.currentChar}"...`);
      this.writer.animateCharacter({
        onComplete: () => {
          this._setStatus(`Đã xem xong nét mẫu "${this.currentChar}". Bấm "Tập viết" để luyện ngay!`);
        },
      });
      return;
    }

    // Freehand mode: spin up a temporary translucent HanziWriter overlay, then auto-return
    const doc = this.containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (typeof window !== 'undefined' && window.HanziWriter && this._wrapperEl && doc) {
      this._clearAnimOverlay();
      const animSeq = this._animSeq;
      const charAtStart = this.currentChar;
      const size = this._canvasSize;

      const overlay = doc.createElement('div');
      overlay.className = 'wb-anim-overlay';
      overlay.style.position = 'absolute';
      overlay.style.inset = '0';
      overlay.style.width = '100%';
      overlay.style.height = '100%';
      overlay.style.background = 'rgba(255, 255, 255, 0.90)';
      overlay.style.display = 'flex';
      overlay.style.alignItems = 'center';
      overlay.style.justifyContent = 'center';
      overlay.style.zIndex = '5';
      overlay.style.borderRadius = '12px';
      overlay.style.cursor = 'pointer';
      overlay.title = 'Chạm để quay lại bảng viết tự do';

      overlay.addEventListener('pointerdown', () => {
        if (animSeq !== this._animSeq) return;
        this._clearAnimOverlay();
        this._setStatus(`Quay lại bảng viết tự do cho chữ "${charAtStart}".`);
      });

      this._wrapperEl.appendChild(overlay);
      this._animOverlay = overlay;
      this._setStatus(`Đang mô phỏng thứ tự nét chữ "${charAtStart}"...`);

      try {
        const tempWriter = window.HanziWriter.create(overlay, charAtStart, {
          width: size,
          height: size,
          padding: 12,
          showOutline: true,
          showCharacter: false,
          strokeAnimationSpeed: 1.15,
          delayBetweenStrokes: 160,
          strokeColor: '#132238',
          outlineColor: '#CBD5E1',
          onLoadCharDataError: () => {
            if (animSeq !== this._animSeq) return;
            this._clearAnimOverlay();
            this._setStatus(
              `Chữ "${charAtStart}" chưa có nét mẫu động — hãy quan sát bóng chữ mờ trong ô vuông để tập viết nhé!`,
              'warn',
            );
          },
        });
        tempWriter.animateCharacter({
          onComplete: () => {
            if (animSeq !== this._animSeq) return;
            this._animTimer = setTimeout(() => {
              if (animSeq !== this._animSeq) return;
              this._clearAnimOverlay();
              this._setStatus(`Đã xem xong nét mẫu "${charAtStart}". Hãy viết tự do vào ô vuông rồi bấm Chấm điểm!`);
            }, 650);
          },
        });
        return;
      } catch {
        this._clearAnimOverlay();
      }
    }

    this._setStatus(`Chế độ viết tự do: hãy quan sát bóng chữ mờ và tự viết chữ "${this.currentChar}" trong ô vuông.`);
  }

  startQuiz() {
    this._clearAnimOverlay();
    if (this.writer && this.practiceMode === PRACTICE_MODES.GUIDED && !this.isFallbackMode) {
      this._setStatus(`Hãy vẽ từng nét của chữ "${this.currentChar}" theo đúng thứ tự nhé!`);
      this.writer.quiz({
        onMistake: (strokeData) => {
          this._setStatus(
            `Nét số ${strokeData.strokeNum + 1} chưa khớp (${strokeData.mistakesOnStroke} lần). Vẽ chậm theo gợi ý nhé!`,
            'warn',
          );
        },
        onCorrectStroke: (strokeData) => {
          this._setStatus(
            `Chính xác nét ${strokeData.strokeNum + 1}! Còn ${strokeData.strokesRemaining} nét nữa.`,
            'ok',
          );
        },
        onComplete: (summary) => {
          const score = Math.max(40, 100 - (summary.totalMistakes || 0) * 10);
          this._setStatus(
            `Xuất sắc! Hoàn thành chữ "${this.currentChar}" (${summary.totalMistakes || 0} lỗi nhỏ — ${score}/100 điểm).`,
            'ok',
          );
          this.onQuizComplete?.({
            char: this.currentChar,
            mode: PRACTICE_MODES.GUIDED,
            scriptMode: this.scriptMode,
            totalMistakes: summary.totalMistakes || 0,
            score,
          });
        },
      });
    } else if (this.fallbackCanvas) {
      this.clearBoard();
    }
  }

  toggleOutline() {
    this.showOutline = !this.showOutline;
    if (this.writer && this.practiceMode === PRACTICE_MODES.GUIDED && !this.isFallbackMode) {
      if (this.showOutline) this.writer.showOutline();
      else this.writer.hideOutline();
    } else if (this.fallbackCanvas) {
      this._redrawFreehandBoard();
    }
    return this.showOutline;
  }

  clearFallback() {
    this.clearBoard();
  }

  /**
   * Evaluates the user's freehand strokes against the reference character glyph using
   * two 128x128 offscreen canvases + `scoreStrokeMasks`, paints a color-coded visual
   * overlay directly onto the main canvas (#10B981 / #F59E0B / #EF4444), updates
   * Vietnamese feedback status, and notifies `this.onQuizComplete`.
   */
  evaluateFreehand() {
    this._clearAnimOverlay();

    if (!this.currentChar) {
      this._setStatus('Chọn một từ vựng để bắt đầu tập viết.');
      return null;
    }

    if (this.strokes.length === 0) {
      this._setStatus(
        `Bạn chưa viết nét nào — hãy vẽ chữ "${this.currentChar}" vào ô vuông rồi bấm Chấm điểm nhé!`,
        'warn',
      );
      return {
        char: this.currentChar,
        mode: PRACTICE_MODES.FREEHAND,
        scriptMode: this.scriptMode,
        score: 0,
        coveragePct: 0,
        precisionPct: 0,
        centerScore: 0,
        deviationPct: 100,
        matchPct: 0,
        strokeCount: 0,
        empty: true,
      };
    }

    const doc = this.containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.createElement !== 'function') {
      return null;
    }

    const evalSize = EVAL_CANVAS_SIZE;
    const refCanvas = doc.createElement('canvas');
    refCanvas.width = evalSize;
    refCanvas.height = evalSize;
    const userCanvas = doc.createElement('canvas');
    userCanvas.width = evalSize;
    userCanvas.height = evalSize;

    const refCtx = refCanvas.getContext ? refCanvas.getContext('2d', { willReadFrequently: true }) : null;
    const userCtx = userCanvas.getContext ? userCanvas.getContext('2d', { willReadFrequently: true }) : null;
    if (!refCtx || !userCtx || typeof refCtx.getImageData !== 'function') {
      return null;
    }

    // 1. Render bold reference character onto offscreen canvas 1 (128x128)
    refCtx.clearRect(0, 0, evalSize, evalSize);
    refCtx.fillStyle = '#000000';
    refCtx.font = `700 ${Math.round(evalSize * 0.72)}px ${this._getHanziFontFamily()}`;
    refCtx.textAlign = 'center';
    refCtx.textBaseline = 'middle';
    refCtx.fillText(this.currentChar, evalSize / 2, evalSize / 2 + Math.round(evalSize * 0.017));

    // 2. Render all user strokes onto offscreen canvas 2 (128x128)
    userCtx.clearRect(0, 0, evalSize, evalSize);
    const scale = evalSize / Math.max(1, this._canvasSize);
    const scaledWidth = Math.max(4.5, this._getStrokeWidth(this._canvasSize) * scale);
    this._drawStrokesOnContext(userCtx, this.strokes, {
      color: '#000000',
      lineWidth: scaledWidth,
      scale,
    });

    // 3. Extract binary masks & score with pure math `scoreStrokeMasksInternal`
    const refData = refCtx.getImageData(0, 0, evalSize, evalSize).data;
    const userData = userCtx.getImageData(0, 0, evalSize, evalSize).data;
    const total = evalSize * evalSize;
    const refMask = new Uint8Array(total);
    const userMask = new Uint8Array(total);

    for (let i = 0; i < total; i += 1) {
      if (refData[i * 4 + 3] > 32) refMask[i] = 1;
      if (userData[i * 4 + 3] > 32) userMask[i] = 1;
    }

    const { metrics, refDistSq } = scoreStrokeMasksInternal(refMask, userMask, evalSize);
    const result = {
      char: this.currentChar,
      mode: PRACTICE_MODES.FREEHAND,
      scriptMode: this.scriptMode,
      score: metrics.score,
      coveragePct: metrics.coveragePct,
      precisionPct: metrics.precisionPct,
      centerScore: metrics.centerScore,
      deviationPct: metrics.deviationPct,
      matchPct: metrics.matchPct,
      strokeCount: this.strokes.length,
    };

    this.lastEvaluation = result;
    this._lastEvalDistField = refDistSq;
    this._lastEvalTightSq = metrics.tightRadius * metrics.tightRadius;
    this._lastEvalWideSq = metrics.wideRadius * metrics.wideRadius;

    // 4. Paint color-coded stroke evaluation overlay directly onto main canvas
    this._redrawFreehandBoard();

    // 5. Natural Vietnamese encouragement & deviation feedback
    const { text, tone } = this._formatEvaluationStatus(result);
    this._setStatus(text, tone);

    // 6. Notify completion callback
    this.onQuizComplete?.({
      char: result.char,
      mode: PRACTICE_MODES.FREEHAND,
      scriptMode: this.scriptMode,
      score: result.score,
      coveragePct: result.coveragePct,
      precisionPct: result.precisionPct,
      centerScore: result.centerScore,
      deviationPct: result.deviationPct,
      strokeCount: result.strokeCount,
    });

    return result;
  }

  _formatEvaluationStatus(result) {
    const { score, deviationPct } = result;
    const matchDisplay = clamp(100 - deviationPct, 0, 100);
    let comment = '';
    let tone = 'ok';

    if (score >= 88) {
      comment = 'Chữ cân đối, viết rất tự nhiên!';
      tone = 'ok';
    } else if (score >= 75) {
      comment = 'Nét chữ khá chuẩn, chỉ hơi lệch nhẹ vài đoạn màu vàng cam!';
      tone = 'ok';
    } else if (score >= 60) {
      comment = 'Đã ra dáng chữ rõ ràng — thử chỉnh nhẹ các nét màu cam hoặc đỏ nhé!';
      tone = 'ok';
    } else if (score >= 40) {
      comment = 'Một vài nét còn lệch hoặc thiếu — xem bóng chữ mờ rồi viết lại cho đều tay nhé!';
      tone = 'warn';
    } else {
      comment = 'Nét viết còn lệch nhiều so với chữ mẫu — bấm "Xem nét mẫu" rồi thử lại nhé!';
      tone = 'warn';
    }

    return {
      text: `Đạt ${score}/100 điểm — Khớp nét ${matchDisplay}% · Độ lệch ${deviationPct}%. ${comment}`,
      tone,
    };
  }

  _drawGuide(ctx, s, char, { forceFaintOutline = false } = {}) {
    // Subtle outer border inside Tian Zi Ge
    ctx.save?.();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.75)';
    ctx.lineWidth = 1;
    ctx.strokeRect?.(0.5, 0.5, s - 1, s - 1);

    // Subtle diagonal guides for balance
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.setLineDash?.([3, 5]);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(s, s);
    ctx.moveTo(s, 0); ctx.lineTo(0, s);
    ctx.stroke();

    // Primary Tian Zi Ge (田字格) center crosshairs
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.setLineDash?.([5, 4]);
    ctx.beginPath();
    ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s);
    ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2);
    ctx.stroke();
    ctx.setLineDash?.([]);

    if (this.showOutline || forceFaintOutline) {
      ctx.fillStyle = this.showOutline
        ? 'rgba(148, 163, 184, 0.27)'
        : 'rgba(148, 163, 184, 0.14)';
      ctx.font = `700 ${Math.round(s * 0.72)}px ${this._getHanziFontFamily()}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(char, s / 2, s / 2 + Math.round(s * 0.017));
    }
    ctx.restore?.();
  }

  _drawStrokesOnContext(ctx, strokes, { color = INK_COLOR_DEFAULT, lineWidth = 10, scale = 1 } = {}) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokes) {
      if (!stroke || stroke.length === 0) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0].x * scale, stroke[0].y * scale, lineWidth * 0.48, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(stroke[0].x * scale, stroke[0].y * scale);
      if (stroke.length === 2) {
        ctx.lineTo(stroke[1].x * scale, stroke[1].y * scale);
      } else {
        for (let i = 1; i < stroke.length - 1; i += 1) {
          const xc = ((stroke[i].x + stroke[i + 1].x) * 0.5) * scale;
          const yc = ((stroke[i].y + stroke[i + 1].y) * 0.5) * scale;
          ctx.quadraticCurveTo(stroke[i].x * scale, stroke[i].y * scale, xc, yc);
        }
        const last = stroke[stroke.length - 1];
        ctx.lineTo(last.x * scale, last.y * scale);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawEvaluatedOverlay(ctx, strokes, lineWidth) {
    const distField = this._lastEvalDistField;
    if (!distField) {
      this._drawStrokesOnContext(ctx, strokes, { color: INK_COLOR_DEFAULT, lineWidth });
      return;
    }

    const evalSize = EVAL_CANVAS_SIZE;
    const scale = evalSize / Math.max(1, this._canvasSize);
    const tightSq = this._lastEvalTightSq;
    const wideSq = this._lastEvalWideSq;

    const colorAtPoint = (x, y) => {
      const gx = clamp(Math.round(x * scale), 0, evalSize - 1);
      const gy = clamp(Math.round(y * scale), 0, evalSize - 1);
      const dSq = distField[gy * evalSize + gx];
      if (dSq <= tightSq) return OVERLAY_COLOR_MATCH;
      if (dSq <= wideSq) return OVERLAY_COLOR_SLIGHT;
      return OVERLAY_COLOR_FAR;
    };

    ctx.save();
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokes) {
      if (!stroke || stroke.length === 0) continue;
      if (stroke.length === 1) {
        const pt = stroke[0];
        ctx.fillStyle = colorAtPoint(pt.x, pt.y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, lineWidth * 0.48, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      for (let i = 0; i < stroke.length - 1; i += 1) {
        const a = stroke[i];
        const b = stroke[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.ceil(segLen / 4));
        for (let st = 0; st < steps; st += 1) {
          const t0 = st / steps;
          const t1 = (st + 1) / steps;
          const x0 = a.x + (b.x - a.x) * t0;
          const y0 = a.y + (b.y - a.y) * t0;
          const x1 = a.x + (b.x - a.x) * t1;
          const y1 = a.y + (b.y - a.y) * t1;
          ctx.strokeStyle = colorAtPoint((x0 + x1) * 0.5, (y0 + y1) * 0.5);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  _redrawFreehandBoard() {
    if (!this.fallbackCanvas) return;
    const ctx = this.fallbackCanvas.getContext ? this.fallbackCanvas.getContext('2d') : null;
    if (!ctx) return;

    const s = this._canvasSize;
    if (typeof ctx.setTransform === 'function') {
      ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    }
    ctx.clearRect(0, 0, s, s);
    this._drawGuide(ctx, s, this.currentChar, {
      forceFaintOutline: Boolean(this.lastEvaluation),
    });

    const lineWidth = this._getStrokeWidth(s);
    if (this.lastEvaluation && this._lastEvalDistField) {
      this._drawEvaluatedOverlay(ctx, this.strokes, lineWidth);
    } else if (this.strokes.length > 0) {
      this._drawStrokesOnContext(ctx, this.strokes, {
        color: INK_COLOR_DEFAULT,
        lineWidth,
      });
    }
  }

  _mountFreehandCanvas(char, size, { reason = 'freehand', scriptLabel = 'chữ Hán', isFallback = false } = {}) {
    this.isFallbackMode = Boolean(isFallback);
    this._cleanupFallbackListeners();

    const doc = this.containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !this.containerEl) {
      this._setStatus(`Bảng tập viết tự do cho chữ "${char}" (vẽ trực tiếp bằng ngón tay hoặc chuột).`);
      return;
    }

    let mountTarget = this.containerEl;
    let wrapper = null;
    if (!isFallback) {
      try {
        wrapper = doc.createElement('div');
        wrapper.className = 'wb-canvas-wrap';
        wrapper.style.position = 'relative';
        wrapper.style.width = `${size}px`;
        wrapper.style.height = `${size}px`;
        wrapper.style.margin = '0 auto';
        wrapper.style.userSelect = 'none';
        wrapper.style.webkitUserSelect = 'none';
        this.containerEl.appendChild(wrapper);
        mountTarget = wrapper;
      } catch {
        wrapper = null;
        mountTarget = this.containerEl;
      }
    }
    this._wrapperEl = wrapper;

    const dpr =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 1
        ? Math.min(2, window.devicePixelRatio)
        : 1;
    this._dpr = dpr;

    const canvas = doc.createElement('canvas');
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.style.touchAction = 'none';
    canvas.style.display = 'block';
    canvas.style.margin = '0 auto';
    canvas.style.cursor = 'crosshair';
    if (canvas.dataset) {
      canvas.dataset.scriptMode = this.scriptMode;
      canvas.dataset.practiceMode = this.practiceMode;
    }
    mountTarget.appendChild(canvas);
    this.fallbackCanvas = canvas;

    const ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (ctx) {
      this._redrawFreehandBoard();

      let activePointerId = null;
      let currentStroke = null;
      const lineWidth = this._getStrokeWidth(size);

      const getPos = (ev) => {
        const rect = canvas.getBoundingClientRect();
        const pt = ev.touches ? ev.touches[0] : ev;
        const scaleX = rect.width > 0 ? size / rect.width : 1;
        const scaleY = rect.height > 0 ? size / rect.height : 1;
        return {
          x: clamp((pt.clientX - rect.left) * scaleX, 0, size),
          y: clamp((pt.clientY - rect.top) * scaleY, 0, size),
        };
      };

      const start = (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== undefined && ev.button !== 0) return;
        if (activePointerId !== null) return;
        if (this._animOverlay) this._clearAnimOverlay();

        // If continuing to write after evaluation, restore normal ink before adding new stroke
        if (this.lastEvaluation) {
          this.lastEvaluation = null;
          this._lastEvalDistField = null;
          this._redrawFreehandBoard();
        }

        activePointerId = ev.pointerId !== undefined ? ev.pointerId : 'default';
        if (typeof canvas.setPointerCapture === 'function' && ev.pointerId !== undefined) {
          try {
            canvas.setPointerCapture(ev.pointerId);
          } catch {
            // ignore synthetic events
          }
        }

        const p = getPos(ev);
        currentStroke = [p];
        this.strokes.push(currentStroke);

        if (typeof ctx.setTransform === 'function') {
          ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
        }
        ctx.fillStyle = INK_COLOR_DEFAULT;
        ctx.beginPath();
        ctx.arc(p.x, p.y, lineWidth * 0.48, 0, Math.PI * 2);
        ctx.fill();

        if (typeof ev.preventDefault === 'function') ev.preventDefault();
      };

      const move = (ev) => {
        if (activePointerId === null || !currentStroke) return;
        if (ev.pointerId !== undefined && activePointerId !== 'default' && ev.pointerId !== activePointerId) {
          return;
        }

        const p = getPos(ev);
        const prev = currentStroke[currentStroke.length - 1];
        if (Math.hypot(p.x - prev.x, p.y - prev.y) < 1.5) {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          return;
        }

        currentStroke.push(p);

        if (typeof ctx.setTransform === 'function') {
          ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
        }
        ctx.strokeStyle = INK_COLOR_DEFAULT;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        if (currentStroke.length === 2) {
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(p.x, p.y);
        } else {
          const prev2 = currentStroke[currentStroke.length - 3];
          const mid1x = (prev2.x + prev.x) * 0.5;
          const mid1y = (prev2.y + prev.y) * 0.5;
          const mid2x = (prev.x + p.x) * 0.5;
          const mid2y = (prev.y + p.y) * 0.5;
          ctx.moveTo(mid1x, mid1y);
          ctx.quadraticCurveTo(prev.x, prev.y, mid2x, mid2y);
        }
        ctx.stroke();

        if (typeof ev.preventDefault === 'function') ev.preventDefault();
      };

      const end = (ev) => {
        if (activePointerId === null) return;
        if (ev && ev.pointerId !== undefined && activePointerId !== 'default' && ev.pointerId !== activePointerId) {
          return;
        }
        if (typeof canvas.releasePointerCapture === 'function' && ev && ev.pointerId !== undefined) {
          try {
            canvas.releasePointerCapture(ev.pointerId);
          } catch {
            // ignore
          }
        }
        activePointerId = null;
        currentStroke = null;
        this._setStatus(
          `Đã viết ${this.strokes.length} nét cho chữ "${this.currentChar}" — bấm "Chấm điểm" để xem độ khớp nét nhé!`,
        );
      };

      canvas.addEventListener('pointerdown', start);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this._pointerUpHandler = end;
        this._pointerCancelHandler = end;
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
      }
    }

    if (reason === 'char_data_unavailable') {
      this._setStatus(
        `Chữ ${scriptLabel} "${char}" chưa có dữ liệu nét mẫu tự động — đã tự chuyển sang bảng vẽ tự do Tian Zi Ge để bạn tập viết ngay!`,
        'warn',
      );
    } else if (reason === 'offline') {
      this._setStatus(`Bảng tập viết tay cho chữ "${char}" (ngoại tuyến — vẽ trực tiếp bằng ngón tay hoặc chuột).`);
    } else {
      this._setStatus(`Viết tự do chữ "${char}" trong ô vuông rồi bấm "Chấm điểm" để xem độ khớp nét nhé!`);
    }
  }
}
