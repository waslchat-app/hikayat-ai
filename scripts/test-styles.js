process.env.DATA_DIR = '/tmp/hk-test-data';
const path = require('path');
const fs = require('fs');
const ass = require('../lib/ass');
const render = require('../lib/render');
const styles = require('../lib/styles');

(async function () {
  const base = '/tmp/hk-test-data/media';
  const dirs = fs.readdirSync(base).filter(d => fs.existsSync(path.join(base, d, 'scene_0.jpg')));
  if (!dirs.length) throw new Error('no media dir');
  const dir = path.join(base, dirs[0]);
  const img = path.join(dir, 'scene_0.jpg');
  const wav = path.join(dir, 'scene_0.wav');
  const dur = await render.ffprobeDuration(wav);
  const text = 'تخيل معايا: حد لقى شنطة في تاكسي، ولما فتحها لقى حاجة متخصهوش خالص. الدنيا كانت ماشية عادي خالص، مفيش حاجة تقول إن اليوم ده هيبقى مختلف.';
  for (const id of Object.keys(styles.STYLES)) {
    const st = styles.get(id);
    const events = ass.sceneEvents(text, dur);
    const f = path.join(dir, 'test_' + id + '.ass');
    fs.writeFileSync(f, ass.buildAss(events, st.captions));
    const out = path.join(dir, 'test_' + id + '.mp4');
    await render.renderScene({ image: img, audio: wav, duration: dur, ass: f, out: out, width: 720, height: 1280, fps: 24, crf: 27, grade: st.grade, zoomIn: true });
    await render.ff(['-y', '-ss', String(Math.min(2.0, dur / 2)), '-i', out, '-frames:v', '1', path.join(dir, 'frame_' + id + '.png')]);
    console.log('done', id, dur.toFixed(2));
  }
  console.log('DIR=' + dir);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
