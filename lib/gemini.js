// Gemini API client (Interactions API, v1beta).
// Docs: POST /v1beta/interactions { model, input, system_instruction, generation_config, response_format }
// Text  -> steps[].content[] {type:'text', text}
// Audio -> steps[].content[] {type:'audio', data(base64 wav)}
// Image -> steps[].content[] {type:'image', data, mime_type}
const API_BASE = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image';

// Model fallbacks: a project's free tier does not expose every model, and the API
// answers 403/404 for the ones it does not. Try the configured model first, then these.
function chain(primary, fallbacks) {
  const out = [primary].concat(fallbacks);
  return out.filter(function (m, i) { return m && out.indexOf(m) === i; });
}
const TEXT_MODELS = chain(TEXT_MODEL, ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite']);
const TTS_MODELS = chain(TTS_MODEL, ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts']);

function apiKey() { return process.env.GEMINI_API_KEY || ''; }
function isLive() { return !!apiKey(); }

class GeminiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

async function interactions(body, opts) {
  const timeoutMs = (opts && opts.timeoutMs) || 180000;
  const key = apiKey();
  if (!key) throw new GeminiError('مفيش مفتاح Gemini متسجل على السيرفر', 0, null);
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, timeoutMs);
  let res;
  try {
    res = await fetch(API_BASE + '/interactions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
  } catch (e) {
    clearTimeout(t);
    const msg = e.name === 'AbortError' ? 'استنيت كتير على Gemini ومجاش رد' : ('مش قادر أوصل لـ Gemini: ' + e.message);
    throw new GeminiError(msg, 0, null);
  }
  clearTimeout(t);
  const raw = await res.text();
  let json = null;
  try { json = raw ? JSON.parse(raw) : null; } catch (_) {}
  if (!res.ok) {
    const em = json && json.error ? ((json.error.status || res.status) + ': ' + (json.error.message || '') + ' ' + JSON.stringify(json.error.details || '').slice(0, 600)) : raw.slice(0, 1200);
    throw new GeminiError(em || ('HTTP ' + res.status), res.status, json);
  }
  if (!json) throw new GeminiError('رد فاضي من Gemini', res.status, raw);
  if (json.status && ['failed', 'cancelled'].indexOf(json.status) >= 0) {
    throw new GeminiError('Interaction ' + json.status + (json.error ? ': ' + (json.error.message || '') : ''), res.status, json);
  }
  return json;
}

function blocks(json, type) {
  const out = [];
  (json.steps || []).forEach(function (step) {
    const content = step && step.content;
    if (!Array.isArray(content)) return;
    content.forEach(function (c) { if (c && c.type === type) out.push(c); });
  });
  return out;
}

function textOf(json) {
  return blocks(json, 'text').map(function (b) { return b.text || ''; }).join('').trim();
}

function usageOf(json) {
  const u = json.usage || {};
  return { input: u.total_input_tokens || 0, output: u.total_output_tokens || 0, total: u.total_tokens || 0 };
}

function extractJson(text) {
  if (!text) return null;
  let s = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  const slice = s.slice(a, b + 1);
  try { return JSON.parse(slice); } catch (_) {}
  try { return JSON.parse(slice.replace(/,\s*([}\]])/g, '$1')); } catch (_) {}
  return null;
}

async function writeScript(opts) {
  const idea = opts.idea, genre = opts.genre, sceneCount = opts.sceneCount, styleNote = opts.styleNote;
  const targetWords = opts.targetWords || (sceneCount * 20);
  const system = [
    'انت كاتب قصص محترف بالعامية المصرية (لهجة الناس في مصر، مش فصحى ومش خليجي).',
    'بتبني قصص قصيرة للفيديو العمودي (شورتس / تيك توك / ريلز).',
    'قواعد صارمة:',
    '1) كل كلام الراوي بالعامية المصرية. جمل قصيرة سهلة تتقال بصوت عالي.',
    '2) كل مشهد جملة أو جملتين بس (10-25 كلمة) عشان الفيديو يبقى سريع.',
    '3) أول مشهد يشد من أول ثانية، وآخر مشهد فيه سؤال أو دعوة للمتابعة.',
    '4) الطول مهم: لازم مجموع كلام الراوي يبقى حوالي ' + targetWords + ' كلمة (يتقري في حوالي ' + Math.round(targetWords / 2.5) + ' ثانية بصوت هادي). كل مشهد 15-25 كلمة.',
    '5) imagePrompt بالإنجليزي، تفصيلي، سينمائي، يوصف صورة واحدة، من غير أي نص أو لوجو أو علامة مائية، وتكوين عمودي 9:16.',
    '6) مفيش محتوى مسيء أو عنيف بشكل مفرط، ومناسب لكل الأعمار.',
    '7) رجّع JSON صحيح بس، من غير أي كلام قبله أو بعده.'
  ].join('\n');

  const prompt = 'فكرة القصة: ' + idea + '\n' +
    'نوع القصة: ' + (genre || 'دراما') + '\n' +
    'عدد المشاهد: ' + (sceneCount || 5) + '\n' +
    'مجموع الكلام المطلوب: حوالي ' + targetWords + ' كلمة\n' +
    (styleNote ? ('ملاحظات إضافية: ' + styleNote + '\n') : '') +
    '\nرجّع JSON بالشكل ده بالحرف:\n' +
    '{\n "title": "عنوان قصير جذاب بالعامية",\n "logline": "سطر واحد يلخص القصة",\n' +
    ' "scenes": [\n   {"narration": "كلام الراوي بالمصري", "imagePrompt": "english cinematic image prompt, vertical 9:16, no text"}\n ],\n' +
    ' "youtubeTitle": "عنوان الفيديو",\n "description": "وصف الفيديو ٢-٤ سطور بالعامية",\n "hashtags": ["#...", "#..."]\n}';

  let json = null, usedModel = null, lastErr = null;
  for (const m of TEXT_MODELS) {
    try {
      json = await interactions({
        model: m,
        system_instruction: system,
        input: prompt,
        generation_config: { thinking_level: 'low', max_output_tokens: 4000 }
      });
      usedModel = m;
      break;
    } catch (e) {
      lastErr = e;
      if (e.status !== 403 && e.status !== 404) throw e;
    }
  }
  if (!json) {
    // interactions is denied for this project - try the stable generateContent shape
    return await writeScriptLegacy(opts, system, prompt);
  }
  const parsed = extractJson(textOf(json));
  if (!parsed || !Array.isArray(parsed.scenes) || !parsed.scenes.length) {
    throw new GeminiError('Gemini رجّع رد مش مفهوم (مش JSON صالح)');
  }
  const scenes = parsed.scenes.slice(0, 8).map(function (s, i) {
    return {
      narration: String(s.narration || '').trim(),
      imagePrompt: String(s.imagePrompt || '').trim() || ('scene ' + (i + 1) + ', cinematic vertical composition, no text')
    };
  }).filter(function (s) { return s.narration; });
  if (!scenes.length) throw new GeminiError('السكربت رجع مشاهد فاضية');
  return {
    title: String(parsed.title || 'قصة جديدة').slice(0, 120),
    logline: String(parsed.logline || '').slice(0, 300),
    scenes: scenes,
    youtubeTitle: String(parsed.youtubeTitle || parsed.title || '').slice(0, 200),
    description: String(parsed.description || '').slice(0, 2000),
    hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags.map(String).slice(0, 12) : [],
    usage: usageOf(json),
    model: usedModel
  };
}

function pcmToWav(pcm, sampleRate, channels) {
  sampleRate = sampleRate || 24000; channels = channels || 1;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function speak(opts) {
  const text = opts.text;
  const voice = opts.voice || 'Charon';
  const language = opts.language || 'ar-EG';
  const style = opts.style || '';
  const annotations = [];
  if (style) annotations.push({ type: 'speech_metadata', style: style });
  const inputBlock = { type: 'user_input', content: [{ type: 'text', text: text, annotations: annotations }] };
  let json = null, lastErr = null;
  for (const m of TTS_MODELS) {
    const base = { model: m, input: [inputBlock], response_format: { type: 'audio', mime_type: 'audio/wav' } };
    try {
      json = await interactions(Object.assign({}, base, { generation_config: { speech_config: [{ voice: voice, language: language }] } }), { timeoutMs: 240000 });
      break;
    } catch (e) {
      if (e.status === 400) {
        try {
          json = await interactions(Object.assign({}, base, { generation_config: { speech_config: [{ voice: voice }] } }), { timeoutMs: 240000 });
          break;
        } catch (e2) { lastErr = e2; if (e2.status !== 403 && e2.status !== 404) throw e2; }
      } else if (e.status === 403 || e.status === 404) { lastErr = e; }
      else throw e;
    }
  }
  if (!json) {
    return await speakLegacy(text, voice);
  }
  const audio = blocks(json, 'audio')[0];
  if (!audio || !audio.data) throw new GeminiError('Gemini مارجّعش صوت للمشهد');
  let buf = Buffer.from(audio.data, 'base64');
  const mt = String(audio.mime_type || '').toLowerCase();
  if (buf.slice(0, 4).toString() !== 'RIFF') buf = pcmToWav(buf, 24000, 1);
  else if (mt && mt.indexOf('wav') < 0) { /* still a RIFF container, fine */ }
  return { wav: buf, usage: usageOf(json) };
}

async function draw(opts) {
  const json = await interactions({
    model: IMAGE_MODEL,
    input: opts.prompt,
    response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: opts.aspectRatio || '9:16', image_size: '1K' }
  }, { timeoutMs: 240000 });
  const img = blocks(json, 'image')[0];
  if (!img || !img.data) throw new GeminiError('Gemini مارجّعش صورة');
  return { buffer: Buffer.from(img.data, 'base64'), mime: img.mime_type || 'image/png', usage: usageOf(json) };
}


// ---------- legacy generateContent fallback ----------
// Some projects are not served by the Interactions endpoint yet; generateContent is the
// long-standing stable shape and often answers where /interactions returns 403.
async function generateContent(model, body, timeoutMs) {
  const key = apiKey();
  if (!key) throw new GeminiError('مفيش مفتاح Gemini متسجل على السيرفر', 0, null);
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, timeoutMs || 180000);
  let res;
  try {
    res = await fetch(API_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
  } catch (e) {
    clearTimeout(t);
    throw new GeminiError(e.name === 'AbortError' ? 'استنيت كتير على Gemini ومجاش رد' : ('مش قادر أوصل لـ Gemini: ' + e.message), 0, null);
  }
  clearTimeout(t);
  const raw = await res.text();
  let json = null;
  try { json = raw ? JSON.parse(raw) : null; } catch (_) {}
  if (!res.ok) {
    const em = json && json.error ? ((json.error.status || res.status) + ': ' + (json.error.message || '')) : raw.slice(0, 600);
    throw new GeminiError(em, res.status, json);
  }
  return json;
}

function gcText(json) {
  const c = (json.candidates || [])[0];
  const parts = (c && c.content && c.content.parts) || [];
  return parts.map(function (p) { return p.text || ''; }).join('').trim();
}

async function writeScriptLegacy(opts, system, prompt) {
  let lastErr = null;
  for (const m of TEXT_MODELS) {
    try {
      const json = await generateContent(m, {
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 4000, temperature: 0.9 }
      });
      const parsed = extractJson(gcText(json));
      if (!parsed || !Array.isArray(parsed.scenes) || !parsed.scenes.length) throw new GeminiError('رد مش مفهوم من generateContent');
      const scenes = parsed.scenes.slice(0, 8).map(function (s, i) {
        return {
          narration: String(s.narration || '').trim(),
          imagePrompt: String(s.imagePrompt || '').trim() || ('scene ' + (i + 1) + ', cinematic vertical composition, no text')
        };
      }).filter(function (s) { return s.narration; });
      if (!scenes.length) throw new GeminiError('مشاهد فاضية');
      return {
        title: String(parsed.title || 'قصة جديدة').slice(0, 120),
        logline: String(parsed.logline || '').slice(0, 300),
        scenes: scenes,
        youtubeTitle: String(parsed.youtubeTitle || parsed.title || '').slice(0, 200),
        description: String(parsed.description || '').slice(0, 2000),
        hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags.map(String).slice(0, 12) : [],
        usage: { total: (json.usageMetadata && json.usageMetadata.totalTokenCount) || 0 },
        model: m + ' (generateContent)'
      };
    } catch (e) {
      lastErr = e;
      if (e.status !== 403 && e.status !== 404) throw e;
    }
  }
  throw lastErr || new GeminiError('مفيش موديل نص متاح');
}

async function speakLegacy(text, voice) {
  let lastErr = null;
  for (const m of TTS_MODELS) {
    try {
      const json = await generateContent(m, {
        contents: [{ role: 'user', parts: [{ text: text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || 'Charon' } } }
        }
      }, 240000);
      const c = (json.candidates || [])[0];
      const part = ((c && c.content && c.content.parts) || []).find(function (p) { return p.inlineData && p.inlineData.data; });
      if (!part) throw new GeminiError('مفيش صوت في رد generateContent');
      let buf = Buffer.from(part.inlineData.data, 'base64');
      if (buf.slice(0, 4).toString() !== 'RIFF') buf = pcmToWav(buf, 24000, 1);
      return { wav: buf, usage: { total: (json.usageMetadata && json.usageMetadata.totalTokenCount) || 0 }, model: m };
    } catch (e) {
      lastErr = e;
      if (e.status !== 403 && e.status !== 404) throw e;
    }
  }
  throw lastErr || new GeminiError('مفيش موديل صوت متاح');
}

module.exports = {
  isLive: isLive, writeScript: writeScript, speak: speak, draw: draw,
  textOf: textOf, usageOf: usageOf, GeminiError: GeminiError,
  writeScriptLegacy: writeScriptLegacy, speakLegacy: speakLegacy, generateContent: generateContent,
  TEXT_MODEL: TEXT_MODEL, TTS_MODEL: TTS_MODEL, IMAGE_MODEL: IMAGE_MODEL, apiKey: apiKey
};
