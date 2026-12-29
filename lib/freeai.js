// Keyless providers, used when Gemini refuses the key.
// Text: Pollinations text endpoint (free, no key, ~1 reply / 45s per network).
// Voice: Google Translate TTS (free, no key, Arabic).
const fs = require('fs');
const path = require('path');
const render = require('./render');

const TEXT_URL = 'https://text.pollinations.ai/';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MODELS = (process.env.OPENROUTER_MODELS ||
  'meta-llama/llama-3.3-70b-instruct:free,google/gemma-3-27b-it:free,mistralai/mistral-small-3.2-24b-instruct:free,qwen/qwen-2.5-72b-instruct:free'
).split(',').map(function (m) { return m.trim(); }).filter(Boolean);

function openrouterKey() { return process.env.OPENROUTER_API_KEY || ''; }
function groqKey() { return process.env.GROQ_API_KEY || ''; }
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = (process.env.GROQ_MODELS ||
  'llama-3.3-70b-versatile,llama-3.1-8b-instant,openai/gpt-oss-120b'
).split(',').map(function (m) { return m.trim(); }).filter(Boolean);

// Groq free tier: no card, per-key quota (not per network), OpenAI-compatible.
async function groqText(system, user) {
  const key = groqKey();
  if (!key) throw new Error('no groq key');
  let last = null;
  for (const model of GROQ_MODELS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(function () { ctrl.abort(); }, 90000);
      let res;
      try {
        res = await fetch(GROQ_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
          body: JSON.stringify({
            model: model,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature: 0.9,
            max_tokens: 2200
          }),
          signal: ctrl.signal
        });
      } finally { clearTimeout(t); }
      const body = await res.text();
      if (!res.ok) { const e = new Error('groq ' + res.status + ' ' + body.slice(0, 160)); e.status = res.status; throw e; }
      const j = JSON.parse(body);
      const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      if (!txt) throw new Error('groq رد فاضي');
      return { text: txt, model: model };
    } catch (e) {
      last = e;
      if (e.status === 429 || e.status === 404 || e.status === 400) continue;
      throw e;
    }
  }
  throw last || new Error('groq failed');
}

// OpenRouter free models: no card needed, and unlike Pollinations the quota is per key,
// not per network, so it keeps working from a shared datacenter IP.
async function openrouterText(system, user) {
  const key = openrouterKey();
  if (!key) throw new Error('no openrouter key');
  let last = null;
  for (const model of OPENROUTER_MODELS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(function () { ctrl.abort(); }, 120000);
      let res;
      try {
        res = await fetch(OPENROUTER_URL, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + key,
            'http-referer': 'https://hikayat-ai.onrender.com',
            'x-title': 'Hikayat AI'
          },
          body: JSON.stringify({
            model: model,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature: 0.9,
            max_tokens: 2500
          }),
          signal: ctrl.signal
        });
      } finally { clearTimeout(t); }
      const body = await res.text();
      if (!res.ok) {
        const e = new Error('openrouter ' + res.status + ' ' + body.slice(0, 160));
        e.status = res.status;
        throw e;
      }
      const j = JSON.parse(body);
      const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      if (!txt) throw new Error('openrouter رد فاضي');
      return { text: txt, model: model };
    } catch (e) {
      last = e;
      if (e.status === 429 || e.status === 404 || e.status === 402) continue;
      if (String(e.message).indexOf('openrouter 5') === 0) continue;
      throw e;
    }
  }
  throw last || new Error('openrouter failed');
}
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

// The plain GET endpoint 404s from datacenter networks; the OpenAI-compatible POST works
// the same way the image service does. Both share the free limit of 1 request / 45s.
async function pollinationsPost(system, user, model) {
  const wait = nextTextAt - Date.now();
  if (wait > 0) await sleep(wait);
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, 90000);
  let res;
  try {
    res = await fetch(TEXT_URL + 'openai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: model || 'openai',
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.9
      }),
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(t);
    nextTextAt = Date.now() + 46000;
  }
  const body = await res.text();
  if (!res.ok) {
    const e = new Error('pollinations ' + res.status + ' ' + body.slice(0, 120));
    e.status = res.status;
    const m = /retry after (\d+)s/i.exec(body);
    if (m) e.retryAfter = Number(m[1]);
    throw e;
  }
  let j = null;
  try { j = JSON.parse(body); } catch (e) {}
  if (j && j.choices && j.choices[0] && j.choices[0].message) return j.choices[0].message.content || '';
  return body;
}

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

const SYSTEM_PROMPT = [
  'انت كاتب قصص محترف بالعامية المصرية (لهجة الناس في مصر، مش فصحى ومش خليجي).',
  'بتبني قصص قصيرة للفيديو العمودي. كل كلام الراوي بالمصري، جمل قصيرة سهلة تتقال بصوت عالي.',
  'ممنوع أي كلمة إنجليزي في كلام الراوي.',
  'اتبع الشكل المطلوب بالحرف، سطر لكل حاجة، من غير أي كلام تاني.'
].join('\n');

let lastGroqError = '';
let lastPollinationsError = '';

async function writeScript(opts) {
  const prompt = buildPrompt(opts);
  // 1) Groq free tier when a key is configured (per-key quota, reliable from a datacenter IP)
  for (let groqTry = 0; groqKey() && groqTry < 2; groqTry++) {
    try {
      const r = await groqText(SYSTEM_PROMPT, prompt);
      const parsed = parseScript(r.text);
      if (parsed) {
        return {
          title: parsed.title.slice(0, 120),
          logline: '',
          scenes: parsed.scenes.slice(0, 14),
          youtubeTitle: (parsed.title || '').slice(0, 200),
          description: (parsed.description || parsed.title || '').slice(0, 1500),
          hashtags: parsed.hashtags,
          usage: { total: 0 },
          model: 'groq:' + r.model
        };
      }
    } catch (e) {
      lastGroqError = String((e && e.message) || e).slice(0, 200);
      await sleep(groqTry === 0 ? 4000 : 0);
    }
  }
  // 2) Pollinations text over its OpenAI-compatible POST, with one retry after the free-tier wait
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const txt = await pollinationsPost(SYSTEM_PROMPT, prompt, attempt === 0 ? 'openai' : 'gemini');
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
          model: 'pollinations-text'
        };
      }
      lastPollinationsError = 'رد مش مفهوم';
    } catch (e) {
      lastPollinationsError = String((e && e.message) || e).slice(0, 160);
      if (e.retryAfter) { await sleep((e.retryAfter + 2) * 1000); nextTextAt = Date.now() + 46000; }
      else await sleep(3000);
    }
  }
  // 3) OpenRouter free models when a key is configured
  if (openrouterKey()) {
    try {
      const r = await openrouterText(SYSTEM_PROMPT, prompt);
      const parsed = parseScript(r.text);
      if (parsed) {
        return {
          title: parsed.title.slice(0, 120),
          logline: '',
          scenes: parsed.scenes.slice(0, 14),
          youtubeTitle: (parsed.title || '').slice(0, 200),
          description: (parsed.description || parsed.title || '').slice(0, 1500),
          hashtags: parsed.hashtags,
          usage: { total: 0 },
          model: 'openrouter:' + r.model
        };
      }
    } catch (e) { /* fall through to pollinations */ }
  }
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
  const err = last || new Error('مولّد النص المجاني مش راضي يرد');
  const bits = [];
  if (lastGroqError) bits.push('groq: ' + lastGroqError);
  if (lastPollinationsError) bits.push('pollinations: ' + lastPollinationsError);
  if (bits.length) err.message = bits.join(' | ') + ' | ' + err.message;
  throw err;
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
    const url = 'https://translate.google.com/translate_tts?ie=UTF-8&q=' + q + '&tl=' + (lang || 'ar') + '&client=tw-ob&ttsspeed=1';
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
