import {stockAsset} from './stock-assets.mjs';
import {appearanceHash} from './appearance.mjs';
import { resolveOwnerProfile,resolveOwnerAvatar } from './account.mjs';
import { page, client, styles } from './ui.mjs';
import { studioBuildLabel } from './build-identity.mjs';
import { resolveStudioIcon } from './icon-proxy.mjs';
import { authRoute,authenticatedSession,signInResponse } from './auth.mjs';
import { importRoute } from './import.mjs';
import { actionEnabled,dispatchConfigured,dispatchRequest,runStatusReader,reconcileStatus,retryUnclaimed,recordedRetry } from './dispatch.mjs';
const APPS=['iwatch','homestead','renfo'], HEX=/^[0-9a-f]{64}$/;
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; script-src 'self' '"+appearanceHash+"'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const reply=(data,status=200,type='application/json')=>new Response(type==='application/json'?JSON.stringify(data):data,{status,headers:{...headers,'content-type':type}});
const fail=(message,status)=>reply({error:message},status);
// Approved compatibility policy applies only to authenticated Studio HTML.
// Static styles are exact upstream hashes; scripts and all other trust boundaries remain unchanged.
const studioCsp=headers['content-security-policy'].replace("style-src 'self'","style-src 'self' 'sha256-6pIFrmz81E9YAQ3Z3aHBUcat60DKx2NbPnYTs4PZJuo=' 'sha256-+9Fm//gYzEEthR1tPCcoVUx5jIOlK5TxVZ9ErDcnux4=' 'sha256-a6WMclfIoksdhpqioFlADK8u9ZrtUJT1M7wlWQXhcqo='; style-src-attr 'unsafe-inline'").replace("img-src 'self'","img-src 'self' data: blob:")+"; worker-src 'self' blob:";
const studioPage=data=>new Response(data,{status:200,headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':studioCsp}});
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const batchPath=(app,id)=>'studio/batches/'+app+'/'+id;
const assetPath=p=>typeof p==='string'&&p.length<=300&&!p.startsWith('/')&&!p.includes('\\')&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[\x00-\x1f\x7f]/.test(x));
const fileType=p=>({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',zip:'application/zip'})[p.split('.').pop().toLowerCase()];
async function manifest(bucket,app,id) {
  if(!APPS.includes(app)||!HEX.test(id||''))return null;
  const object=await bucket.get(batchPath(app,id)+'/manifest.json');if(!object||object.size>1024*1024)return null;
  try{const text=await object.text(), m=JSON.parse(text);if(m.schemaVersion!==1||m.app!==app||m.batchId!==id||!Number.isFinite(Date.parse(m.createdAt))||!Array.isArray(m.files)||m.files.length>200||m.files.length===0)return null;
  const seen=new Set();for(const f of m.files){if(!assetPath(f.path)||!fileType(f.path)||!HEX.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<=0||seen.has(f.path)||!['comparison','store','website-responsive','website-replacement','zip'].includes(f.kind))return null;seen.add(f.path);}return {manifest:m,manifestSha256:await sha(text)};}catch{return null;}
}
async function readJSON(bucket,key) {const o=await bucket.get(key);return o&&o.size<=1024*1024?JSON.parse(await o.text()):null;}
async function listKeys(bucket,prefix) {let keys=[], cursor;do {const o=await bucket.list({prefix,cursor,limit:1000});keys.push(...o.objects.map(x=>x.key));cursor=o.truncated?o.cursor:undefined;}while(cursor&&keys.length<10000);return keys;}
const smokeReady=env=>dispatchConfigured(env)&&actionEnabled(env,'smoke')&&!['website','appstore','capture'].some(a=>actionEnabled(env,a));
const smokeMenu='<button id="verifyConnectionButton" type="button"><svg class="menu-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg>Verify Connection</button>';
const smokeControl='<dialog id="connectionDialog" aria-labelledby="connectionTitle"><header class="panel-header"><h2 id="connectionTitle">Verify Connection</h2><button id="closeConnection" class="panel-close" type="button" aria-label="Close Verify Connection" title="Close"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="panel-body"><p>Check the workflow connection without creating images or publishing anything.</p><div class="tools"><button type="button" id="verifyWorkflow" class="primary">Verify Workflow</button><button type="button" id="refreshSmoke" hidden>Refresh Verification</button></div><p id="connectionMessage" role="status" aria-live="polite"></p><div id="smokeResults" role="status" aria-live="polite"></div></div></dialog>';
const statusKey=(app,batch)=>'studio/state/'+app+'/'+batch+'/approval.json';
const deliveryId=(app,batch,sha256,action)=>sha([app,batch,sha256,action].join(':'));
function completeBatch({files,app}){
  const count=kind=>files.filter(f=>f.kind===kind).length;
  return count('store')===15&&count('comparison')===2&&count('website-responsive')===30&&count('website-replacement')===(app==='renfo'?8:10)&&count('zip')===4&&['iphone','duo','ipad'].every(g=>files.filter(f=>f.kind==='store'&&f.gallery===g).map(f=>f.order).sort().join(',')==='1,2,3,4,5');
}
function exactApproval(approval,record){return approval?.schemaVersion===1&&['app','batchId','manifestSha256'].every(k=>approval[k]===record[k]);}
async function workflowResult(bucket,record){
  const base='studio/results/'+record.requestId+'/', fields=['requestId','app','action'];
  const valid=(v,statuses)=>v&&v.schemaVersion===1&&fields.every(k=>v[k]===record[k])&&/^[0-9]{1,30}$/.test(v.runId||'')&&Number.isFinite(Date.parse(v.updatedAt))&&statuses.includes(v.status);
  const claim=await readJSON(bucket,base+'claim.json');if(!valid(claim,['running']))return null;
  const terminal=await readJSON(bucket,base+'terminal.json');return valid(terminal,['complete','failed','blocked'])&&terminal.runId===claim.runId?terminal:claim;
}
// Delivery receipts are historical proof, not a measurement of the current
// destination. Project each batch's exact immutable request independently of
// the short recent-workflow list so duplicate delivery is never offered.
async function batchDeliveryState(bucket,app,batchId,manifestSha256){
  const actions=['website','appstore'];
  const states=await Promise.all(actions.map(async action=>{
    const requestId=await deliveryId(app,batchId,manifestSha256,action);
    const record=await readJSON(bucket,'studio/requests/'+requestId+'.json');
    if(!record)return null;
    const fields={requestId,app,batchId,manifestSha256,action};
    if(record.schemaVersion!==1||record.status!=='queued'||!Object.entries(fields).every(([k,v])=>record[k]===v))return {requestId,status:'needs-review'};
    const result=await workflowResult(bucket,record),dispatch=await readJSON(bucket,'studio/dispatch/'+requestId+'.json');
    const validRun=id=>typeof id==='string'&&/^[0-9]{1,16}$/.test(id);
    if(dispatch&&(dispatch.schemaVersion!==1||dispatch.requestId!==requestId||!['dispatching','dispatched','dispatch-failed','dispatched-unverified'].includes(dispatch.status)||dispatch.status==='dispatched'&&!validRun(dispatch.runId)))return {requestId,status:'needs-review'};
    const runId=dispatch?.runId||result?.runId;
    const base={requestId,...(validRun(runId)?{runId}:{})};
    if(dispatch?.runId&&result?.runId&&dispatch.runId!==result.runId)return {...base,status:'needs-review'};
    if(result)return {...base,status:result.status};
    // A malformed or incomplete private receipt is never authority to resend.
    if(await bucket.get('studio/results/'+requestId+'/claim.json')||await bucket.get('studio/results/'+requestId+'/terminal.json'))return {...base,status:'needs-review'};
    return {...base,status:dispatch?.status||'saved'};
  }));
  return {delivered:Object.fromEntries(actions.map((action,i)=>[action,states[i]?.status==='complete'])),deliveryRequests:Object.fromEntries(actions.map((action,i)=>[action,states[i]]))};
}
async function queueReply(record,env){
  const previous=await readJSON(env.STUDIO_BUCKET,'studio/dispatch/'+record.requestId+'.json');
  if(previous?.requestId===record.requestId)return reply({...record,dispatchStatus:previous.status,...(previous.runId?{runId:previous.runId}:{})},202);
  if(env.STUDIO_DISPATCH_ENABLED!=='true'||!dispatchConfigured(env)||!actionEnabled(env,record.action))return reply({...record,dispatchStatus:'disabled'},202);
  const result=await dispatchRequest(env,record);
  return reply({...record,dispatchStatus:result.status,...(result.runId?{runId:result.runId}:{})},202);
}
async function requestAction(req,env,ctx) {
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json')return fail('Invalid request origin or type',403);
  const raw=await req.text();if(raw.length>2048)return fail('Request too large',413);
  let input;try{input=JSON.parse(raw);}catch{return fail('Invalid JSON',400);}
  const {app,action,batchId,manifestSha256,confirmation,requestId:providedRequestId}=input||{};
  if(!APPS.includes(app)||!['capture','website','appstore'].includes(action))return fail('Unknown action',400);
  const bucket=env.STUDIO_BUCKET;
  if(action==='capture'){
    // A tab may explicitly repeat an uncertain submission with its original
    // UUID. Existing clients without a supplied UUID retain fresh-batch behavior.
    if(providedRequestId!==undefined&&(typeof providedRequestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(providedRequestId)))return fail('Invalid capture request identity',400);
    const requestId=providedRequestId??crypto.randomUUID(), record={schemaVersion:1,requestId,app,action,status:'queued',requestedAt:new Date().toISOString()};
    const key='studio/requests/'+requestId+'.json',created=await bucket.put(key,JSON.stringify(record),{onlyIf:{etagDoesNotMatch:'*'}}),saved=created?record:await readJSON(bucket,key);
    if(!saved||saved.schemaVersion!==1||saved.requestId!==requestId||saved.app!==app||saved.action!=='capture'||saved.status!=='queued')return fail('Exact capture request no longer matches',409);
    return queueReply(saved,env);
  }
  const loaded=await manifest(bucket,app,batchId);if(!loaded||loaded.manifestSha256!==manifestSha256)return fail('Review the exact batch first',409);
  if(!completeBatch(loaded.manifest))return fail('Incomplete batch; cannot deliver',409);
  if(confirmation!==action)return fail('Confirm this exact delivery destination',409);
  // The destination confirmation also records the exact reviewed manifest for
  // the existing hosted handoff. There is no separately actionable approval.
  // Never overwrite historical approvals or dispatch a different destination.
  const approval={schemaVersion:1,app,batchId,manifestSha256,approvedAt:new Date().toISOString()};
  const approved=await bucket.put(statusKey(app,batchId),JSON.stringify(approval),{onlyIf:{etagDoesNotMatch:'*'}});
  if(!approved&&!exactApproval(await readJSON(bucket,statusKey(app,batchId)),approval))return fail('Exact batch approval no longer matches',409);
  const requestId=await deliveryId(app,batchId,manifestSha256,action);
  const record={schemaVersion:1,requestId,app,batchId,manifestSha256,action,status:'queued',requestedAt:new Date().toISOString()};
  const key='studio/requests/'+requestId+'.json';const result=await bucket.put(key,JSON.stringify(record),{onlyIf:{etagDoesNotMatch:'*'}});
  return queueReply(result?record:await readJSON(bucket,key),env);
}
export default {async fetch(request,env,ctx){
  try{const url=new URL(request.url);if(url.protocol==='http:'&&url.host===env.STUDIO_HOST){if(!['GET','HEAD'].includes(request.method))return fail('HTTPS required',400);url.protocol='https:';return new Response(null,{status:308,headers:{...headers,location:url.href}});}const auth=await authRoute(request,env);if(auth)return auth;
  const path=new URL(request.url).pathname,b=env.STUDIO_BUCKET;
  const session=await authenticatedSession(request,env);
  if(!session){if(request.method==='GET'&&(path==='/'||APPS.some(a=>path==='/'+a)))return signInResponse(request,env);return fail('Authentication required',401);}
  const importing=await importRoute(request,env);if(importing)return importing;
  if(request.method==='POST'&&path==='/api/requests')return await requestAction(request,env,ctx);
  if(request.method==='POST'&&path==='/api/retry'){
    if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Invalid request origin or type',403);
    const raw=await request.text();if(raw.length>1024)return fail('Request too large',413);
    let input;try{input=JSON.parse(raw)}catch{return fail('Invalid retry JSON',400)}
    const {requestId,runId,runAttempt}=input||{};
    if(typeof requestId!=='string'||!/^([a-f0-9]{64}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(requestId)||typeof runId!=='string'||!/^[0-9]{1,16}$/.test(runId)||!Number.isSafeInteger(runAttempt)||runAttempt<1)return fail('Invalid retry identity',400);
    const record=await readJSON(b,'studio/requests/'+requestId+'.json'),dispatch=await readJSON(b,'studio/dispatch/'+requestId+'.json');
    if(!record||record.requestId!==requestId||record.schemaVersion!==1||record.status!=='queued'||!APPS.includes(record.app)||!dispatch||dispatch.requestId!==requestId||dispatch.runId!==runId)return fail('Exact request and run not found',404);
    if(record.action!=='capture'){
      if(!['website','appstore'].includes(record.action)||!HEX.test(record.batchId||'')||!HEX.test(record.manifestSha256||'')||await sha([record.app,record.batchId,record.manifestSha256,record.action].join(':'))!==requestId)return fail('Invalid delivery request',409);
      const approved=await readJSON(b,statusKey(record.app,record.batchId)),loaded=await manifest(b,record.app,record.batchId);
      if(!exactApproval(approved,record)||loaded?.manifestSha256!==record.manifestSha256||!completeBatch(loaded.manifest))return fail('Exact batch approval no longer matches',409);
    }
    const result=await retryUnclaimed(env,record,dispatch,runAttempt);
    return reply(result,result.status==='not-retryable'?409:202);
  }
  if(request.method==='POST'&&path==='/api/smoke'){
    if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return fail('Invalid request origin or type',403);
    if(await request.text()!=='{}')return fail('Empty smoke request required',400);
    if(!smokeReady(env))return fail('Smoke-only verification is not enabled',503);
    const record={requestId:crypto.randomUUID(),action:'smoke'};return reply(await dispatchRequest(env,record),202);
  }
  if(request.method!=='GET')return fail('Method not allowed',405);
  if(path==='/'||APPS.some(a=>path==='/'+a))return studioPage(page.replace('<!-- studio-build-label -->',studioBuildLabel(env.STUDIO_VERSION_METADATA)).replace('<!-- studio-diagnostic-menu -->',smokeReady(env)?smokeMenu:'').replace('<!-- studio-diagnostic-dialog -->',smokeReady(env)?smokeControl:'').replace('data-capture-ready="false"','data-capture-ready="'+(env.STUDIO_DISPATCH_ENABLED==='true'&&dispatchConfigured(env)&&actionEnabled(env,'capture'))+'"').replace('data-website-ready="false"','data-website-ready="'+(env.STUDIO_DISPATCH_ENABLED==='true'&&dispatchConfigured(env)&&actionEnabled(env,'website'))+'"').replace('data-appstore-ready="false"','data-appstore-ready="'+(env.STUDIO_DISPATCH_ENABLED==='true'&&dispatchConfigured(env)&&actionEnabled(env,'appstore'))+'"'));
  if(path==='/client.js')return reply(client,200,'text/javascript; charset=utf-8');
  if(path==='/style.css')return reply(styles,200,'text/css; charset=utf-8');
  const stock=path.match(/^\/ui\/stock\/([A-Za-z0-9_.-]+\.js)$/);if(stock){const code=stockAsset(stock[1]);return code===null?fail('Stock asset not found',404):reply(code,200,'text/javascript; charset=utf-8');}
  if(path==='/api/account')return reply(await resolveOwnerProfile(session.sub,session.profile));
  if(path==='/api/account/avatar'){const avatar=await resolveOwnerAvatar(session.sub);return reply(avatar.bytes,200,avatar.type);}

  // Private copies of the existing marketing device symbols, not public assets.
  const device=path.match(/^\/icons\/devices\/(iphone\.gen3|iphone\.duo|ipad\.gen2)\.png$/);
  if(device){const o=await b.get('studio/ui/device-symbols/'+device[1]+'.png');if(!o||o.size<8||o.size>32768)return fail('Icon not found',404);return new Response(o.body,{headers:{...headers,'content-type':'image/png','content-length':String(o.size)}});}
  const icon=path.match(/^\/icons\/(iwatch|homestead|renfo|me)\.png$/);
  if(icon)return reply(await resolveStudioIcon(icon[1]),200,'image/png');
  let smoke=path.match(/^\/api\/smoke\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/);
  if(smoke){const id=smoke[1],dispatch=await readJSON(b,'studio/smoke/'+id+'/dispatch.json'),result=await readJSON(b,'studio/smoke/'+id+'/result.json');if(!dispatch||dispatch.requestId!==id)return fail('Smoke request not found',404);const verified=result?.requestId===id&&result.runId===dispatch.runId&&result.status==='verified'?result:null;const workflow=verified?null:await runStatusReader(env)(dispatch);return reply({dispatch,result:verified,workflow});}
  let m=path.match(/^\/api\/batches\/(iwatch|homestead|renfo)$/);
  if(m){const app=m[1], keys=await listKeys(b,'studio/batches/'+app+'/');const ids=keys.map(k=>k.match(/^studio\/batches\/[^/]+\/([0-9a-f]{64})\/manifest\.json$/)?.[1]).filter(Boolean);const batches=[];for(const id of ids){const v=await manifest(b,app,id);if(v)batches.push({...v.manifest,manifestSha256:v.manifestSha256,ready:completeBatch(v.manifest),...await batchDeliveryState(b,app,id,v.manifestSha256)});}batches.sort((a,c)=>c.createdAt.localeCompare(a.createdAt));return reply({app,batches});}
  m=path.match(/^\/api\/manifests\/([^/]+)\/([^/]+)$/);
  if(m){const v=await manifest(b,m[1],m[2]);return v?reply({...v,approval:await readJSON(b,statusKey(m[1],m[2]))}):fail('Batch not found',404);}
  m=path.match(/^\/api\/assets\/([^/]+)\/([^/]+)\/(.+)$/);
  if(m){const v=await manifest(b,m[1],m[2]);let p;try{p=decodeURIComponent(m[3]);}catch{return fail('Invalid path',404);}const f=v?.manifest.files.find(x=>x.path===p);if(!f)return fail('Asset not found',404);const o=await b.get(batchPath(m[1],m[2])+'/files/'+p);if(!o||o.size!==f.bytes)return fail('Asset not found',404);const h={...headers,'content-type':fileType(p),'content-length':String(f.bytes)};if(fileType(p)==='application/zip')h['content-disposition']='attachment';return new Response(o.body,{headers:h});}
  if(path==='/api/requests'){
    const keys=await listKeys(b,'studio/requests/'),requests=[],records=[];
    for(const k of keys.filter(k=>/^studio\/requests\/[a-f0-9-]+\.json$/.test(k))){const record=await readJSON(b,k);if(record)records.push(record)}
    records.sort((a,c)=>c.requestedAt.localeCompare(a.requestedAt));
    const appFilter=url.searchParams.get('app');if(appFilter&&!APPS.includes(appFilter))return fail('Unknown app',400);
    const getRun=runStatusReader(env);let remaining=10;
    for(const r of records.filter(r=>!appFilter||r.app===appFilter).slice(0,20)){
      const dispatch=await readJSON(b,'studio/dispatch/'+r.requestId+'.json'),result=await workflowResult(b,r);
      const base={...r,...(dispatch?{dispatchStatus:dispatch.status,...(dispatch.runId?{runId:dispatch.runId}:{})}:{dispatchStatus:'disabled'}),...(result?{status:result.status,runId:result.runId}:{})};
      if(dispatch?.runId&&result?.runId&&dispatch.runId!==result.runId){Object.assign(base,{status:'needs-review',runId:dispatch.runId,claimRunId:result.runId,retryAllowed:false});requests.push(base);continue}
      if(dispatch?.runId&&remaining>0&&!['complete','failed','blocked'].includes(result?.status)){
        remaining--;const run=await getRun(dispatch);
        if(run){
          const hasPrivateState=!!await b.get('studio/results/'+r.requestId+'/claim.json')||!!await b.get('studio/results/'+r.requestId+'/terminal.json');
          const status=reconcileStatus(dispatch,run,result,hasPrivateState);Object.assign(base,status);
          if(status.status==='retryable'){
            const retry=await recordedRetry(env,r,dispatch,run.runAttempt);
            if(retry)base.status=retry.status;
            base.retryAllowed=!retry&&env.STUDIO_DISPATCH_ENABLED==='true'&&actionEnabled(env,r.action);
          }
        }
      }
      requests.push(base);
    }
    return reply({requests});
  }
  return fail('Not found',404);
  }catch{return fail('Studio operation failed',503);}
}};
