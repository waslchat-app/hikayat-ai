// Keyless providers, used when Gemini refuses the key.
// Text: Pollinations text endpoint (free, no key, ~1 reply / 45s per network).
// Voice: Google Translate TTS (free, no key, Arabic).
const fs = require('fs');
const path = require('path');
const render = require('./render');

const TEXT_URL = 'https://text.pollinations.ai/';
let nextTextAt = 0;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); }); }

function buildPrompt(opts) {
  const count = opts.sceneCount || 4;
  const words = opts.targetWords || count * 20;
  return [
    'انت كاتب قصص محترف بالعامية المصرية (لهجة الناس في مصر).',
    'اكتب قصة قصيرة للفيديو عن: ' + opts.idea + '.',
    'نوع القصة: ' + (opts.genre || 'دراما') + '.',
    'عدد المشاهد: ' + count + '. مجموع كلام الراوي حوالي ' + words + ' كلمة.',
    'كل مشهد 15-25 كلمة، جمل قصيرة سهلة تتقال بصوت عالي، أول مشهد يشد من أول سطر، وآخر مشهد فيه سؤال للمتابعين.',
    'ممنوع أي كلمة إنجليزي في كلام الراوي، كله مصري.',
    'اكتب بالشكل ده بالظبط، سطر لكل حاجة، ومن غير أي كلام تاني:',
    'TITLE: عنوان قصير',
    'SCENE 1: كلام الراوي',
    'IMG 1: english image prompt, cinematic, vertical 9:16, no text',
    'SCENE 2: كلام الراوي',
    'IMG 2: english image prompt, cinematic, vertical 9:16, no text',
    'DESC: وصف قصير للفيديو',
    'TAGS: #هاشتاج1 #هاشتاج2 #هاشتاج3'
  ].join('\n');
}

const MODELS = (process.env.POLLINATIONS_MODELS || 'openai,gemini,llama').split(',').map(function (m) { return m.trim(); }).filter(Boolean);

async function pollinationsText(prompt, seed, model) {
  const wait = nextTextAt - Date.now();
  if (wait > 0) await sleep(wait);
  const url = TEXT_URL + encodeURIComponent(prompt) + '?model=' + encodeURIComponent(model || 'openai') + '&seed=' + (seed || 1);
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, 90000);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'text/plain' } });
  } finally {
    clearTimeout(t);
    nextTextAt = Date.now() + 46000;
  }
  const body = await res.text();
  if (!res.ok) {
    let retry = 0;
    const m = /retry after (\d+)s/i.exec(body);
    if (m) retry = Number(m[1]);
    const e = new Error('pollinations text ' + res.status);
    e.retryAfter = retry;
    throw e;
  }
  return body;
}

function parseScript(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const lines = raw.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  let title = '', desc = '', tags = [];
  const scenes = [];
  for (const line of lines) {
    let m;
    if ((m = /^TITLE\s*[:：]\s*(.+)$/i.exec(line))) { title = m[1].trim(); continue; }
    if ((m = /^DESC(?:RIPTION)?\s*[:：]\s*(.+)$/i.exec(line))) { desc = m[1].trim(); continue; }
    if ((m = /^TAGS?\s*[:：]\s*(.+)$/i.exec(line))) { tags = m[1].split(/[\s,]+/).filter(Boolean).map(function (t) { return t[0] === '#' ? t : '#' + t; }); continue; }
    if ((m = /^(?:IMG|صورة)\s*(\d+)\s*[:：]\s*(.+)$/i.exec(line))) {
      const idx = Number(m[1]) - 1;
      if (scenes[idx]) scenes[idx].imagePrompt = m[2].trim();
      continue;
    }
    if ((m = /^(?:SCENE|مشهد)\s*\d*\s*[:：]\s*(.+)$/i.exec(line))) {
      let body = m[1].trim();
      let img = '';
      const b = /\[([^\]]+)\]\s*$/.exec(body);
      if (b) { img = b[1].trim(); body = body.slice(0, b.index).trim(); }
      if (body) scenes.push({ narration: body, imagePrompt: img || '' });
    }
  }
  if (!scenes.length) return null;
  // reject outputs where the model leaked English into the narration
  const bad = scenes.filter(function (x) { return /[A-Za-z]{3,}/.test(x.narration); }).length;
  if (bad > Math.max(1, Math.floor(scenes.length / 3))) return null;
  scenes.forEach(function (x, i) {
    if (!x.imagePrompt) x.imagePrompt = 'cinematic vertical scene ' + (i + 1) + ', moody lighting, no text';
  });
  return { title: title || 'قصة جديدة', description: desc, hashtags: tags.slice(0, 10), scenes: scenes };
}

async function writeScript(opts) {
  const prompt = buildPrompt(opts);
  let last = null;
  const tries = [];
  MODELS.forEach(function (m) { tries.push(m); });
  tries.push(MODELS[0]);
  for (let attempt = 0; attempt < tries.length; attempt++) {
    const model = tries[attempt];
    try {
      const txt = await pollinationsText(prompt, 11 + attempt * 7, model);
      const parsed = parseScript(txt);
      if (parsed) {
        return {
          title: parsed.title.slice(0, 120),
          logline: '',
          scenes: parsed.scenes.slice(0, 14),
          youtubeTitle: (parsed.title || '').slice(0, 200),
          description: (parsed.description || parsed.title || '').slice(0, 1500),
          hashtags: parsed.hashtags,
          usage: { total: 0 },
          model: 'pollinations-text:' + model
        };
      }
      last = new Error('رد مش مفهوم من مولّد النص المجاني');
    } catch (e) {
      last = e;
      if (e.retryAfter) { await sleep((e.retryAfter + 2) * 1000); nextTextAt = Date.now() + 46000; }
      else await sleep(4000);
    }
  }
  throw last || new Error('مولّد النص المجاني مش راضي يرد');
}

function chunkText(text, max) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= max) cur = (cur ? cur + ' ' : '') + w;
    else { if (cur) out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out.length ? out : [String(text || '').slice(0, max)];
}

// Google Translate TTS: free, no key, decent Arabic. Returns a WAV buffer.
async function googleSpeak(text, lang) {
  const parts = chunkText(text, 170);
  const dir = fs.mkdtempSync('/tmp/tts-');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const q = encodeURIComponent(parts[i]);
    const url = 'https://translate.google.com/translate_tts?ie=UTF-8&q=' + q + '&tl=' + (lang || 'ar') + '&client=tw-ob&ttsspeed=0.95';
    const ctrl = new AbortController();
    const t = setTimeout(function () { ctrl.abort(); }, 30000);
    let res;
    try {
      res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0', accept: 'audio/mpeg' } });
    } finally { clearTimeout(t); }
    if (!res.ok) throw new Error('google tts ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2000) throw new Error('google tts رجّع صوت صغير');
    const f = path.join(dir, 'p' + i + '.mp3');
    fs.writeFileSync(f, buf);
    files.push(f);
  }
  const outWav = path.join(dir, 'out.wav');
  const listFile = path.join(dir, 'list.txt');
  fs.writeFileSync(listFile, files.map(function (f) { return "file '" + f + "'"; }).join('\n') + '\n');
  await render.ff(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', outWav], { cwd: dir });
  const wav = fs.readFileSync(outWav);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  return { wav: wav, usage: { total: 0 }, model: 'google-translate-tts' };
}

module.exports = { writeScript: writeScript, googleSpeak: googleSpeak, parseScript: parseScript, buildPrompt: buildPrompt };
