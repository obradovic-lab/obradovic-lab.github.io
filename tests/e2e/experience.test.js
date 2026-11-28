'use strict';
/*
 * Browser tests for the home page experience. They need the built site in _site/:
 *
 *   bundle exec jekyll build && npm run test:e2e
 *
 * Set BASE_PATH if the site was built with a --baseurl (for example "/obradovic-website").
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serve, WEBGL_ARGS, SITE_DIR } = require('./server');

let server, browser;
before(async () => {
  server = await serve(SITE_DIR, process.env.BASE_PATH || '');
  browser = await chromium.launch({ args: WEBGL_ARGS });
  // Test machines have no GPU, and the first software-rendered WebGL start-up can take a long
  // time (shader compilation). Do it once here so that the individual tests are not timing it.
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.waitForSelector('#experience.is-ready', { timeout: 180000 });
  await page.close();
}, { timeout: 240000 });
after(async () => {
  await browser.close();
  await server.close();
});

async function openHome(options = {}) {
  const page = await browser.newPage({ viewport: options.viewport || { width: 1280, height: 860 }, reducedMotion: options.reducedMotion || 'no-preference' });
  const problems = [];
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`); });
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${res.status()} ${res.url()}`); });
  // A first visit opens with the full-screen film. Most tests start as a returning visitor instead.
  if (!options.firstVisit) await page.addInitScript(() => window.sessionStorage.setItem('xp-film-seen', '1'));
  if (options.beforeLoad) await page.addInitScript(options.beforeLoad);
  await page.goto(server.url);
  if (!options.noWait) await page.waitForSelector('#experience.is-ready', { timeout: 180000 });
  return { page, problems };
}
const xp = (page) => page.locator('#experience');
const data = (page, name) => xp(page).getAttribute(`data-${name}`);
// Timeouts are generous on purpose: test machines render in software and can be very slow.
const waitForData = (page, name, value, timeout = 90000) => page.waitForFunction(
  ([n, v]) => document.getElementById('experience').dataset[n] === v, [name, value], { timeout });
const waitForLevel = (page, name) => page.waitForFunction((n) => {
  const el = document.getElementById('experience');
  return el.dataset.level === n && el.dataset.busy === 'false';
}, name, { timeout: 90000 });
// Markers drift with the camera, so they are clicked by event rather than by position.
const selectMarker = (page, label) => page.locator('.xp-mark', { hasText: label }).first().dispatchEvent('click');
const cardTitle = (page) => page.locator('.xp-card h2').textContent();
const chapterButton = (page, n) => page.locator('.xp-chapters button').nth(n - 1);
async function startExploring(page) {
  await page.locator('.xp-explore').click();
  await waitForData(page, 'mode', 'explore');
}

const setSpeed = (page, speed) => page.evaluate((s) => { document.getElementById('experience').dataset.speed = String(s); }, speed);

test('a first visit opens with the film, full screen, with the story set into the picture', async () => {
  const { page, problems } = await openHome({ firstVisit: true });
  assert.equal(await data(page, 'mode'), 'film');
  assert.equal(await data(page, 'look'), 'dark');
  const stage = await page.locator('.xp-stage').boundingBox();
  assert.deepEqual([stage.x, stage.y, stage.width, stage.height], [0, 0, 1280, 860], 'the scene fills the window');
  await page.locator('.xp-film-text.is-in').waitFor({ timeout: 90000 });
  assert.equal(await page.locator('.xp-film-line').textContent(), 'A tumor is an ecosystem.');
  assert.ok(await page.locator('.xp-skip').isVisible());
  assert.equal(await page.locator('.xp-card').isVisible(), false, 'no caption panel during the film');
  assert.equal(await page.locator('.xp-dock').isVisible(), false);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('xp-film-open')), true);
  assert.deepEqual(problems, []);
  await page.close();
});

test('the film moves on by itself, and Skip settles it into the page', async () => {
  const { page, problems } = await openHome({ firstVisit: true });
  await setSpeed(page, 6);
  await waitForData(page, 'chapter', 'margin', 180000);
  assert.match(await page.locator('.xp-film-line').textContent(), /held at the edge/);
  await page.locator('.xp-skip').click();
  await waitForData(page, 'mode', 'tour');
  await waitForData(page, 'busy', 'false');
  assert.equal(await data(page, 'look'), 'light');
  const stage = await page.locator('.xp-stage').boundingBox();
  assert.ok(stage.y > 0 && stage.height < 860, 'the scene is back inside the page, under the menu');
  assert.ok(await page.locator('.site-header .brand').isVisible());
  assert.equal(await cardTitle(page), 'A tumor is an ecosystem');
  assert.equal(await page.evaluate(() => document.documentElement.className), '', 'the page scrolls again');
  assert.deepEqual(problems, []);
  await page.close();
});

test('scrolling during the film skips it', async () => {
  const { page, problems } = await openHome({ firstVisit: true });
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 240);
  await waitForData(page, 'mode', 'tour');
  assert.deepEqual(problems, []);
  await page.close();
});

test('the film runs to its end, settles into the page, and can be watched again', async () => {
  const { page, problems } = await openHome({ firstVisit: true });
  await setSpeed(page, 14);
  await waitForData(page, 'chapter', 'finale', 300000);
  assert.equal(await page.locator('.xp-film-line').textContent(), 'Obradovic Lab');
  await waitForData(page, 'mode', 'explore', 180000);
  await waitForData(page, 'busy', 'false');
  assert.equal(await data(page, 'title'), 'show');
  assert.equal(await data(page, 'playing'), 'false', 'nothing more plays by itself after the film');
  await setSpeed(page, 1);
  await page.locator('.xp-watch').click();
  await waitForData(page, 'mode', 'film');
  assert.deepEqual(problems, []);
  await page.close();
});

test('a returning visit shows the lab name and starts the tour by itself', async () => {
  const { page, problems } = await openHome();
  assert.equal(await page.title(), 'Obradovic Lab');
  assert.equal(await page.locator('h1').textContent(), 'Obradovic Lab');
  assert.equal(await data(page, 'mode'), 'tour');
  assert.equal(await data(page, 'chapter'), 'tissue');
  await waitForData(page, 'playing', 'true');
  assert.equal(await cardTitle(page), 'A tumor is an ecosystem');
  assert.equal(await page.locator('.xp-chapters button').count(), 10);
  assert.equal(await page.locator('.xp-mark:visible').count(), 0, 'no markers to click during the tour');
  assert.ok(await page.locator('#news-heading').count(), 'news follows below the experience');
  assert.deepEqual(problems, []);
  await page.close();
});

test('the tour advances by itself, and can be paused and resumed', async () => {
  const { page, problems } = await openHome();
  await setSpeed(page, 6);                              // the tour's clock follows frames, which are slow here
  await waitForData(page, 'chapter', 'margin', 180000);
  assert.match(await cardTitle(page), /held at the margin/);
  await setSpeed(page, 1);
  await page.locator('.xp-play').click();
  await waitForData(page, 'playing', 'false');
  assert.equal(await page.locator('.xp-play').getAttribute('aria-label'), 'Play the tour');
  await page.waitForTimeout(2500);
  assert.equal(await data(page, 'chapter'), 'margin', 'stays on the chapter while paused');
  await page.locator('.xp-play').click();
  await waitForData(page, 'playing', 'true');
  assert.deepEqual(problems, []);
  await page.close();
});

test('chapters can be jumped to: synapse, then the master regulator', async () => {
  const { page, problems } = await openHome();
  await chapterButton(page, 3).click();
  await waitForLevel(page, 'syn');
  assert.equal(await cardTitle(page), 'Where a T cell meets its target');
  assert.equal(await data(page, 'title'), 'hide', 'lab name steps aside away from the opening view');
  await chapterButton(page, 9).click();
  await waitForLevel(page, 'net');
  assert.equal(await cardTitle(page), 'TRPS1');
  assert.equal(await page.locator('.xp-card canvas.xp-plot').count(), 1, 'enrichment plot is drawn');
  await chapterButton(page, 1).click();
  await waitForLevel(page, 'home');
  assert.equal(await data(page, 'title'), 'show');
  assert.deepEqual(problems, []);
  await page.close();
});

test('scrolling down to the news freezes the tour; scrolling back resumes it', async () => {
  const { page, problems } = await openHome();
  await waitForData(page, 'playing', 'true');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await waitForData(page, 'playing', 'false');
  await page.evaluate(() => window.scrollTo(0, 0));
  await waitForData(page, 'playing', 'true');
  assert.deepEqual(problems, []);
  await page.close();
});

test('dragging the scene takes over from the tour, and the tour can be resumed', async () => {
  const { page, problems } = await openHome();
  const box = await page.locator('.xp-stage').boundingBox();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.42, { steps: 6 });
  await page.mouse.up();
  await waitForData(page, 'mode', 'explore');
  assert.equal(await page.locator('.xp-play').getAttribute('aria-label'), 'Resume the tour');
  await page.locator('.xp-mark', { hasText: 'Regulatory T cell' }).waitFor({ state: 'visible', timeout: 90000 });
  await page.locator('.xp-play').click();
  await waitForData(page, 'mode', 'tour');
  assert.deepEqual(problems, []);
  await page.close();
});

test('exploring: regulatory T cell, nucleus, master regulator, drug, and back', async () => {
  const { page, problems } = await openHome();
  await startExploring(page);
  assert.equal(await page.locator('.xp-mark:visible').count(), 3, 'three marked cells in the tissue');
  await selectMarker(page, 'Regulatory T cell');
  await waitForLevel(page, 'cell');
  assert.match(await cardTitle(page), /TI-Tregs/);
  assert.match(await page.locator('.xp-crumb').textContent(), /Regulatory T cell/);

  await page.locator('.xp-mark', { hasText: 'Enter the nucleus' }).waitFor({ state: 'visible', timeout: 90000 });
  await selectMarker(page, 'Enter the nucleus');
  await waitForLevel(page, 'net');
  assert.match(await cardTitle(page), /Master regulators/);

  await selectMarker(page, 'TRPS1');
  assert.equal(await cardTitle(page), 'TRPS1');
  assert.equal(await page.locator('.xp-card canvas.xp-plot').count(), 1);

  await selectMarker(page, 'Apply the top-ranked drug');
  assert.match(await cardTitle(page), /Inverting/);
  assert.equal(await page.locator('.xp-mark', { hasText: 'Remove the drug' }).count(), 1);

  await page.locator('.xp-crumb button', { hasText: 'Tumor microenvironment' }).click();
  await waitForLevel(page, 'home');
  assert.match(await cardTitle(page), /tumor microenvironment/i);
  assert.deepEqual(problems, []);
  await page.close();
});

test('exploring: CD8 T cell, synapse and checkpoint blockade', async () => {
  const { page, problems } = await openHome();
  await startExploring(page);
  await selectMarker(page, 'CD8');
  await waitForLevel(page, 'cell');
  await page.locator('.xp-mark', { hasText: 'See the synapse' }).waitFor({ state: 'visible', timeout: 90000 });
  await selectMarker(page, 'See the synapse');
  await waitForLevel(page, 'syn');
  assert.match(await cardTitle(page), /PD-1 restrains/);
  await selectMarker(page, 'Add anti-PD-1');
  assert.equal(await cardTitle(page), 'Checkpoint blockade');
  await page.keyboard.press('Escape');
  await waitForLevel(page, 'cell');
  assert.deepEqual(problems, []);
  await page.close();
});

test('exploring: macrophage panel, expression space and the fluorescence look', async () => {
  const { page, problems } = await openHome();
  await startExploring(page);
  await selectMarker(page, 'Macrophage');
  await waitForLevel(page, 'cell');
  assert.match(await cardTitle(page), /TREM2/);
  await page.locator('.xp-crumb button').first().click();
  await waitForLevel(page, 'home');

  await page.locator('[data-seg="space"] button', { hasText: 'Expression space' }).click();
  assert.equal(await data(page, 'space'), '1');
  assert.match(await cardTitle(page), /dissociation and sequencing/);
  await page.locator('.xp-label', { hasText: 'Tregs' }).waitFor({ state: 'visible', timeout: 90000 });

  await page.locator('[data-seg="look"] button', { hasText: 'Fluorescence' }).click();
  assert.equal(await data(page, 'look'), 'dark');
  assert.deepEqual(problems, []);
  await page.close();
});

test('phone layout: no sideways scrolling, caption sits below the scene', async () => {
  const { page, problems } = await openHome({ viewport: { width: 390, height: 844 } });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const stage = await page.locator('.xp-stage').boundingBox(), card = await page.locator('.xp-card').boundingBox();
  assert.ok(card.y >= stage.y + stage.height - 1, 'caption starts after the scene ends');
  assert.ok(await page.locator('.xp-play').isVisible());
  assert.deepEqual(problems, []);
  await page.close();
});

test('with "reduce motion" set, nothing plays until asked', async () => {
  const { page, problems } = await openHome({ reducedMotion: 'reduce' });
  assert.equal(await data(page, 'mode'), 'explore');
  assert.equal(await data(page, 'playing'), 'false');
  assert.equal(await page.locator('.xp-play').getAttribute('aria-label'), 'Resume the tour');
  assert.match(await cardTitle(page), /tumor microenvironment/i);
  assert.deepEqual(problems, []);
  await page.close();
});

test('without WebGL the still image and the lab name remain, with no errors', async () => {
  const { page, problems } = await openHome({
    noWait: true, firstVisit: true,
    beforeLoad: () => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
        return /webgl/i.test(type) ? null : original.call(this, type, ...rest);
      };
    },
  });
  await page.waitForSelector('#experience.is-static');
  assert.equal(await data(page, 'level'), 'static');
  assert.ok(await page.locator('.xp-poster').isVisible());
  assert.ok(await page.locator('h1').isVisible());
  assert.equal(await page.locator('.xp-card').isVisible(), false);
  assert.equal(await page.locator('.xp-dock').isVisible(), false);
  assert.equal(await page.evaluate(() => document.documentElement.className), '', 'no film is left pending');
  assert.deepEqual(problems.filter((p) => !/WebGL/i.test(p)), []);
  await page.close();
});
