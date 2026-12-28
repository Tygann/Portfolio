import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {issueSession} from './auth.mjs';
const id='a'.repeat(64), digest='b'.repeat(64);
const origin='https://screenshots.tylerkeegan.com';
// Local tests simulate origin unavailability; icon-proxy tests verify valid live-source behavior separately.
globalThis.fetch=async()=>new Response('offline',{status:503});
const manifest={schemaVersion:1,app:'iwatch',batchId:id,createdAt:'2026-12-22T00:00:00Z',files:[{kind:'comparison',path:'iWatch-App-Store-Comparison.jpg',sha256:digest,bytes:3}]};
for(const gallery of ['iphone','duo','ipad'])for(let order=1;order<=5;order++)manifest.files.push({kind:'store',gallery,order,path:gallery+'/'+order+'.png',sha256:digest,bytes:3});
for(const [kind,count] of [['website-responsive',30],['website-replacement',10],['zip',4],['comparison',1]])for(let i=0;i<count;i++)manifest.files.push({kind,path:kind+i+(kind==='zip'?'.zip':kind==='comparison'?'.jpg':'.webp'),sha256:digest,bytes:3});
const base='studio/batches/iwatch/'+id;
class Bucket {
  constructor(){this.map=new Map([[base+'/manifest.json',JSON.stringify(manifest)],[base+'/files/'+manifest.files[0].path,'jpg']]);}
  async get(key){let val=this.map.get(key);return val===undefined?null:{text:async()=>val,body:val,size:new TextEncoder().encode(val).length,etag:'etag'};}
  async put(key,val,opts){if(opts?.onlyIf?.etagDoesNotMatch==='*'&&this.map.has(key))return null;this.map.set(key,val);return {etag:'etag'};}
  async list({prefix}){return {objects:[...this.map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false};}
}
async function setup(){const env={STUDIO_BUCKET:new Bucket(),STUDIO_HOST:'screenshots.tylerkeegan.com',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_OWNER_ID:'123',STUDIO_SESSION_KEY:'a'.repeat(64)};const session=(await issueSession(env)).split(';')[0];return {env,session,fetch:(path,opts={},authenticated=true)=>worker.fetch(new Request(origin+path,{...opts,headers:{...(opts.headers||{}),...(authenticated?{cookie:session}:{})}}),env,{})};}
test('unauthenticated, wrong account and host all fail closed',async()=>{const f=await setup();assert.equal((await f.fetch('/api/batches/iwatch',{},false)).status,401);assert.equal((await f.fetch('/api/imports',{method:'POST',body:'{}'},false)).status,401);assert.equal((await f.fetch('/',{},false)).status,401);assert.equal((await f.fetch('/api/assets/iwatch/'+id+'/image.jpg',{},false)).status,401);const wrong=new Request(origin+'/api/batches/iwatch',{headers:{cookie:f.session}});assert.equal((await worker.fetch(wrong,{...f.env,GITHUB_OWNER_ID:'456'},{})).status,401);assert.equal((await worker.fetch(new Request('https://wrong.test/'),f.env,{})).status,401);});
test('authenticated dashboard and assets are private, exact allowlisted paths only',async()=>{const f=await setup();const page=await f.fetch('/');assert.equal(page.status,200);assert.match(await page.text(),/Screenshot Studio/);assert.match(page.headers.get('cache-control'),/no-store/);const list=await f.fetch('/api/batches/iwatch');assert.equal((await list.json()).batches[0].batchId,id);const image=await f.fetch('/api/assets/iwatch/'+id+'/'+encodeURIComponent(manifest.files[0].path));assert.equal(await image.text(),'jpg');assert.equal(image.headers.get('content-type'),'image/jpeg');assert.equal((await f.fetch('/api/assets/iwatch/'+id+'/approved%2Fiwatch%2Fsecret')).status,404);});
test('direct delivery requires exact owner-confirmed destination and immutable manifest; no separate approval',async()=>{
 const f=await setup(),loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();
 const req=(action,confirmation=action,sha=loaded.manifestSha256,site=origin,authenticated=true)=>f.fetch('/api/requests',{method:'POST',headers:{origin:site,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',batchId:id,manifestSha256:sha,action,confirmation})},authenticated);
 assert.equal((await req('website',null)).status,409);
 assert.equal((await req('website','appstore')).status,409);
 assert.equal((await req('website','website',digest)).status,409);
 assert.equal((await req('website','website',loaded.manifestSha256,'https://evil.test')).status,403);
 assert.equal((await req('website','website',loaded.manifestSha256,origin,false)).status,401);
 assert.equal((await req('approve')).status,400);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')||k.startsWith('studio/state/')).length,0);
 const a=await req('website');assert.equal(a.status,202);const first=await a.json();
 assert.equal((await req('website')).status,202);assert.equal((await (await req('website')).json()).requestId,first.requestId);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,1);
 const approval=JSON.parse(f.env.STUDIO_BUCKET.map.get('studio/state/iwatch/'+id+'/approval.json'));
 assert.equal(approval.manifestSha256,loaded.manifestSha256);
 assert.equal((await req('appstore',null)).status,409);
 const store=await req('appstore');assert.equal(store.status,202);assert.notEqual((await store.json()).requestId,first.requestId);
 assert.equal((await req('submit')).status,400);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,2);
});
test('historical delivery confirmation is not required to choose a destination; conflicting records fail closed',async()=>{
 const f=await setup(),loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json(),key='studio/state/iwatch/'+id+'/approval.json';
 const req=()=>f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',batchId:id,manifestSha256:loaded.manifestSha256,action:'website',confirmation:'website'})});
 f.env.STUDIO_BUCKET.map.set(key,JSON.stringify({schemaVersion:1,app:'iwatch',batchId:id,manifestSha256:digest}));assert.equal((await req()).status,409);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,0);
 f.env.STUDIO_BUCKET.map.set(key,JSON.stringify({schemaVersion:1,app:'iwatch',batchId:id,manifestSha256:loaded.manifestSha256,approvedAt:'2026-12-20T00:00:00Z'}));const old=f.env.STUDIO_BUCKET.map.get(key);assert.equal((await req()).status,202);assert.equal(f.env.STUDIO_BUCKET.map.get(key),old);
});
test('incomplete batches cannot be delivered even with an explicit destination confirmation',async()=>{
 const f=await setup();f.env.STUDIO_BUCKET.map.set(base+'/manifest.json',JSON.stringify({...manifest,files:manifest.files.slice(0,1)}));
 const loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();
 assert.equal((await (await f.fetch('/api/batches/iwatch')).json()).batches[0].ready,false);
 assert.equal((await f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',batchId:id,manifestSha256:loaded.manifestSha256,action:'website',confirmation:'website'})})).status,409);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')||k.startsWith('studio/state/')).length,0);
});
test('old or incomplete manifest files are rejected for delivery',async()=>{const f=await setup();f.env.STUDIO_BUCKET.map.set(base+'/manifest.json',JSON.stringify({...manifest,app:'renfo'}));assert.equal((await f.fetch('/api/manifests/iwatch/'+id)).status,404);});

test('only exact HTTP studio host redirects to HTTPS, before authentication',async()=>{const f=await setup();const url='http://screenshots.tylerkeegan.com/renfo?view=latest';const result=await worker.fetch(new Request(url),f.env,{});assert.equal(result.status,308);assert.equal(result.headers.get('location'),'https://screenshots.tylerkeegan.com/renfo?view=latest');assert.equal(result.headers.get('set-cookie'),null);assert.equal((await worker.fetch(new Request('http://wrong.test/'),f.env,{})).status,401);assert.equal((await worker.fetch(new Request('http://screenshots.tylerkeegan.com/api/requests',{method:'POST',body:'{}'}),f.env,{})).status,400);});

test('delivery remains queued when hosted runner is not enabled',async()=>{const f=await setup();const loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();const req=action=>f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',action,confirmation:action,batchId:id,manifestSha256:loaded.manifestSha256})});const queued=await (await req('appstore')).json();assert.equal(queued.status,'queued');assert.equal(queued.dispatchStatus,'disabled');const listed=await (await f.fetch('/api/requests')).json();assert.equal(listed.requests[0].status,'queued');});

test('workflow activity shows a valid hosted claim and terminal outcome, never a foreign record',async()=>{const f=await setup();const loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();const req=action=>f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',action,confirmation:action,batchId:id,manifestSha256:loaded.manifestSha256})});const queued=await (await req('website')).json();const base='studio/results/'+queued.requestId+'/',claim={schemaVersion:1,requestId:queued.requestId,app:'iwatch',action:'website',runId:'123',status:'running',updatedAt:'2026-12-22T00:00:00Z'};f.env.STUDIO_BUCKET.map.set(base+'claim.json',JSON.stringify(claim));let data=await (await f.fetch('/api/requests')).json();assert.equal(data.requests[0].status,'running');f.env.STUDIO_BUCKET.map.set(base+'terminal.json',JSON.stringify({...claim,app:'renfo',status:'complete'}));data=await (await f.fetch('/api/requests')).json();assert.equal(data.requests[0].status,'running');f.env.STUDIO_BUCKET.map.set(base+'terminal.json',JSON.stringify({...claim,status:'complete'}));data=await (await f.fetch('/api/requests')).json();assert.equal(data.requests[0].status,'complete');assert.equal(data.requests[0].runId,'123');const batch=(await (await f.fetch('/api/batches/iwatch')).json()).batches[0];assert.equal(batch.ready,true);assert.deepEqual(batch.delivered,{website:true,appstore:false});});

test('an interrupted capture submission reuses its exact UUID without starting another request',async()=>{
 const f=await setup(),requestId=crypto.randomUUID();
 const submit=(app,id=requestId)=>f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app,action:'capture',requestId:id})});
 assert.equal((await submit('iwatch','invalid-id')).status,400);
 const first=await (await submit('iwatch')).json();
 const repeated=await (await submit('iwatch')).json();assert.equal(first.requestId,requestId);assert.deepEqual(repeated,first);
 assert.equal((await submit('renfo')).status,409);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,1);
 f.env.STUDIO_BUCKET.map.set('studio/dispatch/'+requestId+'.json',JSON.stringify({schemaVersion:1,requestId,status:'dispatched',runId:'123'}));
 const existing=await (await submit('iwatch')).json();assert.equal(existing.runId,'123');assert.equal(existing.dispatchStatus,'dispatched');assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,1);
});
test('a storage error while submitting is reported as a recoverable 503 response',async()=>{
 const f=await setup();f.env.STUDIO_BUCKET.put=async()=>{throw Error('simulated storage outage')};
 const response=await f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',action:'capture'})});
 assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'Studio operation failed'});
});
test('exact delivery state remains visible even outside the recent workflow history',async()=>{
 const f=await setup(),loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();
 const opts={method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',action:'website',confirmation:'website',batchId:id,manifestSha256:loaded.manifestSha256})};
 const record=await (await f.fetch('/api/requests',opts)).json(),key='studio/dispatch/'+record.requestId+'.json';
 let batch=(await (await f.fetch('/api/batches/iwatch')).json()).batches[0];
 assert.equal(batch.deliveryRequests.website.status,'saved');assert.equal(batch.deliveryRequests.appstore,null);assert.equal(batch.delivered.website,false);
 f.env.STUDIO_BUCKET.map.set(key,JSON.stringify({schemaVersion:1,requestId:record.requestId,status:'dispatched',runId:'123',updatedAt:record.requestedAt}));
 for(let i=0;i<21;i++){const requestId=crypto.randomUUID();f.env.STUDIO_BUCKET.map.set('studio/requests/'+requestId+'.json',JSON.stringify({schemaVersion:1,requestId,app:'iwatch',action:'capture',status:'queued',requestedAt:'2099-01-01T00:00:00Z'}))}
 assert.ok(!(await (await f.fetch('/api/requests')).json()).requests.some(r=>r.requestId===record.requestId));
 batch=(await (await f.fetch('/api/batches/iwatch')).json()).batches[0];
 assert.equal(batch.deliveryRequests.website.status,'dispatched');assert.equal(batch.deliveryRequests.website.runId,'123');assert.equal(batch.delivered.website,false);
 const claim={schemaVersion:1,requestId:record.requestId,app:'iwatch',action:'website',runId:'123',status:'running',updatedAt:record.requestedAt};
 f.env.STUDIO_BUCKET.map.set('studio/results/'+record.requestId+'/claim.json',JSON.stringify(claim));
 f.env.STUDIO_BUCKET.map.set('studio/results/'+record.requestId+'/terminal.json',JSON.stringify({...claim,status:'complete'}));
 batch=(await (await f.fetch('/api/batches/iwatch')).json()).batches[0];
 assert.equal(batch.deliveryRequests.website.status,'complete');assert.equal(batch.delivered.website,true);
 // A foreign dispatch/claim cannot imply a verified delivery.
 f.env.STUDIO_BUCKET.map.set(key,JSON.stringify({schemaVersion:1,requestId:record.requestId,status:'dispatched',runId:'456'}));
 batch=(await (await f.fetch('/api/batches/iwatch')).json()).batches[0];
 assert.equal(batch.deliveryRequests.website.status,'needs-review');assert.equal(batch.delivered.website,false);
});
test('app selector icons are allowlisted private PNG assets',async()=>{const f=await setup();for(const app of ['iwatch','homestead','renfo']){const url='/icons/'+app+'.png';assert.equal((await f.fetch(url,{},false)).status,401);const response=await f.fetch(url);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');assert.equal(response.headers.get('cache-control'),'private, no-store');const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),64);assert.equal(bytes.readUInt32BE(20),64);}assert.equal((await f.fetch('/icons/unknown.png')).status,404);});
test('smoke route requires owner and same origin, creates no delivery or approval record',async()=>{const f=await setup();const opts={method:'POST',headers:{origin,'content-type':'application/json'},body:'{}'};assert.equal((await f.fetch('/api/smoke',opts,false)).status,401);assert.equal((await f.fetch('/api/smoke',{...opts,headers:{...opts.headers,origin:'https://evil.test'}})).status,403);assert.equal((await f.fetch('/api/smoke',opts)).status,503);assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')||k.startsWith('studio/state/')||k.startsWith('studio/smoke/')).length,0);});
test('retry requires owner and origin, existing immutable request, and confirmed unclaimed failed run',async()=>{const f=await setup();const opts={method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({requestId:'a'.repeat(64),runId:'123',runAttempt:1})};assert.equal((await f.fetch('/api/retry',opts,false)).status,401);assert.equal((await f.fetch('/api/retry',{...opts,headers:{...opts.headers,origin:'https://evil.test'}})).status,403);assert.equal((await f.fetch('/api/retry',opts)).status,404);});
test('diagnostic button only appears in authenticated smoke-only configured studio',async()=>{const f=await setup();assert.doesNotMatch(await (await f.fetch('/')).text(),/id="verifyWorkflow"|id="verifyConnectionButton"|id="connectionDialog"/);Object.assign(f.env,{STUDIO_SMOKE_ENABLED:'true',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});assert.match(await (await f.fetch('/')).text(),/id="verifyWorkflow"/);assert.doesNotMatch(await (await f.fetch('/',{},false)).text(),/id="verifyWorkflow"/);f.env.STUDIO_WEBSITE_EXECUTE_ENABLED='true';assert.doesNotMatch(await (await f.fetch('/')).text(),/id="verifyWorkflow"/);const opts={method:'POST',headers:{origin,'content-type':'application/json'},body:'{}'};assert.equal((await f.fetch('/api/smoke',opts)).status,503);});

test('mismatched dispatch and private claim run must be reviewed, not reported complete',async()=>{const f=await setup();const loaded=await (await f.fetch('/api/manifests/iwatch/'+id)).json();const req=action=>f.fetch('/api/requests',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({app:'iwatch',action,confirmation:action,batchId:id,manifestSha256:loaded.manifestSha256})});const queued=await (await req('website')).json();const base='studio/results/'+queued.requestId+'/',claim={schemaVersion:1,requestId:queued.requestId,app:'iwatch',action:'website',runId:'456',status:'running',updatedAt:'2026-12-22T00:00:00Z'};f.env.STUDIO_BUCKET.map.set('studio/dispatch/'+queued.requestId+'.json',JSON.stringify({requestId:queued.requestId,status:'dispatched',runId:'123'}));f.env.STUDIO_BUCKET.map.set(base+'claim.json',JSON.stringify(claim));f.env.STUDIO_BUCKET.map.set(base+'terminal.json',JSON.stringify({...claim,status:'complete'}));const r=(await (await f.fetch('/api/requests')).json()).requests[0];assert.equal(r.status,'needs-review');assert.equal(r.runId,'123');assert.equal(r.claimRunId,'456');assert.equal(r.retryAllowed,false);assert.deepEqual((await (await f.fetch('/api/batches/iwatch')).json()).batches[0].delivered,{website:false,appstore:false});});
test('Studio selector uses one private fixed light icon per app, never theme-specific routes',async()=>{const f=await setup();for(const app of ['iwatch','homestead','renfo']){assert.equal((await f.fetch('/icons/'+app+'.png')).status,200);for(const appearance of ['light','dark'])assert.equal((await f.fetch('/icons/'+app+'-'+appearance+'.png')).status,404)}});

test('Studio header uses the canonical Studio mark and keeps Workflow Status behind an authenticated dialog',async()=>{
 const f=await setup();const html=await (await f.fetch('/')).text();
 assert.match(html,/class="brand"[^>]*><span class="brand-mark" aria-hidden="true"><svg/);
 assert.match(html,/<dialog id="workflowDialog" aria-labelledby="workflowTitle">/);assert.doesNotMatch(html,/<details class="troubleshooting">/);
 assert.match(html,/>Sign Out<\/button>/);
 assert.doesNotMatch(html,/class="private"/);
 assert.doesNotMatch(html,/id="verifyWorkflow"/);
 assert.equal((await f.fetch('/icons/me.png',{},false)).status,401);
 assert.equal((await f.fetch('/icons/me.png')).status,200);
 Object.assign(f.env,{STUDIO_SMOKE_ENABLED:'true',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 const enabled=await (await f.fetch('/')).text();assert.doesNotMatch(enabled.match(/<dialog id="workflowDialog"[\s\S]*?<\/dialog>/)[0],/id="verifyWorkflow"/);assert.match(enabled,/<dialog id="connectionDialog"[\s\S]*id="verifyWorkflow"/);assert.match(enabled,/id="verifyConnectionButton"/);
});

test('capture picker readiness is authenticated and mirrors existing dispatch gates, without accepting a capture request',async()=>{
 const f=await setup();
 assert.match(await (await f.fetch('/')).text(),/data-capture-ready="false"/);
 Object.assign(f.env,{STUDIO_DISPATCH_ENABLED:'true',STUDIO_CAPTURE_EXECUTE_ENABLED:'true',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 assert.match(await (await f.fetch('/iwatch')).text(),/data-capture-ready="true"/);
 assert.doesNotMatch(await (await f.fetch('/',{},false)).text(),/data-capture-ready/);
 f.env.STUDIO_CAPTURE_EXECUTE_ENABLED='false';assert.match(await (await f.fetch('/')).text(),/data-capture-ready="false"/);
 assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,0);
});

test('Studio favicon is a distinct self-contained screenshot symbol; header mark and authentication remain consistent',async()=>{const f=await setup();const page=await (await f.fetch('/')).text();assert.match(page,/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/);assert.match(page,/class="brand"[^>]*><span class="brand-mark" aria-hidden="true"><svg/);assert.equal((await f.fetch('/favicon.svg',{},false)).status,200);const icon=await f.fetch('/favicon.svg');assert.equal(icon.status,200);assert.match(icon.headers.get('content-type'),/^image\/svg\+xml/);assert.equal(icon.headers.get('cache-control'),'private, no-store');const svg=await icon.text();assert.match(svg,/<svg[^>]*viewBox="0 0 32 32"/);assert.match(svg,/stroke="#345F91"/);assert.match(svg,/prefers-color-scheme: dark/);assert.match(svg,/#ACC8EA/);assert.match(svg,/<path d="M4.5 11V9a4.5 4.5 0 0 1 4.5-4.5h2 M14.2 4.5h3.6 M21 4.5h2A4.5 4.5 0 0 1 27.5 9v2 M27.5 14.2v2.8 M4.5 14.2v3.6 M4.5 21v2A4.5 4.5 0 0 0 9 27.5h2 M14.2 27.5h2.8 M23.7 19v10 M18.7 24h10"/);assert.doesNotMatch(svg,/<rect|<circle/);const light=await (await f.fetch('/favicon.svg?appearance=light',{},false)).text();assert.doesNotMatch(light,/<style|#ACC8EA/);assert.match(light,/fill="none" stroke="#345F91"/);assert.ok(page.includes(light));assert.ok(icon.headers.get('content-security-policy').includes("sha256-hHRtsfTeAdpAPQhFSfEhWQGILY6uNIK5wamabK0fQ3E="));assert.doesNotMatch(svg,/<script|href=|onload=|<foreignObject/i);});

test('delivery button readiness mirrors each independent authenticated dispatch gate without a request',async()=>{
 const f=await setup();let html=await (await f.fetch('/')).text();assert.match(html,/data-website-ready="false"/);assert.match(html,/data-appstore-ready="false"/);
 Object.assign(f.env,{STUDIO_DISPATCH_ENABLED:'true',STUDIO_WEBSITE_EXECUTE_ENABLED:'true',STUDIO_APPSTORE_EXECUTE_ENABLED:'false',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 html=await (await f.fetch('/iwatch')).text();assert.match(html,/data-website-ready="true"/);assert.match(html,/data-appstore-ready="false"/);
 f.env.STUDIO_WEBSITE_EXECUTE_ENABLED='false';f.env.STUDIO_APPSTORE_EXECUTE_ENABLED='true';html=await (await f.fetch('/renfo')).text();assert.match(html,/data-website-ready="false"/);assert.match(html,/data-appstore-ready="true"/);
 f.env.STUDIO_DISPATCH_ENABLED='false';html=await (await f.fetch('/')).text();assert.match(html,/data-website-ready="false"/);assert.match(html,/data-appstore-ready="false"/);
 assert.doesNotMatch(await (await f.fetch('/',{},false)).text(),/data-(website|appstore)-ready/);assert.equal([...f.env.STUDIO_BUCKET.map.keys()].filter(k=>k.startsWith('studio/requests/')).length,0);
});

test('sign-in page uses only the generic brand and exact login link without exposing private assets',async()=>{const f=await setup();const response=await f.fetch('/',{},false),html=await response.text();assert.equal(response.status,401);assert.match(html,/href="\/login"[^>]*>/);assert.match(html,/Sign In with GitHub/);assert.match(html,/Review and deliver app screenshots\./);assert.match(html,/class="studio-mark"[^>]*><svg/);assert.doesNotMatch(html,/PRIVATE REVIEW HUB|Identity only|No repository permissions|Workflow access is limited|<form|<img|\/api\/assets|\/icons\/me\.png/i);assert.match(response.headers.get('content-security-policy'),/^default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self'; script-src 'sha256-[A-Za-z0-9+/=]+'$/);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal((await f.fetch('/icons/me.png',{},false)).status,401);assert.equal((await f.fetch('/favicon.svg',{},false)).status,200);const icon=await (await f.fetch('/favicon.svg?appearance=light')).text();assert.ok(html.includes(icon));});

test('owner account routes use only bounded identity and an authenticated fixed avatar',async()=>{const f=await setup();for(const url of ['/api/account','/api/account/avatar'])assert.equal((await f.fetch(url,{},false)).status,401);const old=globalThis.fetch,calls=[];try{globalThis.fetch=async input=>{calls.push(input);if(input.url==='https://api.github.com/user/123')return Response.json({id:123,name:'Owner <name>',login:'owner',avatar_url:'https://evil.test/secret',email:'private@example.test'});return new Response('unavailable',{status:503})};const r=await f.fetch('/api/account?url=https://evil.test');assert.equal(r.status,200);assert.deepEqual(await r.json(),{name:'Owner <name>',login:'owner'});assert.equal(r.headers.get('cache-control'),'private, no-store');const avatar=await f.fetch('/api/account/avatar?url=https://evil.test');assert.equal(avatar.status,200);assert.match(avatar.headers.get('content-type'),/^image\/svg\+xml/);assert.deepEqual(calls.map(c=>c.url),['https://api.github.com/user/123','https://avatars.githubusercontent.com/u/123?v=4&s=96']);assert.ok(calls.every(c=>c.redirect==='error'&&!c.headers.has('authorization')&&!c.headers.has('cookie')));}finally{globalThis.fetch=old}});
test('existing signed owner session uses verified bootstrap identity on public GitHub failure',async()=>{const f=await setup();const env={...f.env,GITHUB_OWNER_ID:'125503851'},prior=(await issueSession(env)).split(';')[0];const original=globalThis.fetch;try{globalThis.fetch=async req=>{assert.equal(req.url,'https://api.github.com/user/125503851');assert.equal(req.headers.has('authorization'),false);return new Response('rate-limited',{status:429})};const request=new Request(origin+'/api/account',{headers:{cookie:prior}});const result=await worker.fetch(request,env,{});assert.equal(result.status,200);assert.deepEqual(await result.json(),{name:'Tyler',login:'Tygann'});assert.equal((await worker.fetch(new Request(origin+'/api/account'),env,{})).status,401);assert.equal((await worker.fetch(request,{...env,GITHUB_OWNER_ID:'125503852'},{})).status,401);}finally{globalThis.fetch=original}});

test('the generic favicon uses only HTTPS GET or HEAD on configured host',async()=>{const f=await setup();const unauth=await f.fetch('/favicon.svg',{},false),auth=await f.fetch('/favicon.svg');assert.equal(unauth.status,200);assert.equal(unauth.headers.get('content-type'),'image/svg+xml; charset=utf-8');assert.equal(await unauth.text(),await auth.text());const head=await f.fetch('/favicon.svg',{method:'HEAD'},false);assert.equal(head.status,200);assert.equal(await head.text(),'');assert.equal(head.headers.get('content-type'),'image/svg+xml; charset=utf-8');assert.equal((await f.fetch('/favicon.svg',{method:'POST'},false)).status,405);assert.equal((await worker.fetch(new Request('https://wrong.test/favicon.svg'),f.env,{})).status,401);assert.equal((await worker.fetch(new Request('http://screenshots.tylerkeegan.com/favicon.svg'),f.env,{})).status,308);for(const privatePath of ['/icons/me.png','/icons/iwatch.png','/api/account','/api/account/avatar','/api/batches/iwatch','/favicon.svg/../icons/me.png','/style.css','/client.js'])assert.equal((await f.fetch(privatePath,{},false)).status,401);const login=await (await f.fetch('/',{},false)).text();assert.match(login,/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/);});

test('appearance script is one exact hash-scoped benign control on both Studio and sign-in',async()=>{const f=await setup();for(const authorized of [true,false]){const r=await f.fetch('/',{},authorized),html=await r.text(),script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];assert.ok(script);const hash=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(script)))));assert.ok(r.headers.get('content-security-policy').includes("'sha256-"+hash+"'"));assert.match(script,/localStorage\.setItem\('theme', mode\)/);assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|sessionStorage|document\.cookie/);assert.match(html,/class="appearance-host"/);}for(const path of ['/api/account','/api/batches/iwatch','/client.js','/style.css'])assert.equal((await f.fetch(path,{},false)).status,401);});

test('device symbols are private, exact allowlisted PNGs and bounded in size',async()=>{
 const f=await setup(),names=['iphone.gen3','iphone.duo','ipad.gen2'];
 for(const name of names){const route='/icons/devices/'+name+'.png',key='studio/ui/device-symbols/'+name+'.png';
   assert.equal((await f.fetch(route,{},false)).status,401);
   assert.equal((await f.fetch(route)).status,404);
   f.env.STUDIO_BUCKET.map.set(key,'fixture-png-bytes');const r=await f.fetch(route);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(await r.text(),'fixture-png-bytes');
   f.env.STUDIO_BUCKET.map.set(key,'x'.repeat(32769));assert.equal((await f.fetch(route)).status,404);
 }
 assert.equal((await f.fetch('/icons/devices/anything.png')).status,404);
});

test('Home Screen icon uses the generic Studio artwork on login and dashboard without exposing private assets',async()=>{
 const f=await setup(),marker='<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">';
 for(const signedIn of [false,true])assert.ok((await (await f.fetch('/',{},signedIn)).text()).includes(marker));
 const unauth=await f.fetch('/apple-touch-icon.png',{},false),signed=await f.fetch('/apple-touch-icon.png');
 assert.equal(unauth.status,200);assert.equal(unauth.headers.get('content-type'),'image/png');assert.equal(unauth.headers.get('cache-control'),'private, no-store');
 const png=Buffer.from(await unauth.arrayBuffer());assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);assert.equal(png.readUInt32BE(16),180);assert.equal(png.readUInt32BE(20),180);assert.equal(png.length,Number(unauth.headers.get('content-length')));assert.deepEqual(Buffer.from(await signed.arrayBuffer()),png);
 const head=await f.fetch('/apple-touch-icon.png',{method:'HEAD'},false);assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(png.length));assert.equal((await head.arrayBuffer()).byteLength,0);
 assert.equal((await f.fetch('/apple-touch-icon.png',{method:'POST'},false)).status,405);assert.equal((await worker.fetch(new Request('https://other.example/apple-touch-icon.png'),f.env,{})).status,401);
 for(const path of ['/apple-touch-icon.png/private','/apple-touch-icon.png/../api/batches/iwatch','/icons/me.png','/api/account/avatar','/api/batches/iwatch'])assert.equal((await f.fetch(path,{},false)).status,401);
});

test('authenticated build labels reflect the executing Worker version, not latest public state', async()=>{const f=await setup();f.env.STUDIO_VERSION_METADATA={tag:'studio-build-61-c32df19'};const a=await f.fetch('/');assert.equal(a.status,200);assert.match(await a.text(),/id="studioBuild" class="studio-build">Build 61 · c32df19<\/p>/);assert.match(a.headers.get('cache-control'),/no-store/);const signedOut=await f.fetch('/',{},false);assert.equal(signedOut.status,401);assert.doesNotMatch(await signedOut.text(),/Build 61/);f.env.STUDIO_VERSION_METADATA={timestamp:'2026-12-24T19:53:05Z'};assert.match(await (await f.fetch('/iwatch')).text(),/Build 20261224\.195305<\/p>/);delete f.env.STUDIO_VERSION_METADATA;assert.match(await (await f.fetch('/')).text(),/Build unavailable<\/p>/);});

test('baked neutral glass material is exact, fixed, authenticated and no-store',async()=>{
 const f=await setup(), manifest=JSON.parse(readFileSync(new URL('./material-source/manifest.json',import.meta.url),'utf8'));
 assert.equal(manifest.schemaVersion,1);assert.equal(manifest.entries.length,18);
 assert.equal(manifest.entries.filter(e=>e.region.startsWith("primary-")).length,8);
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const {default:sharp}=await import('sharp');
 const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);

 assert.equal(digest(readFileSync(new URL('./material-source/engine.ts',import.meta.url))),manifest.upstream.engineSha256);
 assert.equal(digest(readFileSync(new URL('./material-source/glass-surface.tsx',import.meta.url))),manifest.upstream.faceSourceSha256);
 for(const entry of manifest.entries){
  const route='/ui/glass/'+entry.output.path.split('/').at(-1);
  assert.equal((await f.fetch(route,{},false)).status,401);
  const r=await f.fetch(route);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/webp');assert.equal(r.headers.get('cache-control'),'private, no-store');
  assert.match(r.headers.get('content-security-policy'),/img-src 'self';/);
  const data=Buffer.from(await r.arrayBuffer());assert.equal(data.length,entry.output.bytes);assert.equal(digest(data),entry.output.sha256);assert.equal(data.subarray(8,12).toString(),'WEBP');
  if(entry.region.startsWith('primary-')&&entry.region!=='primary-brand')assert.deepEqual(data,readFileSync(new URL('../../public/icons/glass/v1/'+entry.output.path.split('/').at(-1),import.meta.url)),'exact same canonical public/Studio app accent plate');if(entry.region==='primary-brand'){assert.equal(entry.sourceTexture.sheen,.36);assert.equal(entry.sourceTexture.tint.alpha,entry.theme==='dark'?.96:.94);assert.ok(entry.sourceTexture.tint.color[2]>entry.sourceTexture.tint.color[1]&&entry.sourceTexture.tint.color[1]>entry.sourceTexture.tint.color[0],'shared native-inspired blue pigment')}
  if(entry.region.startsWith('primary-')){
   assert.equal(entry.sourceTexture.opticalDark,entry.theme==='dark','tinted material uses actual theme optics');
   assert.ok(entry.sourceTexture.tint.alpha>0&&entry.sourceTexture.tint.alpha<1,'explicit genuine shader tint parameter');
   assert.equal(entry.sourceTexture.tint.color.length,3);
   const {data:rgba,info}=await sharp(data).ensureAlpha().raw().toBuffer({resolveWithObject:true});
   assert.equal(digest(rgba),entry.output.pixelSha256);
   const text=lum([255,255,255]);
   for(let y=20;y<info.height-20;y++)for(let x=44;x<info.width-44;x++){
    const i=(y*info.width+x)*4,backdrop=lum([...rgba.subarray(i,i+3)]);
    assert.equal(rgba[i+3],255,'label-safe plate remains fully private opaque');
    assert.ok((Math.max(text,backdrop)+.05)/(Math.min(text,backdrop)+.05)>=4.5,'actual tinted material label contrast '+route);
   }
   const at=y=>[...rgba.subarray((y*info.width+Math.floor(info.width/2))*4,(y*info.width+Math.floor(info.width/2))*4+4)],edge=at(0),body=at(Math.floor(info.height/2)),bg=entry.theme==='dark'?[25,26,28]:[248,247,244];
   if(entry.theme==='dark'){assert.equal(entry.sourceTexture.sheen,.36,'genuine calibrated dark sheen');const [r,g,b]=body;if(entry.region==='primary-renfo')assert.ok(r>g&&g>b,'retain dark Renfo gold');else assert.ok(b>r&&b>=g,'retain blue/cyan semantic hue')};
   const composite=edge.slice(0,3).map((v,i)=>v*edge[3]/255+bg[i]*(1-edge[3]/255));
   assert.ok((lum(composite)+.05)/(lum(body.slice(0,3))+.05)>=(entry.theme==='dark'?1.5:1.8),'directional rim remains visible on actual theme background '+route);
  }

 }
 assert.equal((await f.fetch('/ui/glass/dark-unknown.webp')).status,404);
 assert.equal((await f.fetch('/ui/glass/light-pill.webp',{method:'POST'})).status,405);
 assert.doesNotMatch(await (await f.fetch('/',{},false)).text(),/\/ui\/glass\//);
});
