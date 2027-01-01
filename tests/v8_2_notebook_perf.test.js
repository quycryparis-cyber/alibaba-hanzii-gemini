import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeCompactNotebookVault,
  stripPinyinTones,
} from '../src/core/vocab_schema.js';
import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  normalizeVi,
} from '../src/services/dict_engine.js';
import {
  VAULT_META_STORAGE_KEY,
  _resetCloudSyncMemoryForTests,
  loadLocalVocab,
  loadVaultMeta,
  pullFromCloudflareVault,
  pushSnapshotToCloudflareVault,
  saveLocalVocab,
  saveUserEmailIdentity,
} from '../src/services/cloud_sync.js';
import {
  buildNotebookSearchBlob,
  filterNotebookItems,
  getLevelNotebookWords,
  renderNotebookStudio,
} from '../src/ui/notebook_studio_ui.js';

function createMemoryWebStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

function createMinimalMockDom() {
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((x) => x && set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (x, force) => {
        if (force === undefined) {
          if (set.has(x)) { set.delete(x); return false; }
          set.add(x); return true;
        }
        if (force) set.add(x); else set.delete(x);
        return Boolean(force);
      },
      contains: (x) => set.has(x),
      toString: () => Array.from(set).join(' '),
    };
  };

  const makeNode = (tagName, doc) => {
    const listeners = new Map();
    const attrs = new Map();
    const classList = makeClassList();
    let _className = '';
    const node = {
      tagName: String(tagName || 'DIV').toUpperCase(),
      ownerDocument: doc,
      children: [],
      parentNode: null,
      style: {},
      dataset: {},
      classList,
      value: '',
      disabled: false,
      innerHTML: '',
      _textContent: '',
      get textContent() {
        return this._textContent;
      },
      set textContent(v) {
        this._textContent = String(v ?? '');
        if (v === '') this.children = [];
      },
      get className() {
        return _className;
      },
      set className(v) {
        _className = String(v || '');
        for (const cls of _className.split(/\s+/).filter(Boolean)) {
          classList.add(cls);
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.tagName === '#FRAGMENT') {
          for (const fc of child.children) {
            fc.parentNode = this;
            this.children.push(fc);
          }
          child.children = [];
          return child;
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx !== -1) this.children.splice(idx, 1);
        if (child) child.parentNode = null;
        return child;
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx !== -1) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const list = listeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
      },
      querySelectorAll() { return []; },
    };
    return node;
  };

  const doc = {
    body: null,
    createElement(tag) { return makeNode(tag, doc); },
    createDocumentFragment() { return makeNode('#FRAGMENT', doc); },
    createTextNode(txt) {
      const n = makeNode('#TEXT', doc);
      n.textContent = txt;
      return n;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.body = makeNode('body', doc);
  return { doc, makeNode };
}

function findNodeByClass(root, targetClass) {
  if (!root) return null;
  if (root.className && root.className.split(/\s+/).includes(targetClass)) return root;
  for (const child of root.children || []) {
    const hit = findNodeByClass(child, targetClass);
    if (hit) return hit;
  }
  return null;
}

function buildSyntheticNotebookPool(totalCount = 10000) {
  const pool = new Array(totalCount);
  for (let i = 0; i < totalCount; i += 1) {
    const w = `词${i}`;
    const tr = `詞${i}`;
    const py = `cí${i}`;
    const pyPlain = `ci${i}`;
    const hv = `TỪ ${i}`;
    const vi = `mục từ mẫu số ${i}`;
    const note = i === 9999 ? 'mẹo nhớ đặc biệt cho từ cuối' : '';
    pool[i] = {
      w,
      hanzi: w,
      hanzi_key: w,
      tr,
      traditional: tr,
      py,
      pinyin: py,
      pinyin_plain: pyPlain,
      hv,
      vi,
      meaning_vi: vi,
      note,
      _searchBlob: buildNotebookSearchBlob({
        w,
        tr,
        py,
        pinyin_plain: pyPlain,
        vi,
        hv,
        note,
      }),
    };
  }

  // Inject distinct target items at known indices
  const inject = (idx, spec) => {
    const pyPlain = stripPinyinTones(spec.py);
    pool[idx] = {
      w: spec.w,
      hanzi: spec.w,
      hanzi_key: spec.w,
      tr: spec.tr,
      traditional: spec.tr,
      py: spec.py,
      pinyin: spec.py,
      pinyin_plain: pyPlain,
      hv: spec.hv,
      vi: spec.vi,
      meaning_vi: spec.vi,
      note: spec.note || '',
      _searchBlob: buildNotebookSearchBlob({
        w: spec.w,
        tr: spec.tr,
        py: spec.py,
        pinyin_plain: pyPlain,
        vi: spec.vi,
        hv: spec.hv,
        note: spec.note || '',
      }),
    };
  };

  inject(120, {
    w: '学习',
    tr: '學習',
    py: 'xuéxí',
    hv: 'HỌC TẬP',
    vi: 'học tập, nghiên cứu kiến thức mới',
    note: 'dùng hàng ngày',
  });
  inject(4560, {
    w: '旅行',
    tr: '旅行',
    py: 'lǚxíng',
    hv: 'LỮ HÀNH',
    vi: 'du lịch, đi chơi xa',
    note: 'từ khóa ghi chú đặc trưng',
  });
  inject(7890, {
    w: '词典',
    tr: '詞典',
    py: 'cídiǎn',
    hv: 'TỪ ĐIỂN',
    vi: 'quyển từ điển tra cứu',
    note: '',
  });

  return pool;
}

// ============================================================================
// TEST 1: Filter 10,000 notebook words in < 50ms + multi-field & multi-token
// ============================================================================
test('v8.2.1 Filter 10,000 notebook words in < 50ms across Simplified/Traditional, plain Pinyin, unaccented Vietnamese & notes', () => {
  const pool = buildSyntheticNotebookPool(10000);
  const savedMap = new Map([
    [
      '词典',
      {
        hanzi_key: '词典',
        note: 'Sách tra cứu Hán ngữ chuẩn',
        _noteNorm: normalizeVi('Sách tra cứu Hán ngữ chuẩn'),
      },
    ],
  ]);

  // Warm up V8 JIT once cleanly on non-target query
  filterNotebookItems(pool, 'warmup_no_match', savedMap);

  const queries = [
    { q: '学习', expectedWord: '学习', label: 'Simplified Hanzi' },
    { q: '學習', expectedWord: '学习', label: 'Traditional Hanzi' },
    { q: '詞典', expectedWord: '词典', label: 'Traditional Hanzi 词典' },
    { q: 'xuexi', expectedWord: '学习', label: 'Plain Pinyin' },
    { q: 'lvxing', expectedWord: '旅行', label: 'Plain Pinyin with ü->v' },
    { q: 'du lich', expectedWord: '旅行', label: 'Unaccented Vietnamese' },
    { q: 'nghien cuu hang ngay', expectedWord: '学习', label: 'Multi-token cross vi + note' },
    { q: 'tra cuu han ngu', expectedWord: '词典', label: 'Multi-token matching savedMap.note' },
  ];

  const t0 = performance.now();
  for (const { q, expectedWord, label } of queries) {
    const res = filterNotebookItems(pool, q, savedMap);
    assert.ok(
      res.some((item) => item.w === expectedWord),
      `Expected query "${q}" (${label}) to match "${expectedWord}"`,
    );
  }
  const elapsedMs = performance.now() - t0;

  // All 8 full-10,000-word scans combined must stay well under 50ms!
  assert.ok(
    elapsedMs < 50,
    `Expected 8 x 10,000-word filter scans to finish in < 50ms, got ${elapsedMs.toFixed(2)}ms`,
  );
});

// ============================================================================
// TEST 2: getLevelNotebookWords() precomputes _searchBlob & UI countBadge
// ============================================================================
test('v8.2.2 getLevelNotebookWords() precomputes _searchBlob & renderNotebookStudio updates countBadge ("M / N từ") on filter', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryWebStorage();
  _resetDictionaryForTests();

  try {
    const syntheticRows = [];
    const syntheticCurated = {};
    for (let i = 0; i < 8527; i += 1) {
      const w = i < 12 ? `学${i}` : `词${i}`;
      syntheticRows.push([w, i + 1, 'n', '']);
      syntheticCurated[w] = {
        tr: i < 12 ? `學${i}` : `詞${i}`,
        py: i < 12 ? `xué${i}` : `cí${i}`,
        hv: i < 12 ? `HỌC ${i}` : `TỪ ${i}`,
        vi: i < 12 ? `học tập mục ${i}` : `mục khác ${i}`,
      };
    }
    _hydrateDictionaryData({
      meta: { version: 'test' },
      searchIndex: [],
      curatedRich: syntheticCurated,
      radicals: { radicals: [] },
      hsk3Levels: { levels: { '1': syntheticRows } },
      s2tMap: {},
    });

    const words = getLevelNotebookWords('HSK 1');
    assert.equal(words.length, 8527);
    assert.ok(typeof words[0]._searchBlob === 'string' && words[0]._searchBlob.includes('學0'));

    const { doc } = createMinimalMockDom();
    const mount = doc.createElement('div');
    const ctrl = renderNotebookStudio(mount, {
      initialNotebookId: 'HSK 1',
      getSavedVocab: () => [],
      getDisplayPrefs: () => ({ scriptMode: 'simplified', hidePinyin: false, hideVietnamese: false, hideSinoVi: false }),
    });
    assert.ok(ctrl);

    const badgeBefore = findNodeByClass(mount, 'nb-count-badge');
    assert.ok(badgeBefore);
    assert.equal(badgeBefore.textContent, '8.527 từ');

    const searchInput = findNodeByClass(mount, 'nb-search-input');
    assert.ok(searchInput);
    searchInput.value = 'hoc tap';
    searchInput.dispatchEvent({ type: 'input' });

    // Wait past the 100ms debounce
    await new Promise((r) => setTimeout(r, 140));

    const badgeAfter = findNodeByClass(mount, 'nb-count-badge');
    assert.equal(badgeAfter.textContent, '12 / 8.527 từ');

    ctrl.destroy();
  } finally {
    _resetDictionaryForTests();
    globalThis.localStorage = prevStorage;
  }
});

// ============================================================================
// TEST 3: Smart Delta Sync (ETag / If-None-Match -> HTTP 304 Zero-Wipe)
// ============================================================================
test('v8.2.3 pullFromCloudflareVault saves ETag on 200, sends If-None-Match on 2nd pull & keeps local words on 304 Zero-Wipe', async () => {
  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  const storage = createMemoryWebStorage();
  globalThis.localStorage = storage;
  _resetCloudSyncMemoryForTests();

  try {
    const emailRes = saveUserEmailIdentity('delta.tester@gmail.com');
    assert.equal(emailRes.ok, true);

    const remoteVaultWords = [
      { hanzi: '学习', pinyin: 'xuéxí', sino_vi: 'HỌC TẬP', meaning_vi: 'học tập', note: 'ghi chú cloud' },
      { hanzi: '词典', pinyin: 'cídiǎn', sino_vi: 'TỪ ĐIỂN', meaning_vi: 'từ điển', note: 'tra cứu' },
    ];
    const encoded = encodeCompactNotebookVault(remoteVaultWords);
    const vaultPayload = {
      ok: true,
      v: 1,
      format: 'compact-v1',
      email: 'delta.tester@gmail.com',
      count: encoded.count,
      updated_at: '2027-01-01T08:00:00.000Z',
      customNotebooks: encoded.customNotebooks,
      rows: encoded.rows,
    };

    const recordedRequests = [];
    let callPhase = 1;
    let jsonCalledOn304 = false;

    globalThis.fetch = async (url, init = {}) => {
      recordedRequests.push({
        url: String(url),
        method: init.method || 'GET',
        headers: { ...(init.headers || {}) },
      });

      if (callPhase === 1) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({
            ETag: '"vault-etag-v1"',
            'X-Vault-Updated-At': '2027-01-01T08:00:00.000Z',
            'X-Vault-Word-Count': '2',
          }),
          async json() {
            return vaultPayload;
          },
        };
      }

      if (callPhase === 2) {
        return {
          ok: false,
          status: 304,
          headers: new Headers({
            ETag: '"vault-etag-v1"',
          }),
          async json() {
            jsonCalledOn304 = true;
            throw new Error('Should not parse JSON body on 304');
          },
        };
      }

      if (callPhase === 3) {
        // PUT snapshot updates vault metadata
        return {
          ok: true,
          status: 200,
          headers: new Headers({
            ETag: '"vault-etag-v2"',
            'X-Vault-Updated-At': '2027-01-01T09:00:00.000Z',
            'X-Vault-Word-Count': '3',
          }),
          async json() {
            return {
              ok: true,
              email: 'delta.tester@gmail.com',
              count: 3,
              updated_at: '2027-01-01T09:00:00.000Z',
            };
          },
        };
      }

      // Phase 4: force pull ignores ETag
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          ETag: '"vault-etag-v3"',
          'X-Vault-Updated-At': '2027-01-01T10:00:00.000Z',
          'X-Vault-Word-Count': '2',
        }),
        async json() {
          return vaultPayload;
        },
      };
    };

    const settings = {
      email: 'delta.tester@gmail.com',
      vaultUrl: 'https://edge.example/api/notebook/vault',
      driveDocUrl: 'https://docs.google.com/document/d/example',
    };

    // 1. First pull -> HTTP 200, saves ETag & metadata to hancidian_vault_meta_v8
    const pull1 = await pullFromCloudflareVault(settings);
    assert.equal(pull1.ok, true);
    assert.equal(pull1.count, 2);
    assert.equal(recordedRequests[0].headers['If-None-Match'], undefined);

    const meta1 = JSON.parse(storage.getItem(VAULT_META_STORAGE_KEY));
    assert.deepEqual(meta1, {
      email: 'delta.tester@gmail.com',
      etag: '"vault-etag-v1"',
      updatedAt: '2027-01-01T08:00:00.000Z',
      count: 2,
    });
    assert.deepEqual(loadVaultMeta(), meta1);

    // 2. Second pull -> sends If-None-Match, gets 304, preserves local words (Zero-Wipe!)
    callPhase = 2;
    const pull2 = await pullFromCloudflareVault(settings);
    assert.equal(recordedRequests[1].headers['If-None-Match'], '"vault-etag-v1"');
    assert.equal(jsonCalledOn304, false);
    assert.equal(pull2.ok, true);
    assert.equal(pull2.unchanged, true);
    assert.equal(pull2.backend, 'cloudflare_r2_vault');
    assert.equal(pull2.message, 'Sổ tay đã đồng bộ mới nhất');
    assert.equal(pull2.count, 2);
    assert.equal(pull2.merged.length, 2);
    assert.equal(pull2.stats.unchanged, 2);
    assert.equal(pull2.stats.added, 0);
    assert.equal(pull2.stats.updated, 0);
    assert.equal(loadLocalVocab().length, 2);

    // 3. Push snapshot -> HTTP 200 updates hancidian_vault_meta_v8 with new ETag & count
    callPhase = 3;
    const extended = [
      ...loadLocalVocab(),
      { hanzi: '你好', pinyin: 'nǐhǎo', meaning_vi: 'xin chào', note: 'cơ bản' },
    ];
    saveLocalVocab(extended);
    const pushRes = await pushSnapshotToCloudflareVault(extended, settings);
    assert.equal(pushRes.ok, true);
    const metaAfterPush = loadVaultMeta();
    assert.deepEqual(metaAfterPush, {
      email: 'delta.tester@gmail.com',
      etag: '"vault-etag-v2"',
      updatedAt: '2027-01-01T09:00:00.000Z',
      count: 3,
    });

    // 4. Force pull -> omits If-None-Match even when savedMeta.etag exists
    callPhase = 4;
    const pullForce = await pullFromCloudflareVault(settings, { force: true });
    assert.equal(pullForce.ok, true);
    assert.equal(recordedRequests[3].headers['If-None-Match'], undefined);
    assert.equal(loadVaultMeta().etag, '"vault-etag-v3"');

    // 5. Reset clears hancidian_vault_meta_v8 cleanly
    _resetCloudSyncMemoryForTests();
    assert.equal(storage.getItem(VAULT_META_STORAGE_KEY), null);
    assert.equal(loadVaultMeta(), null);
  } finally {
    _resetCloudSyncMemoryForTests();
    globalThis.fetch = prevFetch;
    globalThis.localStorage = prevStorage;
  }
});
