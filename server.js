const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('./lib/store');
const auth = require('./lib/auth');
const gemini = require('./lib/gemini');
const pipeline = require('./lib/pipeline');
const { GENRES, IDEAS, VOICES } = require('./lib/ideas');
const styles = require('./lib/styles');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = store.DATA_DIR;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));

// ---------- cookies ----------
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(function (p) {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
const COOKIE = 'hk_session';
function setSessionCookie(res, token) {
  const secure = (process.env.NODE_ENV === 'production') ? '; Secure' : '';
  res.setHeader('Set-Cookie', COOKIE + '=' + token + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + (30 * 86400) + secure);
}
function clearCookie(res) {
  res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}
function currentUser(req) {
  return auth.userFromToken(parseCookies(req)[COOKIE]);
}
function requireUser(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'لازم تسجل دخول الأول' });
  req.user = u;
  next();
}

// ---------- helpers ----------
function ownProject(req, res, next) {
  const db = store.db();
  const p = db.projects.find(function (x) { return x.id === req.params.id; });
  if (!p) return res.status(404).json({ error: 'المشروع مش موجود' });
  if (p.userId !== req.user.id && req.user.role !== 'owner') return res.status(403).json({ error: 'المشروع مش بتاعك' });
  req.project = p;
  next();
}

function publicProject(p) {
  return {
    id: p.id, title: p.title, idea: p.idea, genre: p.genre, sceneCount: p.sceneCount,
    voice: p.voice, quality: p.quality, music: !!p.music, mode: p.mode, stage: p.stage,
    length: p.length || '30', style: p.style || 'cinematic',
    scriptSource: p.scriptSource || null,
    logline: p.logline, description: p.description, youtubeTitle: p.youtubeTitle, hashtags: p.hashtags,
    scenes: (p.scenes || []).map(function (s, i) {
      return {
        index: i, narration: s.narration, imagePrompt: s.imagePrompt,
        imageUrl: s.imageFile ? ('/media/' + p.id + '/' + s.imageFile) : null,
        imageSource: s.imageSource || null,
        duration: s.duration || null,
        audioUrl: s.wavFile ? ('/media/' + p.id + '/' + s.wavFile) : null
      };
    }),
    job: p.job || { state: 'idle', pct: 0, message: '' },
    videoUrl: p.videoFile ? ('/media/' + p.id + '/' + p.videoFile + '?v=' + (p.updatedAt || '').replace(/\W/g, '')) : null,
    downloadUrl: p.videoFile ? ('/api/projects/' + p.id + '/download') : null,
    srtUrl: p.srtFile ? ('/media/' + p.id + '/' + p.srtFile) : null,
    durationSec: p.durationSec || null,
    usage: p.usage || null,
    log: (p.log || []).slice(-12),
    createdAt: p.createdAt, updatedAt: p.updatedAt
  };
}

// ---------- job runner (one heavy job at a time; free tier has 0.1 CPU) ----------
let activeJob = null;
const queue = [];

function enqueue(project, label, fn) {
  if (project.job && project.job.state === 'running') {
    throw new Error('فيه عملية شغالة على المشروع ده، استنى تخلص');
  }
  project.job = { state: 'queued', label: label, pct: 0, message: 'في الطابور…', startedAt: new Date().toISOString(), error: null };
  store.save();
  queue.push({ projectId: project.id, label: label, fn: fn });
  pump();
}

function pump() {
  if (activeJob || !queue.length) return;
  const item = queue.shift();
  const db = store.db();
  const project = db.projects.find(function (p) { return p.id === item.projectId; });
  if (!project) { pump(); return; }
  activeJob = project.id;
  project.job = { state: 'running', label: item.label, pct: 1, message: 'بدأت…', startedAt: new Date().toISOString(), error: null };
  store.save();
  const progress = function (pct, message) {
    project.job.pct = Math.max(0, Math.min(100, Math.round(pct)));
    project.job.message = message || project.job.message;
    store.save();
  };
  Promise.resolve()
    .then(function () { return item.fn(project, progress); })
    .then(function () {
      project.job.state = 'done';
      project.job.pct = 100;
      project.job.message = 'خلص';
      project.job.finishedAt = new Date().toISOString();
      store.save();
    })
    .catch(function (e) {
      project.job.state = 'error';
      project.job.error = String((e && e.message) || e).slice(0, 1200);
      project.job.message = 'حصل خطأ';
      project.job.finishedAt = new Date().toISOString();
      store.save();
      console.error('job failed', project.id, e && e.message);
    })
    .finally(function () { activeJob = null; pump(); });
}

// ---------- auth routes ----------
app.post('/api/signup', function (req, res) {
  try {
    const u = auth.createUser(req.body.email, req.body.password, req.body.name);
    const token = auth.startSession(u.id);
    setSessionCookie(res, token);
    res.json({ user: auth.publicUser(u) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/login', function (req, res) {
  const u = auth.findUser(req.body.email);
  if (!u || !auth.checkPassword(u, req.body.password || '')) return res.status(401).json({ error: 'الإيميل أو الباسورد غلط' });
  const token = auth.startSession(u.id);
  setSessionCookie(res, token);
  res.json({ user: auth.publicUser(u) });
});

app.post('/api/logout', function (req, res) {
  auth.endSession(parseCookies(req)[COOKIE]);
  clearCookie(res);
  res.json({ ok: true });
});

app.post('/api/password', requireUser, function (req, res) {
  const cur = String(req.body.current || '');
  const next = String(req.body.next || '');
  if (!auth.checkPassword(req.user, cur)) return res.status(400).json({ error: 'الباسورد الحالي غلط' });
  if (next.length < 6) return res.status(400).json({ error: 'الباسورد الجديد لازم 6 حروف على الأقل' });
  const h = require('./lib/auth');
  const { hashPassword } = require('./lib/auth');
  const { salt, hash } = hashPassword(next);
  req.user.salt = salt; req.user.hash = hash;
  store.save();
  res.json({ ok: true });
});

app.get('/api/me', function (req, res) {
  const u = currentUser(req);
  res.json({ user: auth.publicUser(u) });
});

app.get('/api/meta', requireUser, function (req, res) {
  res.json({
    user: auth.publicUser(req.user),
    mode: gemini.isLive() ? 'gemini' : 'free',
    imageProvider: require('./lib/images').IMAGE_PROVIDER,
    models: { text: gemini.TEXT_MODEL, tts: gemini.TTS_MODEL, image: gemini.IMAGE_MODEL },
    ideas: IDEAS, genres: GENRES, voices: VOICES,
    lengths: [
      { id: '30', name: 'حوالي ٣٠ ثانية' },
      { id: '60', name: 'حوالي ٦٠ ثانية' },
      { id: '180', name: 'حوالي ٣ دقايق' },
      { id: '300', name: 'حوالي ٥ دقايق' }
    ],
    styles: styles.list(),
    maxScenes: 8
  });
});

// ---------- projects ----------
app.get('/api/projects', requireUser, function (req, res) {
  const db = store.db();
  const list = db.projects
    .filter(function (p) { return p.userId === req.user.id || req.user.role === 'owner'; })
    .sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); })
    .map(function (p) {
      return {
        id: p.id, title: p.title, idea: p.idea, genre: p.genre, stage: p.stage,
        job: p.job ? { state: p.job.state, pct: p.job.pct, message: p.job.message } : { state: 'idle', pct: 0 },
        thumb: p.scenes && p.scenes[0] && p.scenes[0].imageFile ? ('/media/' + p.id + '/' + p.scenes[0].imageFile) : null,
        hasVideo: !!p.videoFile, updatedAt: p.updatedAt, mode: p.mode
      };
    });
  res.json({ projects: list });
});

app.post('/api/projects', requireUser, function (req, res) {
  const db = store.db();
  const idea = String(req.body.idea || '').trim();
  if (!idea) return res.status(400).json({ error: 'اكتب فكرة القصة الأول' });
  const p = {
    id: 'p_' + crypto.randomBytes(6).toString('hex'),
    userId: req.user.id,
    title: String(req.body.title || 'قصة جديدة').slice(0, 120),
    idea: idea.slice(0, 1200),
    genre: String(req.body.genre || 'drama'),
    sceneCount: Math.min(8, Math.max(3, Number(req.body.sceneCount) || 4)),
    length: ['30', '60', '180', '300'].indexOf(String(req.body.length)) >= 0 ? String(req.body.length) : '30',
    style: styles.STYLES[req.body.style] ? req.body.style : 'cinematic',
    voice: String(req.body.voice || 'Charon'),
    voiceStyle: String(req.body.voiceStyle || '').slice(0, 200),
    quality: req.body.quality === 'fast' ? 'fast' : 'hd',
    music: !!req.body.music,
    scenes: [],
    stage: 'draft',
    job: { state: 'idle', pct: 0, message: '' },
    usage: { tokens: 0, ttsChars: 0, images: 0 },
    seed: Math.floor(Math.random() * 1000),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  db.projects.push(p);
  store.save();
  res.json({ project: publicProject(p) });
});

app.get('/api/projects/:id', requireUser, ownProject, function (req, res) {
  res.json({ project: publicProject(req.project) });
});

app.patch('/api/projects/:id', requireUser, ownProject, function (req, res) {
  const p = req.project;
  const b = req.body || {};
  if (typeof b.title === 'string') p.title = b.title.slice(0, 120);
  if (typeof b.idea === 'string') p.idea = b.idea.slice(0, 1200);
  if (typeof b.genre === 'string') p.genre = b.genre;
  if (typeof b.voice === 'string') p.voice = b.voice;
  if (typeof b.voiceStyle === 'string') p.voiceStyle = b.voiceStyle.slice(0, 200);
  if (b.quality === 'hd' || b.quality === 'fast') p.quality = b.quality;
  if (['30', '60', '180', '300'].indexOf(b.length) >= 0) { if (p.length !== b.length) { p.length = b.length; p.scenes = []; p.videoFile = null; p.stage = 'draft'; } }
  if (styles.STYLES[b.style] && p.style !== b.style) { p.style = b.style; p.videoFile = null; }
  if (typeof b.music === 'boolean') p.music = b.music;
  if (Array.isArray(b.scenes)) {
    b.scenes.forEach(function (s, i) {
      const cur = p.scenes[i];
      if (!cur) return;
      if (typeof s.narration === 'string') { cur.narration = s.narration.slice(0, 1200); cur.wavFile = null; cur.duration = null; }
      if (typeof s.imagePrompt === 'string') { cur.imagePrompt = s.imagePrompt.slice(0, 1200); }
    });
  }
  p.updatedAt = new Date().toISOString();
  store.save();
  res.json({ project: publicProject(p) });
});

app.delete('/api/projects/:id', requireUser, ownProject, function (req, res) {
  const db = store.db();
  db.projects = db.projects.filter(function (p) { return p.id !== req.project.id; });
  store.save();
  try { fs.rmSync(path.join(DATA_DIR, 'media', req.project.id), { recursive: true, force: true }); } catch (e) {}
  res.json({ ok: true });
});

// ---------- generation ----------
function jobView(p) { return { job: p.job || { state: 'idle', pct: 0 }, project: publicProject(p) }; }

app.post('/api/projects/:id/script', requireUser, ownProject, function (req, res) {
  const p = req.project;
  try {
    enqueue(p, 'السكربت', async function (project, progress) {
      progress(10, 'بكتب السكربت…');
      await pipeline.generateScript(project, { keepMedia: false });
      progress(100, 'السكربت جاهز');
    });
    res.json(jobView(p));
  } catch (e) { res.status(409).json({ error: e.message }); }
});

app.post('/api/projects/:id/images', requireUser, ownProject, function (req, res) {
  const p = req.project;
  const index = typeof req.body.index === 'number' ? req.body.index : null;
  try {
    enqueue(p, index === null ? 'الصور' : ('صورة المشهد ' + (index + 1)), async function (project, progress) {
      await pipeline.generateImages(project, {
        index: index, force: true,
        onProgress: function (i, n) { progress((i / n) * 100, 'صورة ' + i + '/' + n); }
      });
      progress(100, 'الصور جاهزة');
    });
    res.json(jobView(p));
  } catch (e) { res.status(409).json({ error: e.message }); }
});

app.post('/api/projects/:id/voice', requireUser, ownProject, function (req, res) {
  const p = req.project;
  const index = typeof req.body.index === 'number' ? req.body.index : null;
  try {
    enqueue(p, 'التعليق الصوتي', async function (project, progress) {
      const list = project.scenes || [];
      if (index !== null) {
        for (let i = 0; i < list.length; i++) {
          if (i !== index) { const w = list[i].wavFile; list[i].wavFile = w; }
        }
      }
      await pipeline.generateVoice(project, {
        force: true,
        onProgress: function (i, n) { progress((i / n) * 100, 'صوت ' + i + '/' + n); }
      });
      progress(100, 'الصوت جاهز');
    });
    res.json(jobView(p));
  } catch (e) { res.status(409).json({ error: e.message }); }
});

app.post('/api/projects/:id/render', requireUser, ownProject, function (req, res) {
  const p = req.project;
  try {
    enqueue(p, 'الفيديو', async function (project, progress) {
      await pipeline.renderVideo(project, {
        onProgress: function (i, n) { progress((i / n) * 96, 'رندر ' + i + '/' + n); }
      });
      progress(100, 'الفيديو جاهز');
    });
    res.json(jobView(p));
  } catch (e) { res.status(409).json({ error: e.message }); }
});

app.post('/api/projects/:id/run', requireUser, ownProject, function (req, res) {
  const p = req.project;
  try {
    enqueue(p, 'كل حاجة', async function (project, progress) {
      await pipeline.runAll(project, progress);
    });
    res.json(jobView(p));
  } catch (e) { res.status(409).json({ error: e.message }); }
});

app.get('/api/projects/:id/download', requireUser, ownProject, function (req, res) {
  const p = req.project;
  if (!p.videoFile) return res.status(404).json({ error: 'مفيش فيديو لسه' });
  const file = path.join(DATA_DIR, 'media', p.id, p.videoFile);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'ملف الفيديو مش موجود' });
  const name = (p.title || 'story').replace(/[^\p{L}\p{N}\- _]/gu, '').trim().slice(0, 60) || 'story';
  res.download(file, name + '.mp4');
});

// ---------- static ----------
app.use('/media', express.static(path.join(DATA_DIR, 'media'), { maxAge: '1h' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('*', function (req, res) { res.sendFile(path.join(__dirname, 'public', 'index.html')); });

store.init()
  .then(function (r) {
    console.log('state backend: ' + r.backend);
  })
  .catch(function (e) {
    console.error('state init failed, falling back to the local file: ' + e.message);
  })
  .finally(function () {
    app.listen(PORT, function () {
      console.log('Hikayat AI on :' + PORT + ' | gemini key: ' + (gemini.isLive() ? 'set' : 'missing') + ' | groq: ' + (process.env.GROQ_API_KEY ? 'set' : 'missing') + ' | data: ' + DATA_DIR);
    });
  });
