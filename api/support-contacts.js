import { ownerAccess } from './_owner-auth.js';
export const config = { runtime: 'edge' };

// Owner-only contact reader. Shared owner authentication is required before storage access.
// Public support statistics remain counts-only.

const SB = 'https://pjzxkeviouofdseagvpf.supabase.co';

const CAMPAIGN_LABEL = {
  rtkw: 'The Right to Know Why',
  defend: 'The Decisions You Can Defend',
  general: 'General'
};

function json(o, s){
  return new Response(JSON.stringify(o), {
    status: s || 200,
    headers: { 'Content-Type':'application/json', 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow', 'Referrer-Policy':'no-referrer' }
  });
}

// Reject truncated or unverifiable result sets rather than reporting false totals.
async function completeRows(response){
  if (!response.ok) throw Error('read_failed');
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error('invalid_rows');
  const expected = rows.length ? '0-'+(rows.length-1)+'/'+rows.length : '*/0';
  if (response.headers.get('content-range') !== expected) throw Error('incomplete_rows');
  return rows;
}

export default async function handler(req){
  const denied = await ownerAccess(req);
  if (denied) return denied;
  if (req.method !== 'GET') return json({ error:'method_not_allowed' }, 405);
  const env = (typeof process !== 'undefined' && process.env) || {};
  const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!SERVICE) return json({ error:'service_key_missing' }, 503);

  const AH = { 'apikey':SERVICE, 'Authorization':'Bearer '+SERVICE, 'Prefer':'count=exact' };

  let rows;
  try {
    const res = await fetch(
      SB + '/rest/v1/pilot_contacts?source=eq.support&select=name,email,organization,message,created_at&order=created_at.desc',
      { headers: AH }
    );
    rows = await completeRows(res);
  } catch { return json({ error:'db_read_failed' }, 502); }

  // WHO ASKED FOR A LINKEDIN RECOMMENDATION, AND WHO ASKED FOR A CERTIFICATE.
  //
  // Added 2026-08-12. The public dashboard has always shown HOW MANY requested
  // one, and there was no way at all to see WHO. A count of three tells the
  // owner three people are owed a recommendation and gives him no way to write
  // any of them. This is the only place those names are exposed, it is behind
  // the same token as the supporter list, and it stays out of every public
  // endpoint.
  //
  // Answers are NOT joined in and cannot be: the answer rows carry no identity
  // and share no key with these rows. This returns who asked, never what they
  // said.
  let recommendation_requests = [], certificate_requests = [], honor_acceptances = [];
  try {
    const rr = await fetch(
      SB + '/rest/v1/pilot_contacts?source=in.(reviewer-eval-incentive,reviewer-cert,honor-accept)'
         + '&select=source,name,email,organization,message,created_at&order=created_at.desc',
      { headers: AH }
    );
    {
      const rrows = await completeRows(rr);
      rrows.forEach(function(r){
        let p = {};
        try { p = JSON.parse(r.message || '{}'); } catch(e){ p = {}; }
        const rec = {
          name: r.name || p.printed_name || '',
          email: r.email || '',
          organization: r.organization || '',
          title: p.printed_title || '',
          linkedin_url: p.linkedin_url || '',
          country: p.country || '',
          completion_code: p.completion_code || '',
          consent_contact: p.consent_contact === true,
          consent_transfer: p.consent_transfer === true,
          consent_public_list: p.consent_public_list === true,
          consent_research_followup: p.consent_research_followup === true,
          requested_at: r.created_at || ''
        };
        if (r.source === 'reviewer-eval-incentive') { recommendation_requests.push(rec); return; }
        if (r.source === 'reviewer-cert') { certificate_requests.push(rec); return; }
        // HONOR ACCEPTANCES CARRY A QUOTE THE HONOREE WROTE, AND IT WAS
        // READABLE NOWHERE. asset-stats counted the acceptance and stopped
        // there, so a person could write a quote for publication and the
        // owner had no way to read it back. The clearance and byline flags
        // travel with it, because a quote without its clearance is not
        // publishable and must never be treated as if it were.
        honor_acceptances.push({
          honoree: r.name || p.printed_name || '',
          email: r.email || '',
          organization: r.organization || '',
          printed_title: p.printed_title || '',
          honor_code: p.honor_code || '',
          study: p.study || '',
          participant_code: p.participant_code || '',
          country: p.country || '',
          quote: p.quote || '',
          quote_cleared_for_publication: p.quote_clearance === true,
          byline_ok: p.byline_ok === true,
          consent_public_list: p.consent_public_list === true,
          accepted_at: r.created_at || ''
        });
      });
    }
  } catch { return json({ error:'followup_read_failed' }, 502); }

  const contacts = rows.map(function(r){
    let p = {};
    try { p = JSON.parse(r.message || '{}'); } catch(e){ p = {}; }
    const camp = p.campaign || 'general';
    return {
      name: r.name || '',
      organization: r.organization || '',
      email: r.email || '',
      campaign: camp,
      campaign_label: CAMPAIGN_LABEL[camp] || camp,
      role: p.role || '',
      page_source: p.page_source || '',
      consent_contact: p.consent_contact === true,
      consent_transfer: p.consent_transfer === true,
      consent_listed: p.consent_listed === true,
      created_at: r.created_at || ''
    };
  });

  const by_campaign = {};
  contacts.forEach(function(c){ by_campaign[c.campaign] = (by_campaign[c.campaign] || 0) + 1; });

  return json({
    ok: true,
    count: contacts.length,
    by_campaign: by_campaign,
    contacts: contacts,

    // Reviewer-evaluation asks. Names only, never answers.
    recommendation_requests: recommendation_requests,
    recommendation_request_count: recommendation_requests.length,
    certificate_requests: certificate_requests,
    certificate_request_count: certificate_requests.length,
    honor_acceptances: honor_acceptances,
    honor_acceptance_count: honor_acceptances.length,
    honor_note: 'Each acceptance carries the wording the honoree chose to be printed, and '
              + 'where they supplied one, the quote they wrote. quote_cleared_for_publication '
              + 'and byline_ok are their own answers: a quote without clearance is not '
              + 'publishable and must not be used as if it were.',
    reviewer_note: 'Anyone listed under recommendation_requests ticked "Request a LinkedIn '
                 + 'Peer Reviewer Recommendation" at the end of the evaluation and is owed '
                 + 'one. Nothing is posted for them until they have approved the exact '
                 + 'wording. Their evaluation answers are not included here and cannot be: '
                 + 'the answer rows carry no identity and share no key with these rows.'
  });
}
