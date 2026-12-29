// Offline test of the whole pipeline in demo mode (no Gemini key).
process.env.DATA_DIR = process.env.DATA_DIR || '/tmp/hk-test-data';
const path = require('path');
const fs = require('fs');
const store = require('../lib/store');
const pipeline = require('../lib/pipeline');

(async function () {
  const p = {
    id: 'test_' + Date.now().toString(36),
    userId: 'test', title: 'قصة جديدة', idea: 'حد لقى شنطة في تاكسي ولقى جواها حاجة متخصهوش',
    genre: 'thriller', sceneCount: 3, voice: 'Charon', quality: process.env.Q || 'fast',
    music: process.env.MUSIC === '1', scenes: [], seed: 7, usage: { tokens: 0, ttsChars: 0, images: 0 },
    job: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  const t0 = Date.now();
  await pipeline.runAll(p, function (pct, msg) { console.log(pct + '% ' + msg); });
  const dir = store.mediaDir(p.id);
  const out = path.join(dir, p.videoFile);
  console.log('video:', out, fs.statSync(out).size, 'bytes');
  console.log('duration:', p.durationSec, 's');
  console.log('scenes:', p.scenes.map(function (s) { return s.imageSource + ':' + Math.round(s.duration) + 's'; }).join(', '));
  console.log('took', ((Date.now() - t0) / 1000).toFixed(1), 's');
  console.log('MEDIA_DIR=' + dir);
})().catch(function (e) { console.error('FAIL', e && e.message); process.exit(1); });
