// ffmpeg primitives: one encode per scene (zoom + captions burned in), then a stream-copy concat.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const FONT_DIR = path.join(__dirname, '..', 'fonts');

function ff(args, opts) {
  return new Promise(function (resolve, reject) {
    execFile('ffmpeg', args, Object.assign({ maxBuffer: 1 << 25 }, opts || {}), function (err, stdout, stderr) {
      if (err) {
        err.message = (err.message || 'ffmpeg failed') + '\n' + String(stderr || '').slice(-1500);
        return reject(err);
      }
      resolve(String(stderr || ''));
    });
  });
}

function ffprobeDuration(file) {
  return new Promise(function (resolve, reject) {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], function (err, stdout) {
      if (err) return reject(err);
      const d = parseFloat(String(stdout).trim());
      resolve(isFinite(d) ? d : 0);
    });
  });
}

async function makeSilence(duration, outFile) {
  await ff(['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', String(duration), '-c:a', 'pcm_s16le', outFile]);
  return outFile;
}

// Slow zoom on a still, captions burned in, narration attached.
async function renderScene(opts) {
  const w = opts.width || 1080;
  const h = opts.height || 1920;
  const fps = opts.fps || 25;
  const dur = Math.max(1.2, opts.duration);
  const frames = Math.max(2, Math.round(dur * fps));
  const dir = path.dirname(opts.out);
  const assName = path.basename(opts.ass);
  const zoomIn = opts.zoomIn !== false;
  const bigW = Math.round(w * 1.5 / 2) * 2;
  const bigH = Math.round(h * 1.5 / 2) * 2;
  const z = zoomIn
    ? "min(1.0+0.12*on/" + frames + ",1.12)"
    : "max(1.12-0.12*on/" + frames + ",1.0)";
  const vf = [
    'crop=iw:ih*0.93:0:0',   // trims the free image service's corner watermark
    'scale=' + bigW + ':' + bigH + ':force_original_aspect_ratio=increase:flags=lanczos',
    'crop=' + bigW + ':' + bigH,
    'zoompan=z=\'' + z + '\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=1:s=' + w + 'x' + h + ':fps=' + fps,
    'unsharp=5:5:0.7:5:5:0.0',
    opts.grade || null,
    opts.grain ? 'noise=alls=5:allf=t' : null,
    'ass=' + assName + ':fontsdir=' + FONT_DIR
  ].filter(Boolean).join(',');

  const args = [
    '-y',
    '-loop', '1', '-framerate', String(fps), '-t', String(dur), '-i', opts.image,
    '-i', opts.audio,
    '-vf', vf,
    '-af', 'apad=pad_dur=0.25,aresample=44100',
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', opts.preset || 'ultrafast', '-crf', String(opts.crf || 24),
    '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100',
    '-shortest', '-movflags', '+faststart',
    opts.out
  ];
  await ff(args, { cwd: dir });
  return opts.out;
}

async function concat(list, out) {
  const dir = path.dirname(out);
  const listFile = path.join(dir, 'concat.txt');
  fs.writeFileSync(listFile, list.map(function (f) { return "file '" + path.basename(f) + "'"; }).join('\n') + '\n');
  await ff(['-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', path.basename(out)], { cwd: dir });
  return out;
}

// A soft generated pad so "music" costs nothing and has no rights attached.
async function musicBed(duration, outFile) {
  const d = Math.max(3, duration);
  const fade = Math.min(3, d / 4);
  const filter = '[0:a][1:a][2:a]amix=inputs=3:weights=1 0.5 0.35,volume=0.22,' +
    'tremolo=f=0.12:d=0.7,lowpass=f=800,afade=t=in:st=0:d=' + fade.toFixed(2) +
    ',afade=t=out:st=' + (d - fade).toFixed(2) + ':d=' + fade.toFixed(2);
  await ff([
    '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=110:sample_rate=44100:duration=' + d.toFixed(2),
    '-f', 'lavfi', '-i', 'sine=frequency=164.81:sample_rate=44100:duration=' + d.toFixed(2),
    '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100:duration=' + d.toFixed(2),
    '-filter_complex', filter, '-c:a', 'pcm_s16le', outFile
  ]);
  return outFile;
}

async function mixMusic(video, bed, out) {
  const dir = path.dirname(out);
  await ff([
    '-y', '-i', path.basename(video), '-i', path.basename(bed),
    '-filter_complex', '[1:a]volume=0.13[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]',
    '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
    path.basename(out)
  ], { cwd: dir });
  return out;
}

module.exports = { renderScene: renderScene, concat: concat, makeSilence: makeSilence, musicBed: musicBed, mixMusic: mixMusic, ffprobeDuration: ffprobeDuration, ff: ff, FONT_DIR: FONT_DIR };
