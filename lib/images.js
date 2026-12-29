// Scene artwork.
// 1) Pollinations (free, no key): the anonymous tier allows 1 image / 45s per network and
//    returns ~576x1024, so we pace requests and upscale/sharpen in ffmpeg.
// 2) Gemini image models - only if the project has them enabled (NOT free tier).
// 3) Local gradient art - last resort so a render never dies.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const gemini = require('./gemini');

const IMAGE_PROVIDER = (process.env.IMAGE_PROVIDER || 'pollinations').toLowerCase();
const MIN_GAP_MS = Number(process.env.IMAGE_MIN_GAP_MS || 46000);   // free tier: 1 image / 45s per network

let nextAllowedAt = 0;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); }); }

function run(cmd, args, opts) {
  return new Promise(function (resolve, reject) {
    execFile(cmd, args, Object.assign({ maxBuffer: 1 << 24 }, opts || {}), function (err, stdout, stderr) {
      if (err) { err.stderr = stderr; return reject(err); }
      resolve({ stdout: stdout, stderr: stderr });
    });
  });
}

const STYLE_SUFFIX = 'vertical 9:16 composition, no text, no watermark, no logo';

async function pollinations(prompt, seed, outFile) {
  const q = new URLSearchParams({
    width: '1080', height: '1920', seed: String(seed),
    model: 'flux', nologo: 'true', enhance: 'false'
  });
  const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(prompt.slice(0, 900)) + '?' + q.toString();
  const wait = nextAllowedAt - Date.now();
  if (wait > 0) await sleep(wait);
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, 90000);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'image/*' } });
  } finally {
    clearTimeout(t);
    nextAllowedAt = Date.now() + MIN_GAP_MS;
  }
  if (!res.ok) {
    const body = await res.text().catch(function () { return ''; });
    let retry = 0;
    try {
      const j = JSON.parse(body);
      const m = /retry after (\d+)s/i.exec((j.error && j.error.message) || '');
      if (m) retry = Number(m[1]);
      if (j.error && j.error.code) {
        const e = new Error('pollinations ' + res.status + ' ' + j.error.code);
        e.retryAfter = retry;
        throw e;
      }
    } catch (e) {
      if (e.retryAfter !== undefined) throw e;
    }
    throw new Error('pollinations HTTP ' + res.status);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.indexOf('image') < 0) throw new Error('pollinations رجّع ' + ct);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 8000) throw new Error('pollinations رجّع صورة صغيرة');
  fs.writeFileSync(outFile, buf);
  return outFile;
}

async function gradientArt(seed, outFile) {
  const palettes = [
    ['0x0b1b3a', '0x5a2a6e'], ['0x12232e', '0x8a4b2a'], ['0x1a1a2e', '0x2e6e6a'],
    ['0x2b1a1a', '0x6e4b2a'], ['0x0e2a1f', '0x4a6e2e'], ['0x1f1030', '0x30507a']
  ];
  const p = palettes[Math.abs(seed) % palettes.length];
  await run('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'gradients=s=1080x1920:c0=' + p[0] + ':c1=' + p[1] + ':x0=0:y0=0:x1=1080:y1=1920:d=1',
    '-frames:v', '1', '-vf', 'vignette=PI/5', outFile
  ]);
  return outFile;
}

// Returns {file, source}
async function makeSceneImage(opts) {
  const outFile = opts.outFile;
  const seed = opts.seed || 1;
  const prompt = (opts.prompt || 'a cinematic vertical scene') + ', ' + STYLE_SUFFIX;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  if (IMAGE_PROVIDER === 'gemini' && gemini.isLive()) {
    try {
      const r = await gemini.draw({ prompt: prompt, aspectRatio: '9:16' });
      const ext = r.mime.indexOf('jpeg') >= 0 ? '.jpg' : '.png';
      const f = outFile.replace(/\.(jpg|png)$/, ext);
      fs.writeFileSync(f, r.buffer);
      return { file: f, source: 'gemini' };
    } catch (e) { /* fall through */ }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const f = await pollinations(prompt, seed + attempt * 13, outFile);
      return { file: f, source: 'pollinations' };
    } catch (e) {
      if (e.retryAfter) { await sleep((e.retryAfter + 2) * 1000); nextAllowedAt = Date.now() + MIN_GAP_MS; }
      else await sleep(3000);
    }
  }
  const f = await gradientArt(seed, outFile);
  return { file: f, source: 'placeholder' };
}

module.exports = { makeSceneImage: makeSceneImage, run: run, IMAGE_PROVIDER: IMAGE_PROVIDER, STYLE_SUFFIX: STYLE_SUFFIX, MIN_GAP_MS: MIN_GAP_MS };
