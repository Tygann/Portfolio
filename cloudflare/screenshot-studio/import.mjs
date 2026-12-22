// Authenticated bootstrap/import. The main router authenticates the owner first.
// Only manifest-selected marketing artifacts can be uploaded, and nothing is
// visible to review until every object is verified and the manifest is committed.
const APP_NAMES={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'};
const IMPORT_HEX=/^[a-f0-9]{64}$/;const MAX_FILE=64*1024*1024, MAX_MANIFEST=1024*1024;
const safeHeaders={'cache-control':'private, no-store','content-type':'application/json','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:safeHeaders});
export const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
export const sha256=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof data==='string'?new TextEncoder().encode(data):data)),b=>b.toString(16).padStart(2,'0')).join('');
const stagePath=(app,id)=>'studio/imports/'+app+'/'+id+'/manifest.json';
const storePath=(app,id)=>'studio/batches/'+app+'/'+id;
function allowed(f,app){
 const p=f.path;if(typeof p!=='string'||p.length>300||p.split('/').some(x=>!x||x==='.'||x==='..'||/[\\\x00-\x1f\x7f]/.test(x))||!IMPORT_HEX.test(f.sha256)||!Number.isInteger(f.bytes)||f.bytes<=0||f.bytes>MAX_FILE)return false;
 if(f.kind==='store'){const group={iphone:'iPhone 18 Pro',duo:'iPhone Duo',ipad:'iPad Pro 13-inch M5'}[f.gallery];return !!group&&Number.isInteger(f.order)&&f.order>=1&&f.order<=5&&p.startsWith('App Store/'+group+'/'+String(f.order).padStart(2,'0')+'-')&&p.split('/').length===3&&p.endsWith('.png')}
 if(f.kind==='website-responsive')return p.startsWith('Website/Responsive exports/')&&p.endsWith('.webp')&&p.split('/').length===3;
 if(f.kind==='website-replacement')return p.startsWith('Website/Portfolio replacements/'+app+'/screens/')&&p.endsWith('.webp')&&p.split('/').length===5;
 if(f.kind==='comparison')return ['App-Store','Website'].some(k=>p===APP_NAMES[app]+'-'+k+'-Comparison.jpg');
 if(f.kind==='zip')return p.startsWith(APP_NAMES[app]+'-')&&p.endsWith('.zip')&&!p.includes('/');
 return false;
}
async function validate(raw){
 try{
 const m=JSON.parse(raw);
 if(!Object.hasOwn(APP_NAMES,m.app)||m.schemaVersion!==1||!IMPORT_HEX.test(m.batchId)||!Number.isFinite(Date.parse(m.createdAt))||!Array.isArray(m.files)||m.files.length>64)return null;
 const copy={...m};delete copy.batchId;if(await sha256(canonical(copy))!==m.batchId||canonical(m)!==raw)return null;
 const paths=new Set();for(const f of m.files){if(!allowed(f,m.app)||paths.has(f.path))return null;paths.add(f.path);}
 const count=kind=>m.files.filter(f=>f.kind===kind).length;
 if(count('store')!==15||count('website-responsive')!==30||count('website-replacement')!==(m.app==='renfo'?8:10)||count('zip')!==4||count('comparison')!==2||!['iphone','duo','ipad'].every(g=>m.files.filter(f=>f.kind==='store'&&f.gallery===g).map(f=>f.order).sort().join(',')==='1,2,3,4,5'))return null;
 return m;
 }catch{return null;}
}
export async function importRoute(request,env){
 const url=new URL(request.url),path=url.pathname;
 if(!path.startsWith('/api/imports'))return null;
 if(request.headers.get('origin')!==url.origin)return json({error:'Invalid request origin'},403);
 const b=env.STUDIO_BUCKET;
 try{
 if(path==='/api/imports'&&request.method==='POST'){
  const size=Number(request.headers.get('content-length'));if(size>MAX_MANIFEST)return json({error:'Manifest too large'},413);
  const raw=await request.text();if(raw.length>MAX_MANIFEST)return json({error:'Manifest too large'},413);
  const m=await validate(raw);if(!m)return json({error:'Invalid review batch manifest'},400);
  const key=stagePath(m.app,m.batchId), obj=await b.put(key,raw,{onlyIf:{etagDoesNotMatch:'*'}});
  if(!obj){const old=await b.get(key);if(!old||await old.text()!==raw)return json({error:'Existing staged manifest differs'},409);}
  return json({app:m.app,batchId:m.batchId,manifestSha256:await sha256(raw)},201);
 }
 const match=path.match(/^\/api\/imports\/(iwatch|homestead|renfo)\/([a-f0-9]{64})\/(commit|files\/(.+))$/);
 if(!match)return json({error:'Unknown import route'},404);
 const [,app,id,action,encoded]=match, st=await b.get(stagePath(app,id));
 if(!st||st.size>MAX_MANIFEST)return json({error:'Import manifest not staged'},409);
 const raw=await st.text(),m=await validate(raw),sha=await sha256(raw);
 if(!m||m.app!==app||m.batchId!==id||request.headers.get('x-studio-manifest-sha256')!==sha)return json({error:'Manifest mismatch'},409);
 if(action==='commit'&&request.method==='POST'){
  for(const f of m.files){const o=await b.head(storePath(app,id)+'/files/'+f.path);if(!o||o.size!==f.bytes||o.customMetadata?.sha256!==f.sha256)return json({error:'Files missing or not verified'},409);}
  const key=storePath(app,id)+'/manifest.json',obj=await b.put(key,raw,{onlyIf:{etagDoesNotMatch:'*'}});
  if(!obj){const old=await b.get(key);if(!old||await old.text()!==raw)return json({error:'Completed manifest differs'},409);}
  return json({app,batchId:id,manifestSha256:sha,files:m.files.length},201);
 }
 if(encoded&&request.method==='PUT'){
  let p;try{p=decodeURIComponent(encoded)}catch{return json({error:'Invalid path'},404)}
  const f=m.files.find(x=>x.path===p);if(!f)return json({error:'Unlisted file'},404);
  const declared=Number(request.headers.get('content-length'));if(declared>f.bytes)return json({error:'File larger than manifest'},413);
  const bytes=await request.arrayBuffer();if(bytes.byteLength!==f.bytes||await sha256(bytes)!==f.sha256)return json({error:'File digest mismatch'},409);
  const key=storePath(app,id)+'/files/'+p;
  const obj=await b.put(key,bytes,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{sha256:f.sha256}});
  if(!obj){const old=await b.get(key);if(!old||old.size!==f.bytes||await sha256(await old.arrayBuffer())!==f.sha256)return json({error:'Existing object differs'},409);
    if(old.customMetadata?.sha256!==f.sha256){await b.put(key,bytes,{customMetadata:{sha256:f.sha256}});}
  }
  return json({path:p,sha256:f.sha256},201);
 }
 return json({error:'Method not allowed'},405);
 }catch{return json({error:'Import could not be completed'},503);}
}
