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
  for(const key of REVENUE){const x=fields(r[key],[...MONEY,'completed_payments'],'source');
   x.net_cents=MONEY.some(k=>x[k]===null)?null:x.gross_cents-x.fees_net_cents-x.refunds_cents-x.disputes_net_cents;result[key]=x;
  }
  if(!exactKeys(r.activity,ACTIVITY))throw Error('invalid_activity');
  const a={};for(const k of ACTIVITY)a[k]=integer(r.activity[k],k);
  const activitySource=source(r.activity_source),workSource=source(r.work_source);
  if(ACTIVITY.filter(k=>k!=='work_minutes'&&k!=='support_cost_cents').some(k=>a[k]!==null)&&!activitySource)throw Error('missing_activity_source');
  if((a.work_minutes!==null||a.support_cost_cents!==null)&&!workSource)throw Error('missing_work_source');
  le(a.matched_checkout_completions,a.checkout_starts);le(a.attributed_recipients,a.unique_recipients);le(a.attributed_recipients,a.independent_contributors);le(a.independent_contributors,result.support.completed_payments);le(a.unknown_attribution_contributors,a.independent_contributors);
  if(a.attributed_recipients!==null&&a.unknown_attribution_contributors!==null&&a.independent_contributors!==null&&a.attributed_recipients+a.unknown_attribution_contributors>a.independent_contributors)throw Error('inconsistent_attribution');
  result.activity=a;result.activity_source=activitySource;result.work_source=workSource;
  result.support_after_cost_cents=difference(result.support.net_cents,a.support_cost_cents);
  result.support_net_per_hour_cents=ratio(result.support.net_cents,a.work_minutes===null?null:a.work_minutes/60);
  result.support_after_cost_per_hour_cents=ratio(result.support_after_cost_cents,a.work_minutes===null?null:a.work_minutes/60);
  result.recipient_conversion=ratio(a.attributed_recipients,a.unique_recipients);
  result.checkout_conversion=ratio(a.matched_checkout_completions,a.checkout_starts);
  result.target_cents=TARGET;result.target_fraction=ratio(result.support.net_cents,TARGET);
  return result;
 });
 return reports.sort((a,b)=>b.month.localeCompare(a.month));
}
function json(o,status=200){return new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});}
export default async function handler(req){
 const denied=await ownerAccess(req);if(denied)return denied;
 if(req.method!=='GET')return json({error:'method_not_allowed'},405);
 const env=(typeof process!=='undefined'&&process.env)||{};
 const raw=env.JRS_FINANCIAL_REPORT_JSON;
 if(!raw)return json({error:'financial_source_not_configured'},503);
 try{return json({ok:true,source_scope:'owner_reconciled_monthly_aggregates',automated_stripe:false,reports:buildReports(raw)});}catch{return json({error:'financial_source_invalid'},502);}
}
