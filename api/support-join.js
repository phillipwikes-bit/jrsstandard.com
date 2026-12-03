export const config = { runtime: 'edge' };

// Named-supporter capture for the JRS initiatives. Writes a consented supporter
// (name, organization, optional email, campaign) to the EXISTING private
// pilot_contacts table via the service-role key. Same posture as /api/enroll:
// pilot_contacts is RLS-locked (no anon read), so the PII stays server-side.
// Supporter rows are tagged source='support' with the campaign preserved in the
// message JSON, so they never collide with training-enroll or real pilot contacts.
// Name and explicit consent are required; email is optional (a supporter may be
// listed without leaving contact details). Insert only; nothing reads PII back.

const SB = 'https://pjzxkeviouofdseagvpf.supabase.co';

function json(o, s){ return new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' } }); }
function clean(v, n){ return (typeof v === 'string' ? v : '').trim().slice(0, n || 200); }
function normCampaign(c){
  c = String(c || '').toLowerCase().replace(/[^a-z]/g, '');
  if (c === 'rtkw' || c === 'rights' || c === 'righttoknowwhy') return 'rtkw';
  if (c === 'defend' || c === 'decisions' || c === 'decisionsyoucandefend') return 'defend';
  return 'general';
}

export default async function handler(req){
  if (req.method === 'GET') return json({ ok:true });
  if (req.method !== 'POST') return json({ error:'method_not_allowed' }, 405);
  if (req.headers.get('origin') !== new URL(req.url).origin)
    return json({ error:'origin_not_allowed' }, 403);
  if (!(req.headers.get('content-type') || '').toLowerCase().startsWith('application/json'))
    return json({ error:'json_required' }, 415);
  if (Number(req.headers.get('content-length') || '0') > 8192)
    return json({ error:'request_too_large' }, 413);
  let b;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 8192) return json({ error:'request_too_large' }, 413);
    b = JSON.parse(raw);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ error:'invalid_json' }, 400);
  } catch { return json({ error:'invalid_json' }, 400); }
  const env = (typeof process !== 'undefined' && process.env) || {};
  const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!SERVICE) return json({ error:'service_key_missing' }, 503);
  for (const key of ['name','email','organization','role','campaign','source']) {
    if (b[key] != null && typeof b[key] !== 'string') return json({ error:'invalid_field' }, 400);
  }
  const name = clean(b.name, 200);
  const email = clean(b.email, 200);
  if (!name) return json({ error:'name_required' }, 400);
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json({ error:'valid_email_required' }, 400);
  if (b.consent_contact !== true) return json({ error:'consent_required' }, 400);

  const payload = {
    kind: 'support',
    campaign: normCampaign(b.campaign),
    role: clean(b.role, 200),
    consent_contact: true,
    // The registry offers no separate transfer election. Never infer it.
    consent_transfer: false,
    consent_listed: b.consent_public_list === true,
    consent_public_list: b.consent_public_list === true,
    page_source: clean(b.source, 80),
    ts: new Date().toISOString()
  };

  const row = {
    name: name,
    email: email,
    organization: clean(b.organization, 200),
    message: JSON.stringify(payload),
    source: 'support'
  };

  try {
    const res = await fetch(SB + '/rest/v1/pilot_contacts', {
      method:'POST',
      headers:{ 'apikey':SERVICE, 'Authorization':'Bearer '+SERVICE, 'Content-Type':'application/json', 'Prefer':'return=minimal' },
      body: JSON.stringify(row)
    });
    if (!res.ok) return json({ error:'db_insert_failed' }, 502);
  } catch { return json({ error:'db_insert_failed' }, 502); }
  return json({ ok:true });
}
