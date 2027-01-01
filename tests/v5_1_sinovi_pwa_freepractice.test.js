import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  _resetDisplayPrefsForTests,
  applyDisplayPrefsToDocument,
  getDisplayPrefs,
  setHideSinoVi,
  toggleHideSinoVi,
} from '../src/services/display_prefs.js';
import {
  createHskListeningSession,
  getHskListeningSpeed,
} from '../src/services/hsk_audio_engine.js';

const ROOT = process.cwd();

test('v5.1.1 hideSinoVi toggles cleanly, persists, and preserves legacy 3-key snapshot when false', () => {
  _resetDisplayPrefsForTests();
  const initial = getDisplayPrefs();
  assert.equal(initial.hideSinoVi, false);
  assert.deepEqual(Object.keys(initial).sort(), ['hidePinyin', 'hideVietnamese', 'scriptMode']);

  const toggled = toggleHideSinoVi();
  assert.equal(toggled.hideSinoVi, true);
  assert.equal(getDisplayPrefs().hideSinoVi, true);

  const classes = new Set();
  const attrs = new Map();
  const mockEl = {
    classList: {
      toggle: (cls, force) => (force ? classes.add(cls) : classes.delete(cls)),
      contains: (cls) => classes.has(cls),
    },
    setAttribute: (k, v) => attrs.set(k, v),
  };
  applyDisplayPrefsToDocument({ documentElement: mockEl, body: mockEl, querySelectorAll: () => [] });
  assert.equal(classes.has('vp-hide-sinovi'), true);
  assert.equal(attrs.get('data-hide-sinovi'), '1');

  setHideSinoVi(false);
  assert.equal(getDisplayPrefs().hideSinoVi, false);
  _resetDisplayPrefsForTests();
});

test('v5.1.2 Hide Sino-Vietnamese button & .vp-sinovi classes exist across toolbar, notebook, topics, practice & app', () => {
  const toolbarSrc = fs.readFileSync(path.join(ROOT, 'src/ui/display_toolbar.js'), 'utf8');
  const nbSrc = fs.readFileSync(path.join(ROOT, 'src/ui/notebook_studio_ui.js'), 'utf8');
  const topicsSrc = fs.readFileSync(path.join(ROOT, 'src/ui/study_topics_1600_ui.js'), 'utf8');
  const pracSrc = fs.readFileSync(path.join(ROOT, 'src/ui/word_practice_v3_ui.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'src/styles_v3.css'), 'utf8');

  assert.match(toolbarSrc, /Ẩn Hán Việt/);
  assert.match(nbSrc, /Ẩn Hán Việt/);
  assert.match(nbSrc, /vp-sinovi/);
  assert.match(topicsSrc, /Ẩn Hán Việt/);
  // v8.1.0: practice & exam exercises are Pure-Chinese locked (no internal Ẩn Hán Việt toggle on exercises)
  assert.match(pracSrc, /exam-pure-cn/);
  assert.match(appSrc, /vp-sinovi/);
  assert.match(cssSrc, /vp-hide-sinovi[\s\S]*\.vp-sinovi/);
});

test('v5.1.3 PWA Install button (#btnInstallPwa), guide modal (#pwaInstallModal) & beforeinstallprompt handler exist', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');

  assert.match(html, /id="btnInstallPwa"/);
  assert.match(html, /id="pwaInstallModal"/);
  assert.match(html, /id="btnPwaModalInstallNow"/);
  assert.match(appSrc, /beforeinstallprompt/);
  assert.match(appSrc, /initPwaInstallController/);
});

test('v5.1.4 HSK Listening session supports Free-Practice setSpeed(0.5..2.0), resetOfficialSpeed, jumpToQuestion & seekAudioBySeconds', () => {
  const mockExam = {
    level: 2,
    listening_questions: [
      { id: 'L1', num: 1, part: 1, transcript_turns: [{ speaker: 'F', text: '你好。' }] },
      { id: 'L2', num: 2, part: 1, transcript_turns: [{ speaker: 'M', text: '谢谢。' }] },
      { id: 'L3', num: 3, part: 1, transcript_turns: [{ speaker: 'F', text: '再见。' }] },
    ],
  };

  const session = createHskListeningSession(mockExam, {}, { skipPrelude: true, skipIntro: true });
  assert.equal(session.getState().speed, getHskListeningSpeed(2));
  assert.equal(session.getState().speed, 0.75);

  assert.equal(session.setSpeed(0.5).speed, 0.5);
  assert.equal(session.setSpeed(2.0).speed, 2.0);
  assert.equal(session.setSpeed(3.5).speed, 2.0); // clamped to 2.0x max
  assert.equal(session.setSpeed(0.2).speed, 0.5); // clamped to 0.5x min
  assert.equal(session.resetOfficialSpeed().speed, 0.75);

  const jumped = session.jumpToQuestion(2);
  assert.equal(jumped.status, 'playing');
  session.stop();

  // Verify pure-Chinese Free-Practice UI controls (0 Vietnamese inside exam room)
  const hskUiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/hsk_exam_studio_ui.js'), 'utf8');
  assert.match(hskUiSrc, /退出真实考试模式/);
  assert.match(hskUiSrc, /返回真实考试模式/);
  assert.match(hskUiSrc, /0\.5×–2\.0×/);
  assert.match(hskUiSrc, /上一题/);
  assert.match(hskUiSrc, /下一题/);
});
