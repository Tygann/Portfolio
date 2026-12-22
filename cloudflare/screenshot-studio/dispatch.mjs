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
export async function dispatchRequest(env,record,fetcher=fetch){
 if(!dispatchConfigured(env))throw Error('Dispatch not configured');
 if(!record||!['capture','website','appstore','smoke'].includes(record.action)||!(['capture','smoke'].includes(record.action)?UUID:HEX).test(record.requestId))throw Error('Invalid dispatch request ID or action');
 if(!actionEnabled(env,record.action))return {schemaVersion:1,requestId:record.requestId,status:'disabled'};
 const b=env.STUDIO_BUCKET,key=record.action==='smoke'?'studio/smoke/'+record.requestId+'/dispatch.json':'studio/dispatch/'+record.requestId+'.json',base={schemaVersion:1,requestId:record.requestId};
 const write=async (status,runId)=>{const s={...base,status,...(runId?{runId}:{}),updatedAt:new Date().toISOString()};await b.put(key,JSON.stringify(s));return s;};
 const lease=await b.put(key,JSON.stringify({...base,status:'dispatching',updatedAt:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:'*'}});
 if(!lease)return (await b.get(key)).json();
 try{
  const api=await fetcher(ROOT+'/app/installations/'+env.DISPATCH_INSTALLATION_ID+'/access_tokens',{method:'POST',redirect:'error',headers:headers(await jwt(env)),body:JSON.stringify({repositories:['Portfolio'],permissions:{actions:'write'}})});
  if(!api.ok)throw Error('installation token refused');
  const data=await api.json();
  if(typeof data.token!=='string'||data.permissions?.actions!=='write'||Object.entries(data.permissions).some(([permission,level])=>permission!=='actions'&&!(permission==='metadata'&&level==='read'))||data.repositories&&(!Array.isArray(data.repositories)||data.repositories.length!==1||data.repositories[0].full_name!=='Tygann/Portfolio'))throw Error('unexpected installation scope');
  const run=await fetcher(ROOT+PATH,{method:'POST',redirect:'error',headers:headers(data.token),body:JSON.stringify({ref:'main',inputs:{request_id:record.requestId,...(record.action==='smoke'?{smoke:'true',execute:'false'}:{execute:'true'})}})});
  if(!run.ok)throw Error('workflow dispatch refused');
  if(run.status!==200)return write('dispatched-unverified');
  const body=await run.json().catch(()=>null);
  if(!Number.isSafeInteger(body?.workflow_run_id)||body.workflow_run_id<=0)return write('dispatched-unverified');
  return write('dispatched',String(body.workflow_run_id));
 }catch{return write('dispatch-failed');}
}
