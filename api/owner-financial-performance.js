import { ownerAccess } from './_owner-auth.js';
export const config = { runtime: 'edge' };
const TARGET = 250000; // USD cents; scenario objective, not a forecast.
const MONEY = ['gross_cents','fees_net_cents','refunds_cents','disputes_net_cents'];
const REVENUE = ['support','software','funded_research'];
const ACTIVITY = ['page_views','checkout_starts','matched_checkout_completions','unique_recipients','attributed_recipients','independent_contributors','unknown_attribution_contributors','work_minutes','support_cost_cents'];
const signed = new Set(['fees_net_cents','disputes_net_cents']);
const own = (o,k) => Object.hasOwn(o,k);
function object(v){return v!==null && typeof v==='object' && !Array.isArray(v);}
function exactKeys(o,keys){return object(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));}
function integer(v,k){if(v===null)return null;if(!Number.isSafeInteger(v)||Math.abs(v)>1000000000000||(!signed.has(k)&&v<0))throw Error('invalid_metric');return v;}
function source(v){if(v===null)return null;if(typeof v!=='string'||!v.trim()||v.length>240||/[\u0000-\u001f\u007f]/.test(v))throw Error('invalid_source');return v.trim();}
function fields(o,keys,sourceKey){
 if(!exactKeys(o,[...keys,sourceKey]))throw Error('invalid_fields');
 const result={};for(const k of keys)result[k]=integer(o[k],k);
 result[sourceKey]=source(o[sourceKey]);
 if(keys.some(k=>result[k]!==null)&&!result[sourceKey])throw Error('missing_source');
 return result;
}
function le(a,b){if(a!==null&&b!==null&&a>b)throw Error('inconsistent_count');}
function difference(a,b){return a===null||b===null?null:a-b;}
function ratio(a,b){return a===null||b===null||b<=0?null:a/b;}
export function buildReports(raw){
 if(typeof raw!=='string'||new TextEncoder().encode(raw).length>60000)throw Error('invalid_report');
 const doc=JSON.parse(raw);
 if(!exactKeys(doc,['schema_version','reports'])||doc.schema_version!==1||!Array.isArray(doc.reports)||doc.reports.length===0||doc.reports.length>24)throw Error('invalid_report');
 const seen=new Set();const reports=doc.reports.map(r=>{
  if(!exactKeys(r,['month','as_of','currency','support','software','funded_research','activity','work_source','activity_source'])||r.currency!=='USD'||typeof r.month!=='string'||!/^20\d\d-(0[1-9]|1[0-2])$/.test(r.month)||seen.has(r.month))throw Error('invalid_period');
  if(typeof r.as_of!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.as_of)||!Number.isFinite(Date.parse(r.as_of))||new Date(r.as_of).toISOString()!==r.as_of||r.as_of.slice(0,7)<r.month||Date.parse(r.as_of)>Date.now())throw Error('invalid_cutoff');
  seen.add(r.month);
  const result={month:r.month,as_of:r.as_of,currency:'USD'};
  for(const key of REVENUE){const x=fields(r[key],[...MONEY,'completed_payments'],'source');result[key]=x;}
  if(!exactKeys(r.activity,ACTIVITY))throw Error('invalid_activity');
  const a={};for(const k of ACTIVITY)a[k]=integer(r.activity[k],k);
  const activitySource=source(r.activity_source),workSource=source(r.work_source);
  if(ACTIVITY.filter(k=>k!=='work_minutes'&&k!=='support_cost_cents').some(k=>a[k]!==null)&&!activitySource)throw Error('missing_activity_source');
  if((a.work_minutes!==null||a.support_cost_cents!==null)&&!workSource)throw Error('missing_work_source');
  le(a.matched_checkout_completions,a.checkout_starts);le(a.attributed_recipients,a.unique_recipients);le(a.attributed_recipients,a.independent_contributors);le(a.independent_contributors,result.support.completed_payments);le(a.unknown_attribution_contributors,a.independent_contributors);
  if(a.attributed_recipients!==null&&a.unknown_attribution_contributors!==null&&a.independent_contributors!==null&&a.attributed_recipients+a.unknown_attribution_contributors>a.independent_contributors)throw Error('inconsistent_attribution');
  result.activity=a;result.activity_source=activitySource;result.work_source=workSource;
  return derive(result);
 });
 return reports.sort((a,b)=>b.month.localeCompare(a.month));
}
// Net and ratio figures, computed the same way for reconciled and Stripe-derived rows.
function derive(result){
 for(const key of REVENUE){const x=result[key];x.net_cents=MONEY.some(k=>x[k]===null)?null:x.gross_cents-x.fees_net_cents-x.refunds_cents-x.disputes_net_cents;}
 const a=result.activity;
 result.support_after_cost_cents=difference(result.support.net_cents,a.support_cost_cents);
 result.support_net_per_hour_cents=ratio(result.support.net_cents,a.work_minutes===null?null:a.work_minutes/60);
 result.support_after_cost_per_hour_cents=ratio(result.support_after_cost_cents,a.work_minutes===null?null:a.work_minutes/60);
 result.recipient_conversion=ratio(a.attributed_recipients,a.unique_recipients);
 result.checkout_conversion=ratio(a.matched_checkout_completions,a.checkout_starts);
 result.target_cents=TARGET;result.target_fraction=ratio(result.support.net_cents,TARGET);
 return result;
}
function emptyPopulation(){const x={};for(const k of [...MONEY,'completed_payments'])x[k]=null;x.source=null;return x;}
function emptyReport(month,asOf){const a={};for(const k of ACTIVITY)a[k]=null;return {month,as_of:asOf,currency:'USD',support:emptyPopulation(),software:emptyPopulation(),funded_research:emptyPopulation(),activity:a,activity_source:null,work_source:null};}

// ---- Automatic Stripe source (support payments only) -------------------------------------
// Reads balance transactions with a RESTRICTED, LIVE, read-only key (rk_live_...). Only monthly
// totals leave this function: no transaction, charge or customer identifiers, no names, no
// emails, no card data. Test-mode keys and full secret keys are refused, so sandbox payments can
// never enter the figures. The Stripe account is assumed to take JRS support payments only;
// software and research revenue stay with the reconciled report. Any failure, partial read or
// unexpected record makes the whole Stripe source unavailable: no partial figures are shown.
const STRIPE_MONTHS=12, STRIPE_MAX_PAGES=50;
const STRIPE_IN={charge:'gross',refund:'refund',refund_failure:'refund',dispute:'dispute',dispute_reversal:'dispute',fee:'fee'};
function monthOf(sec){return new Date(sec*1000).toISOString().slice(0,7);}
export function aggregateStripe(transactions,now=Date.now()){
 const months=new Map(),ignored={};
 const blank=()=>({gross_cents:0,fees_net_cents:0,refunds_cents:0,disputes_net_cents:0,completed_payments:0});
 // A successful read with no payments this month is a verified zero, so the current month is always reported.
 months.set(new Date(now).toISOString().slice(0,7),blank());
 for(const t of transactions){
  if(!object(t)||!Number.isSafeInteger(t.amount)||!Number.isSafeInteger(t.fee)||!Number.isSafeInteger(t.created)||typeof t.reporting_category!=='string')throw Error('stripe_invalid_record');
  if(t.currency!=='usd')throw Error('stripe_non_usd');
  const kind=STRIPE_IN[t.reporting_category];
  if(!kind){ignored[t.reporting_category]=(ignored[t.reporting_category]||0)+1;continue;}
  const m=monthOf(t.created);
  if(!months.has(m))months.set(m,blank());
  const x=months.get(m);
  x.fees_net_cents+=t.fee;
  if(kind==='gross'){x.gross_cents+=t.amount;if(t.amount>0)x.completed_payments+=1;}
  else if(kind==='refund')x.refunds_cents-=t.amount;
  else if(kind==='dispute')x.disputes_net_cents-=t.amount;
  else x.fees_net_cents-=t.amount;
 }
 return {months,ignored,as_of:new Date(now).toISOString()};
}
async function fetchStripe(key,fetchImpl,now){
 const since=new Date(now);since.setUTCDate(1);since.setUTCHours(0,0,0,0);since.setUTCMonth(since.getUTCMonth()-(STRIPE_MONTHS-1));
 const out=[];let after=null;
 for(let page=0;page<STRIPE_MAX_PAGES;page++){
  const q=new URLSearchParams({limit:'100','created[gte]':String(Math.floor(since.getTime()/1000))});if(after)q.set('starting_after',after);
  const r=await fetchImpl('https://api.stripe.com/v1/balance_transactions?'+q,{headers:{Authorization:'Bearer '+key},cache:'no-store'});
  if(!r.ok)throw Error('stripe_http_'+r.status);
  const d=await r.json();if(!object(d)||!Array.isArray(d.data)||typeof d.has_more!=='boolean')throw Error('stripe_invalid_page');
  if(d.data.some(t=>!object(t)||t.livemode!==true))throw Error('stripe_not_live');
  out.push(...d.data);
  if(!d.has_more)return out;
  after=d.data.length?d.data[d.data.length-1].id:null;if(typeof after!=='string')throw Error('stripe_invalid_page');
 }
 throw Error('stripe_too_many_records');
}
export function mergeStripe(reports,stripe){
 const byMonth=new Map(reports.map(r=>[r.month,r]));
 for(const [month,x] of stripe.months){
  const r=byMonth.get(month)||emptyReport(month,stripe.as_of);
  r.support={...x,source:'Stripe balance transactions (automatic, live mode, read '+stripe.as_of+')'};
  r.support_source_kind='stripe_automatic';
  byMonth.set(month,derive(r));
 }
 return [...byMonth.values()].sort((a,b)=>b.month.localeCompare(a.month));
}
function json(o,status=200){return new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});}
export default async function handler(req,fetchImpl=fetch){
 const denied=await ownerAccess(req);if(denied)return denied;
 if(req.method!=='GET')return json({error:'method_not_allowed'},405);
 const env=(typeof process!=='undefined'&&process.env)||{};
 const raw=env.JRS_FINANCIAL_REPORT_JSON,key=env.JRS_STRIPE_RESTRICTED_KEY;
 if(!raw&&!key)return json({error:'financial_source_not_configured'},503);
 let reports=[];
 if(raw){try{reports=buildReports(raw);}catch{return json({error:'financial_source_invalid'},502);}}
 let stripe={status:'not_configured'};
 if(key){
  if(!/^rk_live_[A-Za-z0-9]{8,}$/.test(key))stripe={status:'key_rejected'};
  else{try{const now=Date.now();const agg=aggregateStripe(await fetchStripe(key,typeof fetchImpl==='function'?fetchImpl:fetch,now),now);reports=mergeStripe(reports,agg);stripe={status:'ok',as_of:agg.as_of,months:agg.months.size,ignored_categories:agg.ignored};}
   catch(e){stripe={status:'unavailable',reason:String(e&&e.message||'error').slice(0,40)};}}
 }
 if(!reports.length)return json({ok:false,error:'financial_source_unavailable',stripe},stripe.status==='not_configured'?503:502);
 return json({ok:true,source_scope:raw?'owner_reconciled_monthly_aggregates':'stripe_automatic_monthly_aggregates',automated_stripe:stripe.status==='ok',stripe,reports});
}
