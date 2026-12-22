import test from 'node:test';
import assert from 'node:assert/strict';
import {importRoute,canonical,sha256} from './import.mjs';
const host='https://screenshots.tylerkeegan.com';
const data=new TextEncoder().encode('test');
const files=[];
for(const [name,gallery] of [['iPhone 18 Pro','iphone'],['iPhone Duo','duo'],['iPad Pro 13-inch M5','ipad']])for(let n=1;n<=5;n++)files.push({path:'App Store/'+name+'/'+String(n).padStart(2,'0')+'-scene.png',kind:'store',gallery,order:n,sha256:await sha256(data),bytes:4});
for(let n=1;n<=30;n++)files.push({path:'Website/Responsive exports/'+n+'.webp',kind:'website-responsive',sha256:await sha256(data),bytes:4});
for(let n=1;n<=10;n++)files.push({path:'Website/Portfolio replacements/iwatch/screens/'+n+'.webp',kind:'website-replacement',sha256:await sha256(data),bytes:4});
for(const type of ['App-Store','Website'])files.push({path:'iWatch-'+type+'-Comparison.jpg',kind:'comparison',sha256:await sha256(data),bytes:4});
for(let n=1;n<=4;n++)files.push({path:'iWatch-'+n+'.zip',kind:'zip',sha256:await sha256(data),bytes:4});
const raw={schemaVersion:1,app:'iwatch',createdAt:'2026-12-22T00:00:00Z',files};
const m={...raw,batchId:await sha256(canonical(raw))}, text=canonical(m);
const digest=await sha256(text);
class Bucket {
 constructor(){this.map=new Map}
 async get(k){const o=this.map.get(k);return o?{...o,text:async()=>new TextDecoder().decode(o.bytes),arrayBuffer:async()=>o.bytes.buffer}:null}
 async head(k){return this.map.get(k)||null}
 async put(k,value,opts){if(opts?.onlyIf&&this.map.has(k))return null;const bytes=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value);this.map.set(k,{bytes,size:bytes.byteLength,customMetadata:opts?.customMetadata});return {}}
}
function setup(){const env={STUDIO_BUCKET:new Bucket};const req=(path,method,body,origin=host)=>importRoute(new Request(host+path,{method,body,headers:{origin,'content-type':method==='PUT'?'application/octet-stream':'application/json','x-studio-manifest-sha256':digest}}),env);return {env,req}}
test('commit only after all verified files exist, reject changes and traversal',async()=>{
 const {env,req}=setup();const base='/api/imports/iwatch/'+m.batchId;
 assert.equal((await req('/api/imports','POST',text,'https://evil.test')).status,403);
 assert.equal((await req('/api/imports','POST',text)).status,201);
 assert.equal((await req(base+'/commit','POST','{}')).status,409);
 assert.equal((await req(base+'/files/'+encodeURIComponent(files[0].path),'PUT','evil')).status,409);
 assert.equal((await req(base+'/files/'+encodeURIComponent('../approved/secret'),'PUT',data)).status,404);
 for(const f of files)assert.equal((await req(base+'/files/'+encodeURIComponent(f.path),'PUT',data)).status,201);
 assert.equal((await req(base+'/commit','POST','{}')).status,201);
 assert.equal(await (await env.STUDIO_BUCKET.get('studio/batches/iwatch/'+m.batchId+'/manifest.json')).text(),text);
});
test('wrong identity manifest or unexpected paths cannot begin import',async()=>{
 const {req}=setup();assert.equal((await req('/api/imports','POST',canonical({...m,batchId:'a'.repeat(64)}))).status,400);
 const evil={...raw,files:[...files.slice(1),{...files[0],path:'Native evidence/private.png'}]};const evilM={...evil,batchId:await sha256(canonical(evil))};
 assert.equal((await req('/api/imports','POST',canonical(evilM))).status,400);
});
