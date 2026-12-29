// The generation pipeline: script -> images -> narration -> video.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const gemini = require('./gemini');
const images = require('./images');
const ass = require('./ass');
const render = require('./render');
const { demoScript, GENRE_LABEL } = require('./ideas');
const styles = require('./styles');
const freeai = require('./freeai');

// Video length options: how many scenes and roughly how many words of narration.
// imageEvery: share one artwork between N consecutive scenes (keeps long videos inside
// the free image tier, which allows one image per 45 seconds).
const LENGTHS = {
  '30': { scenes: 4, words: 78, imageEvery: 1, label: 'حوالي ٣٠ ثانية' },
  '60': { scenes: 7, words: 155, imageEvery: 1, label: 'حوالي ٦٠ ثانية' },
  '180': { scenes: 10, words: 430, imageEvery: 2, label: 'حوالي ٣ دقايق' },
  '300': { scenes: 14, words: 720, imageEvery: 2, label: 'حوالي ٥ دقايق' }
};
const TARGET_SECONDS = { '30': 30, '60': 60, '180': 180, '300': 300 };
function lengthPlan(project) {
  const key = LENGTHS[String(project.length || '30')] ? String(project.length || '30') : '30';
  const l = LENGTHS[key];
  return { key: key, scenes: l.scenes, words: l.words, imageEvery: l.imageEvery, label: l.label, seconds: TARGET_SECONDS[key] };
}

// Keep the finished video close to the length he picked: if the narration runs long,
// speed it up a little (up to 1.45x, which still sounds natural) instead of overrunning.
async function fitDuration(project, scenes, target) {
  const total = scenes.reduce(function (a, s) { return a + (s.duration || 0); }, 0);
  if (!target || total <= target * 1.12) return;
  const factor = Math.min(1.45, total / target);
  if (factor <= 1.02) return;
  const dir = store.mediaDir(project.id);
  for (const sc of scenes) {
    if (!sc.wavFile) continue;
    const src = path.join(dir, sc.wavFile);
    const tmp = path.join(dir, 'speed_' + sc.wavFile);
    await render.ff(['-y', '-i', src, '-filter:a', 'atempo=' + factor.toFixed(3), '-ar', '44100', '-ac', '1', tmp]);
    fs.renameSync(tmp, src);
    sc.duration = await render.ffprobeDuration(src);
  }
  log(project, 'سرّعت التعليق ×' + factor.toFixed(2) + ' عشان الفيديو يبقى قريب من الطول المطلوب.');
  store.save();
}

const QUALITY = {
  hd: { width: 1080, height: 1920, fps: 25, crf: 24, preset: 'ultrafast', grain: true },
  fast: { width: 720, height: 1280, fps: 24, crf: 27, preset: 'ultrafast', grain: false }
};

function nowIso() { return new Date().toISOString(); }

function log(project, msg) {
  project.log = project.log || [];
  project.log.push({ t: nowIso(), m: msg });
  if (project.log.length > 200) project.log = project.log.slice(-200);
}

function estimateSeconds(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.2, words / 2.4 + 0.6);
}

// ---------- 1. script ----------
async function generateScript(project, opts) {
  opts = opts || {};
  const live = gemini.isLive();
  project.mode = live ? 'live' : 'demo';
  const plan = lengthPlan(project);
  const count = plan.scenes;
  project.sceneCount = count;
  let script;
  if (live) {
    log(project, 'بكتب السكربت بـ Gemini…');
    try {
      script = await gemini.writeScript({
      idea: project.idea,
      genre: GENRE_LABEL[project.genre] || project.genre,
      sceneCount: count,
      targetWords: plan.words,
        styleNote: opts.styleNote || ''
      });
    } catch (e) {
      if (e.status === 403 || e.status === 404) {
        log(project, 'جوجل رفضت المفتاح (' + e.status + ') — بحول لمولّد نص مجاني بدون مفتاح.');
        project.geminiError = String(e.message).slice(0, 300);
        try {
          script = await freeai.writeScript({
            idea: project.idea,
            genre: GENRE_LABEL[project.genre] || project.genre,
            sceneCount: count,
            targetWords: plan.words
          });
          project.mode = 'free';
          project.scriptSource = /groq/i.test(script.model || '') ? 'groq'
            : (/pollinations/i.test(script.model || '') ? 'pollinations' : 'free');
          log(project, 'السكربت من مولّد مجاني: ' + (script.model || 'free'));
        } catch (e2) {
          log(project, 'المولّد المجاني فشل كمان (' + String(e2.message).slice(0, 160) + ') — سكربت قوالب.');
          project.mode = 'demo';
          project.scriptSource = 'template';
          script = demoScript(project.idea, project.genre, count);
        }
      } else throw e;
    }
    project.usage = project.usage || { tokens: 0, ttsChars: 0, images: 0 };
    project.usage.tokens += (script.usage && script.usage.total) || 0;
    if (script.model) { log(project, 'الموديل اللي كتب السكربت: ' + script.model); project.scriptSource = project.scriptSource || 'gemini'; }
  } else {
    log(project, 'وضع التجربة: سكربت جاهز من قوالب مكتوبة، مش من AI.');
    project.scriptSource = 'template';
    script = demoScript(project.idea, project.genre, count);
  }
  project.title = project.title && project.title !== 'قصة جديدة' ? project.title : script.title;
  project.logline = script.logline;
  project.description = script.description;
  project.youtubeTitle = script.youtubeTitle;
  project.hashtags = script.hashtags;
  project.scenes = script.scenes.map(function (s, i) {
    const old = (project.scenes || [])[i];
    return {
      narration: s.narration,
      imagePrompt: s.imagePrompt,
      imageFile: opts.keepMedia && old ? old.imageFile : null,
      imageSource: opts.keepMedia && old ? old.imageSource : null,
      wavFile: opts.keepMedia && old ? old.wavFile : null,
      duration: opts.keepMedia && old ? old.duration : null
    };
  });
  project.stage = 'script';
  project.updatedAt = nowIso();
  store.save();
  return project;
}

// ---------- 2. images ----------
async function generateImages(project, opts) {
  opts = opts || {};
  const dir = store.mediaDir(project.id);
  const only = typeof opts.index === 'number' ? opts.index : null;
  const list = (project.scenes || []);
  const every = opts.imageEvery || lengthPlan(project).imageEvery || 1;
  const style = styles.get(project.style);
  for (let i = 0; i < list.length; i++) {
    if (only !== null && i !== only) continue;
    const sc = list[i];
    if (!sc || !sc.imagePrompt) continue;
    if (sc.imageFile && !opts.force) continue;
    if (only === null && every > 1 && i % every !== 0) {
      const src = list[i - (i % every)];
      if (src && src.imageFile) { sc.imageFile = src.imageFile; sc.imageSource = src.imageSource; store.save(); continue; }
    }
    const outFile = path.join(dir, 'scene_' + i + '.jpg');
    log(project, 'بجهز صورة المشهد ' + (i + 1) + '… (خدمة الصور المجانية بتسمح بصورة كل ٤٥ ثانية)');
    const r = await images.makeSceneImage({
      prompt: sc.imagePrompt + ', ' + style.imageSuffix,
      seed: 1000 + i * 37 + (project.seed || 0),
      outFile: outFile
    });
    sc.imageFile = path.basename(r.file);
    sc.imageSource = r.source;
    project.usage = project.usage || { tokens: 0, ttsChars: 0, images: 0 };
    project.usage.images = (project.usage.images || 0) + 1;
    project.updatedAt = nowIso();
    store.save();
    if (opts.onProgress) opts.onProgress(i + 1, list.length);
  }
  project.stage = 'images';
  store.save();
  return project;
}

// ---------- 3. narration ----------
async function generateVoice(project, opts) {
  opts = opts || {};
  const dir = store.mediaDir(project.id);
  const list = project.scenes || [];
  const live = gemini.isLive();
  for (let i = 0; i < list.length; i++) {
    const sc = list[i];
    if (!sc || !sc.narration) continue;
    if (sc.wavFile && sc.duration && !opts.force) continue;
    const outWav = path.join(dir, 'scene_' + i + '.wav');
    if (live) {
      log(project, 'بسجل تعليق المشهد ' + (i + 1) + '…');
      try {
        const r = await gemini.speak({ text: sc.narration, voice: project.voice || 'Charon', style: project.voiceStyle || '' });
        fs.writeFileSync(outWav, r.wav);
        project.usage = project.usage || { tokens: 0, ttsChars: 0, images: 0 };
        project.usage.ttsChars += sc.narration.length;
      } catch (e) {
        if (e.status === 403 || e.status === 404) {
          try {
            const g = await freeai.googleSpeak(sc.narration, 'ar');
            fs.writeFileSync(outWav, g.wav);
            log(project, 'التعليق بصوت Google Translate (مجاني).');
          } catch (e2) {
            log(project, 'الصوت مش متاح (' + String(e2.message).slice(0, 80) + ')، بحط مقطع صامت للمشهد ده.');
            await render.makeSilence(estimateSeconds(sc.narration), outWav);
          }
        } else throw e;
      }
    } else {
      const d = estimateSeconds(sc.narration);
      await render.makeSilence(d, outWav);
    }
    const d = await render.ffprobeDuration(outWav);
    sc.wavFile = path.basename(outWav);
    sc.duration = Math.max(1.6, d || estimateSeconds(sc.narration));
    project.updatedAt = nowIso();
    store.save();
    if (opts.onProgress) opts.onProgress(i + 1, list.length);
  }
  await fitDuration(project, list, lengthPlan(project).seconds);
  project.stage = 'voice';
  store.save();
  return project;
}

// ---------- 4. video ----------
async function renderVideo(project, opts) {
  opts = opts || {};
  const dir = store.mediaDir(project.id);
  const q = QUALITY[project.quality] || QUALITY.hd;
  const style = styles.get(project.style);
  const list = project.scenes || [];
  if (!list.length) throw new Error('مفيش مشاهد');
  const parts = [];
  const allEvents = [];
  let offset = 0;
  for (let i = 0; i < list.length; i++) {
    const sc = list[i];
    if (!sc.imageFile) throw new Error('صورة المشهد ' + (i + 1) + ' ناقصة');
    let wav = sc.wavFile ? path.join(dir, sc.wavFile) : null;
    if (!wav || !fs.existsSync(wav)) {
      const d = estimateSeconds(sc.narration);
      wav = path.join(dir, 'scene_' + i + '.wav');
      await render.makeSilence(d, wav);
      sc.wavFile = path.basename(wav);
      sc.duration = d;
    }
    const dur = Math.max(1.6, sc.duration || (await render.ffprobeDuration(wav)) || estimateSeconds(sc.narration));
    const events = ass.sceneEvents(sc.narration, dur);
    const assPath = path.join(dir, 'scene_' + i + '.ass');
    const capOpts = Object.assign({}, style.captions);
    if (q.width < 900) { capOpts.fontSize = Math.round(capOpts.fontSize * 0.72); capOpts.marginV = Math.round(capOpts.marginV * 0.72); capOpts.outlineW = Math.max(3, Math.round(capOpts.outlineW * 0.7)); }
    fs.writeFileSync(assPath, ass.buildAss(events, capOpts));
    const capKey = require('crypto').createHash('sha1')
      .update([sc.imageFile, sc.wavFile, sc.narration, project.style || '', q.width, q.height, q.fps, i % 2, dur.toFixed(2)].join('|'))
      .digest('hex').slice(0, 10);
    const out = path.join(dir, 'part_' + i + '_' + capKey + '.mp4');
    if (fs.existsSync(out) && fs.statSync(out).size > 20000 && !opts.force) {
      log(project, 'المشهد ' + (i + 1) + ' متسجل قبل كده، بستخدمه زي ما هو.');
      parts.push(out);
      events.forEach(function (e) { allEvents.push({ text: e.text, start: e.start + offset, end: e.end + offset }); });
      offset += dur;
      if (opts.onProgress) opts.onProgress(i + 1, list.length);
      continue;
    }
    log(project, 'برندر المشهد ' + (i + 1) + ' من ' + list.length + '…');
    await render.renderScene({
      image: path.join(dir, sc.imageFile),
      audio: wav,
      duration: dur,
      ass: assPath,
      out: out,
      width: q.width, height: q.height, fps: q.fps, crf: q.crf, preset: q.preset, grain: q.grain,
      grade: style.grade,
      zoomIn: i % 2 === 0
    });
    parts.push(out);
    events.forEach(function (e) { allEvents.push({ text: e.text, start: e.start + offset, end: e.end + offset }); });
    offset += dur;
    if (opts.onProgress) opts.onProgress(i + 1, list.length);
    project.updatedAt = nowIso();
    store.save();
  }
  const joined = path.join(dir, 'joined.mp4');
  await render.concat(parts, joined);
  let finalPath = path.join(dir, 'final.mp4');
  if (project.music) {
    const bed = path.join(dir, 'music.wav');
    await render.musicBed(offset, bed);
    await render.mixMusic(joined, bed, finalPath);
  } else {
    fs.copyFileSync(joined, finalPath);
  }
  fs.writeFileSync(path.join(dir, 'final.srt'), ass.toSrt(allEvents));
  project.videoFile = 'final.mp4';
  project.srtFile = 'final.srt';
  project.durationSec = Math.round(offset * 10) / 10;
  project.stage = 'video';
  project.updatedAt = nowIso();
  store.save();
  return project;
}

async function runAll(project, onProgress) {
  const p = onProgress || function () {};
  p(2, 'السكربت');
  await generateScript(project, {});
  p(14, 'الصور');
  await generateImages(project, { onProgress: function (i, n) { p(14 + Math.round((i / n) * 40), 'الصور ' + i + '/' + n); } });
  p(56, 'التعليق الصوتي');
  await generateVoice(project, { onProgress: function (i, n) { p(56 + Math.round((i / n) * 18), 'الصوت ' + i + '/' + n); } });
  p(76, 'الفيديو');
  await renderVideo(project, { onProgress: function (i, n) { p(76 + Math.round((i / n) * 22), 'الرندر ' + i + '/' + n); } });
  p(100, 'خلص');
  return project;
}

module.exports = { lengthPlan: lengthPlan, LENGTHS: LENGTHS, generateScript: generateScript, generateImages: generateImages, generateVoice: generateVoice, renderVideo: renderVideo, runAll: runAll, estimateSeconds: estimateSeconds, QUALITY: QUALITY };
