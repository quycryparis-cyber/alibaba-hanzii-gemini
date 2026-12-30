/**
 * Tier-1 (0-Token) Interactive Chinese Stroke-Order Writing Board
 * Primary: Hanzi Writer (OSS animated stroke order + interactive finger/mouse quiz)
 * Fallback: Crisp HTML5 Canvas freehand grid (Tian Zi Ge) if offline / CDN unavailable.
 */

export function extractHanziChars(word) {
  return Array.from(String(word || '')).filter((ch) => /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(ch));
}

export class WritingBoardController {
  constructor(containerEl, statusEl, onQuizComplete) {
    this.containerEl = containerEl;
    this.statusEl = statusEl;
    this.onQuizComplete = onQuizComplete;
    this.writer = null;
    this.currentChar = '';
    this.showOutline = true;
    this.fallbackCanvas = null;
  }

  _setStatus(msg, tone = '') {
    if (!this.statusEl) return;
    this.statusEl.textContent = msg;
    this.statusEl.dataset.tone = tone;
  }

  mountChar(char, { showOutline = true, startQuiz = true } = {}) {
    this.currentChar = char;
    this.showOutline = showOutline;
    this.containerEl.innerHTML = '';
    this.writer = null;
    this.fallbackCanvas = null;

    if (!char) {
      this._setStatus('Chọn một từ vựng để bắt đầu tập viết.');
      return;
    }

    const size = Math.min(260, Math.max(200, (this.containerEl.clientWidth || 240) - 8));

    if (typeof window !== 'undefined' && window.HanziWriter) {
      try {
        this.writer = window.HanziWriter.create(this.containerEl, char, {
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
        });
        if (startQuiz) this.startQuiz();
        else {
          this.writer.showCharacter();
          this._setStatus(`Đang hiển thị chữ "${char}". Bấm "Xem nét mẫu" hoặc "Tập viết".`);
        }
        return;
      } catch {
        // fall through to offline canvas
      }
    }

    this._mountOfflineCanvas(char, size);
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
      this._setStatus(`Chế độ bảng vẽ offline: hãy tự tập viết chữ "${this.currentChar}" trong ô vuông.`);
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
          this.onQuizComplete?.({ char: this.currentChar, totalMistakes: summary.totalMistakes || 0, score });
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
    }
    return this.showOutline;
  }

  clearFallback() {
    if (!this.fallbackCanvas) return;
    const ctx = this.fallbackCanvas.getContext('2d');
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
      ctx.font = `700 ${Math.round(s * 0.72)}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(char, s / 2, s / 2 + 4);
    }
  }

  _mountOfflineCanvas(char, size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.style.touchAction = 'none';
    canvas.style.display = 'block';
    canvas.style.margin = '0 auto';
    canvas.style.cursor = 'crosshair';
    this.containerEl.appendChild(canvas);
    this.fallbackCanvas = canvas;

    const ctx = canvas.getContext('2d');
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
    window.addEventListener('pointerup', end);
    this._setStatus(`Bảng tập viết tay cho chữ "${char}" (vẽ trực tiếp bằng ngón tay hoặc chuột).`);
  }
}
