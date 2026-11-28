// Browser check of the study closure (owner decision D10): the page is open
// before 2026-11-30T00:00:00Z, closes itself at the cutoff while open, sends no
// research answer or tap after it, and shows the closed notice with the
// separate inquiry address. The API is mocked; no live request is made.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../practitioner-review-f98cc6a497.html', import.meta.url), 'utf8');
const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/practitioner-review-f98cc6a497.html`;
const CUT = Date.parse('2026-11-30T00:00:00Z');
const results = [];
const check = async (name, fn) => { try { await fn(); results.push(['ok', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

const browser = await chromium.launch();
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['iphone-emulated', devices['iPhone 13']]]) {
    const open = async (ms) => {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const posts = [];
      await page.route('**/*', (route) => {
        const u = route.request().url();
        if (u.startsWith(URL_)) return route.continue();
        if (u.includes('/api/practitioner-review')) { posts.push(route.request().postData() || ''); return route.fulfill({ status: Date.now() >= CUT ? 410 : 200, contentType: 'application/json', body: '{"ok":true}' }); }
        return route.fulfill({ status: 204, body: '' }); // analytics, fonts: not needed offline
      });
      await page.clock.install({ time: ms });
      await page.goto(URL_);
      return { ctx, page, posts };
    };
    const state = (page) => page.evaluate(() => ({ notice: !document.getElementById('study-closed-notice').hidden, main: !document.querySelector('main').hidden }));

    await check(`${label}: open one minute before the cutoff, and a tap is sent`, async () => {
      const { ctx, page, posts } = await open(CUT - 60000);
      assert.deepEqual(await state(page), { notice: false, main: true });
      await page.click('button[data-rely="No"]'); await page.waitForTimeout(300);
      assert.ok(posts.some((p) => /"kind":"tap"/.test(p)), 'tap sent before the cutoff');
      await ctx.close();
    });
    await check(`${label}: closes itself at the cutoff while the page is open`, async () => {
      const { ctx, page } = await open(CUT - 3000);
      assert.equal((await state(page)).notice, false);
      await page.clock.runFor(5000);
      assert.deepEqual(await state(page), { notice: true, main: false });
      await ctx.close();
    });
    await check(`${label}: after the cutoff the closed notice shows, with the separate inquiry address, and nothing is sent`, async () => {
      const { ctx, page, posts } = await open(CUT + 3600000);
      assert.deepEqual(await state(page), { notice: true, main: false });
      assert.match(await page.textContent('#study-closed-notice'), /info@jrsstandard\.com/);
      await page.evaluate(() => { const b = document.querySelector('button[data-rely="No"]'); if (b) b.click(); const f = document.getElementById('f'); if (f) f.requestSubmit && f.requestSubmit(); });
      await page.waitForTimeout(300);
      assert.equal(posts.filter((p) => !/pilot-interest/.test(p)).length, 0, 'no research post after the cutoff');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
      await ctx.close();
    });
  }
} finally { await browser.close(); server.close(); }
for (const r of results) console.log(r.join('  '));
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
