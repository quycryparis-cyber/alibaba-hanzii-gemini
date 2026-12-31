/**
 * Tier-1 (0-Token) — HanCidian Pure-JS Acoustic DSP Pronunciation Engine
 * Zero external dependencies. 100% Node 20+ testable & Browser Inline Blob Worker capable.
 *
 * Implements:
 *  - Anti-aliased mono resampling to 16 kHz (8s / 128,000-sample hard cap)
 *  - Adaptive 10th-percentile noise-floor VAD (rejects silence / <120 ms voiced audio)
 *  - YIN pitch tracker (30 ms window, 10 ms hop, 75-450 Hz, parabolic interpolation, 5-frame median smoothing)
 *  - Radix-2 512-pt FFT + 16-band Log-Mel filterbank + Spectral Centroid + ZCR + RMS
 *  - Mandarin Pinyin tone sequence parser with Tone-3 sandhi (3+3 -> 2+3) & 不/一 sandhi
 *  - Chao 5-level canonical semitone contour generator (offline / fallback reference)
 *  - Energy-valley syllable segmentation + per-syllable tone classification (1..5)
 *  - Sakoe-Chiba banded DTW supporting 1D semitone curves & 16D Mel vector frames
 *  - Full transparent 0-100 acoustic evaluation (AI audio DTW or Canonical Chao DTW)
 *  - Zero-jank Inline Blob Web Worker runner with automatic direct fallback
 */

function buildDspKernel() {
  const TARGET_SR = 16000;
  const MAX_AUDIO_SECONDS = 8;
  const MAX_SAMPLES_16K = TARGET_SR * MAX_AUDIO_SECONDS; // 128,000 samples

  const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

  const TONE_MARK_MAP = {
    'ā': ['a', 1], 'á': ['a', 2], 'ǎ': ['a', 3], 'à': ['a', 4],
    'ē': ['e', 1], 'é': ['e', 2], 'ě': ['e', 3], 'è': ['e', 4],
    'ī': ['i', 1], 'í': ['i', 2], 'ǐ': ['i', 3], 'ì': ['i', 4],
    'ō': ['o', 1], 'ó': ['o', 2], 'ǒ': ['o', 3], 'ò': ['o', 4],
    'ū': ['u', 1], 'ú': ['u', 2], 'ǔ': ['u', 3], 'ù': ['u', 4],
    'ǖ': ['ü', 1], 'ǘ': ['ü', 2], 'ǚ': ['ü', 3], 'ǜ': ['ü', 4],
    'Ā': ['A', 1], 'Á': ['A', 2], 'Ǎ': ['A', 3], 'À': ['A', 4],
    'Ē': ['E', 1], 'É': ['E', 2], 'Ě': ['E', 3], 'È': ['E', 4],
    'Ī': ['I', 1], 'Í': ['I', 2], 'Ǐ': ['I', 3], 'Ì': ['I', 4],
    'Ō': ['O', 1], 'Ó': ['O', 2], 'Ǒ': ['O', 3], 'Ò': ['O', 4],
    'Ū': ['U', 1], 'Ú': ['U', 2], 'Ǔ': ['U', 3], 'Ù': ['U', 4],
    'Ǖ': ['Ü', 1], 'Ǘ': ['Ü', 2], 'Ǚ': ['Ü', 3], 'Ǜ': ['Ü', 4],
  };

  // Compact high-frequency single-char fallback Pinyin for custom phrases when pinyin is omitted
  const FALLBACK_CHAR_PINYIN = {
    '我': 'wǒ', '你': 'nǐ', '您': 'nín', '他': 'tā', '她': 'tā', '它': 'tā', '们': 'men',
    '好': 'hǎo', '吗': 'ma', '呢': 'ne', '吧': 'ba', '的': 'de', '了': 'le', '着': 'zhe',
    '过': 'guò', '在': 'zài', '是': 'shì', '有': 'yǒu', '没': 'méi', '不': 'bù', '很': 'hěn',
    '太': 'tài', '最': 'zuì', '也': 'yě', '都': 'dōu', '就': 'jiù', '还': 'hái', '再': 'zài',
    '这': 'zhè', '那': 'nà', '哪': 'nǎ', '谁': 'shéi', '什': 'shén', '么': 'me', '怎': 'zěn',
    '一': 'yī', '二': 'èr', '两': 'liǎng', '三': 'sān', '四': 'sì', '五': 'wǔ', '六': 'liù',
    '七': 'qī', '八': 'bā', '九': 'jiǔ', '十': 'shí', '百': 'bǎi', '千': 'qiān', '万': 'wàn',
    '个': 'gè', '谢': 'xiè', '对': 'duì', '起': 'qǐ', '关': 'guān', '系': 'xì', '请': 'qǐng',
    '问': 'wèn', '说': 'shuō', '话': 'huà', '看': 'kàn', '见': 'jiàn', '听': 'tīng', '写': 'xiě',
    '读': 'dú', '学': 'xué', '习': 'xí', '中': 'zhōng', '国': 'guó', '汉': 'hàn', '语': 'yǔ',
    '人': 'rén', '天': 'tiān', '今': 'jīn', '明': 'míng', '昨': 'zuó', '年': 'nián', '月': 'yuè',
    '日': 'rì', '时': 'shí', '间': 'jiān', '高': 'gāo', '兴': 'xìng', '爱': 'ài', '想': 'xiǎng',
    '要': 'yào', '会': 'huì', '能': 'néng', '可': 'kě', '以': 'yǐ', '去': 'qù', '来': 'lái',
    '吃': 'chī', '喝': 'hē', '茶': 'chá', '饭': 'fàn', '水': 'shuǐ', '买': 'mǎi', '卖': 'mài',
    '多': 'duō', '少': 'shǎo', '钱': 'qián', '大': 'dà', '小': 'xiǎo', '新': 'xīn', '老': 'lǎo',
    '工': 'gōng', '作': 'zuò', '朋': 'péng', '友': 'yǒu', '家': 'jiā', '爸': 'bà', '妈': 'mā',
    '马': 'mǎ', '骂': 'mà', '麻': 'má', '师': 'shī', '生': 'shēng', '第': 'dì',
  };

  // Valid Pinyin finals (longest first for greedy syllable splitting when spaces are omitted)
  const PINYIN_INITIALS = [
    'zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l',
    'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w',
  ];
  const PINYIN_FINALS = [
    'iang', 'iong', 'uang', 'ueng',
    'ang', 'eng', 'ing', 'ong', 'ian', 'iao', 'uan', 'uai', 'van', 'üan',
    'ai', 'ei', 'ao', 'ou', 'an', 'en', 'in', 'un', 'er',
    'ia', 'ie', 'iu', 'ua', 'uo', 'ui', 'ue', 've', 'üe', 'vn', 'ün',
    'a', 'o', 'e', 'i', 'u', 'v', 'ü',
  ];

  // Precomputed 512-pt FFT tables (lazy-initialized once per kernel)
  const FFT_SIZE = 512;
  const FFT_HALF = FFT_SIZE >> 1; // 256
  let fftTables = null;
  let melBankCache = null;

  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    return v < lo ? lo : v > hi ? hi : v;
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  function getFftTables() {
    if (fftTables) return fftTables;
    const bitRev = new Uint16Array(FFT_SIZE);
    const bits = Math.log2(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i += 1) {
      let r = 0;
      let x = i;
      for (let b = 0; b < bits; b += 1) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      bitRev[i] = r;
    }
    const cosTable = new Float32Array(FFT_HALF);
    const sinTable = new Float32Array(FFT_HALF);
    for (let i = 0; i < FFT_HALF; i += 1) {
      const ang = (-2 * Math.PI * i) / FFT_SIZE;
      cosTable[i] = Math.cos(ang);
      sinTable[i] = Math.sin(ang);
    }
    const hann = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i += 1) {
      hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
    }
    fftTables = { bitRev, cosTable, sinTable, hann };
    return fftTables;
  }

  function fft512InPlace(re, im) {
    const { bitRev, cosTable, sinTable } = getFftTables();
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const j = bitRev[i];
      if (j > i) {
        const tr = re[i]; re[i] = re[j]; re[j] = tr;
        const ti = im[i]; im[i] = im[j]; im[j] = ti;
      }
    }
    for (let size = 2; size <= FFT_SIZE; size <<= 1) {
      const half = size >> 1;
      const step = FFT_SIZE / size;
      for (let i = 0; i < FFT_SIZE; i += size) {
        let twIdx = 0;
        for (let j = i; j < i + half; j += 1) {
          const k = j + half;
          const wr = cosTable[twIdx];
          const wi = sinTable[twIdx];
          const tr = wr * re[k] - wi * im[k];
          const ti = wr * im[k] + wi * re[k];
          re[k] = re[j] - tr;
          im[k] = im[j] - ti;
          re[j] += tr;
          im[j] += ti;
          twIdx += step;
        }
      }
    }
  }

  function hzToMel(hz) {
    return 2595 * Math.log10(1 + hz / 700);
  }

  function melToHz(mel) {
    return 700 * (Math.pow(10, mel / 2595) - 1);
  }

  function getMelFilterbank(sr, numBands = 16) {
    if (melBankCache && melBankCache.sr === sr && melBankCache.numBands === numBands) {
      return melBankCache.filters;
    }
    const fMin = 80;
    const fMax = Math.min(7600, sr * 0.48);
    const melMin = hzToMel(fMin);
    const melMax = hzToMel(fMax);
    const melPoints = new Float64Array(numBands + 2);
    for (let i = 0; i < numBands + 2; i += 1) {
      melPoints[i] = melMin + (i / (numBands + 1)) * (melMax - melMin);
    }
    const bins = new Int32Array(numBands + 2);
    for (let i = 0; i < numBands + 2; i += 1) {
      const hz = melToHz(melPoints[i]);
      bins[i] = clamp(Math.floor(((FFT_SIZE + 1) * hz) / sr), 0, FFT_HALF);
    }
    // Store sparse non-zero weights per band for speed
    const filters = [];
    for (let m = 1; m <= numBands; m += 1) {
      const left = bins[m - 1];
      const center = Math.max(left + 1, bins[m]);
      const right = Math.max(center + 1, bins[m + 1]);
      const entries = [];
      for (let k = left; k < center && k <= FFT_HALF; k += 1) {
        const w = (k - left) / Math.max(1, center - left);
        if (w > 0) entries.push([k, w]);
      }
      for (let k = center; k <= right && k <= FFT_HALF; k += 1) {
        const w = (right - k) / Math.max(1, right - center);
        if (w > 0) entries.push([k, w]);
      }
      if (entries.length === 0) {
        entries.push([clamp(center, 0, FFT_HALF), 1]);
      }
      filters.push(entries);
    }
    melBankCache = { sr, numBands, filters };
    return filters;
  }

  /**
   * 1. Resample arbitrary mono PCM float samples to 16 kHz mono Float32Array.
   * Caps at 8 seconds (128,000 samples). Uses box-averaged anti-aliasing when downsampling.
   */
  function resampleMonoTo16k(float32Samples, inputSampleRate = TARGET_SR) {
    if (!float32Samples || !float32Samples.length) {
      return new Float32Array(0);
    }
    const srIn = Number.isFinite(Number(inputSampleRate)) && Number(inputSampleRate) > 0
      ? Number(inputSampleRate)
      : TARGET_SR;
    const srcLen = float32Samples.length;
    const maxInputLen = Math.min(srcLen, Math.ceil(srIn * MAX_AUDIO_SECONDS));

    if (Math.abs(srIn - TARGET_SR) < 1) {
      const outLen = Math.min(maxInputLen, MAX_SAMPLES_16K);
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i += 1) {
        const v = float32Samples[i];
        out[i] = Number.isFinite(v) ? clamp(v, -1, 1) : 0;
      }
      return out;
    }

    const ratio = srIn / TARGET_SR;
    const outLen = Math.min(MAX_SAMPLES_16K, Math.max(1, Math.floor(maxInputLen / ratio)));
    const out = new Float32Array(outLen);

    if (ratio > 1.0) {
      // Downsampling: anti-aliased windowed average over [start, end)
      for (let i = 0; i < outLen; i += 1) {
        const start = i * ratio;
        const end = Math.min(maxInputLen, (i + 1) * ratio);
        const i0 = Math.floor(start);
        const i1 = Math.min(maxInputLen - 1, Math.ceil(end) - 1);
        if (i1 <= i0) {
          out[i] = clamp(float32Samples[i0] || 0, -1, 1);
        } else {
          let sum = 0;
          let wSum = 0;
          for (let j = i0; j <= i1; j += 1) {
            const left = Math.max(start, j);
            const right = Math.min(end, j + 1);
            const w = Math.max(0, right - left);
            if (w > 0) {
              sum += (float32Samples[j] || 0) * w;
              wSum += w;
            }
          }
          out[i] = wSum > 0 ? clamp(sum / wSum, -1, 1) : 0;
        }
      }
    } else {
      // Upsampling: linear interpolation
      for (let i = 0; i < outLen; i += 1) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const a = float32Samples[idx] || 0;
        const b = idx + 1 < maxInputLen ? (float32Samples[idx + 1] || 0) : a;
        out[i] = clamp(a + (b - a) * frac, -1, 1);
      }
    }
    return out;
  }

  /**
   * 2. Adaptive 10th-percentile noise-floor VAD.
   * Refuses silence / too-short audio (< 120 ms voiced).
   */
  function computeVadBounds(samples16k, sr = TARGET_SR) {
    if (!samples16k || samples16k.length === 0) {
      return {
        hasSpeech: false,
        voicedMs: 0,
        startSample: 0,
        endSample: 0,
        peakRms: 0,
        meanRms: 0,
        snrDb: 0,
      };
    }
    const frameLen = Math.max(64, Math.round(sr * 0.02)); // 20ms = 320
    const hopLen = Math.max(32, Math.round(sr * 0.01));   // 10ms = 160
    const hopMs = (hopLen / sr) * 1000;

    if (samples16k.length < frameLen) {
      let sq = 0;
      for (let i = 0; i < samples16k.length; i += 1) sq += samples16k[i] * samples16k[i];
      const rms = Math.sqrt(sq / samples16k.length);
      return {
        hasSpeech: false,
        voicedMs: 0,
        startSample: 0,
        endSample: samples16k.length,
        peakRms: round2(rms),
        meanRms: round2(rms),
        snrDb: 0,
      };
    }

    const numFrames = Math.floor((samples16k.length - frameLen) / hopLen) + 1;
    const frameRms = new Float32Array(numFrames);
    let peakRms = 0;
    let sumRms = 0;

    for (let f = 0; f < numFrames; f += 1) {
      const offset = f * hopLen;
      let sumSq = 0;
      for (let i = 0; i < frameLen; i += 1) {
        const v = samples16k[offset + i];
        sumSq += v * v;
      }
      const r = Math.sqrt(sumSq / frameLen);
      frameRms[f] = r;
      if (r > peakRms) peakRms = r;
      sumRms += r;
    }

    const meanRms = sumRms / numFrames;
    if (peakRms < 0.004 || meanRms < 0.0005) {
      return {
        hasSpeech: false,
        voicedMs: 0,
        startSample: 0,
        endSample: 0,
        peakRms: Number(peakRms.toFixed(5)),
        meanRms: Number(meanRms.toFixed(5)),
        snrDb: 0,
      };
    }

    const sortedRms = Float32Array.from(frameRms).sort();
    const p10Idx = Math.min(numFrames - 1, Math.floor(numFrames * 0.10));
    const p10 = sortedRms[p10Idx];

    // Adaptive threshold: handles both normal recordings (quiet p10 ambient noise)
    // and pre-trimmed / continuous synthetic signals where signal spans >90% of buffer.
    let threshold;
    let noiseFloorEst;
    if (p10 < 0.03) {
      noiseFloorEst = Math.max(1e-5, p10);
      threshold = Math.max(0.008, p10 * 2.5, peakRms * 0.08);
    } else {
      // High-occupancy signal (>90% active audio): protect against false rejection
      noiseFloorEst = Math.max(0.002, p10 * 0.05);
      threshold = Math.min(p10 * 0.85, Math.max(0.012, peakRms * 0.15));
    }

    const rawActive = new Uint8Array(numFrames);
    for (let f = 0; f < numFrames; f += 1) {
      if (frameRms[f] >= threshold) rawActive[f] = 1;
    }

    // 2-frame hangover smoothing so brief stop-consonant closures stay inside utterance
    const active = new Uint8Array(numFrames);
    let hangover = 0;
    for (let f = 0; f < numFrames; f += 1) {
      if (rawActive[f]) {
        active[f] = 1;
        hangover = 2;
      } else if (hangover > 0) {
        active[f] = 1;
        hangover -= 1;
      }
    }

    let voicedFrames = 0;
    let firstActive = -1;
    let lastActive = -1;
    let speechRmsSum = 0;

    for (let f = 0; f < numFrames; f += 1) {
      if (active[f]) {
        voicedFrames += 1;
        speechRmsSum += frameRms[f];
        if (firstActive === -1) firstActive = f;
        lastActive = f;
      }
    }

    // Raw voiced count (without hangover inflation) for accurate voicedMs gate
    let rawVoicedFrames = 0;
    for (let f = 0; f < numFrames; f += 1) {
      if (rawActive[f]) rawVoicedFrames += 1;
    }
    const voicedMs = Math.round(rawVoicedFrames * hopMs);
    const hasSpeech = voicedMs >= 120 && peakRms >= 0.005 && firstActive !== -1;

    const startSample = firstActive === -1 ? 0 : Math.max(0, firstActive * hopLen);
    const endSample = lastActive === -1 ? 0 : Math.min(samples16k.length, lastActive * hopLen + frameLen);
    const speechRms = voicedFrames > 0 ? speechRmsSum / voicedFrames : 0;
    const snrDb = speechRms > 0
      ? round1(clamp(20 * Math.log10((speechRms + 1e-6) / (noiseFloorEst + 1e-6)), 0, 60))
      : 0;

    return {
      hasSpeech,
      voicedMs,
      startSample,
      endSample,
      peakRms: Number(peakRms.toFixed(5)),
      meanRms: Number(meanRms.toFixed(5)),
      snrDb,
    };
  }

  /**
   * 3. YIN pitch tracker:
   *  - 30 ms window (480 @ 16k), 10 ms hop (160 @ 16k)
   *  - Cumulative mean normalized difference d'(tau) over 75-450 Hz
   *  - Parabolic interpolation + 5-frame median smoothing
   *  - Returns { f0Hz[], semitones[], voicedFlags[], hnr[], medianF0 }
   */
  function extractYinPitchTrack(samples16k, sr = TARGET_SR) {
    const winLen = Math.round(sr * 0.03); // 480
    const hopLen = Math.round(sr * 0.01); // 160
    const tauMin = Math.max(2, Math.floor(sr / 450)); // ~35
    const tauMax = Math.min(winLen - 16, Math.ceil(sr / 75)); // ~214
    const halfW = Math.min(winLen - tauMax - 1, Math.floor(winLen * 0.5)); // ~240

    if (!samples16k || samples16k.length < winLen || halfW < 32) {
      return { f0Hz: [], semitones: [], voicedFlags: [], hnr: [], medianF0: 0 };
    }

    const numFrames = Math.floor((samples16k.length - winLen) / hopLen) + 1;
    const rawF0 = new Float32Array(numFrames);
    const voicedFlags = new Array(numFrames).fill(false);
    const hnr = new Array(numFrames).fill(0);

    const diff = new Float64Array(tauMax + 1);
    const cmnd = new Float64Array(tauMax + 1);

    const YIN_THRESH = 0.15;
    const YIN_FALLBACK_THRESH = 0.30;

    for (let f = 0; f < numFrames; f += 1) {
      const offset = f * hopLen;

      // Fast energy gate per frame
      let energy = 0;
      for (let j = 0; j < halfW; j += 1) {
        const s = samples16k[offset + j];
        energy += s * s;
      }
      const frameRms = Math.sqrt(energy / halfW);
      if (frameRms < 0.004) {
        continue;
      }

      // Difference function d(tau)
      diff[0] = 0;
      cmnd[0] = 1;
      let runningSum = 0;
      for (let tau = 1; tau <= tauMax; tau += 1) {
        let sum = 0;
        for (let j = 0; j < halfW; j += 1) {
          const delta = samples16k[offset + j] - samples16k[offset + j + tau];
          sum += delta * delta;
        }
        diff[tau] = sum;
        runningSum += sum;
        cmnd[tau] = runningSum > 1e-12 ? (sum * tau) / runningSum : 1;
      }

      // Absolute threshold search in [tauMin, tauMax]
      let bestTau = -1;
      for (let tau = tauMin; tau <= tauMax; tau += 1) {
        if (cmnd[tau] < YIN_THRESH) {
          while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) {
            tau += 1;
          }
          bestTau = tau;
          break;
        }
      }

      // Fallback to global minimum if moderately periodic
      if (bestTau === -1) {
        let minVal = Infinity;
        let minTau = -1;
        for (let tau = tauMin; tau <= tauMax; tau += 1) {
          if (cmnd[tau] < minVal) {
            minVal = cmnd[tau];
            minTau = tau;
          }
        }
        if (minTau !== -1 && minVal < YIN_FALLBACK_THRESH) {
          bestTau = minTau;
        }
      }

      if (bestTau !== -1) {
        // Parabolic interpolation around bestTau
        let betterTau = bestTau;
        if (bestTau > tauMin && bestTau < tauMax) {
          const s0 = cmnd[bestTau - 1];
          const s1 = cmnd[bestTau];
          const s2 = cmnd[bestTau + 1];
          const denom = 2 * (s0 - 2 * s1 + s2);
          if (Math.abs(denom) > 1e-12) {
            const shift = clamp((s0 - s2) / denom, -0.5, 0.5);
            betterTau = bestTau + shift;
          }
        }
        const f0 = sr / betterTau;
        if (f0 >= 75 && f0 <= 450) {
          rawF0[f] = f0;
          voicedFlags[f] = true;
          const periodicity = clamp(1 - cmnd[bestTau], 0.01, 0.999);
          hnr[f] = round1(clamp(10 * Math.log10(periodicity / (1 - periodicity)), 0, 30));
        }
      }
    }

    // 5-frame median smoothing across voiced neighbors (eliminates single-frame octave jumps)
    const f0Hz = new Array(numFrames).fill(0);
    for (let f = 0; f < numFrames; f += 1) {
      if (!voicedFlags[f]) {
        f0Hz[f] = 0;
        continue;
      }
      const win = [];
      for (let k = Math.max(0, f - 2); k <= Math.min(numFrames - 1, f + 2); k += 1) {
        if (voicedFlags[k] && rawF0[k] > 0) win.push(rawF0[k]);
      }
      win.sort((a, b) => a - b);
      f0Hz[f] = win.length > 0 ? round2(win[Math.floor(win.length / 2)]) : 0;
    }

    const voicedF0Values = [];
    for (let f = 0; f < numFrames; f += 1) {
      if (voicedFlags[f] && f0Hz[f] > 0) voicedF0Values.push(f0Hz[f]);
    }
    voicedF0Values.sort((a, b) => a - b);
    const medianF0 = voicedF0Values.length > 0
      ? round2(voicedF0Values[Math.floor(voicedF0Values.length / 2)])
      : 0;

    const semitones = new Array(numFrames).fill(0);
    if (medianF0 > 0) {
      for (let f = 0; f < numFrames; f += 1) {
        if (voicedFlags[f] && f0Hz[f] > 0) {
          semitones[f] = round2(clamp(12 * Math.log2(f0Hz[f] / medianF0), -12, 12));
        }
      }
    }

    return { f0Hz, semitones, voicedFlags, hnr, medianF0 };
  }

  /**
   * 4. Spectral features:
   *  - Radix-2 512-pt FFT (32 ms window, 10 ms hop = 160 samples)
   *  - 16-band Log-Mel filterbank (melFrames[][])
   *  - Spectral Centroid (Hz), Zero-Crossing Rate (zcr[]), RMS energy envelope (rms[])
   */
  function extractSpectralFeatures(samples16k, sr = TARGET_SR) {
    const hopLen = Math.round(sr * 0.01); // 160
    if (!samples16k || samples16k.length < FFT_SIZE) {
      return { melFrames: [], spectralCentroid: [], zcr: [], rms: [] };
    }
    const { hann } = getFftTables();
    const melBank = getMelFilterbank(sr, 16);
    const numFrames = Math.floor((samples16k.length - FFT_SIZE) / hopLen) + 1;

    const melFrames = new Array(numFrames);
    const spectralCentroid = new Array(numFrames);
    const zcr = new Array(numFrames);
    const rms = new Array(numFrames);

    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    const power = new Float32Array(FFT_HALF + 1);
    const binHz = sr / FFT_SIZE;

    for (let f = 0; f < numFrames; f += 1) {
      const offset = f * hopLen;
      let sumSq = 0;
      let crossings = 0;
      let prev = samples16k[offset];

      for (let i = 0; i < FFT_SIZE; i += 1) {
        const s = samples16k[offset + i];
        sumSq += s * s;
        if (i > 0 && ((prev >= 0 && s < 0) || (prev < 0 && s >= 0))) {
          crossings += 1;
        }
        prev = s;
        re[i] = s * hann[i];
        im[i] = 0;
      }

      rms[f] = Math.sqrt(sumSq / FFT_SIZE);
      zcr[f] = crossings / (FFT_SIZE - 1);

      fft512InPlace(re, im);

      let magSum = 0;
      let weightedFreqSum = 0;
      for (let k = 0; k <= FFT_HALF; k += 1) {
        const p = re[k] * re[k] + im[k] * im[k];
        power[k] = p;
        const mag = Math.sqrt(p);
        magSum += mag;
        weightedFreqSum += mag * (k * binHz);
      }
      spectralCentroid[f] = magSum > 1e-9 ? round1(weightedFreqSum / magSum) : 0;

      const melVec = new Array(16);
      for (let b = 0; b < 16; b += 1) {
        const entries = melBank[b];
        let e = 0;
        for (let j = 0; j < entries.length; j += 1) {
          e += power[entries[j][0]] * entries[j][1];
        }
        melVec[b] = Math.log(e + 1e-6);
      }
      melFrames[f] = melVec;
    }

    return { melFrames, spectralCentroid, zcr, rms };
  }

  // ---- Mandarin Pinyin & Tone Sandhi Parser ----

  function stripToneToPlainAndNumber(syllableRaw) {
    const clean = String(syllableRaw || '').trim();
    if (!clean) return { plain: '', tone: 5, display: '' };

    // Numbered tone at end (e.g., ni3, hao3, ma5, ma0)
    const numMatch = clean.match(/^([a-zA-ZüÜvV:']+)([0-5])$/);
    if (numMatch) {
      const base = numMatch[1].replace(/v/gi, 'ü').replace(/u:/gi, 'ü');
      const num = Number(numMatch[2]);
      const tone = num === 0 ? 5 : num;
      return { plain: base.toLowerCase(), tone, display: clean };
    }

    let detectedTone = 5;
    let plain = '';
    for (const ch of clean) {
      if (TONE_MARK_MAP[ch]) {
        plain += TONE_MARK_MAP[ch][0].toLowerCase();
        detectedTone = TONE_MARK_MAP[ch][1];
      } else if (/[a-zA-ZüÜvV]/.test(ch)) {
        plain += ch === 'v' || ch === 'V' ? 'ü' : ch.toLowerCase();
      }
    }
    return { plain, tone: detectedTone, display: clean };
  }

  function splitConcatenatedPinyin(token) {
    const raw = String(token || '').trim();
    if (!raw) return [];
    // If token already looks like a single syllable with <= 1 tone mark & <= 6 letters, check fast
    const partsByApostrophe = raw.split(/['’\-]+/).filter(Boolean);
    const out = [];

    for (const part of partsByApostrophe) {
      // Handle numbered concatenation like "ni3hao3"
      if (/[0-5]/.test(part)) {
        const numberedMatches = part.match(/[a-zA-ZüÜvV]+[0-5]?/g);
        if (numberedMatches && numberedMatches.length > 0) {
          out.push(...numberedMatches);
          continue;
        }
      }

      // Greedy longest-match Mandarin syllable splitter on diacritic/plain pinyin
      const chars = Array.from(part);
      const plainChars = chars.map((c) => {
        if (TONE_MARK_MAP[c]) return TONE_MARK_MAP[c][0].toLowerCase();
        return c === 'v' || c === 'V' ? 'ü' : c.toLowerCase();
      });
      const plainStr = plainChars.join('');

      let idx = 0;
      let safety = 0;
      while (idx < plainStr.length && safety < 64) {
        safety += 1;
        const rest = plainStr.slice(idx);
        let bestLen = 0;

        // Match optional initial + final (preferring longest valid match that doesn't strand next char)
        const initCandidates = [''];
        for (const ini of PINYIN_INITIALS) {
          if (rest.startsWith(ini)) {
            initCandidates.push(ini);
            break;
          }
        }

        const possibleLens = [];
        for (const ini of initCandidates) {
          const afterIni = rest.slice(ini.length);
          for (const fin of PINYIN_FINALS) {
            if (afterIni.startsWith(fin)) {
              possibleLens.push(ini.length + fin.length);
            }
          }
        }

        // Deduplicate & sort descending
        const uniqueLens = Array.from(new Set(possibleLens)).sort((a, b) => b - a);
        for (const candLen of uniqueLens) {
          // Ensure a candidate does not contain 2 tone marks
          let toneMarks = 0;
          for (let k = idx; k < idx + candLen; k += 1) {
            if (TONE_MARK_MAP[chars[k]]) toneMarks += 1;
          }
          if (toneMarks > 1) continue;

          const rem = rest.slice(candLen);
          if (rem.length === 0) {
            bestLen = candLen;
            break;
          }
          // Check whether remainder starts cleanly with a valid syllable onset/vowel
          const remStartsValid =
            PINYIN_INITIALS.some((ini) => rem.startsWith(ini)) ||
            PINYIN_FINALS.some((fin) => rem.startsWith(fin));
          if (remStartsValid) {
            bestLen = candLen;
            break;
          }
        }

        if (bestLen === 0) {
          bestLen = uniqueLens.length > 0 ? uniqueLens[0] : 1;
        }
        out.push(chars.slice(idx, idx + bestLen).join(''));
        idx += bestLen;
      }
    }
    return out;
  }

  /**
   * 5. Parse Mandarin tone numbers (1..5) per Hanzi character, applying standard:
   *    - Tone-3 sandhi (3 + 3 -> 2 + 3)
   *    - 不 (bù) sandhi (before T4 -> T2)
   *    - 一 (yī) sandhi (before T4 -> T2; before T1/T2/T3 -> T4; final/ordinal -> T1)
   */
  function parseMandarinToneSequence(hanzi = '', pinyin = '') {
    const hanziChars = Array.from(String(hanzi || '')).filter((c) => HANZI_RE.test(c));

    // Tokenize pinyin into per-syllable strings
    const rawPinyin = String(pinyin || '')
      .replace(/[，。！？、；：""''（）()【】\[\],.!?;:/|]/g, ' ')
      .trim();

    let syllables = [];
    if (rawPinyin) {
      const whitespaceTokens = rawPinyin.split(/\s+/).filter(Boolean);
      for (const tok of whitespaceTokens) {
        const split = splitConcatenatedPinyin(tok);
        if (split.length > 0) syllables.push(...split);
      }
    }

    // If Hanzi is present and Pinyin is empty/incomplete, synthesize per-char fallback
    if (hanziChars.length > 0 && syllables.length < hanziChars.length) {
      const filled = [];
      for (let i = 0; i < hanziChars.length; i += 1) {
        if (syllables[i]) {
          filled.push(syllables[i]);
        } else {
          filled.push(FALLBACK_CHAR_PINYIN[hanziChars[i]] || 'a');
        }
      }
      syllables = filled;
    }

    const count = hanziChars.length > 0 ? hanziChars.length : Math.max(1, syllables.length);
    const items = [];
    for (let i = 0; i < count; i += 1) {
      const ch = hanziChars[i] || `字${i + 1}`;
      const pyRaw = syllables[i] || FALLBACK_CHAR_PINYIN[ch] || '';
      const parsed = stripToneToPlainAndNumber(pyRaw);
      // Respect canonical base tones of 不 (4) and 一 (1) if input omitted diacritic
      let baseTone = parsed.tone;
      if (ch === '不' && (!pyRaw || parsed.plain === 'bu') && baseTone === 5) baseTone = 4;
      if (ch === '一' && (!pyRaw || parsed.plain === 'yi') && baseTone === 5) baseTone = 1;
      items.push({
        char: ch,
        pinyin: parsed.display || pyRaw || '',
        plain: parsed.plain,
        baseTone,
        tone: baseTone,
        sandhiApplied: null,
      });
    }

    // Apply 不 & 一 sandhi first (before T3 sandhi so 一 + T3 becomes 4 + 3, not affected by T3)
    for (let i = 0; i < items.length; i += 1) {
      const cur = items[i];
      const next = i + 1 < items.length ? items[i + 1] : null;
      const prev = i > 0 ? items[i - 1] : null;

      if (cur.char === '不' && next) {
        if (next.baseTone === 4) {
          cur.tone = 2;
          cur.sandhiApplied = 'bu_before_t4';
        }
      } else if (cur.char === '一' && next) {
        // Skip ordinal "第一" or counting sequence "一二三"
        const isOrdinal = prev && prev.char === '第';
        const isCounting = /[二三四五六七八九十零]/.test(next.char);
        if (!isOrdinal && !isCounting) {
          if (next.baseTone === 4) {
            cur.tone = 2;
            cur.sandhiApplied = 'yi_before_t4';
          } else if (next.baseTone === 1 || next.baseTone === 2 || next.baseTone === 3) {
            cur.tone = 4;
            cur.sandhiApplied = 'yi_before_t123';
          }
        }
      }
    }

    // Apply Mandarin Tone-3 sandhi (3 + 3 -> 2 + 3), scanning left-to-right across consecutive T3 runs
    for (let i = 0; i < items.length - 1; i += 1) {
      if (items[i].tone === 3 && items[i + 1].tone === 3) {
        items[i].tone = 2;
        items[i].sandhiApplied = 'tone3_sandhi';
      }
    }

    return {
      chars: items.map((x) => x.char),
      pinyins: items.map((x) => x.pinyin),
      baseTones: items.map((x) => x.baseTone),
      tones: items.map((x) => x.tone),
      items,
    };
  }

  /**
   * 6. Generate Chao 5-level canonical semitone target contour:
   *    - T1: flat high (+3.5 st)
   *    - T2: rising (-2.0 -> +3.5 st)
   *    - T3: dipping (-1.0 -> -4.5 -> +0.5 st)
   *    - T4: falling (+4.5 -> -4.0 st)
   *    - T5: neutral (0.0 st)
   */
  function evaluateChaoPoint(tone, u) {
    const t = clamp(u, 0, 1);
    switch (tone) {
      case 1:
        return 3.5;
      case 2: {
        // Gentle onset at -2.0 then smooth rise to +3.5
        if (t < 0.2) return -2.0 + 0.5 * (t / 0.2);
        const r = (t - 0.2) / 0.8;
        return -1.5 + 5.0 * (r * r * (3 - 2 * r));
      }
      case 3: {
        // Dipping -1.0 -> -4.5 around u=0.55 -> +0.5
        if (t <= 0.55) {
          const r = t / 0.55;
          return -1.0 - 3.5 * Math.sin((r * Math.PI) / 2);
        }
        const r = (t - 0.55) / 0.45;
        return -4.5 + 5.0 * (r * r * (3 - 2 * r));
      }
      case 4: {
        // Crisp falling +4.5 -> -4.0
        const s = t * t * (3 - 2 * t);
        return 4.5 - 8.5 * (0.35 * t + 0.65 * s);
      }
      case 5:
      default:
        return 0.0;
    }
  }

  function buildCanonicalToneContour(toneSeq, totalFrames = 60) {
    const nFrames = Math.max(8, Math.round(Number(totalFrames) || 60));
    let tones = [];
    if (Array.isArray(toneSeq)) {
      tones = toneSeq.map((x) => (typeof x === 'object' && x !== null ? Number(x.tone ?? x.expectedTone ?? 5) : Number(x)));
    } else if (toneSeq && Array.isArray(toneSeq.tones)) {
      tones = toneSeq.tones.map(Number);
    }
    tones = tones.filter((t) => Number.isFinite(t)).map((t) => clamp(Math.round(t), 1, 5));
    if (tones.length === 0) tones = [1];

    const raw = new Float64Array(nFrames);
    const sylCount = tones.length;
    for (let i = 0; i < nFrames; i += 1) {
      const pos = (i / Math.max(1, nFrames - 1)) * sylCount;
      const sylIdx = Math.min(sylCount - 1, Math.floor(pos));
      const u = clamp(pos - sylIdx, 0, 1);
      raw[i] = evaluateChaoPoint(tones[sylIdx], u);
    }

    // Light 3-point smoothing across multi-syllable boundaries only
    const out = new Array(nFrames);
    if (sylCount === 1) {
      for (let i = 0; i < nFrames; i += 1) out[i] = round2(raw[i]);
      return out;
    }
    for (let i = 0; i < nFrames; i += 1) {
      const prev = raw[Math.max(0, i - 1)];
      const cur = raw[i];
      const next = raw[Math.min(nFrames - 1, i + 1)];
      out[i] = round2(0.2 * prev + 0.6 * cur + 0.2 * next);
    }
    return out;
  }

  /**
   * 7. Energy-valley / equal-grid syllable segmentation + per-syllable tone classification (1..5)
   */
  function smoothArray(arr, radius = 2) {
    const n = arr.length;
    const out = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      let s = 0;
      let c = 0;
      for (let k = Math.max(0, i - radius); k <= Math.min(n - 1, i + radius); k += 1) {
        s += arr[k];
        c += 1;
      }
      out[i] = c > 0 ? s / c : 0;
    }
    return out;
  }

  function classifySegmentTone(voicedSemitones, segRmsMean, globalRmsMean, durationMs, isMultiSyllable) {
    const n = voicedSemitones.length;
    if (n === 0) {
      return {
        detectedTone: 5,
        slope: 0,
        curvature: 0,
        meanSt: 0,
        rangeSt: 0,
        confidence: 0,
      };
    }

    // Trim 10% edge micro-transients when segment is long enough
    const trim = n >= 10 ? Math.floor(n * 0.1) : 0;
    const pts = voicedSemitones.slice(trim, n - trim);
    const m = pts.length;

    let sum = 0;
    let minSt = Infinity;
    let maxSt = -Infinity;
    for (let i = 0; i < m; i += 1) {
      const v = pts[i];
      sum += v;
      if (v < minSt) minSt = v;
      if (v > maxSt) maxSt = v;
    }
    const meanSt = sum / m;
    const rangeSt = maxSt - minSt;

    // Linear regression over u in [0, 1] -> slope in semitones across syllable
    let slope = 0;
    if (m >= 2) {
      let sumX = 0;
      let sumY = 0;
      let sumXX = 0;
      let sumXY = 0;
      for (let i = 0; i < m; i += 1) {
        const x = i / (m - 1);
        const y = pts[i];
        sumX += x;
        sumY += y;
        sumXX += x * x;
        sumXY += x * y;
      }
      const denom = m * sumXX - sumX * sumX;
      slope = Math.abs(denom) > 1e-9 ? (m * sumXY - sumX * sumY) / denom : 0;
    }

    // Thirds averages for curvature (dipping detection)
    const third = Math.max(1, Math.floor(m / 3));
    const avgRange = (a, b) => {
      let s = 0;
      let c = 0;
      for (let i = a; i < b && i < m; i += 1) {
        s += pts[i];
        c += 1;
      }
      return c > 0 ? s / c : meanSt;
    };
    const startSt = avgRange(0, third);
    const midSt = avgRange(third, Math.max(third + 1, m - third));
    const endSt = avgRange(Math.max(0, m - third), m);
    const curvature = midSt - 0.5 * (startSt + endSt); // negative = U-shaped dip (T3)

    let detectedTone = 1;
    let confidence = 0.75;

    // Neutral tone heuristic (only in multi-syllable utterances when short & unstressed)
    const isWeakShort = isMultiSyllable && durationMs < 150 && globalRmsMean > 0 && segRmsMean < globalRmsMean * 0.55 && Math.abs(slope) < 2.0;

    if (isWeakShort) {
      detectedTone = 5;
      confidence = 0.7;
    } else if (curvature <= -1.15 && minSt < Math.min(startSt, endSt) - 0.75) {
      // Clear dipping contour -> Tone 3
      detectedTone = 3;
      confidence = clamp(0.65 + Math.abs(curvature) * 0.08, 0.65, 0.96);
    } else if (slope <= -1.8) {
      // Clear falling contour -> Tone 4
      detectedTone = 4;
      confidence = clamp(0.65 + Math.abs(slope) * 0.05, 0.65, 0.98);
    } else if (slope >= 1.6) {
      // Clear rising contour -> Tone 2
      detectedTone = 2;
      confidence = clamp(0.65 + Math.abs(slope) * 0.05, 0.65, 0.98);
    } else if (isMultiSyllable && meanSt <= -2.0 && slope <= 1.2) {
      // Half Tone-3 (low register in multi-syllable phrases)
      detectedTone = 3;
      confidence = 0.72;
    } else if (isMultiSyllable && meanSt < 0.2 && rangeSt < 2.2 && durationMs < 180 && globalRmsMean > 0 && segRmsMean < globalRmsMean * 0.7) {
      detectedTone = 5;
      confidence = 0.65;
    } else {
      // Steady / flat sustained pitch -> Tone 1
      detectedTone = 1;
      confidence = clamp(0.95 - Math.abs(slope) * 0.12 - rangeSt * 0.06, 0.55, 0.98);
    }

    return {
      detectedTone,
      slope: round2(slope),
      curvature: round2(curvature),
      meanSt: round2(meanSt),
      rangeSt: round2(rangeSt),
      confidence: round2(confidence),
    };
  }

  function segmentSyllablesAndClassifyTones(rms, semitones, voicedFlags, targetCount = 1) {
    const nFrames = Math.min(semitones.length, voicedFlags.length);
    const kTarget = Math.max(1, Math.round(Number(targetCount) || 1));

    if (nFrames === 0) {
      return {
        segments: [],
        detectedSyllableCount: 0,
      };
    }

    // Align RMS length with pitch track length
    const rmsAligned = new Float64Array(nFrames);
    let globalRmsSum = 0;
    for (let i = 0; i < nFrames; i += 1) {
      const idx = rms.length === nFrames ? i : Math.min(rms.length - 1, Math.floor((i / nFrames) * rms.length));
      const val = rms.length > 0 ? rms[Math.max(0, idx)] : 0.1;
      rmsAligned[i] = val;
      globalRmsSum += val;
    }
    const globalRmsMean = globalRmsSum / nFrames;
    const smoothRms = smoothArray(rmsAligned, 2);

    // Find active voiced span [vStart, vEnd]
    let vStart = -1;
    let vEnd = -1;
    for (let i = 0; i < nFrames; i += 1) {
      if (voicedFlags[i]) {
        if (vStart === -1) vStart = i;
        vEnd = i;
      }
    }
    if (vStart === -1) {
      vStart = 0;
      vEnd = nFrames - 1;
    }

    // Count distinct energy peaks (detectedSyllableCount) for rhythm telemetry
    let detectedPeaks = 0;
    let maxSmoothRms = 0;
    for (let i = vStart; i <= vEnd; i += 1) {
      if (smoothRms[i] > maxSmoothRms) maxSmoothRms = smoothRms[i];
    }
    const peakMinHeight = maxSmoothRms * 0.25;
    let lastPeak = -10;
    for (let i = vStart + 1; i < vEnd; i += 1) {
      if (
        smoothRms[i] >= peakMinHeight &&
        smoothRms[i] >= smoothRms[i - 1] &&
        smoothRms[i] >= smoothRms[i + 1] &&
        i - lastPeak >= 8
      ) {
        detectedPeaks += 1;
        lastPeak = i;
      }
    }
    const detectedSyllableCount = Math.max(1, detectedPeaks);

    // Compute syllable boundaries [b0, b1, ..., b_kTarget]
    const boundaries = [vStart];
    const spanLen = Math.max(1, vEnd - vStart + 1);
    const sylWidth = spanLen / kTarget;

    for (let s = 1; s < kTarget; s += 1) {
      const ideal = vStart + s * sylWidth;
      const prevBound = boundaries[s - 1] + 2;
      const maxAllowed = vEnd - (kTarget - s) * 2;
      const searchLo = Math.max(prevBound, Math.floor(ideal - sylWidth * 0.35));
      const searchHi = Math.min(maxAllowed, Math.ceil(ideal + sylWidth * 0.35));

      let bestPos = Math.round(clamp(ideal, prevBound, Math.max(prevBound, maxAllowed)));
      let bestCost = Infinity;

      for (let pos = searchLo; pos <= searchHi; pos += 1) {
        const normRms = maxSmoothRms > 1e-6 ? smoothRms[pos] / maxSmoothRms : 0.5;
        const unvoicedBonus = voicedFlags[pos] ? 0 : -0.25;
        const distPenalty = Math.abs(pos - ideal) / Math.max(1, sylWidth) * 0.45;
        const cost = normRms + unvoicedBonus + distPenalty;
        if (cost < bestCost) {
          bestCost = cost;
          bestPos = pos;
        }
      }
      boundaries.push(bestPos);
    }
    boundaries.push(vEnd + 1);

    const segments = [];
    for (let s = 0; s < kTarget; s += 1) {
      const startFrame = boundaries[s];
      const endFrame = Math.max(startFrame + 1, boundaries[s + 1]);
      const segVoicedSt = [];
      let segRmsSum = 0;
      let segCount = 0;

      for (let i = startFrame; i < endFrame && i < nFrames; i += 1) {
        segRmsSum += rmsAligned[i];
        segCount += 1;
        if (voicedFlags[i]) {
          segVoicedSt.push(semitones[i]);
        }
      }

      const segRmsMean = segCount > 0 ? segRmsSum / segCount : 0;
      const durationMs = Math.round((endFrame - startFrame) * 10); // 10 ms hop
      const cls = classifySegmentTone(segVoicedSt, segRmsMean, globalRmsMean, durationMs, kTarget > 1);

      segments.push({
        index: s,
        startFrame,
        endFrame,
        durationMs,
        voicedFrameCount: segVoicedSt.length,
        detectedTone: cls.detectedTone,
        slope: cls.slope,
        curvature: cls.curvature,
        meanSt: cls.meanSt,
        rangeSt: cls.rangeSt,
        confidence: cls.confidence,
        contour: segVoicedSt,
      });
    }

    return {
      segments,
      detectedSyllableCount,
    };
  }

  /**
   * 8. Sakoe-Chiba banded DTW distance supporting BOTH 1D numeric arrays & multi-D vector frames (e.g. 16D Mel).
   * Returns normalized average step distance (0 = exact match).
   */
  function computeBandedDtwDistance(seqA, seqB, bandRatio = 0.25) {
    if (!seqA || !seqB || seqA.length === 0 || seqB.length === 0) {
      return Infinity;
    }
    const n = seqA.length;
    const m = seqB.length;
    const isVector = Array.isArray(seqA[0]) || ArrayBuffer.isView(seqA[0]);
    const band = Math.max(
      Math.abs(n - m) + 2,
      Math.ceil(Math.max(n, m) * clamp(Number(bandRatio) || 0.25, 0.05, 1.0)),
    );

    const INF = 1e15;
    let prev = new Float64Array(m + 1);
    let curr = new Float64Array(m + 1);
    prev.fill(INF);
    prev[0] = 0;

    for (let i = 1; i <= n; i += 1) {
      curr.fill(INF);
      const center = Math.round((i * m) / n);
      const jStart = Math.max(1, center - band);
      const jEnd = Math.min(m, center + band);
      const aVal = seqA[i - 1];

      for (let j = jStart; j <= jEnd; j += 1) {
        const bVal = seqB[j - 1];
        let dist = 0;
        if (isVector) {
          const dim = Math.min(aVal.length, bVal.length);
          let sq = 0;
          for (let d = 0; d < dim; d += 1) {
            const diff = aVal[d] - bVal[d];
            sq += diff * diff;
          }
          dist = dim > 0 ? Math.sqrt(sq / dim) : 0;
        } else {
          dist = Math.abs(aVal - bVal);
        }

        const minPrev = Math.min(prev[j], curr[j - 1], prev[j - 1]);
        curr[j] = dist + minPrev;
      }

      const tmp = prev;
      prev = curr;
      curr = tmp;
    }

    const totalCost = prev[m];
    if (!Number.isFinite(totalCost) || totalCost >= INF * 0.5) {
      return Infinity;
    }
    return totalCost / ((n + m) * 0.5);
  }

  // ---- Contour & Telemetry Helpers ----

  function resampleContourToLength(semitones, voicedFlags, targetLen = 60) {
    // Extract voiced indices; interpolate across unvoiced consonant gaps for smooth continuous contour
    const voicedIdx = [];
    for (let i = 0; i < semitones.length; i += 1) {
      if (voicedFlags[i]) voicedIdx.push(i);
    }
    if (voicedIdx.length === 0) {
      return new Array(targetLen).fill(0);
    }
    const first = voicedIdx[0];
    const last = voicedIdx[voicedIdx.length - 1];
    if (first === last) {
      return new Array(targetLen).fill(round2(semitones[first]));
    }

    // Build dense interpolated array over [first..last]
    const span = last - first + 1;
    const dense = new Float64Array(span);
    let ptr = 0;
    for (let p = 0; p < span; p += 1) {
      const origIdx = first + p;
      while (ptr + 1 < voicedIdx.length && voicedIdx[ptr + 1] < origIdx) {
        ptr += 1;
      }
      const i0 = voicedIdx[ptr];
      const i1 = ptr + 1 < voicedIdx.length ? voicedIdx[ptr + 1] : i0;
      if (origIdx <= i0 || i0 === i1) {
        dense[p] = semitones[i0];
      } else if (origIdx >= i1) {
        dense[p] = semitones[i1];
      } else {
        const frac = (origIdx - i0) / (i1 - i0);
        dense[p] = semitones[i0] + (semitones[i1] - semitones[i0]) * frac;
      }
    }

    const out = new Array(targetLen);
    for (let k = 0; k < targetLen; k += 1) {
      const pos = (k / Math.max(1, targetLen - 1)) * (span - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(span - 1, i0 + 1);
      const frac = pos - i0;
      out[k] = round2(dense[i0] + (dense[i1] - dense[i0]) * frac);
    }
    return out;
  }

  function resample1DArray(arr, targetLen = 60) {
    if (!arr || arr.length === 0) return new Array(targetLen).fill(0);
    if (arr.length === 1) return new Array(targetLen).fill(arr[0]);
    const out = new Array(targetLen);
    for (let k = 0; k < targetLen; k += 1) {
      const pos = (k / Math.max(1, targetLen - 1)) * (arr.length - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(arr.length - 1, i0 + 1);
      const frac = pos - i0;
      out[k] = arr[i0] + (arr[i1] - arr[i0]) * frac;
    }
    return out;
  }

  function normalizeMelFramesForDtw(melFrames, maxFrames = 60) {
    if (!melFrames || melFrames.length === 0) return [];
    // Downsample evenly to <= maxFrames so 16D DTW runs in <5ms
    const step = melFrames.length > maxFrames ? melFrames.length / maxFrames : 1;
    const count = Math.min(melFrames.length, maxFrames);
    const out = new Array(count);

    for (let i = 0; i < count; i += 1) {
      const src = melFrames[Math.min(melFrames.length - 1, Math.floor(i * step))];
      // Subtract per-frame mean across 16 bands -> removes microphone gain/loudness while preserving formant shape
      let mean = 0;
      for (let b = 0; b < src.length; b += 1) mean += src[b];
      mean /= src.length;
      const norm = new Array(src.length);
      for (let b = 0; b < src.length; b += 1) {
        norm[b] = src[b] - mean;
      }
      out[i] = norm;
    }
    return out;
  }

  function zeroMeanAndSoftClip(curve, clipLimit = 5.5) {
    if (!curve || curve.length === 0) return [];
    let sum = 0;
    for (let i = 0; i < curve.length; i += 1) sum += curve[i];
    const mean = sum / curve.length;
    return curve.map((v) => {
      const centered = v - mean;
      return clipLimit * Math.tanh(centered / clipLimit);
    });
  }

  function computeSlopeCurve(curve, sylCount = 1) {
    if (!curve || curve.length < 2) return [0];
    const scale = curve.length / Math.max(1, sylCount);
    const slopes = new Array(curve.length - 1);
    for (let i = 0; i < curve.length - 1; i += 1) {
      slopes[i] = clamp((curve[i + 1] - curve[i]) * scale, -12, 12);
    }
    return slopes;
  }

  function scoreSingleCharTone(expectedTone, seg, sandhiApplied) {
    const detected = seg ? seg.detectedTone : 5;
    const slope = seg ? seg.slope : 0;
    const curvature = seg ? seg.curvature : 0;
    const hasVoiced = seg && seg.voicedFrameCount >= 3;

    if (!hasVoiced) {
      return {
        score: 35,
        tipVi: `Âm tiết chưa rõ giọng — hãy đọc rõ chữ này với Thanh ${expectedTone}.`,
      };
    }

    // Build per-syllable normalized contour vs Chao canonical for this exact tone
    const canon = buildCanonicalToneContour([expectedTone], 24);
    const userSeg = resample1DArray(seg.contour, 24);
    const uNorm = zeroMeanAndSoftClip(userSeg, 5.5);
    const cNorm = zeroMeanAndSoftClip(canon, 5.5);
    const uSlope = computeSlopeCurve(uNorm, 1);
    const cSlope = computeSlopeCurve(cNorm, 1);

    const shapeDist = computeBandedDtwDistance(uNorm, cNorm, 0.25);
    const slopeDist = computeBandedDtwDistance(uSlope, cSlope, 0.25);
    const contourMatch = 100 * Math.exp(-0.18 * shapeDist - 0.085 * slopeDist);

    // Classification agreement bonus/penalty
    let classScore;
    if (detected === expectedTone) {
      classScore = 95;
    } else if (
      (expectedTone === 2 && detected === 3) ||
      (expectedTone === 3 && detected === 2)
    ) {
      classScore = 62;
    } else if (expectedTone === 5 && (detected === 1 || detected === 3)) {
      classScore = 72;
    } else if (expectedTone === 1 && detected === 5) {
      classScore = 68;
    } else {
      classScore = 25;
    }

    const score = Math.round(clamp(0.55 * contourMatch + 0.45 * classScore, 0, 100));

    // Actionable Vietnamese coaching tip
    const sandhiNote = sandhiApplied === 'tone3_sandhi'
      ? ' (Biến điệu 3+3 → đọc thành Thanh 2)'
      : sandhiApplied === 'bu_before_t4'
        ? ' (Biến điệu 不 trước Thanh 4 → đọc Thanh 2)'
        : sandhiApplied === 'yi_before_t4'
          ? ' (Biến điệu 一 trước Thanh 4 → đọc Thanh 2)'
          : sandhiApplied === 'yi_before_t123'
            ? ' (Biến điệu 一 trước Thanh 1/2/3 → đọc Thanh 4)'
            : '';

    let tipVi;
    if (score >= 85) {
      tipVi = `Chuẩn Thanh ${expectedTone}${sandhiNote}!`;
    } else if (expectedTone === 1) {
      tipVi = `Thanh 1 cần giữ cao và phẳng đều${sandhiNote} (hiện nghiêng ${slope > 0 ? 'lên' : 'xuống'} ${Math.abs(slope).toFixed(1)} st).`;
    } else if (expectedTone === 2) {
      tipVi = `Thanh 2 cần lên giọng rõ từ thấp lên cao${sandhiNote} (hiện nhận diện Thanh ${detected}).`;
    } else if (expectedTone === 3) {
      tipVi = curvature > -0.8
        ? `Thanh 3 cần hạ giọng sâu rồi nhấc nhẹ cuối âm${sandhiNote}.`
        : `Thanh 3 gần đạt, hạ thấp thêm ở giữa âm tiết${sandhiNote}.`;
    } else if (expectedTone === 4) {
      tipVi = `Thanh 4 cần đọc dứt khoát từ cao xuống thấp${sandhiNote} (hiện nhận diện Thanh ${detected}).`;
    } else {
      tipVi = `Thanh nhẹ (Thanh 5) cần đọc ngắn, nhẹ và không nhấn mạnh.`;
    }

    return { score, tipVi };
  }

  function computeAsrSimilarity(asrTranscript, targetHanzi) {
    const cleanTarget = Array.from(String(targetHanzi || '')).filter((c) => HANZI_RE.test(c));
    const cleanAsr = Array.from(String(asrTranscript || '')).filter((c) => HANZI_RE.test(c));
    if (cleanTarget.length === 0 || cleanAsr.length === 0) return null;

    // Levenshtein distance on Hanzi characters
    const n = cleanTarget.length;
    const m = cleanAsr.length;
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = 0; i <= n; i += 1) dp[i][0] = i;
    for (let j = 0; j <= m; j += 1) dp[0][j] = j;
    for (let i = 1; i <= n; i += 1) {
      for (let j = 1; j <= m; j += 1) {
        const cost = cleanTarget[i - 1] === cleanAsr[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    const dist = dp[n][m];
    const sim = 1 - dist / Math.max(n, m);
    return Math.round(clamp(sim * 100, 0, 100));
  }

  function getGradeLabel(score) {
    if (score >= 88) return 'Xuất sắc';
    if (score >= 75) return 'Tốt';
    if (score >= 60) return 'Khá — Luyện thêm';
    return 'Cần cải thiện';
  }

  /**
   * 9. Main full acoustic evaluation pipeline.
   */
  function evaluatePronunciationDsp({
    userSamples,
    userSampleRate = TARGET_SR,
    targetHanzi = '',
    targetPinyin = '',
    refSamples = null,
    refSampleRate = TARGET_SR,
    asrTranscript = '',
  } = {}) {
    // 1. Resample user audio to 16 kHz mono (capped 8s)
    const user16k = resampleMonoTo16k(userSamples, userSampleRate);
    if (user16k.length === 0) {
      return {
        ok: false,
        error: 'NO_SPEECH_DETECTED',
        voicedMs: 0,
        feedbackVi: 'Không có dữ liệu âm thanh để phân tích. Hãy bấm ghi âm và nói lại.',
      };
    }

    // 2. VAD check — strictly refuses silence or < 120ms voiced audio
    const vad = computeVadBounds(user16k, TARGET_SR);
    if (!vad.hasSpeech || vad.voicedMs < 120) {
      return {
        ok: false,
        error: 'NO_SPEECH_DETECTED',
        voicedMs: vad.voicedMs,
        peakRms: vad.peakRms,
        snrDb: vad.snrDb,
        feedbackVi: 'Chưa phát hiện giọng nói rõ ràng (đoạn nói dưới 0.12 giây hoặc quá nhỏ). Hãy nói rõ gần micro rồi chấm lại.',
      };
    }

    // Trim user audio tightly to speech bounds with 20ms safety padding
    const pad = Math.round(TARGET_SR * 0.02);
    const uStart = Math.max(0, vad.startSample - pad);
    const uEnd = Math.min(user16k.length, vad.endSample + pad);
    const userTrimmed = user16k.subarray(uStart, uEnd);
    const durationSec = round2(userTrimmed.length / TARGET_SR);

    // 3. Extract user YIN pitch + 512-pt FFT / 16-band Log-Mel spectral features
    const userPitch = extractYinPitchTrack(userTrimmed, TARGET_SR);
    const userSpec = extractSpectralFeatures(userTrimmed, TARGET_SR);

    let voicedFrameCount = 0;
    let hnrSum = 0;
    for (let i = 0; i < userPitch.voicedFlags.length; i += 1) {
      if (userPitch.voicedFlags[i]) {
        voicedFrameCount += 1;
        hnrSum += userPitch.hnr[i];
      }
    }
    const meanHnr = voicedFrameCount > 0 ? round1(hnrSum / voicedFrameCount) : 0;
    const voicedRatio = userPitch.voicedFlags.length > 0 ? voicedFrameCount / userPitch.voicedFlags.length : 0;

    // Guard against unvoiced non-speech noise (e.g. pure fan noise with < 60ms pitched voice)
    if (voicedFrameCount < 6 && vad.voicedMs < 220) {
      return {
        ok: false,
        error: 'NO_SPEECH_DETECTED',
        voicedMs: vad.voicedMs,
        peakRms: vad.peakRms,
        snrDb: vad.snrDb,
        feedbackVi: 'Âm thanh thu được chủ yếu là tiếng ồn nền, chưa nhận rõ cao độ giọng nói. Hãy đọc rõ hơn gần micro.',
      };
    }

    // 4. Parse target Mandarin tone sequence (with T3 + 不/一 sandhi)
    const toneSeq = parseMandarinToneSequence(targetHanzi, targetPinyin);
    const targetCount = Math.max(1, toneSeq.tones.length);

    // 5. Analyze AI reference audio if provided & valid; else canonical Chao contour
    let referenceMode = 'canonical_chao_dtw';
    let refPitch = null;
    let refSpec = null;
    let refDurationSec = 0;
    let refContour = buildCanonicalToneContour(toneSeq.tones, 60);

    if (refSamples && refSamples.length > 0) {
      const ref16k = resampleMonoTo16k(refSamples, refSampleRate);
      const refVad = computeVadBounds(ref16k, TARGET_SR);
      if (refVad.hasSpeech && refVad.voicedMs >= 80) {
        const rStart = Math.max(0, refVad.startSample - pad);
        const rEnd = Math.min(ref16k.length, refVad.endSample + pad);
        const refTrimmed = ref16k.subarray(rStart, rEnd);
        const rPitch = extractYinPitchTrack(refTrimmed, TARGET_SR);
        const rVoiced = rPitch.voicedFlags.filter(Boolean).length;
        if (rVoiced >= 5) {
          refPitch = rPitch;
          refSpec = extractSpectralFeatures(refTrimmed, TARGET_SR);
          refDurationSec = refTrimmed.length / TARGET_SR;
          refContour = resampleContourToLength(refPitch.semitones, refPitch.voicedFlags, 60);
          referenceMode = 'ai_audio_dtw';
        }
      }
    }

    const userContour = resampleContourToLength(userPitch.semitones, userPitch.voicedFlags, 60);

    // 6. Segment syllables & classify per-character tones
    const segResult = segmentSyllablesAndClassifyTones(
      userSpec.rms,
      userPitch.semitones,
      userPitch.voicedFlags,
      targetCount,
    );

    const perCharScores = toneSeq.items.map((item, idx) => {
      const seg = segResult.segments[idx] || null;
      const scored = scoreSingleCharTone(item.tone, seg, item.sandhiApplied);
      return {
        char: item.char,
        pinyin: item.pinyin,
        expectedTone: item.tone,
        baseTone: item.baseTone,
        sandhiApplied: item.sandhiApplied,
        detectedTone: seg ? seg.detectedTone : 5,
        score: scored.score,
        slope: seg ? seg.slope : 0,
        curvature: seg ? seg.curvature : 0,
        tipVi: scored.tipVi,
      };
    });

    const avgCharScore = perCharScores.length > 0
      ? perCharScores.reduce((acc, c) => acc + c.score, 0) / perCharScores.length
      : 50;

    // 7. Tone Score (0-100): zero-mean contour DTW + slope DTW + per-character tone score
    const uNorm = zeroMeanAndSoftClip(userContour, 5.5);
    const rNorm = zeroMeanAndSoftClip(refContour, 5.5);
    const uSlope = computeSlopeCurve(uNorm, targetCount);
    const rSlope = computeSlopeCurve(rNorm, targetCount);

    const pitchShapeDtw = computeBandedDtwDistance(uNorm, rNorm, 0.25);
    const pitchSlopeDtw = computeBandedDtwDistance(uSlope, rSlope, 0.25);

    const contourScore = Number.isFinite(pitchShapeDtw)
      ? 100 * Math.exp(-0.18 * pitchShapeDtw - 0.09 * pitchSlopeDtw)
      : 40;

    // When comparing directly against exact AI audio, give higher weight to direct AI contour DTW
    // (also check absolute pitch register alignment when audio is matched directly)
    let toneScore;
    if (referenceMode === 'ai_audio_dtw') {
      // Check raw pitch-register difference gently for single-syllable identical/mismatched check
      const rawShapeDtw = computeBandedDtwDistance(
        zeroMeanAndSoftClip(userContour, 8),
        zeroMeanAndSoftClip(refContour, 8),
        0.25,
      );
      const aiContourScore = 100 * Math.exp(-0.16 * rawShapeDtw - 0.085 * pitchSlopeDtw);
      // Compare user & ref pitch center difference only if both are flat tones (e.g. 220Hz vs 380Hz sine test)
      const userFlat = Math.max(...userContour) - Math.min(...userContour) < 0.8;
      const refFlat = Math.max(...refContour) - Math.min(...refContour) < 0.8;
      let registerFactor = 1.0;
      if (userFlat && refFlat && userPitch.medianF0 > 0 && refPitch.medianF0 > 0) {
        const octDiff = Math.abs(12 * Math.log2(userPitch.medianF0 / refPitch.medianF0));
        // Normal human voice range offset up to ~7 st is fine, huge tone mismatch penalizes slightly
        registerFactor = Math.exp(-0.02 * Math.max(0, octDiff - 4));
      }
      toneScore = Math.round(clamp((0.72 * aiContourScore + 0.28 * avgCharScore) * registerFactor, 0, 100));
    } else {
      toneScore = Math.round(clamp(0.55 * contourScore + 0.45 * avgCharScore, 0, 100));
    }

    // 8. Articulation Score (0-100): 16-band Log-Mel DTW (AI mode) or HNR + spectral clarity (Chao mode)
    let articulationScore;
    const hnrNorm = clamp(meanHnr / 18, 0, 1); // 18 dB+ = crisp voice
    const snrNorm = clamp(vad.snrDb / 22, 0, 1);
    const voicedNorm = clamp(voicedRatio / 0.65, 0, 1);
    const clarityScore = 100 * (0.50 * hnrNorm + 0.30 * snrNorm + 0.20 * voicedNorm);

    if (referenceMode === 'ai_audio_dtw' && refSpec && refSpec.melFrames.length > 0 && userSpec.melFrames.length > 0) {
      const uMel = normalizeMelFramesForDtw(userSpec.melFrames, 60);
      const rMel = normalizeMelFramesForDtw(refSpec.melFrames, 60);
      const melDtw = computeBandedDtwDistance(uMel, rMel, 0.25);
      const melScore = Number.isFinite(melDtw) ? 100 * Math.exp(-0.28 * melDtw) : clarityScore;
      articulationScore = Math.round(clamp(0.75 * melScore + 0.25 * clarityScore, 0, 100));
    } else {
      // Offline mode: combine HNR, SNR, and healthy Mandarin spectral centroid (350-3400 Hz) & ZCR (<0.35)
      let meanCentroid = 0;
      let meanZcr = 0;
      const specN = userSpec.spectralCentroid.length;
      for (let i = 0; i < specN; i += 1) {
        meanCentroid += userSpec.spectralCentroid[i];
        meanZcr += userSpec.zcr[i];
      }
      meanCentroid = specN > 0 ? meanCentroid / specN : 1200;
      meanZcr = specN > 0 ? meanZcr / specN : 0.1;

      const centroidOk = meanCentroid >= 180 && meanCentroid <= 3800 ? 1.0 : 0.72;
      const zcrOk = meanZcr <= 0.38 ? 1.0 : clamp(1 - (meanZcr - 0.38) * 1.5, 0.4, 1);
      articulationScore = Math.round(clamp(clarityScore * centroidOk * zcrOk, 0, 100));
    }

    // 9. Rhythm Score (0-100): Duration & RMS envelope alignment
    let rhythmScore;
    if (referenceMode === 'ai_audio_dtw' && refDurationSec > 0 && refSpec && refSpec.rms.length > 0 && userSpec.rms.length > 0) {
      const durRatio = durationSec / Math.max(0.08, refDurationSec);
      const durScore = 100 * Math.exp(-1.5 * Math.abs(Math.log(Math.max(0.15, durRatio))));

      const normEnv = (arr) => {
        const resampled = resample1DArray(arr, 60);
        let mx = 1e-6;
        for (let i = 0; i < resampled.length; i += 1) if (resampled[i] > mx) mx = resampled[i];
        return resampled.map((v) => v / mx);
      };
      const envDtw = computeBandedDtwDistance(normEnv(userSpec.rms), normEnv(refSpec.rms), 0.25);
      const envScore = Number.isFinite(envDtw) ? 100 * Math.exp(-2.1 * envDtw) : durScore;
      rhythmScore = Math.round(clamp(0.55 * durScore + 0.45 * envScore, 0, 100));
    } else {
      const idealSec = targetCount * 0.34;
      const minComfort = Math.max(0.16, targetCount * 0.16);
      const maxComfort = Math.max(1.15, targetCount * 0.72);
      let durScore;
      if (durationSec >= minComfort && durationSec <= maxComfort) {
        const ratio = durationSec / idealSec;
        durScore = 100 * Math.exp(-0.55 * Math.abs(Math.log(Math.max(0.2, ratio))));
      } else {
        const bound = durationSec < minComfort ? minComfort : maxComfort;
        durScore = 78 * Math.exp(-1.6 * Math.abs(Math.log(Math.max(0.15, durationSec / bound))));
      }
      const sylMatchRatio = Math.min(segResult.detectedSyllableCount, targetCount) / Math.max(segResult.detectedSyllableCount, targetCount);
      const sylScore = 60 + 40 * sylMatchRatio;
      rhythmScore = Math.round(clamp(0.65 * durScore + 0.35 * sylScore, 0, 100));
    }

    // 10. Optional ASR bonus (10% weight when present; cleanly redistributed when absent)
    const asrScore = computeAsrSimilarity(asrTranscript, targetHanzi);
    let overallRaw;
    if (asrScore !== null) {
      overallRaw = 0.40 * toneScore + 0.30 * articulationScore + 0.20 * rhythmScore + 0.10 * asrScore;
    } else {
      overallRaw = (40 * toneScore + 30 * articulationScore + 20 * rhythmScore) / 90;
    }
    const overall = Math.round(clamp(overallRaw, 0, 100));
    const gradeLabel = getGradeLabel(overall);

    // 11. Concise, specific Vietnamese feedback
    const weakestChar = perCharScores.reduce(
      (min, c) => (c.score < min.score ? c : min),
      perCharScores[0] || { char: '', score: 100, expectedTone: 1, tipVi: '' },
    );
    let feedbackVi;
    if (overall >= 88) {
      feedbackVi = `Phát âm rất tự nhiên và chuẩn xác (${overall}/100)! Thanh điệu rõ ràng, độ trong âm tốt.`;
    } else if (overall >= 75) {
      feedbackVi = weakestChar && weakestChar.score < 82
        ? `Khá chuẩn (${overall}/100). Chỉ cần chỉnh nhẹ chữ "${weakestChar.char}" (Thanh ${weakestChar.expectedTone}): ${weakestChar.tipVi}`
        : `Phát âm tốt (${overall}/100), nhịp điệu ổn định. Có thể nghe lại giọng mẫu AI để mượt hơn.`;
    } else if (weakestChar && weakestChar.char) {
      feedbackVi = `Đạt ${overall}/100. Điểm cần chú ý nhất là chữ "${weakestChar.char}": ${weakestChar.tipVi}`;
    } else {
      feedbackVi = `Đạt ${overall}/100. Hãy nghe kỹ giọng mẫu AI rồi đọc chậm, rõ từng thanh điệu nhé.`;
    }

    return {
      ok: true,
      overall,
      gradeLabel,
      toneScore,
      articulationScore,
      rhythmScore,
      asrScore,
      referenceMode,
      durationSec,
      voicedMs: vad.voicedMs,
      snrDb: vad.snrDb,
      medianF0Hz: userPitch.medianF0,
      meanHnr,
      syllableCount: segResult.detectedSyllableCount,
      targetSyllableCount: targetCount,
      perCharScores,
      userContour,
      refContour,
      feedbackVi,
    };
  }

  return {
    TARGET_SR,
    MAX_SAMPLES_16K,
    resampleMonoTo16k,
    computeVadBounds,
    extractYinPitchTrack,
    extractSpectralFeatures,
    parseMandarinToneSequence,
    buildCanonicalToneContour,
    segmentSyllablesAndClassifyTones,
    computeBandedDtwDistance,
    evaluatePronunciationDsp,
  };
}

const KERNEL = buildDspKernel();

export const {
  TARGET_SR,
  MAX_SAMPLES_16K,
  resampleMonoTo16k,
  computeVadBounds,
  extractYinPitchTrack,
  extractSpectralFeatures,
  parseMandarinToneSequence,
  buildCanonicalToneContour,
  segmentSyllablesAndClassifyTones,
  computeBandedDtwDistance,
  evaluatePronunciationDsp,
} = KERNEL;

// ---- Inline Blob Web Worker Runner (Zero Main-Thread Jank on Android/iOS) ----

let sharedDspWorker = null;
let workerFailedPermanently = false;
let workerReqSeq = 0;
const pendingWorkerJobs = new Map();

function canUseInlineBlobWorker() {
  return (
    !workerFailedPermanently &&
    typeof Worker === 'function' &&
    typeof Blob === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  );
}

function getOrCreateDspWorker() {
  if (sharedDspWorker) return sharedDspWorker;
  if (!canUseInlineBlobWorker()) return null;

  let blobUrl = null;
  try {
    const workerSrc = [
      `'use strict';`,
      `const __dspKernel = (${buildDspKernel.toString()})();`,
      `self.onmessage = function(ev) {`,
      `  const msg = ev && ev.data ? ev.data : {};`,
      `  try {`,
      `    const result = __dspKernel.evaluatePronunciationDsp(msg.payload);`,
      `    self.postMessage({ id: msg.id, ok: true, result });`,
      `  } catch (err) {`,
      `    self.postMessage({ id: msg.id, ok: false, error: err && err.message ? err.message : String(err) });`,
      `  }`,
      `};`,
    ].join('\n');

    const blob = new Blob([workerSrc], { type: 'application/javascript' });
    blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    URL.revokeObjectURL(blobUrl);
    blobUrl = null;

    worker.onmessage = (ev) => {
      const { id, ok, result, error } = ev?.data || {};
      const job = pendingWorkerJobs.get(id);
      if (!job) return;
      pendingWorkerJobs.delete(id);
      clearTimeout(job.timer);
      if (ok) {
        job.resolve(result);
      } else {
        job.reject(new Error(error || 'DSP_WORKER_ERROR'));
      }
    };

    worker.onerror = () => {
      // Terminate broken worker and reject in-flight jobs so caller seamlessly falls back
      terminatePronunciationWorker();
      workerFailedPermanently = true;
    };

    sharedDspWorker = worker;
    return sharedDspWorker;
  } catch {
    if (blobUrl) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
    }
    workerFailedPermanently = true;
    return null;
  }
}

export function terminatePronunciationWorker() {
  if (sharedDspWorker) {
    try {
      sharedDspWorker.terminate();
    } catch {
      // ignore
    }
    sharedDspWorker = null;
  }
  for (const [, job] of pendingWorkerJobs) {
    clearTimeout(job.timer);
    job.reject(new Error('DSP_WORKER_TERMINATED'));
  }
  pendingWorkerJobs.clear();
}

/**
 * Evaluate pronunciation inside an Inline Blob Web Worker when supported in browser
 * (keeps Android/mobile UI at 60 fps), with automatic direct fallback in Node or CSP-restricted contexts.
 */
export async function evaluatePronunciationInWorker(payload, opts = {}) {
  const timeoutMs = Math.max(1500, Number(opts.timeoutMs) || 10000);
  const worker = getOrCreateDspWorker();
  if (!worker) {
    return evaluatePronunciationDsp(payload);
  }

  try {
    const clonedPayload = {
      ...payload,
      userSamples: payload?.userSamples instanceof Float32Array
        ? new Float32Array(payload.userSamples)
        : payload?.userSamples ? Float32Array.from(payload.userSamples) : new Float32Array(0),
      refSamples: payload?.refSamples
        ? (payload.refSamples instanceof Float32Array
          ? new Float32Array(payload.refSamples)
          : Float32Array.from(payload.refSamples))
        : null,
    };

    const transferList = [clonedPayload.userSamples.buffer];
    if (clonedPayload.refSamples) {
      transferList.push(clonedPayload.refSamples.buffer);
    }

    const id = ++workerReqSeq;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingWorkerJobs.delete(id);
        reject(new Error('DSP_WORKER_TIMEOUT'));
      }, timeoutMs);

      pendingWorkerJobs.set(id, { resolve, reject, timer });
      try {
        worker.postMessage({ id, payload: clonedPayload }, transferList);
      } catch (err) {
        clearTimeout(timer);
        pendingWorkerJobs.delete(id);
        reject(err);
      }
    });
  } catch {
    // Graceful direct fallback if CSP / Worker postMessage fails
    return evaluatePronunciationDsp(payload);
  }
}
