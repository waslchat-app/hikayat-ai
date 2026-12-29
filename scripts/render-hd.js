process.env.DATA_DIR = '/tmp/hk-hd';
const path = require('path');
const fs = require('fs');
const store = require('../lib/store');
const pipeline = require('../lib/pipeline');
(async function () {
  const dir = '/tmp/hk-hd/media/test_my8jn13s';
  const scenes = [0,1,2,3].map(i => ({
    narration: ['تخيل معايا: حد لقى شنطة في تاكسي.','الدنيا كانت ماشية عادي، لحد ما حاجة صغيرة غيّرت كل حاجة.','وهنا كانت الصدمة: اللي لقاه قدامه مكنش في الحسبان.','لو حصل معاك حاجة زي كده، هتعمل إيه؟'][i],
    imagePrompt: 'x', imageFile: 'scene_' + i + '.jpg', wavFile: 'scene_' + i + '.wav',
    duration: null
  }));
  const p = { id: 'hd_test', scenes: scenes, quality: 'hd', style: 'bold', music: false, job: {}, usage: {}, seed: 3 };
  store.mediaDir('hd_test');
  for (const s of scenes) {
    const src = path.join(dir, s.imageFile), dst = path.join(store.mediaDir('hd_test'), s.imageFile);
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
    const w = path.join(dir, s.wavFile), w2 = path.join(store.mediaDir('hd_test'), s.wavFile);
    if (fs.existsSync(w)) fs.copyFileSync(w, w2);
    s.duration = await require('../lib/render').ffprobeDuration(w2);
  }
  const t0 = Date.now();
  await pipeline.renderVideo(p, { onProgress: (i, n) => console.log('render', i + '/' + n) });
  const out = path.join(store.mediaDir('hd_test'), p.videoFile);
  console.log('OUT', out, fs.statSync(out).size, 'duration', p.durationSec, 'took', ((Date.now() - t0) / 1000).toFixed(1) + 's');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
