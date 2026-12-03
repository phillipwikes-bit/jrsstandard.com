export const config = { runtime: 'edge' };

// Optional named training enrollment. Preserve the existing record schema.
const SB = 'https://pjzxkeviouofdseagvpf.supabase.co';
function json(body, status=200) {
  return new Response(JSON.stringify(body), {status, headers:{
    'Content-Type':'application/json', 'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff'
  }});
}
function clean(v,n=200) { return typeof v === 'string' ? v.trim().slice(0,n) : ''; }
export default async function handler(req) {
  if (req.method === 'GET') return json({ok:true});
  if (req.method !== 'POST') return json({error:'method_not_allowed'},405);
  if (req.headers.get('origin') !== new URL(req.url).origin) return json({error:'origin_not_allowed'},403);
  if ((req.headers.get('content-type')||'').split(';')[0].trim().toLowerCase() !== 'application/json') return json({error:'json_required'},415);
  if (Number(req.headers.get('content-length')||0)>8192) return json({error:'request_too_large'},413);
  let b;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length>8192) return json({error:'request_too_large'},413);
    b=JSON.parse(raw);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return json({error:'invalid_json'},400);
  } catch { return json({error:'invalid_json'},400); }
  for (const key of ['name','email','organization','title','audience','builds_software','source']) {
    if (b[key]!=null && typeof b[key]!=='string') return json({error:'invalid_field'},400);
  }
  const name=clean(b.name), email=clean(b.email);
  if (!name) return json({error:'name_required'},400);
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json({error:'valid_email_required'},400);
  if (b.consent_contact!==true) return json({error:'consent_required'},400);
  const SERVICE=((typeof process!=='undefined'&&process.env)||{}).SUPABASE_SERVICE_ROLE_KEY||'';
  if (!SERVICE) return json({error:'service_unavailable'},503);
  const payload={
    kind:'training-enroll',
    title:clean(b.title),
    audience:clean(b.audience,32)||'public',
    builds_software:clean(b.builds_software,24),
    page_source:clean(b.source,80),
    country:String(req.headers.get('x-vercel-ip-country')||'').toUpperCase().replace(/[^A-Z]/g,'').slice(0,2),
    consent_contact:true,
    consent_transfer:b.consent_transfer===true,
    // The enrollment form offers no public naming election.
    consent_named:false,
    ts:new Date().toISOString()
  };
  const row={name,email,organization:clean(b.organization),message:JSON.stringify(payload),source:'training-enroll'};
  try {
    const res=await fetch(SB+'/rest/v1/pilot_contacts',{
      method:'POST', headers:{'apikey':SERVICE,'Authorization':'Bearer '+SERVICE,
        'Content-Type':'application/json','Prefer':'return=minimal'},
      body:JSON.stringify(row)
    });
    if (!res.ok) return json({error:'service_unavailable'},502);
    return json({ok:true});
  } catch { return json({error:'service_unavailable'},502); }
}
