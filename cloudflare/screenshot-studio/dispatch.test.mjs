import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchRequest,dispatchConfigured} from './dispatch.mjs';
const b64=bytes=>Buffer.from(bytes).toString('base64');
const id='a'.repeat(64), owner='Tygann', repo='Portfolio';
async function setup(){
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const privateKey=b64(await crypto.subtle.exportKey('pkcs8',pair.privateKey));
 let calls=[], records=new Map();
 const env={DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'345',DISPATCH_PRIVATE_KEY_PKCS8:privateKey,STUDIO_BUCKET:{async put(k,v,o){if(o?.onlyIf&&records.has(k))return null;records.set(k,JSON.parse(v));return {etag:'test'}},async get(k){return records.has(k)?{json:async()=>records.get(k)}:null}}};
 const mock=async (url,options)=>{calls.push({url,options});if(url.endsWith('/access_tokens'))return Response.json({token:'short-lived',permissions:{actions:'write',metadata:'read'},repositories:[{full_name:owner+'/'+repo}]},{status:201});return new Response(null,{status:204})};
 return {env,calls,records,mock};
}
test('requires a complete, separate app configuration and refuses unknown request identities',async()=>{const {env,mock,calls}=await setup();assert.equal(dispatchConfigured({...env,DISPATCH_PRIVATE_KEY_PKCS8:''}),false);await assert.rejects(dispatchRequest({...env,DISPATCH_PRIVATE_KEY_PKCS8:''},{requestId:id,action:'website'},mock),/not configured/);await assert.rejects(dispatchRequest(env,{requestId:'not-an-id',action:'website'},mock),/Invalid/);assert.equal(calls.length,0)});
test('mints a Portfolio-only installation token and dispatches one exact workflow once',async()=>{const {env,mock,calls}=await setup();const r={requestId:id,action:'website'};assert.equal((await dispatchRequest(env,r,mock)).status,'dispatched');assert.equal((await dispatchRequest(env,r,mock)).status,'dispatched');assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[0].options.body),{repositories:['Portfolio'],permissions:{actions:'write'}});assert.match(calls[0].options.headers.authorization,/^Bearer [^.]+\.[^.]+\.[^.]+$/);assert.equal(calls[1].url,'https://api.github.com/repos/Tygann/Portfolio/actions/workflows/screenshot-studio.yml/dispatches');assert.deepEqual(JSON.parse(calls[1].options.body),{ref:'main',inputs:{request_id:id}});assert.equal(calls[1].options.headers.authorization,'Bearer short-lived')});
test('refuses excessive installation permissions and records dispatch failure without exposing token',async()=>{const {env,records}=await setup();const mock=async()=>Response.json({token:'secret',permissions:{actions:'write',contents:'write',metadata:'read'}});const res=await dispatchRequest(env,{requestId:id,action:'appstore'},mock);assert.equal(res.status,'dispatch-failed');assert.doesNotMatch(JSON.stringify([...records.values()]),/secret/);});
test('capture requests use a strict UUID and rejected dispatch is not silently retried',async()=>{const {env,calls}=await setup();const mock=async(url,options)=>{calls.push(url);return new Response('denied',{status:403})};const r={requestId:'12345678-1234-4234-9234-123456789abc',action:'capture'};assert.equal((await dispatchRequest(env,r,mock)).status,'dispatch-failed');assert.equal((await dispatchRequest(env,r,mock)).status,'dispatch-failed');assert.equal(calls.length,1)});

test('live execution is disabled unless independently enabled after verification',async()=>{const {env,mock,calls}=await setup();await dispatchRequest({...env,STUDIO_EXECUTE_ENABLED:'true'},{requestId:id,action:'website'},mock);assert.deepEqual(JSON.parse(calls[1].options.body),{ref:'main',inputs:{request_id:id,execute:'true'}})});
