// Arabic captions as ASS (libass handles bidi + shaping via fribidi/harfbuzz).
const RTL = /[\u0600-\u06FF]/;

function clean(s) {
  return String(s || '').replace(/[{}]/g, '').replace(/\r/g, '').replace(/\n+/g, ' ').trim();
}

function splitSentences(text) {
  const t = clean(text);
  if (!t) return [];
  const parts = t.split(/(?<=[.!؟?،:])\s+/).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (p.length <= 30) { out.push(p); continue; }
    const words = p.split(/\s+/);
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length <= 30) cur = (cur ? cur + ' ' : '') + w;
      else { if (cur) out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
  }
  return out;
}

function wrap(chunk, maxChars) {
  const words = chunk.split(/\s+/);
  if (chunk.length <= maxChars) return [chunk];
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length <= maxChars) cur = (cur ? cur + ' ' : '') + w;
    else { if (cur) lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length <= 2) return lines;
  const all = lines.join(' ');
  const wordsAll = all.split(/\s+/);
  let a = '', b = '';
  for (const w of wordsAll) {
    if (a.length < Math.ceil(all.length / 2)) a = (a ? a + ' ' : '') + w;
    else b = (b ? b + ' ' : '') + w;
  }
  return [a, b].filter(Boolean);
}

function ts(sec) {
  if (sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = (sec % 60);
  return h + ':' + String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0');
}

// opts: {fontSize, primary, outline, borderStyle, outlineW, shadow, marginV, maxChars, bold, back}
function buildAss(events, opts) {
  opts = opts || {};
  const fontSize = opts.fontSize || 74;
  const marginV = opts.marginV || 260;
  const primary = opts.primary || '&H00FFFFFF';
  const outline = opts.outline || '&H00141414';
  const back = opts.back || '&H99000000';
  const font = opts.font || 'Noto Sans Arabic';
  const borderStyle = opts.borderStyle || 1;
  const outlineW = opts.outlineW === undefined ? 5 : opts.outlineW;
  const shadow = opts.shadow === undefined ? 3 : opts.shadow;
  const bold = opts.bold ? -1 : 0;
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 1920',
    'WrapStyle: 0', 'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Cap,' + font + ',' + fontSize + ',' + primary + ',&H000000FF,' + outline + ',' + back + ',' + bold + ',0,0,0,100,100,0,0,' + borderStyle + ',' + outlineW + ',' + shadow + ',2,70,70,' + marginV + ',1',
    '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ];
  const rows = events.map(function (ev) {
    const lines = wrap(clean(ev.text), opts.maxChars || 26);
    return 'Dialogue: 0,' + ts(ev.start) + ',' + ts(ev.end) + ',Cap,,0,0,0,,' + lines.join('\\N');
  });
  return head.concat(rows).join('\n') + '\n';
}

function sceneEvents(text, duration, opts) {
  const chunks = splitSentences(text);
  if (!chunks.length) return [];
  const weights = chunks.map(function (c) { return Math.max(6, c.length); });
  const total = weights.reduce(function (a, b) { return a + b; }, 0);
  const events = [];
  let t = 0;
  for (let i = 0; i < chunks.length; i++) {
    let d = (weights[i] / total) * duration;
    if (i === chunks.length - 1) d = Math.max(0.8, duration - t);
    d = Math.max(0.8, d);
    const end = Math.min(duration, t + d);
    events.push({ text: chunks[i], start: t, end: Math.max(t + 0.6, end) });
    t = end;
  }
  if (events.length) events[events.length - 1].end = Math.max(events[events.length - 1].start + 0.6, duration);
  return events;
}

function toSrt(events) {
  function f(sec) {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(Math.floor(sec % 60)).padStart(2, '0');
    const ms = String(Math.round((sec - Math.floor(sec)) * 1000)).padStart(3, '0');
    return h + ':' + m + ':' + s + ',' + ms;
  }
  return events.map(function (e, i) {
    return (i + 1) + '\n' + f(e.start) + ' --> ' + f(e.end) + '\n' + clean(e.text) + '\n';
  }).join('\n');
}

module.exports = { buildAss: buildAss, sceneEvents: sceneEvents, toSrt: toSrt, splitSentences: splitSentences, clean: clean, RTL: RTL };
