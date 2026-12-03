// Automatic Stripe source for the owner financial dashboard.
// Runs the real handler with real owner authentication; Stripe is replaced by synthetic pages.
// Usage: node tests/owner-financial-stripe.test.mjs   (exit 0 = all pass)
import assert from 'node:assert/strict';
process.env.OWNER_DASHBOARD_TOKEN = 'synthetic-owner-secret-for-tests-only-0123456789abcdef';
const auth = await import('../api/_owner-auth.js');
const mod = await import('../api/owner-financial-performance.js');
const cookie = (await auth.createOwnerCookie()).split(';')[0];
const KEY = 'rk_live_SYNTHETICabcdef123456';
const now = Date.now();
const thisMonth = new Date(now).toISOString().slice(0, 7);
const t0 = Math.floor(now / 1000) - 3600;
let n = 0;
const tx = (reporting_category, amount, fee, extra = {}) => ({ id: 'txn_syn' + (++n), object: 'balance_transaction', amount, fee, net: amount - fee, currency: 'usd', created: t0, livemode: true, reporting_category, ...extra });
const ok = data => ({ ok: true, status: 200, json: async () => data });
function stripePages(pages, seen = []) {
  let i = 0;
  return async (url, init) => { seen.push({ url, auth: init && init.headers && init.headers.Authorization }); assert.ok(url.startsWith('https://api.stripe.com/v1/balance_transactions?')); return ok(pages[i++]); };
}
async function call(env, fetchImpl, withCookie = true) {
  const saved = {}; for (const k of ['JRS_FINANCIAL_REPORT_JSON', 'JRS_STRIPE_RESTRICTED_KEY']) { saved[k] = process.env[k]; delete process.env[k]; if (env[k]) process.env[k] = env[k]; }
  try {
    const req = new Request('https://www.jrsstandard.com/api/owner-financial-performance', { headers: withCookie ? { cookie } : {} });
    const res = await mod.default(req, fetchImpl);
    return { status: res.status, body: await res.json(), headers: res.headers };
  } finally { for (const k in saved) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}
const results = [];
async function test(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); } }

// Two pages: 3 payments ($50, $25, $10), one $10 refund, one lost $25 dispute with a $15 dispute fee,
// one Stripe account fee of $2, one payout (ignored, it is money moving to the bank, not income).
const page1 = { object: 'list', has_more: true, data: [tx('charge', 5000, 175), tx('charge', 2500, 103), tx('payout', -6000, 0)] };
const page2 = { object: 'list', has_more: false, data: [tx('charge', 1000, 59), tx('refund', -1000, 0), tx('dispute', -2500, 1500), tx('fee', -200, 0)] };

await test('unauthenticated request is refused before Stripe is called', async () => {
  let called = false; const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, async () => { called = true; }, false);
  assert.equal(r.status, 401); assert.equal(called, false);
});
await test('Stripe totals: gross, fees, refunds, disputes, net, payments, target share', async () => {
  const seen = []; const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([page1, page2], seen));
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.automated_stripe, true);
  assert.equal(r.body.source_scope, 'stripe_automatic_monthly_aggregates');
  const m = r.body.reports.find(x => x.month === thisMonth); assert.ok(m, 'current month present');
  assert.deepEqual([m.support.gross_cents, m.support.fees_net_cents, m.support.refunds_cents, m.support.disputes_net_cents, m.support.completed_payments], [8500, 2037, 1000, 2500, 3]);
  assert.equal(m.support.net_cents, 8500 - 2037 - 1000 - 2500); // 2963 = $29.63
  assert.equal(m.target_fraction, 2963 / 250000);
  assert.equal(m.software.gross_cents, null); assert.equal(m.activity.independent_contributors, null);
  assert.deepEqual(r.body.stripe.ignored_categories, { payout: 1 });
  assert.equal(seen.length, 2); assert.match(seen[1].url, /starting_after=txn_syn3/); assert.equal(seen[0].auth, 'Bearer ' + KEY);
});
await test('net equals the sum of Stripe net amounts for counted categories', async () => {
  const counted = [...page1.data, ...page2.data].filter(t => t.reporting_category !== 'payout');
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([page1, page2]));
  assert.equal(r.body.reports[0].support.net_cents, counted.reduce((s, t) => s + t.net, 0));
});
await test('response carries no transaction ids, key, names, emails or card data', async () => {
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([page1, page2]));
  const text = JSON.stringify(r.body);
  assert.ok(!/txn_|ch_|cus_|pi_|rk_live|@|card/i.test(text), text.slice(0, 200));
  assert.equal(r.headers.get('cache-control'), 'private, no-store'); assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
});
for (const bad of ['rk_test_SYNTHETICabcdef123456', 'sk_live_SYNTHETICabcdef123456', 'pk_live_SYNTHETICabcdef123456']) {
  await test('refuses non-restricted or test key ' + bad.slice(0, 8), async () => {
    let called = false; const r = await call({ JRS_STRIPE_RESTRICTED_KEY: bad }, async () => { called = true; });
    assert.equal(called, false); assert.equal(r.body.ok, false); assert.equal(r.body.stripe.status, 'key_rejected');
  });
}
await test('a test-mode record makes the whole Stripe source unavailable (no partial figures)', async () => {
  const p = { object: 'list', has_more: false, data: [tx('charge', 5000, 175), tx('charge', 900, 50, { livemode: false })] };
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([p]));
  assert.equal(r.body.ok, false); assert.equal(r.body.stripe.status, 'unavailable'); assert.equal(r.status, 502);
});
await test('non-USD record makes the Stripe source unavailable', async () => {
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([{ object: 'list', has_more: false, data: [tx('charge', 5000, 175, { currency: 'eur' })] }]));
  assert.equal(r.body.stripe.status, 'unavailable');
});
await test('Stripe HTTP error makes the Stripe source unavailable, never zero', async () => {
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, async () => ({ ok: false, status: 403, json: async () => ({}) }));
  assert.equal(r.body.ok, false); assert.equal(r.body.stripe.reason, 'stripe_http_403'); assert.ok(!('reports' in r.body));
});
await test('more pages than the cap is refused rather than truncated', async () => {
  let i = 0; const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, async () => ok({ object: 'list', has_more: true, data: [tx('charge', 100, 3, { id: 'txn_p' + (i++) })] }));
  assert.equal(r.body.stripe.reason, 'stripe_too_many_records');
});
await test('connected Stripe account with no payments reports a verified $0 for the current month', async () => {
  const r = await call({ JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([{ object: 'list', has_more: false, data: [] }]));
  assert.equal(r.body.ok, true); assert.equal(r.body.reports.length, 1); assert.equal(r.body.reports[0].month, thisMonth);
  assert.equal(r.body.reports[0].support.net_cents, 0); assert.equal(r.body.reports[0].support.completed_payments, 0);
  assert.equal(r.body.reports[0].software.net_cents, null);
});
await test('reconciled report keeps software, research and activity; Stripe supplies support', async () => {
  const nullRev = { gross_cents: null, fees_net_cents: null, refunds_cents: null, disputes_net_cents: null, completed_payments: null, source: null };
  const doc = { schema_version: 1, reports: [{ month: thisMonth, as_of: new Date(now - 60000).toISOString(), currency: 'USD',
    support: { gross_cents: 1, fees_net_cents: 0, refunds_cents: 0, disputes_net_cents: 0, completed_payments: 1, source: 'manual' },
    software: { gross_cents: 40000, fees_net_cents: 1200, refunds_cents: 0, disputes_net_cents: 0, completed_payments: 2, source: 'SYN-invoice' }, funded_research: nullRev,
    activity: { page_views: 100, checkout_starts: 10, matched_checkout_completions: 3, unique_recipients: null, attributed_recipients: null, independent_contributors: null, unknown_attribution_contributors: null, work_minutes: 600, support_cost_cents: null },
    activity_source: 'SYN-analytics', work_source: 'SYN-timesheet' }] };
  const r = await call({ JRS_FINANCIAL_REPORT_JSON: JSON.stringify(doc), JRS_STRIPE_RESTRICTED_KEY: KEY }, stripePages([page1, page2]));
  const m = r.body.reports[0];
  assert.equal(r.body.source_scope, 'owner_reconciled_monthly_aggregates'); assert.equal(r.body.automated_stripe, true);
  assert.equal(m.support.gross_cents, 8500); assert.equal(m.support_source_kind, 'stripe_automatic');
  assert.equal(m.software.net_cents, 38800); assert.equal(m.checkout_conversion, 0.3);
  assert.equal(m.support_net_per_hour_cents, 2963 / 10);
});
await test('reconciled report still served when Stripe is down, with the failure reported', async () => {
  const doc = { schema_version: 1, reports: [{ month: thisMonth, as_of: new Date(now - 60000).toISOString(), currency: 'USD',
    support: { gross_cents: 12500, fees_net_cents: 470, refunds_cents: 1000, disputes_net_cents: 0, completed_payments: 4, source: 'manual' },
    software: { gross_cents: null, fees_net_cents: null, refunds_cents: null, disputes_net_cents: null, completed_payments: null, source: null },
    funded_research: { gross_cents: null, fees_net_cents: null, refunds_cents: null, disputes_net_cents: null, completed_payments: null, source: null },
    activity: { page_views: null, checkout_starts: null, matched_checkout_completions: null, unique_recipients: null, attributed_recipients: null, independent_contributors: null, unknown_attribution_contributors: null, work_minutes: null, support_cost_cents: null },
    activity_source: null, work_source: null }] };
  const r = await call({ JRS_FINANCIAL_REPORT_JSON: JSON.stringify(doc), JRS_STRIPE_RESTRICTED_KEY: KEY }, async () => ({ ok: false, status: 500, json: async () => ({}) }));
  assert.equal(r.body.ok, true); assert.equal(r.body.automated_stripe, false); assert.equal(r.body.stripe.status, 'unavailable');
  assert.equal(r.body.reports[0].support.net_cents, 11030); assert.equal(r.body.reports[0].support_source_kind, undefined);
});
await test('no source configured still returns 503 (unchanged behaviour)', async () => {
  const r = await call({}, async () => { throw Error('should not fetch'); });
  assert.equal(r.status, 503); assert.equal(r.body.error, 'financial_source_not_configured');
});

for (const [s, m] of results) console.log(s + ' ' + m);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
