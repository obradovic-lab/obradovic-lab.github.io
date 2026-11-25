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
  const page = await browser.newPage({ viewport: options.viewport || { width: 1280, height: 860 } });
  const problems = [];
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`); });
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${res.status()} ${res.url()}`); });
  if (options.beforeLoad) await page.addInitScript(options.beforeLoad);
  await page.goto(server.url);
  return { page, problems };
}
const xp = (page) => page.locator('#experience');
const level = (page) => xp(page).getAttribute('data-level');
const waitForLevel = (page, name) => page.waitForFunction((n) => {
  const el = document.getElementById('experience');
  return el.dataset.level === n && el.dataset.busy === 'false';
}, name, { timeout: 20000 });
// Markers drift with the camera, so they are clicked by event rather than by position.
const selectMarker = (page, label) => page.locator('.xp-mark', { hasText: label }).first().dispatchEvent('click');
const cardTitle = (page) => page.locator('.xp-card h2').textContent();
const ready = (page) => page.waitForSelector('#experience.is-ready', { timeout: 60000 });

test('home page shows the lab name and starts the experience without errors', async () => {
  const { page, problems } = await openHome();
  await ready(page);
  assert.equal(await page.locator('h1').textContent(), 'Obradovic Lab');
  assert.equal(await level(page), 'home');
  assert.equal(await page.locator('canvas.xp-gl').count(), 1);
  assert.match(await cardTitle(page), /tumor microenvironment/i);
  assert.equal(await page.locator('.xp-mark:visible').count(), 3, 'three marked cells in the tissue');
  assert.ok(await page.locator('#news-heading').isVisible(), 'news follows below the experience');
  assert.deepEqual(problems, []);
  await page.close();
});

test('regulatory T cell route: cell, nucleus, master regulator, drug, and back', async () => {
  const { page, problems } = await openHome();
  await ready(page);
  await selectMarker(page, 'Regulatory T cell');
  await waitForLevel(page, 'cell');
  assert.match(await cardTitle(page), /TI-Tregs/);
  assert.match(await page.locator('.xp-crumb').textContent(), /Regulatory T cell/);

  await page.locator('.xp-mark', { hasText: 'Enter the nucleus' }).waitFor({ state: 'visible', timeout: 15000 });
  await selectMarker(page, 'Enter the nucleus');
  await waitForLevel(page, 'net');
  assert.match(await cardTitle(page), /Master regulators/);

  await selectMarker(page, 'TRPS1');
  assert.equal(await cardTitle(page), 'TRPS1');
  assert.equal(await page.locator('.xp-card canvas.xp-plot').count(), 1, 'enrichment plot is drawn');

  await selectMarker(page, 'Apply the top-ranked drug');
  assert.match(await cardTitle(page), /Inverting/);
  assert.equal(await page.locator('.xp-mark', { hasText: 'Remove the drug' }).count(), 1);

  await page.locator('.xp-crumb button', { hasText: 'Tumor microenvironment' }).click();
  await waitForLevel(page, 'home');
  assert.match(await cardTitle(page), /tumor microenvironment/i);
  assert.deepEqual(problems, []);
  await page.close();
});

test('CD8 T cell route: synapse and checkpoint blockade', async () => {
  const { page, problems } = await openHome();
  await ready(page);
  await selectMarker(page, 'CD8');
  await waitForLevel(page, 'cell');
  await page.locator('.xp-mark', { hasText: 'See the synapse' }).waitFor({ state: 'visible', timeout: 15000 });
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

test('macrophage panel, expression space and the fluorescence look', async () => {
  const { page, problems } = await openHome();
  await ready(page);
  await selectMarker(page, 'Macrophage');
  await waitForLevel(page, 'cell');
  assert.match(await cardTitle(page), /TREM2/);
  await page.locator('.xp-crumb button').first().click();
  await waitForLevel(page, 'home');

  await page.locator('[data-seg="space"] button', { hasText: 'Expression space' }).click();
  assert.equal(await xp(page).getAttribute('data-space'), '1');
  assert.match(await cardTitle(page), /dissociation and sequencing/);
  await page.locator('.xp-label', { hasText: 'Tregs' }).waitFor({ state: 'visible', timeout: 15000 });

  await page.locator('[data-seg="look"] button', { hasText: 'Fluorescence' }).click();
  assert.equal(await xp(page).getAttribute('data-look'), 'dark');
  assert.deepEqual(problems, []);
  await page.close();
});

test('phone layout: no sideways scrolling, panel sits below the scene', async () => {
  const { page, problems } = await openHome({ viewport: { width: 390, height: 844 } });
  await ready(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  const stage = await page.locator('.xp-stage').boundingBox(), card = await page.locator('.xp-card').boundingBox();
  assert.ok(card.y >= stage.y + stage.height - 1, 'panel starts after the scene ends');
  assert.deepEqual(problems, []);
  await page.close();
});

test('without WebGL the still image and the lab name remain, with no errors', async () => {
  const { page, problems } = await openHome({
    beforeLoad: () => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
        return /webgl/i.test(type) ? null : original.call(this, type, ...rest);
      };
    },
  });
  await page.waitForSelector('#experience.is-static');
  assert.equal(await level(page), 'static');
  assert.ok(await page.locator('.xp-poster').isVisible());
  assert.ok(await page.locator('h1').isVisible());
  assert.equal(await page.locator('.xp-card').isVisible(), false);
  assert.deepEqual(problems.filter((p) => !/WebGL/i.test(p)), []);
  await page.close();
});
