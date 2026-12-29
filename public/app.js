(function () {
  'use strict';
  const $ = function (s) { return document.querySelector(s); };
  const $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  const state = { user: null, meta: null, project: null, tab: 'login', poll: null };

  function el(tag, attrs, kids) {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  async function api(path, opts) {
    opts = opts || {};
    const res = await fetch(path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: opts.body ? { 'content-type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || ('خطأ ' + res.status));
    return data;
  }

  function show(view) {
    ['auth', 'home', 'project'].forEach(function (v) { $('#view-' + v).classList.add('hidden'); });
    $('#view-' + view).classList.remove('hidden');
  }

  function setModeBadge(mode) {
    const b = $('#modeBadge');
    b.classList.remove('hidden');
    if (mode === 'gemini') { b.textContent = 'AI — Gemini'; b.classList.remove('demo'); }
    else { b.textContent = 'AI مجاني'; b.classList.add('demo'); }
    $('#footMode').textContent = mode === 'gemini'
      ? 'السكربت والتعليق من Gemini، والصور من خدمة صور مجانية. المشاريع مؤقتة على السيرفر المجاني — نزّل الفيديو على طول.'
      : 'السكربت من مولّد نص مجاني بدون مفتاح، والتعليق بصوت Google، والصور من خدمة صور مجانية. المشاريع مؤقتة على السيرفر المجاني — نزّل الفيديو على طول.';
  }

  // ---------- auth ----------
  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      state.tab = t.dataset.tab;
      $$('.tab').forEach(function (x) { x.classList.toggle('active', x === t); });
      $('#nameWrap').classList.toggle('hidden', state.tab !== 'signup');
      $('#authSubmit').textContent = state.tab === 'signup' ? 'اعمل حساب' : 'دخول';
      $('#authError').classList.add('hidden');
    });
  });

  $('#authForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    const btn = $('#authSubmit');
    btn.disabled = true;
    $('#authError').classList.add('hidden');
    try {
      const body = { email: $('#authEmail').value, password: $('#authPass').value };
      if (state.tab === 'signup') body.name = $('#authName').value;
      const r = await api(state.tab === 'signup' ? '/api/signup' : '/api/login', { method: 'POST', body: body });
      state.user = r.user;
      await boot(true);
    } catch (err) {
      const box = $('#authError');
      box.textContent = err.message;
      box.classList.remove('hidden');
    } finally { btn.disabled = false; }
  });

  $('#logoutBtn').addEventListener('click', async function () {
    await api('/api/logout', { method: 'POST' });
    state.user = null;
    stopPolling();
    location.reload();
  });

  // ---------- home ----------
  async function loadMeta() {
    state.meta = await api('/api/meta');
    setModeBadge(state.meta.mode);
    const g = $('#genre');
    g.innerHTML = '';
    state.meta.genres.forEach(function (x) { g.appendChild(el('option', { value: x.id, text: x.name })); });
    const st = $('#style');
    const pst = $('#pStyle');
    st.innerHTML = ''; pst.innerHTML = '';
    (state.meta.styles || []).forEach(function (x) {
      st.appendChild(el('option', { value: x.id, text: x.name + ' — ' + x.desc }));
      pst.appendChild(el('option', { value: x.id, text: x.name }));
    });
    const v = $('#voice');
    const pv = $('#pVoice');
    v.innerHTML = ''; pv.innerHTML = '';
    state.meta.voices.forEach(function (x) {
      v.appendChild(el('option', { value: x.id, text: x.name }));
      pv.appendChild(el('option', { value: x.id, text: x.id }));
    });
    const chips = $('#ideaChips');
    chips.innerHTML = '';
    state.meta.ideas.forEach(function (i) {
      chips.appendChild(el('button', {
        class: 'chip', type: 'button', text: i.title,
        onclick: function () { $('#idea').value = i.idea; $('#genre').value = i.genre; }
      }));
    });
  }

  async function loadProjects() {
    const r = await api('/api/projects');
    const list = $('#projectList');
    list.innerHTML = '';
    if (!r.projects.length) {
      list.appendChild(el('p', { class: 'muted small', text: 'لسه مفيش مشاريع. اكتب فكرة فوق وابدأ.' }));
      return;
    }
    r.projects.forEach(function (p) {
      const thumb = p.thumb ? el('img', { src: p.thumb, alt: '' }) : el('div', { class: 'noimg', text: '✦' });
      const pill = p.job && p.job.state === 'running' ? ('بيشتغل ' + (p.job.pct || 0) + '%')
        : (p.hasVideo ? 'فيديو جاهز' : (p.stage === 'draft' ? 'جديد' : 'ناقص'));
      const card = el('div', { class: 'pcard', onclick: function () { openProject(p.id); } }, [
        thumb,
        el('div', { class: 'grow', style: 'flex:1;min-width:0' }, [
          el('h4', { text: p.title || 'قصة جديدة' }),
          el('div', { class: 'meta', text: (p.idea || '').slice(0, 90) }),
          el('div', { class: 'meta' }, [el('span', { class: 'pill', text: pill })])
        ])
      ]);
      list.appendChild(card);
    });
  }

  $('#createBtn').addEventListener('click', async function () {
    const btn = $('#createBtn');
    const err = $('#homeError');
    err.classList.add('hidden');
    const idea = $('#idea').value.trim();
    if (!idea) { err.textContent = 'اكتب فكرة القصة الأول'; err.classList.remove('hidden'); return; }
    btn.disabled = true;
    try {
      const r = await api('/api/projects', {
        method: 'POST',
        body: {
          idea: idea, genre: $('#genre').value, length: $('#length').value,
          style: $('#style').value, voice: $('#voice').value, quality: $('#quality').value,
          music: $('#music').checked
        }
      });
      await openProject(r.project.id);
      await api('/api/projects/' + r.project.id + '/run', { method: 'POST', body: {} });
      startPolling();
    } catch (e) {
      err.textContent = e.message;
      err.classList.remove('hidden');
    } finally { btn.disabled = false; }
  });

  // ---------- project ----------
  async function openProject(id) {
    const r = await api('/api/projects/' + id);
    state.project = r.project;
    show('project');
    renderProject();
    if (r.project.job && (r.project.job.state === 'running' || r.project.job.state === 'queued')) startPolling();
  }

  function renderProject() {
    const p = state.project;
    if (!p) return;
    if (state.user) $('#accountLine').textContent = state.user.email + (state.user.role === 'owner' ? ' — صاحب البرنامج' : '');
    $('#pTitle').textContent = p.title || 'قصة جديدة';
    $('#pIdea').textContent = p.idea || '';
    $('#pMusic').checked = !!p.music;
    $('#pQuality').value = p.quality || 'hd';
    $('#pLength').value = p.length || '30';
    $('#pStyle').value = p.style || 'cinematic';
    if (p.voice) $('#pVoice').value = p.voice;

    const srcLine = {
      gemini: 'السكربت ده مكتوب بـ AI (Gemini).',
      groq: 'السكربت ده مكتوب بـ AI (Groq مجاني).',
      pollinations: 'السكربت ده مكتوب بـ AI (خدمة نص مجانية).',
      free: 'السكربت ده مكتوب بـ AI (خدمة مجانية).',
      template: 'تنبيه: السكربت ده من قوالب جاهزة مكتوبة، مش من AI.'
    }[p.scriptSource];
    const srcBox = $('#srcNotice');
    if (srcBox) {
      if (srcLine) {
        srcBox.textContent = srcLine;
        srcBox.classList.remove('hidden');
        srcBox.className = p.scriptSource === 'template' ? 'error' : 'notice';
      } else srcBox.classList.add('hidden');
    }

    const job = p.job || {};
    const box = $('#jobBox');
    if (job.state === 'running' || job.state === 'queued') {
      box.classList.remove('hidden');
      $('#jobStep').textContent = (job.message || job.label || '') + (job.label && job.message ? ' · ' + job.label : '');
      $('#jobPct').textContent = (job.pct || 0) + '%';
      $('#jobBar').style.width = (job.pct || 0) + '%';
    } else if (job.state === 'error') {
      box.classList.remove('hidden');
      $('#jobStep').textContent = 'وقف';
      $('#jobPct').textContent = '';
      $('#jobBar').style.width = '100%';
      $('#jobBar').style.background = 'var(--err)';
      $('#jobErr').textContent = job.error || 'خطأ';
      $('#jobErr').classList.remove('hidden');
    } else {
      box.classList.add('hidden');
      $('#jobErr').classList.add('hidden');
      $('#jobBar').style.background = '';
    }

    if (p.videoUrl) {
      $('#videoBox').classList.remove('hidden');
      const v = $('#video');
      if (v.getAttribute('src') !== p.videoUrl) v.setAttribute('src', p.videoUrl);
      $('#downloadLink').setAttribute('href', p.downloadUrl);
      $('#srtLink').classList.toggle('hidden', !p.srtUrl);
      if (p.srtUrl) $('#srtLink').setAttribute('href', p.srtUrl);
      $('#videoMeta').textContent = p.durationSec ? (p.durationSec + ' ثانية') : '';
    } else {
      $('#videoBox').classList.add('hidden');
    }

    const wrap = $('#scenes');
    wrap.innerHTML = '';
    (p.scenes || []).forEach(function (s, i) {
      const img = s.imageUrl ? el('img', { src: s.imageUrl, alt: '' }) : el('div', { class: 'noimg', text: '🖼' });
      const srcLabel = { pollinations: 'صورة AI (Pollinations)', gemini: 'صورة AI (Gemini)', placeholder: 'صورة بديلة محلية' }[s.imageSource] || '';
      const card = el('div', { class: 'card scene' }, [
        el('div', {}, [img, el('div', { class: 'tag', text: srcLabel })]),
        el('div', {}, [
          el('div', { class: 'small muted', text: 'مشهد ' + (i + 1) + (s.duration ? ' · ' + Math.round(s.duration) + ' ث' : '') }),
          el('textarea', {
            rows: '3', class: 'narration', 'data-i': i,
            onchange: function (e) { updateScene(i, { narration: e.target.value }); }
          }, []),
          el('textarea', {
            rows: '2', class: 'prompt', 'data-i': i, style: 'font-size:12.5px;direction:ltr;text-align:left',
            onchange: function (e) { updateScene(i, { imagePrompt: e.target.value }); }
          }, []),
          el('div', { class: 'scene-actions' }, [
            el('button', { class: 'ghost tiny', text: 'صورة جديدة', onclick: function () { regen('images', i); } }),
            el('button', { class: 'ghost tiny', text: 'صوت جديد', onclick: function () { regen('voice', i); } })
          ])
        ])
      ]);
      wrap.appendChild(card);
      const ta = card.querySelector('textarea.narration');
      ta.value = s.narration || '';
      const tp = card.querySelector('textarea.prompt');
      tp.value = s.imagePrompt || '';
    });

    const pub = $('#publishBox');
    if (p.youtubeTitle || p.description) {
      pub.classList.remove('hidden');
      $('#pubTitle').value = p.youtubeTitle || p.title || '';
      $('#pubDesc').value = p.description || '';
      $('#pubTags').value = (p.hashtags || []).join(' ');
      const u = p.usage || {};
      $('#usageLine').textContent = 'الاستهلاك: ' + (u.tokens || 0) + ' توكن نص، ' + (u.ttsChars || 0) + ' حرف صوت، ' + (u.images || 0) + ' صورة.';
    } else pub.classList.add('hidden');

    const logBox = $('#logBox');
    if (p.log && p.log.length) {
      logBox.classList.remove('hidden');
      $('#log').textContent = p.log.map(function (l) { return new Date(l.t).toLocaleTimeString('ar-EG') + ' · ' + l.m; }).join('\n');
    } else logBox.classList.add('hidden');
  }

  async function updateScene(i, patch) {
    const scenes = state.project.scenes.map(function (s) {
      return { narration: s.narration, imagePrompt: s.imagePrompt };
    });
    scenes[i] = Object.assign({}, scenes[i], patch);
    try {
      const r = await api('/api/projects/' + state.project.id, { method: 'PATCH', body: { scenes: scenes } });
      state.project = r.project;
    } catch (e) { alert(e.message); }
  }

  async function regen(kind, index) {
    try {
      await api('/api/projects/' + state.project.id + '/' + kind, { method: 'POST', body: { index: index } });
      startPolling();
    } catch (e) { alert(e.message); }
  }

  ['run', 'script', 'images', 'voice', 'render'].forEach(function (kind) {
    const btn = document.getElementById(kind === 'run' ? 'runBtn' : kind + 'Btn');
    if (!btn) return;
    btn.addEventListener('click', async function () {
      try {
        await api('/api/projects/' + state.project.id + '/' + kind, { method: 'POST', body: {} });
        startPolling();
      } catch (e) { alert(e.message); }
    });
  });

  $('#saveSettings').addEventListener('click', async function () {
    try {
      const r = await api('/api/projects/' + state.project.id, {
        method: 'PATCH',
        body: { music: $('#pMusic').checked, quality: $('#pQuality').value, voice: $('#pVoice').value, length: $('#pLength').value, style: $('#pStyle').value }
      });
      state.project = r.project;
      alert('اتحفظت الإعدادات');
    } catch (e) { alert(e.message); }
  });

  $('#deleteBtn').addEventListener('click', async function () {
    if (!confirm('تحذف المشروع ده؟')) return;
    await api('/api/projects/' + state.project.id, { method: 'DELETE' });
    state.project = null;
    show('home');
    await loadProjects();
  });

  $('#backBtn').addEventListener('click', async function () {
    stopPolling();
    state.project = null;
    show('home');
    await loadProjects();
  });

  $('#copyAll').addEventListener('click', async function () {
    const p = state.project;
    const block = [p.youtubeTitle || p.title || '', '', p.description || '', '', (p.hashtags || []).join(' ')].join('\n');
    try {
      await navigator.clipboard.writeText(block);
      const b = $('#copyAll');
      b.textContent = 'اتنسخ ✓';
      setTimeout(function () { b.textContent = 'انسخ الكل'; }, 1600);
    } catch (e) { alert('مش قادر أنسخ، اختار النص وانسخه بإيدك'); }
  });

  $$('.copy').forEach(function (b) {
    b.addEventListener('click', async function () {
      const target = document.getElementById(b.dataset.copy);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.value);
        const old = b.textContent;
        b.textContent = 'اتنسخ ✓';
        setTimeout(function () { b.textContent = old; }, 1500);
      } catch (e) { alert('مش قادر أنسخ، اختار النص وانسخه بإيدك'); }
    });
  });

  $('#changePass').addEventListener('click', async function () {
    try {
      await api('/api/password', { method: 'POST', body: { current: $('#curPass').value, next: $('#newPass').value } });
      $('#curPass').value = ''; $('#newPass').value = '';
      alert('اتغير الباسورد');
    } catch (e) { alert(e.message); }
  });

  // ---------- polling ----------
  function startPolling() {
    stopPolling();
    $('#jobBox').classList.remove('hidden');
    state.poll = setInterval(async function () {
      if (!state.project) return stopPolling();
      try {
        const r = await api('/api/projects/' + state.project.id);
        state.project = r.project;
        renderProject();
        const st = r.project.job && r.project.job.state;
        if (st !== 'running' && st !== 'queued') stopPolling();
      } catch (e) { /* keep trying */ }
    }, 2500);
  }
  function stopPolling() {
    if (state.poll) { clearInterval(state.poll); state.poll = null; }
  }

  // ---------- boot ----------
  async function boot(force) {
    const me = await api('/api/me');
    state.user = me.user;
    if (!state.user) {
      show('auth');
      $('#logoutBtn').classList.add('hidden');
      $('#modeBadge').classList.add('hidden');
      return;
    }
    $('#logoutBtn').classList.remove('hidden');
    await loadMeta();
    await loadProjects();
    show('home');
    if (force && location.hash) { /* noop */ }
  }

  boot().catch(function (e) { console.error(e); });
})();
