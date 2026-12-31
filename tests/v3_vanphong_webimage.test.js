import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cleanDictGlossNatural,
  auditVietnameseNaturalness,
  naturalizeVietnameseText,
  getNaturalnessBadgeInfo,
} from '../src/core/van_phong_tu_nhien.js';
import {
  WEB_IMAGE_CACHE_KEY,
  WEB_IMAGE_CACHE_MAX_ENTRIES,
  _resetWebImageLoaderForTests,
  buildImageSearchKeywords,
  fetchWebImagesForWord,
  getCachedWebImages,
  getWebImageLoaderStatus,
  isAllowedWebImageUrl,
} from '../src/services/web_image_loader.js';
import {
  WritingBoardController,
  extractHanziChars,
  extractHanziCharsForScript,
} from '../src/services/writing_board.js';

function createMockLocalStorage({ quotaLimitKeys = Infinity, failOnKey = null } = {}) {
  const store = new Map();
  let failOnce = failOnKey !== null;
  return {
    _store: store,
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      if (failOnce && k === failOnKey) {
        failOnce = false;
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      if (!store.has(k) && store.size >= quotaLimitKeys) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
}

function withMockLocalStorage(ls, fn) {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: ls,
    configurable: true,
    writable: true,
  });
  const restore = () => {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
    else delete globalThis.localStorage;
  };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('v3.13 cleanDictGlossNatural removes dictionary metadata, pinyin numbers, CL tags & HTML', () => {
  const raw = 'biến thể cũ của 缝 [feng4]; (danh từ) <b>kẽ hở</b>, đường may; CL: 条; (khẩu ngữ) chỗ nối (';
  const cleaned = cleanDictGlossNatural(raw);
  assert.equal(cleaned.includes('[feng4]'), false);
  assert.equal(cleaned.includes('CL:'), false);
  assert.equal(cleaned.includes('<b>'), false);
  assert.equal(cleaned.includes('biến thể cũ của'), false);
  assert.ok(cleaned.includes('kẽ hở'));
  assert.ok(cleaned.includes('đường may'));
});

test('v3.14 auditVietnameseNaturalness & naturalizeVietnameseText lower aiRiskScore while preserving Hanzi, numbers & URLs', () => {
  const robotic =
    'Trong bối cảnh hiện nay, 阿里巴巴 đóng vai trò vô cùng quan trọng trong việc giúp 供应商 tăng 125% doanh số năm 2026. ' +
    'Bên cạnh đó, không thể không nhắc đến kho 72.000 từ tại https://upload.wikimedia.org/sample.jpg góp phần không nhỏ vào việc mở ra cánh cửa mới một cách toàn diện. ' +
    'Tổng kết lại, ta có thể khẳng định rằng hệ thống được sử dụng để học tiếng Trung nhằm mục đích giao tiếp hiệu quả.';

  const before = auditVietnameseNaturalness(robotic);
  assert.ok(before.aiRiskScore >= 45, `Expected high AI risk before naturalizing, got ${before.aiRiskScore}`);
  assert.ok(before.issues.length >= 2);

  const naturalized = naturalizeVietnameseText(robotic);
  const after = auditVietnameseNaturalness(naturalized);

  assert.ok(
    after.aiRiskScore < before.aiRiskScore,
    `Expected aiRiskScore to drop (${before.aiRiskScore} -> ${after.aiRiskScore})`,
  );
  // Strict preservation of Hanzi, numbers, and URLs
  assert.ok(naturalized.includes('阿里巴巴'));
  assert.ok(naturalized.includes('供应商'));
  assert.ok(naturalized.includes('125%'));
  assert.ok(naturalized.includes('2026'));
  assert.ok(naturalized.includes('72.000'));
  assert.ok(naturalized.includes('https://upload.wikimedia.org/sample.jpg'));

  const badge = getNaturalnessBadgeInfo(after);
  assert.ok(badge.label && badge.tooltip && typeof badge.aiRiskScore === 'number');
});

test('v3.15 web_image_loader enforces upload.wikimedia.org allowlist and blocks abstract words', () => {
  assert.equal(
    isAllowedWebImageUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Panda.jpg/640px-Panda.jpg'),
    true,
  );
  assert.equal(isAllowedWebImageUrl('http://upload.wikimedia.org/wikipedia/commons/a/ab/Panda.jpg'), false);
  assert.equal(isAllowedWebImageUrl('https://evil.example.com/upload.wikimedia.org/a.jpg'), false);
  assert.equal(isAllowedWebImageUrl('https://upload.wikimedia.org/wikipedia/../secret.jpg'), false);
  assert.equal(isAllowedWebImageUrl('javascript:alert(1)'), false);

  // Abstract/grammatical words blocked before any network call
  for (const abstractWord of ['的', '了', '因为', '但是', { w: '张', profile: 'proper_surname' }]) {
    const kw = buildImageSearchKeywords(abstractWord);
    assert.equal(kw.isAbstract, true, `Expected abstract guard for ${JSON.stringify(abstractWord)}`);
  }

  // Concrete words allowed with clean queries
  const concrete = buildImageSearchKeywords({ w: '熊猫', vi: 'gấu trúc lớn' });
  assert.equal(concrete.isAbstract, false);
  assert.ok(concrete.commonsQueries.length >= 1);
});

test('v3.16 fetchWebImagesForWord parses Wikipedia+Commons, filters SVG/PDF/tiny/boilerplate & caches cleanly', async () => {
  const ls = createMockLocalStorage();
  await withMockLocalStorage(ls, async () => {
    _resetWebImageLoaderForTests();
    let fetchCalls = 0;

    const mockFetch = async (url) => {
      fetchCalls += 1;
      if (url.includes('zh.wikipedia.org/api/rest_v1/page/summary/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            type: 'standard',
            title: '大熊猫',
            description: '<b>Giant panda</b> in China',
            thumbnail: {
              source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0f/Grosser_Panda.JPG/640px-Grosser_Panda.JPG',
              width: 640,
              height: 480,
            },
            content_urls: { desktop: { page: 'https://zh.wikipedia.org/wiki/%E5%A4%A7%E7%86%8A%E7%8C%AB' } },
          }),
        };
      }
      if (url.includes('commons.wikimedia.org/w/api.php')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            query: {
              pages: {
                1: {
                  title: 'File:Icon_panda.svg',
                  imageinfo: [{
                    url: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Icon_panda.svg',
                    mime: 'image/svg+xml',
                    width: 600,
                    height: 600,
                  }],
                },
                2: {
                  title: 'File:Tiny_thumb.jpg',
                  imageinfo: [{
                    url: 'https://upload.wikimedia.org/wikipedia/commons/a/a2/Tiny_thumb.jpg',
                    mime: 'image/jpeg',
                    width: 60,
                    height: 50,
                  }],
                },
                3: {
                  title: 'File:Report_doc.pdf',
                  imageinfo: [{
                    url: 'https://upload.wikimedia.org/wikipedia/commons/a/a3/Report_doc.pdf',
                    mime: 'application/pdf',
                    width: 800,
                    height: 600,
                  }],
                },
                4: {
                  title: 'File:Giant_Panda_Chengdu.jpg',
                  imageinfo: [{
                    url: 'https://upload.wikimedia.org/wikipedia/commons/b/b4/Giant_Panda_Chengdu.jpg',
                    thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/Giant_Panda_Chengdu.jpg/640px-Giant_Panda_Chengdu.jpg',
                    mime: 'image/jpeg',
                    width: 640,
                    height: 426,
                    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Giant_Panda_Chengdu.jpg',
                    extmetadata: {
                      ImageDescription: { value: '<script>alert(1)</script>Chengdu panda' },
                      Artist: { value: '<span>Author</span>' },
                      LicenseShortName: { value: 'CC BY-SA 4.0' },
                    },
                  }],
                },
              },
            },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const res1 = await fetchWebImagesForWord({ w: '熊猫', vi: 'gấu trúc' }, { fetchImpl: mockFetch });
    assert.equal(res1.ok, true);
    assert.equal(res1.fromCache, false);
    assert.equal(res1.images.length, 2, 'Must keep only 2 valid photos and filter out SVG, tiny & PDF');
    for (const img of res1.images) {
      assert.equal(isAllowedWebImageUrl(img.url), true);
      assert.equal(img.caption.includes('<script'), false);
      assert.equal(img.caption.includes('<b>'), false);
      assert.equal(img.attribution.includes('<span>'), false);
    }

    // Second lookup must hit cache with 0 additional fetches
    const callsBefore = fetchCalls;
    const res2 = await fetchWebImagesForWord({ w: '熊猫', vi: 'gấu trúc' }, { fetchImpl: mockFetch });
    assert.equal(res2.ok, true);
    assert.equal(res2.fromCache, true);
    assert.equal(fetchCalls, callsBefore);
  });
});

test('v3.17 web_image_loader enforces LRU 120 cap and survives QuotaExceededError without touching alibaba notebook', async () => {
  const ls = createMockLocalStorage({ failOnKey: WEB_IMAGE_CACHE_KEY });
  const ALIBABA_KEY = 'alibaba_hanzii_vocab_v1';
  const protectedNotebook = JSON.stringify([{ hanzi: '阿里巴巴', pinyin: 'Ālǐbābā', meaning_vi: 'Alibaba' }]);
  ls.setItem(ALIBABA_KEY, protectedNotebook);

  await withMockLocalStorage(ls, async () => {
    _resetWebImageLoaderForTests();

    const makeMockFetch = (idx) => async (url) => {
      if (url.includes('zh.wikipedia.org')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            type: 'standard',
            title: `Word${idx}`,
            thumbnail: {
              source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/a${idx}/Photo_${idx}.jpg/320px-Photo_${idx}.jpg`,
              width: 320,
              height: 240,
            },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    // Trigger QuotaExceededError on first write and populate 125 entries to verify LRU 120 cap
    for (let i = 0; i < 125; i += 1) {
      const res = await fetchWebImagesForWord(
        { w: `词${i}`, vi: `nghĩa cụ thể ${i}` },
        { fetchImpl: makeMockFetch(i), maxImages: 1 },
      );
      assert.equal(res.ok, true);
    }

    const status = getWebImageLoaderStatus();
    assert.ok(
      status.cacheSize <= WEB_IMAGE_CACHE_MAX_ENTRIES,
      `Cache size ${status.cacheSize} must stay <= ${WEB_IMAGE_CACHE_MAX_ENTRIES}`,
    );
    assert.equal(getCachedWebImages('词0'), null, 'Oldest entry should be evicted by LRU');
    assert.ok(getCachedWebImages('词124')?.length === 1, 'Newest entry should remain cached');
    assert.equal(
      ls.getItem(ALIBABA_KEY),
      protectedNotebook,
      'QuotaExceededError recovery must NEVER touch alibaba_hanzii_vocab_v1',
    );
  });
});

test('v3.18 web_image_loader triggers 60s circuit breaker on HTTP 429 and respects AbortController', async () => {
  const ls = createMockLocalStorage();
  await withMockLocalStorage(ls, async () => {
    _resetWebImageLoaderForTests();

    // 1. Pre-aborted AbortController returns immediately with 0 fetch calls
    const ac = new AbortController();
    ac.abort();
    let abortedCalls = 0;
    const abortRes = await fetchWebImagesForWord(
      { w: '长城', vi: 'Vạn Lý Trường Thành' },
      {
        signal: ac.signal,
        fetchImpl: async () => { abortedCalls += 1; return { ok: false, status: 404 }; },
      },
    );
    assert.equal(abortRes.ok, false);
    assert.equal(abortRes.reason, 'aborted');
    assert.equal(abortedCalls, 0);

    // 2. HTTP 429 opens circuit breaker so subsequent request skips network
    let netCalls = 0;
    const rateLimitedFetch = async () => {
      netCalls += 1;
      return { ok: false, status: 429, json: async () => ({}) };
    };
    const r429 = await fetchWebImagesForWord({ w: '故宫', vi: 'Cố Cung' }, { fetchImpl: rateLimitedFetch });
    assert.equal(r429.ok, false);
    assert.equal(r429.reason, 'rate_limited');
    assert.equal(getWebImageLoaderStatus().circuitOpen, true);

    const callsAfter429 = netCalls;
    const rBlocked = await fetchWebImagesForWord({ w: '火锅', vi: 'lẩu' }, { fetchImpl: rateLimitedFetch });
    assert.equal(rBlocked.ok, false);
    assert.equal(rBlocked.reason, 'circuit_open');
    assert.ok(rBlocked.retryAfterMs > 0);
    assert.equal(netCalls, callsAfter429, 'Open circuit must not fire extra network requests');
  });
});

test('v3.19 writing_board supports Traditional Hanzi extraction and onLoadCharDataError Canvas fallback', () => {
  assert.deepEqual(extractHanziChars('學習供應商 (Traditional)!'), ['學', '習', '供', '應', '商']);
  assert.deepEqual(
    extractHanziCharsForScript('供应商', 'traditional', '供應商'),
    ['供', '應', '商'],
  );
  assert.deepEqual(
    extractHanziCharsForScript('学习', 'traditional', '', () => '學習'),
    ['學', '習'],
  );

  // Mock window.HanziWriter triggering onLoadCharDataError -> fallback Canvas must mount
  const appended = [];
  const drawnText = [];
  const fakeCtx = {
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    clearRect() {},
    fillText(ch) { drawnText.push(ch); },
  };
  const fakeDoc = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        tagName: 'CANVAS',
        width: 0,
        height: 0,
        style: {},
        dataset: {},
        getContext: () => fakeCtx,
        addEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
      };
    },
  };
  const containerEl = {
    clientWidth: 240,
    innerHTML: '',
    ownerDocument: fakeDoc,
    appendChild(node) { appended.push(node); },
  };
  const statusEl = { textContent: '', dataset: {} };

  const prevWindow = globalThis.window;
  let capturedOnError = null;
  globalThis.window = {
    HanziWriter: {
      create(_el, ch, cfg) {
        capturedOnError = cfg.onLoadCharDataError;
        return {
          showCharacter() {},
          quiz() {},
          showOutline() {},
          hideOutline() {},
        };
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };

  try {
    const board = new WritingBoardController(containerEl, statusEl, null, { scriptMode: 'traditional' });
    board.mountChar('縫', { showOutline: true, startQuiz: true, scriptMode: 'traditional', practiceMode: 'guided' });
    assert.equal(typeof capturedOnError, 'function', 'Must wire onLoadCharDataError callback');

    // Simulate missing stroke JSON on CDN for rare Traditional char
    capturedOnError(new Error('404 Not Found'));

    assert.equal(board.isFallbackMode, true, 'Must switch to fallback Canvas mode');
    assert.equal(appended.length, 1, 'Must append fallback <canvas> element');
    assert.equal(appended[0].dataset.scriptMode, 'traditional');
    assert.ok(drawnText.includes('縫'), 'Fallback Tian Zi Ge must draw Traditional guide character');
    assert.match(statusEl.textContent, /Phồn thể|tự do/);
    board.destroy();
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});
