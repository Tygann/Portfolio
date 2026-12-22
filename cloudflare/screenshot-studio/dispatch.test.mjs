import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchRequest,dispatchConfigured,runStatusReader,retryUnclaimed,reconcileStatus} from './dispatch.mjs';
const b64=bytes=>Buffer.from(bytes).toString('base64');
const id='a'.repeat(64), owner='Tygann', repo='Portfolio';
async function setup(){
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const privateKey=b64(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
 let calls=[], records=new Map();
 const env={STUDIO_WEBSITE_EXECUTE_ENABLED:'true',STUDIO_APPSTORE_EXECUTE_ENABLED:'true',STUDIO_CAPTURE_EXECUTE_ENABLED:'true',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'345',DISPATCH_PRIVATE_KEY_PKCS8:privateKey,STUDIO_BUCKET:{async put(k,v,o){if(o?.onlyIf&&records.has(k))return null;records.set(k,JSON.parse(v));return {etag:'test'}},async get(k){return records.has(k)?{json:async()=>records.get(k)}:null}}};
 const mock=async (url,options)=>{calls.push({url,options});if(url.endsWith('/access_tokens'))return Response.json({token:'short-lived',permissions:{actions:'write',metadata:'read'},repositories:[{full_name:owner+'/'+repo}]},{status:201});return Response.json({workflow_run_id:1234},{status:200})};
 return {env,calls,records,mock};
}
test('requires a complete, separate app configuration and refuses unknown request identities',async()=>{const {env,mock,calls}=await setup();assert.equal(dispatchConfigured({...env,DISPATCH_PRIVATE_KEY_PKCS8:''}),false);await assert.rejects(dispatchRequest({...env,DISPATCH_PRIVATE_KEY_PKCS8:''},{requestId:id,action:'website'},mock),/not configured/);await assert.rejects(dispatchRequest(env,{requestId:'not-an-id',action:'website'},mock),/Invalid/);assert.equal(calls.length,0)});
test('mints a Portfolio-only installation token and dispatches one exact workflow once',async()=>{const {env,mock,calls}=await setup();const r={requestId:id,action:'website'};assert.equal((await dispatchRequest(env,r,mock)).status,'dispatched');assert.equal((await dispatchRequest(env,r,mock)).status,'dispatched');assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[0].options.body),{repositories:['Portfolio'],permissions:{actions:'write'}});assert.match(calls[0].options.headers.authorization,/^Bearer [^.]+\.[^.]+\.[^.]+$/);assert.equal(calls[1].url,'https://api.github.com/repos/Tygann/Portfolio/actions/workflows/screenshot-studio.yml/dispatches');assert.deepEqual(JSON.parse(calls[1].options.body),{ref:'main',inputs:{request_id:id,execute:'true'}});assert.equal(calls[1].options.headers.authorization,'Bearer short-lived')});
test('refuses excessive installation permissions and records dispatch failure without exposing token',async()=>{const {env,records}=await setup();const mock=async()=>Response.json({token:'secret',permissions:{actions:'write',contents:'write',metadata:'read'}});const res=await dispatchRequest(env,{requestId:id,action:'appstore'},mock);assert.equal(res.status,'dispatch-failed');assert.doesNotMatch(JSON.stringify([...records.values()]),/secret/);});
test('capture requests use a strict UUID and rejected dispatch is not silently retried',async()=>{const {env,calls}=await setup();const mock=async(url,options)=>{calls.push(url);return new Response('denied',{status:403})};const r={requestId:'12345678-1234-4234-9234-123456789abc',action:'capture'};assert.equal((await dispatchRequest(env,r,mock)).status,'dispatch-failed');assert.equal((await dispatchRequest(env,r,mock)).status,'dispatch-failed');assert.equal(calls.length,1)});

test('legacy execute flag cannot expand action-specific permission',async()=>{const {env,mock,calls}=await setup();const disabled=await dispatchRequest({...env,STUDIO_EXECUTE_ENABLED:'true',STUDIO_APPSTORE_EXECUTE_ENABLED:'false'},{requestId:id,action:'appstore'},mock);assert.equal(disabled.status,'disabled');assert.equal(calls.length,0)});

test('disabled action does not create a dispatch lease and a later exact enable can start it',async()=>{const {env,calls,records,mock}=await setup();const r={requestId:id,action:'website'};assert.equal((await dispatchRequest({...env,STUDIO_WEBSITE_EXECUTE_ENABLED:'false',STUDIO_EXECUTE_ENABLED:'true'},r,mock)).status,'disabled');assert.equal(records.size,0);assert.equal(calls.length,0);assert.equal((await dispatchRequest(env,r,mock)).runId,'1234');assert.equal(calls.length,2);});
test('smoke UUID uses a separate lease, no live input or delivery approval',async()=>{const {env,calls,mock,records}=await setup();const r={requestId:'12345678-1234-4234-9234-123456789abc',action:'smoke'};const result=await dispatchRequest({...env,STUDIO_SMOKE_ENABLED:'true'},r,mock);assert.equal(result.runId,'1234');assert.deepEqual(JSON.parse(calls[1].options.body),{ref:'main',inputs:{request_id:r.requestId,smoke:'true',execute:'false'}});assert.deepEqual([...records.keys()],['studio/smoke/'+r.requestId+'/dispatch.json']);});
test('dispatch response without verifiable run identity remains explicitly uncertain and unrepeated',async()=>{const {env,calls,mock}=await setup();const bad=async(url,options)=>url.endsWith('/access_tokens')?mock(url,options):new Response('{}',{status:200});const r={requestId:id,action:'website'};assert.equal((await dispatchRequest(env,r,bad)).status,'dispatched-unverified');assert.equal((await dispatchRequest(env,r,bad)).status,'dispatched-unverified');assert.equal(calls.length,1);});

test('status lookup scopes GitHub token read-only and verifies exact run identity',async()=>{const {env,calls}=await setup();const r={requestId:id,action:'website'},dispatch={requestId:id,runId:'1234',status:'dispatched'};
 const run={id:1234,run_attempt:2,repository:{full_name:'Tygann/Portfolio'},path:'.github/workflows/screenshot-studio.yml@main',event:'workflow_dispatch',head_branch:'main',status:'completed',conclusion:'cancelled'};
 let wrong=false;
 const fetcher=async(url,opts)=>{calls.push({url,opts});return url.endsWith('/access_tokens')?Response.json({token:'read-token',permissions:{actions:'read',metadata:'read'},repositories:[{full_name:'Tygann/Portfolio'}]}):Response.json(wrong?{...run,head_branch:'other'}:run)};
 const get=runStatusReader(env,fetcher);assert.equal((await get(dispatch)).conclusion,'cancelled');assert.deepEqual(JSON.parse(calls[0].opts.body),{repositories:['Portfolio'],permissions:{actions:'read'}});wrong=true;assert.equal(await get(dispatch),null);assert.equal(calls.filter(c=>c.url.endsWith('/access_tokens')).length,1);
});
test('explicit retry reuses exact unclaimed canceled run, and locks attempts atomically',async()=>{const {env,calls,records,mock}=await setup();env.STUDIO_DISPATCH_ENABLED='true';const r={requestId:id,action:'website'},dispatch={status:'dispatched',requestId:id,runId:'1234'};
 const run={id:1234,run_attempt:1,repository:{full_name:'Tygann/Portfolio'},path:'.github/workflows/screenshot-studio.yml',event:'workflow_dispatch',head_branch:'main',status:'completed',conclusion:'cancelled'};
 const fetcher=async(url,opts)=>url.endsWith('/access_tokens')?mock(url,opts):url.endsWith('/rerun')?(calls.push({url,opts}),new Response(null,{status:201})):Response.json(run);
 const first=await retryUnclaimed(env,r,dispatch,1,fetcher);assert.equal(first.status,'retry-requested');assert.equal((await retryUnclaimed(env,r,dispatch,1,fetcher)).status,'retry-requested');
 assert.equal(calls.filter(c=>c.url.endsWith('/rerun')).length,1);
 assert.equal((await retryUnclaimed(env,r,dispatch,2,fetcher)).status,'not-retryable');
 records.set('studio/results/'+id+'/claim.json',{status:'running'});assert.equal((await retryUnclaimed(env,r,dispatch,1,fetcher)).status,'not-retryable');assert.equal(calls.filter(c=>c.url.endsWith('/rerun')).length,1);
});
test('reconciliation never retries completed claimed or unknown outcomes',async()=>{const dispatch={status:'dispatched',runId:'1234'},run={runAttempt:1,status:'completed',conclusion:'cancelled'};
 assert.equal(reconcileStatus(dispatch,run,null,false).status,'retryable');
 assert.equal(reconcileStatus(dispatch,run,null,true).status,'needs-review');
 assert.equal(reconcileStatus(dispatch,{...run,conclusion:'success'},null,false).status,'needs-review');
 assert.equal(reconcileStatus(dispatch,null,null,false).status,'dispatched');
 assert.equal(reconcileStatus(dispatch,run,{status:'complete',runId:'1234'},true).status,'complete');
 assert.equal(reconcileStatus(dispatch,run,{status:'complete',runId:'5678'},true).status,'needs-review');
});
