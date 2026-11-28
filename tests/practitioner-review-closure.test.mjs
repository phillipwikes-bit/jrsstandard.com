// Study closure at 2026-11-30T00:00:00Z (19:00 US Eastern, 29 November), owner
// decision D10. The server refuses research answers and taps from the cutoff,
// keeps the separate pilot-inquiry route open, and turns the database cutoff
// trigger's rejection into the same "study closed" reply. Mocked network only.
import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/practitioner-review.js';

const CUT = Date.parse('2026-11-30T00:00:00Z');
const realNow = Date.now;
const realFetch = globalThis.fetch;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key-not-real';

function at(ms, dbReply) {
  Date.now = () => ms;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: opts && opts.body });
    if (String(url).includes('/rest/v1/pilot_contacts')) return dbReply ? dbReply() : new Response('', { status: 201 });
    return new Response('{}', { status: 200 });
  };
  return calls;
}
const post = (body) => handler(new Request('https://x/api/practitioner-review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const answer = { record_id: 'AR-82', answer: 'The record does not show who approved the exception.', rely: 'No', role: 'Other', years: '2 to 5', country: 'GB', rid: 'abc123abc123abc123abc123' };
const tap = { kind: 'tap', record_id: 'AR-82', rely: 'Yes', rid: 'abc123abc123abc123abc123' };
const pilot = { kind: 'pilot-interest', record_id: 'AR-82', email: 'person@example.org' };

test.after(() => { Date.now = realNow; globalThis.fetch = realFetch; });

test('before the cutoff an answer and a tap are stored', async () => {
  const calls = at(CUT - 60000);
  assert.equal((await post(answer)).status, 200);
  assert.equal((await post(tap)).status, 200);
  assert.ok(calls.some((c) => c.url.includes('/rest/v1/pilot_contacts')));
});

test('from the cutoff an answer and a tap are refused with 410 and nothing is written', async () => {
  for (const ms of [CUT, CUT + 1, CUT + 86400000]) {
    const calls = at(ms);
    const r1 = await post(answer), r2 = await post(tap);
    assert.equal(r1.status, 410); assert.equal((await r1.json()).error, 'study_closed');
    assert.equal(r2.status, 410);
    assert.equal(calls.filter((c) => c.url.includes('/rest/v1/pilot_contacts')).length, 0);
  }
});

test('the separate pilot inquiry stays open after the cutoff', async () => {
  const calls = at(CUT + 3600000);
  const r = await post(pilot);
  assert.notEqual(r.status, 410);
  assert.ok(calls.some((c) => c.url.includes('/rest/v1/pilot_contacts')));
});

test('an answer in flight at the cutoff, refused by the database trigger, is reported as closed', async () => {
  at(CUT - 1, () => new Response(JSON.stringify({ code: 'P0001', message: 'practitioner_study_closed' }), { status: 400 }));
  const r = await post(answer);
  assert.equal(r.status, 410);
});

test('any other database failure is still reported as a failure, not as closed', async () => {
  at(CUT - 60000, () => new Response(JSON.stringify({ code: '23505', message: 'duplicate' }), { status: 409 }));
  assert.equal((await post(answer)).status, 502);
});

test('malformed bodies are refused before anything else', async () => {
  at(CUT - 60000);
  for (const body of [null, [], 'x']) {
    const r = await handler(new Request('https://x/api/practitioner-review', { method: 'POST', body: JSON.stringify(body) }));
    assert.equal(r.status, 400);
  }
});
