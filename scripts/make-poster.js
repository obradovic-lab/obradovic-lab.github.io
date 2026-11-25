#!/usr/bin/env node
'use strict';
/*
 * Regenerate assets/images/experience-poster.jpg, the still image shown on the home page
 * before the 3D experience loads and wherever WebGL is unavailable.
 *
 *   bundle exec jekyll build && npm run poster
 *
 * Run it after changing how the opening view of the experience looks.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serve, WEBGL_ARGS, SITE_DIR } = require('../tests/e2e/server');

const OUTPUT = path.resolve(__dirname, '..', 'assets', 'images', 'experience-poster.jpg');
const OVERLAYS = '.xp-title,.xp-scrim,.xp-tools,.xp-card,.xp-help,.xp-layer,.xp-crumb,.xp-tip';

(async () => {
  const server = await serve(SITE_DIR);
  const browser = await chromium.launch({ args: WEBGL_ARGS });
  const page = await browser.newPage({ viewport: { width: 1600, height: 926 } });   // stage is 1600 x 860
  await page.goto(server.url);
  await page.waitForSelector('#experience.is-ready', { timeout: 30000 });
  await page.addStyleTag({ content: `${OVERLAYS}{display:none!important}` });
  await page.waitForTimeout(2500);
  await page.locator('.xp-stage').screenshot({ path: OUTPUT, type: 'jpeg', quality: 80 });
  await browser.close();
  await server.close();
  console.log(`Wrote ${path.relative(process.cwd(), OUTPUT)}`);
})().catch((err) => { console.error(err); process.exit(1); });
