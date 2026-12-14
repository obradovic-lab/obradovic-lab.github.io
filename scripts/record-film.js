// Record the home page film frame by frame on a virtual clock, so the video is smooth whatever the render speed.
// Build the site first (bundle exec jekyll build), then:
//   node scripts/record-film.js film.mp4 [--fps 60] [--width 1920] [--height 1080] [--scale 1] [--clean]
// --scale 2 renders at twice the size (3840x2160 by default); --clean leaves out the titles.
// Writes film.mp4 (near-lossless master) and film-final.mp4 (fades to black at the end, sized to share).
// Needs ffmpeg. Takes roughly 25 minutes at 1920x1080 without a graphics card.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { serve, WEBGL_ARGS, SITE_DIR } = require(path.join(__dirname, '..', 'tests', 'e2e', 'server.js'));

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? Number(args[i + 1]) : fallback; };
const out = args[0], fps = opt('fps', 60), width = opt('width', 1920), height = opt('height', 1080), scale = opt('scale', 1);
const maxFrames = opt('max-frames', Infinity), clean = args.includes('--clean');

// Runs in the page before anything else: every clock the page can read is replaced by one we advance by hand.
function fakeClock() {
  let T = 0, rafQueue = [], rafId = 0, timerId = 0;
  const base = Date.now(), timers = new Map(), tracked = new Map();
  performance.now = () => T;
  Date.now = () => base + T;
  window.requestAnimationFrame = (cb) => { rafQueue.push([++rafId, cb]); return rafId; };
  window.cancelAnimationFrame = (id) => { rafQueue = rafQueue.filter((r) => r[0] !== id); };
  window.setTimeout = (cb, ms, ...rest) => { timers.set(++timerId, { at: T + Math.max(0, ms || 0), cb, rest }); return timerId; };
  window.setInterval = (cb, ms, ...rest) => { timers.set(++timerId, { at: T + Math.max(1, ms || 0), cb, rest, every: Math.max(1, ms || 0) }); return timerId; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  // CSS transitions and animations: hold each one and set its position from the virtual clock.
  function syncAnimations() {
    for (const a of document.getAnimations()) {
      if (!tracked.has(a)) { tracked.set(a, T); try { a.pause(); } catch (e) { /* already finished */ } }
      const t = T - tracked.get(a), end = a.effect ? a.effect.getComputedTiming().endTime : 0;
      try { if (t >= end) { a.finish(); tracked.delete(a); } else a.currentTime = t; } catch (e) { tracked.delete(a); }
    }
  }
  window.__step = (ms) => {
    T += ms;
    for (;;) {                                           // timers that are due, earliest first
      let next = null;
      for (const [id, t] of timers) if (t.at <= T && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      const [id, t] = next;
      if (t.every) t.at += t.every; else timers.delete(id);
      t.cb(...t.rest);
    }
    const queue = rafQueue; rafQueue = [];
    for (const [, cb] of queue) cb(T);
    syncAnimations();
    const root = document.getElementById('experience'), fade = document.querySelector('.xp-fade');
    return { t: T, mode: root && root.dataset.mode, chapter: root && root.dataset.chapter, fading: !!(fade && fade.classList.contains('is-on')), ready: !!(root && root.classList.contains('is-ready')) };
  };
}

(async () => {
  const server = await serve(SITE_DIR, '');
  const browser = await chromium.launch({ args: [...WEBGL_ARGS, '--hide-scrollbars', '--force-color-profile=srgb'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  await context.addInitScript(fakeClock);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(server.url, { waitUntil: 'load' });
  // Things that are not part of a film for an audience: the Skip button and the progress line.
  await page.addStyleTag({ content: `.xp-skip, .xp-film-progress { display: none !important; } html { cursor: none; }` + (clean ? ` .xp-film-text, .xp-film-brand, .xp-film::before { display: none !important; }` : '') });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 1500));          // real time, for the page to notice it is on screen

  const cdp = await context.newCDPSession(page);
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '10', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve) => ffmpeg.on('close', resolve));

  const started = Date.now();
  let frames = 0, last = null, sawFinale = false;
  for (;;) {
    const state = await page.evaluate((ms) => window.__step(ms), 1000 / fps);
    if (state.mode !== 'film') { console.error('not in film mode:', JSON.stringify(state)); if (frames === 0) break; }
    if (last && state.chapter !== last.chapter) console.error(`  chapter ${state.chapter} at ${(state.t / 1000).toFixed(2)} s (frame ${frames})`);
    last = state;
    // The film is over when the last shot starts fading to the page.
    if (state.chapter === 'finale') sawFinale = true;
    if (sawFinale && state.fading) break;
    if (state.mode !== 'film') break;
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    if (!ffmpeg.stdin.write(Buffer.from(shot.data, 'base64'))) await new Promise((r) => ffmpeg.stdin.once('drain', r));
    frames++;
    if (frames % 120 === 0) console.error(`  ${frames} frames, ${(frames / fps).toFixed(1)} s of film, ${((Date.now() - started) / frames).toFixed(0)} ms per frame`);
    if (frames >= maxFrames) break;
  }
  ffmpeg.stdin.end();
  await done;
  // Second pass: fade the last 0.9 s to black, at a size that is practical to share.
  const fadeStart = Math.max(0, frames / fps - 0.9).toFixed(3), final = out.replace(/(\.[a-z0-9]+)?$/i, '') + '-final.mp4';
  await new Promise((resolve) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', 'fade=t=out:st=' + fadeStart + ':d=0.9',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', final], { stdio: 'inherit' }).on('close', resolve));
  console.error('Wrote ' + out + ' (master) and ' + final + ' (to share).');
  console.error(`${frames} frames (${(frames / fps).toFixed(2)} s) in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  await browser.close(); await server.close();
})();
