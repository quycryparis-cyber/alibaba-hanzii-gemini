/**
 * Tier-1 (0-Token) Interactive Chinese Stroke-Order Writing Board
 * Primary: Hanzi Writer (OSS animated stroke order + interactive finger/mouse quiz)
 * Fallback: Crisp HTML5 Canvas freehand grid (Tian Zi Ge) if offline / CDN unavailable
 *           or when a rare Traditional Hanzi has no stroke JSON on CDN (`onLoadCharDataError`).
 */

import { SCRIPT_MODES, normalizeScriptMode } from '../core/v3_contracts.js';

const HANZI_EXTENDED_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;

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
 * unless `preferTraditional` is set.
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

export class WritingBoardController {
  constructor(containerEl, statusEl, onQuizComplete, options = {}) {
    this.containerEl = containerEl;
    this.statusEl = statusEl;
    this.onQuizComplete = onQuizComplete;
    this.writer = null;
    this.currentChar = '';
    this.scriptMode = normalizeScriptMode(options?.scriptMode, SCRIPT_MODES.SIMPLIFIED);
    this.showOutline = true;
    this.fallbackCanvas = null;
    this.isFallbackMode = false;
    this._mountSeq = 0;
    this._pointerUpHandler = null;
  }

  _setStatus(msg, tone = '') {
    if (!this.statusEl) return;
    this.statusEl.textContent = msg;
    if (this.statusEl.dataset) {
      this.statusEl.dataset.tone = tone;
    }
  }

  _cleanupFallbackListeners() {
    if (this._pointerUpHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointerup', this._pointerUpHandler);
    }
    this._pointerUpHandler = null;
  }

  setScriptMode(scriptMode) {
    this.scriptMode = normalizeScriptMode(scriptMode, this.scriptMode);
    return this.scriptMode;
  }

  destroy() {
    this._mountSeq += 1;
    this._cleanupFallbackListeners();
    this.writer = null;
    this.fallbackCanvas = null;
  }

  mountChar(char, { showOutline = true, startQuiz = true, scriptMode } = {}) {
    this._mountSeq += 1;
    const seq = this._mountSeq;
    this._cleanupFallbackListeners();

    this.currentChar = String(char || '');
    this.showOutline = showOutline;
    if (scriptMode !== undefined) {
      this.scriptMode = normalizeScriptMode(scriptMode, this.scriptMode);
    }
    if (this.containerEl) {
      this.containerEl.innerHTML = '';
    }
    this.writer = null;
    this.fallbackCanvas = null;
    this.isFallbackMode = false;

    if (!this.currentChar) {
      this._setStatus('Chọn một từ vựng để bắt đầu tập viết.');
      return;
    }

    const size = Math.min(260, Math.max(200, (this.containerEl?.clientWidth || 240) - 8));
    const scriptLabel = this.scriptMode === SCRIPT_MODES.TRADITIONAL ? 'Phồn thể' : 'chữ Hán';

    if (typeof window !== 'undefined' && window.HanziWriter) {
      try {
        this.writer = window.HanziWriter.create(this.containerEl, this.currentChar, {
          width: size,
          height: size,
          padding: 12,
          showOutline,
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
            this._mountOfflineCanvas(this.currentChar, size, {
              reason: 'char_data_unavailable',
              scriptLabel,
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
        // fall through to offline canvas
      }
    }

    this._mountOfflineCanvas(this.currentChar, size, { reason: 'offline', scriptLabel });
  }

  animate() {
    if (this.writer) {
      this._setStatus(`Đang mô phỏng thứ tự nét chữ "${this.currentChar}"...`);
      this.writer.animateCharacter({
        onComplete: () => {
          this._setStatus(`Đã xem xong nét mẫu "${this.currentChar}". Bấm "Tập viết" để luyện ngay!`);
        },
      });
    } else {
      this._setStatus(`Chế độ bảng vẽ tự do: hãy tự tập viết chữ "${this.currentChar}" trong ô vuông.`);
    }
  }

  startQuiz() {
    if (this.writer) {
      this._setStatus(`Hãy vẽ từng nét của chữ "${this.currentChar}" theo đúng thứ tự nhé!`);
      this.writer.quiz({
        onMistake: (strokeData) => {
          this._setStatus(
            `Nét số ${strokeData.strokeNum + 1} chưa khớp (${strokeData.mistakesOnStroke} lần). Vẽ chậm theo gợi ý nhé!`,
            'warn'
          );
        },
        onCorrectStroke: (strokeData) => {
          this._setStatus(
            `Chính xác nét ${strokeData.strokeNum + 1}! Còn ${strokeData.strokesRemaining} nét nữa.`,
            'ok'
          );
        },
        onComplete: (summary) => {
          const score = Math.max(40, 100 - (summary.totalMistakes || 0) * 10);
          this._setStatus(
            `Xuất sắc! Hoàn thành chữ "${this.currentChar}" (${summary.totalMistakes || 0} lỗi nhỏ — ${score}/100 điểm).`,
            'ok'
          );
          this.onQuizComplete?.({
            char: this.currentChar,
            scriptMode: this.scriptMode,
            totalMistakes: summary.totalMistakes || 0,
            score,
          });
        },
      });
    } else if (this.fallbackCanvas) {
      this.clearFallback();
    }
  }

  toggleOutline() {
    this.showOutline = !this.showOutline;
    if (this.writer) {
      if (this.showOutline) this.writer.showOutline();
      else this.writer.hideOutline();
    } else if (this.fallbackCanvas) {
      this.clearFallback();
    }
    return this.showOutline;
  }

  clearFallback() {
    if (!this.fallbackCanvas) return;
    const ctx = this.fallbackCanvas.getContext('2d');
    if (!ctx) return;
    const s = this.fallbackCanvas.width;
    ctx.clearRect(0, 0, s, s);
    this._drawGuide(ctx, s, this.currentChar);
  }

  _drawGuide(ctx, s, char) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s);
    ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (this.showOutline) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      const fontFamily =
        this.scriptMode === SCRIPT_MODES.TRADITIONAL
          ? '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Noto Sans SC", "Microsoft YaHei", sans-serif'
          : '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Noto Sans TC", sans-serif';
      ctx.font = `700 ${Math.round(s * 0.72)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(char, s / 2, s / 2 + 4);
    }
  }

  _mountOfflineCanvas(char, size, { reason = 'offline', scriptLabel = 'chữ Hán' } = {}) {
    this.isFallbackMode = true;
    this._cleanupFallbackListeners();

    const doc = this.containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !this.containerEl) {
      this._setStatus(`Bảng tập viết tay cho chữ "${char}" (chế độ tự do).`);
      return;
    }

    const canvas = doc.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.style.touchAction = 'none';
    canvas.style.display = 'block';
    canvas.style.margin = '0 auto';
    canvas.style.cursor = 'crosshair';
    canvas.dataset.scriptMode = this.scriptMode;
    this.containerEl.appendChild(canvas);
    this.fallbackCanvas = canvas;

    const ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (ctx) {
      this._drawGuide(ctx, size, char);

      let drawing = false;
      const getPos = (ev) => {
        const rect = canvas.getBoundingClientRect();
        const pt = ev.touches ? ev.touches[0] : ev;
        return { x: pt.clientX - rect.left, y: pt.clientY - rect.top };
      };

      const start = (ev) => {
        drawing = true;
        const p = getPos(ev);
        ctx.strokeStyle = '#C83E2B';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ev.preventDefault();
      };
      const move = (ev) => {
        if (!drawing) return;
        const p = getPos(ev);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ev.preventDefault();
      };
      const end = () => { drawing = false; };

      canvas.addEventListener('pointerdown', start);
      canvas.addEventListener('pointermove', move);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this._pointerUpHandler = end;
        window.addEventListener('pointerup', end);
      }
    }

    if (reason === 'char_data_unavailable') {
      this._setStatus(
        `Chữ ${scriptLabel} "${char}" chưa có dữ liệu nét mẫu tự động — đã tự chuyển sang bảng vẽ tự do Tian Zi Ge để bạn tập viết ngay!`,
        'warn'
      );
    } else {
      this._setStatus(`Bảng tập viết tay cho chữ "${char}" (vẽ trực tiếp bằng ngón tay hoặc chuột).`);
    }
  }
}
