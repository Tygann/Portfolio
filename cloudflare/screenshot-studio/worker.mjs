import { page, client, styles } from './ui.mjs';
import { authRoute,authenticated,signInResponse } from './auth.mjs';
import { importRoute } from './import.mjs';
const APPS=['iwatch','homestead','renfo'], HEX=/^[0-9a-f]{64}$/;
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const reply=(data,status=200,type='application/json')=>new Response(type==='application/json'?JSON.stringify(data):data,{status,headers:{...headers,'content-type':type}});
const fail=(message,status)=>reply({error:message},status);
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
const statusKey=(app,batch)=>'studio/state/'+app+'/'+batch+'/approval.json';
async function requestAction(req,env,ctx) {
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json')return fail('Invalid request origin or type',403);
  const raw=await req.text();if(raw.length>2048)return fail('Request too large',413);
  let input;try{input=JSON.parse(raw);}catch{return fail('Invalid JSON',400);}
  const {app,action,batchId,manifestSha256}=input||{};
  if(!APPS.includes(app)||!['approve','capture','website','appstore'].includes(action))return fail('Unknown action',400);
  const bucket=env.STUDIO_BUCKET;
  if(action==='capture'){
    const requestId=crypto.randomUUID(), record={schemaVersion:1,requestId,app,action,status:'queued',requestedAt:new Date().toISOString()};
    await bucket.put('studio/requests/'+requestId+'.json',JSON.stringify(record));
    return reply(record,202);
  }
  const loaded=await manifest(bucket,app,batchId);if(!loaded||loaded.manifestSha256!==manifestSha256)return fail('Review the exact batch first',409);
  const files=loaded.manifest.files;
  const count=kind=>files.filter(f=>f.kind===kind).length;
  if(count('store')!==15||count('comparison')!==2||count('website-responsive')!==30||count('website-replacement')!==(app==='renfo'?8:10)||count('zip')!==4||!['iphone','duo','ipad'].every(g=>files.filter(f=>f.kind==='store'&&f.gallery===g).map(f=>f.order).sort().join(',')==='1,2,3,4,5'))return fail('Incomplete batch; cannot approve or deliver',409);
  const approval={schemaVersion:1,app,batchId,manifestSha256,approvedAt:new Date().toISOString()};
  if(action==='approve'){
    const result=await bucket.put(statusKey(app,batchId),JSON.stringify(approval),{onlyIf:{etagDoesNotMatch:'*'}});
    return reply(result?approval:await readJSON(bucket,statusKey(app,batchId)),result?201:200);
  }
  const approved=await readJSON(bucket,statusKey(app,batchId));
  if(!approved||approved.manifestSha256!==manifestSha256)return fail('Approve this exact batch before delivery',409);
  const requestId=await sha([app,batchId,manifestSha256,action].join(':'));
  const record={schemaVersion:1,requestId,app,batchId,manifestSha256,action,status:'queued',requestedAt:new Date().toISOString()};
  const key='studio/requests/'+requestId+'.json';const result=await bucket.put(key,JSON.stringify(record),{onlyIf:{etagDoesNotMatch:'*'}});
  return reply(result?record:await readJSON(bucket,key),202);
}
export default {async fetch(request,env,ctx){
  try{const auth=await authRoute(request,env);if(auth)return auth;
  const path=new URL(request.url).pathname,b=env.STUDIO_BUCKET;
  if(!await authenticated(request,env)){if(request.method==='GET'&&(path==='/'||APPS.some(a=>path==='/'+a)))return signInResponse(request,env);return fail('Authentication required',401);}
  const importing=await importRoute(request,env);if(importing)return importing;
  if(request.method==='POST'&&path==='/api/requests')return requestAction(request,env,ctx);
  if(request.method!=='GET')return fail('Method not allowed',405);
  if(path==='/'||APPS.some(a=>path==='/'+a))return reply(page,200,'text/html; charset=utf-8');
  if(path==='/client.js')return reply(client,200,'text/javascript; charset=utf-8');
  if(path==='/style.css')return reply(styles,200,'text/css; charset=utf-8');
  let m=path.match(/^\/api\/batches\/(iwatch|homestead|renfo)$/);
  if(m){const app=m[1], keys=await listKeys(b,'studio/batches/'+app+'/');const ids=keys.map(k=>k.match(/^studio\/batches\/[^/]+\/([0-9a-f]{64})\/manifest\.json$/)?.[1]).filter(Boolean);const batches=[];for(const id of ids){const v=await manifest(b,app,id);if(v)batches.push({...v.manifest,manifestSha256:v.manifestSha256,approved:!!await readJSON(b,statusKey(app,id))});}batches.sort((a,c)=>c.createdAt.localeCompare(a.createdAt));return reply({app,batches});}
  m=path.match(/^\/api\/manifests\/([^/]+)\/([^/]+)$/);
  if(m){const v=await manifest(b,m[1],m[2]);return v?reply({...v,approval:await readJSON(b,statusKey(m[1],m[2]))}):fail('Batch not found',404);}
  m=path.match(/^\/api\/assets\/([^/]+)\/([^/]+)\/(.+)$/);
  if(m){const v=await manifest(b,m[1],m[2]);let p;try{p=decodeURIComponent(m[3]);}catch{return fail('Invalid path',404);}const f=v?.manifest.files.find(x=>x.path===p);if(!f)return fail('Asset not found',404);const o=await b.get(batchPath(m[1],m[2])+'/files/'+p);if(!o||o.size!==f.bytes)return fail('Asset not found',404);const h={...headers,'content-type':fileType(p),'content-length':String(f.bytes)};if(fileType(p)==='application/zip')h['content-disposition']='attachment';return new Response(o.body,{headers:h});}
  if(path==='/api/requests'){const keys=await listKeys(b,'studio/requests/');const requests=[];for(const k of keys.filter(k=>/^studio\/requests\/[a-f0-9-]+\.json$/.test(k))){const r=await readJSON(b,k);if(r)requests.push(r);}return reply({requests:requests.sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt))});}
  return fail('Not found',404);
  }catch{return fail('Studio operation failed',503);}
}};
