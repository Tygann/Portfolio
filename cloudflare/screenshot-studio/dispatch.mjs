// Dedicated GitHub App service authority, entirely separate from owner OAuth.
const ROOT='https://api.github.com', PATH='/repos/Tygann/Portfolio/actions/workflows/screenshot-studio.yml/dispatches';
const HEX=/^[0-9a-f]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const b64url=data=>btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const enc=new TextEncoder();
export const dispatchConfigured=env=>/^[1-9][0-9]*$/.test(String(env.DISPATCH_APP_ID||''))&&/^[1-9][0-9]*$/.test(String(env.DISPATCH_INSTALLATION_ID||''))&&typeof env.DISPATCH_PRIVATE_KEY_PKCS8==='string'&&env.DISPATCH_PRIVATE_KEY_PKCS8.length>1000;
async function jwt(env){
 const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(env.DISPATCH_PRIVATE_KEY_PKCS8),ch=>ch.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const now=Math.floor(Date.now()/1000), header=b64url(enc.encode(JSON.stringify({alg:'RS256',typ:'JWT'}))),payload=b64url(enc.encode(JSON.stringify({iat:now-60,exp:now+540,iss:String(env.DISPATCH_APP_ID)})));
 const unsigned=header+'.'+payload;
 return unsigned+'.'+b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(unsigned)));
}
const headers=token=>({authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','x-github-api-version':'2026-03-10','user-agent':'Portfolio Screenshot Studio'});
export const actionEnabled=(env,action)=>({website:env.STUDIO_WEBSITE_EXECUTE_ENABLED,appstore:env.STUDIO_APPSTORE_EXECUTE_ENABLED,capture:env.STUDIO_CAPTURE_EXECUTE_ENABLED,smoke:env.STUDIO_SMOKE_ENABLED})[action]==='true';
async function installationToken(env,permission,fetcher){
 if(!dispatchConfigured(env)||!['read','write'].includes(permission))throw Error('Dispatch not configured');
 const api=await fetcher(ROOT+'/app/installations/'+env.DISPATCH_INSTALLATION_ID+'/access_tokens',{method:'POST',redirect:'error',headers:headers(await jwt(env)),body:JSON.stringify({repositories:['Portfolio'],permissions:{actions:permission}})});
 if(!api.ok)throw Error('installation token refused');
 const data=await api.json();
 if(typeof data.token!=='string'||data.permissions?.actions!==permission||Object.entries(data.permissions).some(([key,level])=>key!=='actions'&&!(key==='metadata'&&level==='read'))||data.repositories&&(!Array.isArray(data.repositories)||data.repositories.length!==1||data.repositories[0].full_name!=='Tygann/Portfolio'))throw Error('unexpected installation scope');
 return data.token;
}
const RUN_ID=/^[0-9]{1,16}$/;
const RUN_PATH='/repos/Tygann/Portfolio/actions/runs/';
const FAILURES=new Set(['cancelled','failure','timed_out','startup_failure','action_required','stale']);
async function exactRun(token,runId,fetcher){
 if(!RUN_ID.test(runId||'')||!Number.isSafeInteger(Number(runId))||Number(runId)<=0)return null;
 const response=await fetcher(ROOT+RUN_PATH+runId,{method:'GET',redirect:'error',headers:headers(token)});
 if(!response.ok)return null;
 const x=await response.json();
 if(!Number.isSafeInteger(x.id)||String(x.id)!==runId||x.repository?.full_name!=='Tygann/Portfolio'||!['.github/workflows/screenshot-studio.yml','.github/workflows/screenshot-studio.yml@main','.github/workflows/screenshot-studio.yml@refs/heads/main'].includes(x.path)||x.event!=='workflow_dispatch'||x.head_branch!=='main'||!Number.isSafeInteger(x.run_attempt)||x.run_attempt<1)return null;
 return {status:x.status,conclusion:x.conclusion,runAttempt:x.run_attempt};
}
export function runStatusReader(env,fetcher=fetch){
 let token;
 return async dispatch=>{
  if(!dispatchConfigured(env)||!RUN_ID.test(dispatch?.runId||''))return null;
  try{token??=installationToken(env,'read',fetcher);return await exactRun(await token,dispatch.runId,fetcher)}catch{return null}
 };
}
export function reconcileStatus(dispatch,run,privateResult,hasPrivateState){
 if(dispatch?.runId&&privateResult?.runId&&dispatch.runId!==privateResult.runId)return {status:'needs-review',runId:dispatch.runId,claimRunId:privateResult.runId,retryAllowed:false};
 if(privateResult&&['complete','failed','blocked'].includes(privateResult.status))return privateResult;
 const fallback=privateResult||{status:dispatch?.status||'queued'};
 if(!run)return fallback;
 const details={runAttempt:run.runAttempt,githubConclusion:run.status==='completed'?run.conclusion:null};
 if(run.status==='completed'){
  if(!hasPrivateState&&FAILURES.has(run.conclusion))return {...details,status:'retryable'};
  return {...details,status:'needs-review'};
 }
 if(privateResult)return {...privateResult,...details};
 if(['queued','pending','waiting','requested'].includes(run.status))return {...details,status:'queued'};
 if(run.status==='in_progress')return {...details,status:'running'};
 return fallback;
}
const retryKey=(record,dispatch,attempt)=>'studio/retries/'+record.requestId+'/'+dispatch.runId+'-'+attempt+'.json';
export async function recordedRetry(env,record,dispatch,attempt){
 const x=await env.STUDIO_BUCKET.get(retryKey(record,dispatch,attempt));return x?x.json():null;
}
async function hasState(bucket,id){
 return !!await bucket.get('studio/results/'+id+'/claim.json')||!!await bucket.get('studio/results/'+id+'/terminal.json');
}
export async function retryUnclaimed(env,record,dispatch,expectedAttempt,fetcher=fetch){
 const unavailable={status:'not-retryable'};
 if(!record||!dispatch||dispatch.requestId!==record.requestId||dispatch.status!=='dispatched'||!['capture','website','appstore'].includes(record.action)||!(record.action==='capture'?UUID:HEX).test(record.requestId)||!RUN_ID.test(dispatch.runId||'')||!Number.isSafeInteger(expectedAttempt)||expectedAttempt<1||env.STUDIO_DISPATCH_ENABLED!=='true'||!actionEnabled(env,record.action)||!dispatchConfigured(env))return unavailable;
 const bucket=env.STUDIO_BUCKET;
 if(await hasState(bucket,record.requestId))return unavailable;
 const token=await installationToken(env,'write',fetcher);
 const run=await exactRun(token,dispatch.runId,fetcher);
 if(!run||run.runAttempt!==expectedAttempt||run.status!=='completed'||!FAILURES.has(run.conclusion)||await hasState(bucket,record.requestId))return unavailable;
 const key=retryKey(record,dispatch,expectedAttempt),base={schemaVersion:1,requestId:record.requestId,runId:dispatch.runId,runAttempt:expectedAttempt};
 const write=async status=>{const v={...base,status,updatedAt:new Date().toISOString()};await bucket.put(key,JSON.stringify(v));return v};
 if(!await bucket.put(key,JSON.stringify({...base,status:'retry-dispatching',updatedAt:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:'*'}}))return (await bucket.get(key)).json();
 // Re-check after winning the conditional lock. Never create a new request, reuse the exact run.
 if(await hasState(bucket,record.requestId))return write('not-retryable');
 try{
  const response=await fetcher(ROOT+RUN_PATH+dispatch.runId+'/rerun',{method:'POST',redirect:'error',headers:headers(token),body:'{}'});
  return write(response.ok?'retry-requested':'retry-uncertain');
 }catch{return write('retry-uncertain')}
}
export async function dispatchRequest(env,record,fetcher=fetch){
 if(!dispatchConfigured(env))throw Error('Dispatch not configured');
 if(!record||!['capture','website','appstore','smoke'].includes(record.action)||!(['capture','smoke'].includes(record.action)?UUID:HEX).test(record.requestId))throw Error('Invalid dispatch request ID or action');
 if(!actionEnabled(env,record.action))return {schemaVersion:1,requestId:record.requestId,status:'disabled'};
 const b=env.STUDIO_BUCKET,key=record.action==='smoke'?'studio/smoke/'+record.requestId+'/dispatch.json':'studio/dispatch/'+record.requestId+'.json',base={schemaVersion:1,requestId:record.requestId};
 const write=async (status,runId)=>{const s={...base,status,...(runId?{runId}:{}),updatedAt:new Date().toISOString()};await b.put(key,JSON.stringify(s));return s;};
 const lease=await b.put(key,JSON.stringify({...base,status:'dispatching',updatedAt:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:'*'}});
 if(!lease)return (await b.get(key)).json();
 let attempted=false;
 try{
  const token=await installationToken(env,'write',fetcher);
  attempted=true;
  const run=await fetcher(ROOT+PATH,{method:'POST',redirect:'error',headers:headers(token),body:JSON.stringify({ref:'main',inputs:{request_id:record.requestId,...(record.action==='smoke'?{smoke:'true',execute:'false'}:{execute:'true'})}})});
  if(!run.ok)return write(run.status>=500?'dispatched-unverified':'dispatch-failed');
  if(run.status!==200)return write('dispatched-unverified');
  const body=await run.json().catch(()=>null);
  if(!Number.isSafeInteger(body?.workflow_run_id)||body.workflow_run_id<=0)return write('dispatched-unverified');
  return write('dispatched',String(body.workflow_run_id));
 }catch{return write(attempted?'dispatched-unverified':'dispatch-failed');}
}
