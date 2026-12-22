import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import worker from './worker.mjs';
const originalFetch=globalThis.fetch;globalThis.fetch=(request,options)=>String(request?.url||request).startsWith('https://tylerkeegan.com/icons/')?Promise.resolve(new Response('offline',{status:503})):originalFetch(request,options);
import {issueSession} from './auth.mjs';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const id='a'.repeat(64), digest='b'.repeat(64);
function fixture(app) {
 const files=[];for(const [k,n] of [['comparison',2],['website-responsive',30],['website-replacement',app==='renfo'?8:10],['zip',4]])for(let i=1;i<=n;i++)files.push({path:k+'-'+i+(k==='zip'?'.zip':k==='comparison'?'.jpg':'.webp'),sha256:digest,bytes:3,kind:k});
 for(const gallery of ['iphone','duo','ipad'])for(let i=1;i<=5;i++)files.push({path:gallery+'/'+i+'.png',sha256:digest,bytes:3,kind:'store',order:i,gallery});
 return {schemaVersion:1,app,batchId:id,createdAt:'2026-12-22T00:00:00Z',files};
}
test('desktop and mobile: review before queueing a delivery',async()=>{
 const map=new Map();for(const app of ['iwatch','homestead','renfo']){if(process.env.STUDIO_VISUAL_BATCHES){const name={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'}[app];const root=path.join(process.env.STUDIO_VISUAL_BATCHES,name);const m=JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));map.set('studio/batches/'+app+'/'+m.batchId+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>f.kind==='comparison'))map.set('studio/batches/'+app+'/'+m.batchId+'/files/'+f.path,readFileSync(path.join(root,f.path)));}else map.set('studio/batches/'+app+'/'+id+'/manifest.json',JSON.stringify(fixture(app)));}
 // Synthetic capture history only; no remote state or delivery.
 const captureId='f'.repeat(64);
 map.set('studio/requests/'+captureId+'.json',JSON.stringify({schemaVersion:1,requestId:captureId,app:'iwatch',action:'capture',status:'queued',requestedAt:'2026-12-22T00:04:00Z'}));
 const env={STUDIO_HOST:'studio.example.test',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_OWNER_ID:'123',STUDIO_SESSION_KEY:'a'.repeat(64),STUDIO_BUCKET:{get:async k=>map.has(k)?{size:Buffer.byteLength(map.get(k)),text:async()=>map.get(k).toString(),body:map.get(k)}:null,put:async(k,v,o)=>{if(o?.onlyIf&&map.has(k))return null;map.set(k,v);return {}},list:async({prefix})=>({truncated:false,objects:[...map.keys()].filter(x=>x.startsWith(prefix)).map(key=>({key}))})}};
 const session=(await issueSession(env)).split(';')[0];const ctx={};
 const server=http.createServer(async(req,res)=>{const parts=[];for await(const chunk of req)parts.push(chunk);const r=await worker.fetch(new Request('https://'+env.STUDIO_HOST+req.url,{method:req.method,headers:{...req.headers,cookie:session,...(req.headers.origin?{origin:'https://'+env.STUDIO_HOST}:{})},body:parts.length?Buffer.concat(parts):undefined}),env,ctx);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try {browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:'+server.address().port);await page.getByRole('heading',{name:'iWatch',exact:true}).waitFor();await page.getByRole('heading',{name:'Homestead',exact:true}).waitFor();await page.getByRole('heading',{name:'Renfo',exact:true}).waitFor();
 assert.equal(await page.locator('#apps a').count(),4);
 assert.equal(await page.getByRole('heading',{name:'Marketing Screenshots'}).count(),1);
 assert.equal(await page.getByRole('heading',{name:'All Apps'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Sign Out'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Import Batch'}).count(),1);
 assert.equal(await page.getByText('Private',{exact:true}).count(),0);
 assert.equal(await page.locator('.brand img').count(),1);await page.locator('.brand img').evaluate(i=>i.decode());
 assert.equal(await page.locator('article.card').count(),3);
 assert.equal(await page.getByRole('link',{name:/Open (iWatch|Homestead|Renfo)/}).count(),0);
 assert.equal(await page.locator('article.card').filter({has:page.getByRole('heading',{name:'iWatch',exact:true})}).getByText('Action Disabled',{exact:true}).count(),1);
 assert.equal(await page.locator('article.card').filter({has:page.getByRole('heading',{name:'Homestead',exact:true})}).getByText('Action Disabled',{exact:true}).count(),0);
 assert.equal(await page.locator('details.troubleshooting').getAttribute('open'),null);
 assert.equal(await page.getByRole('link',{name:'All',exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await page.locator('#importButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(52, 95, 145)');
 assert.equal(await page.locator('#apps a img').count(),3);await page.locator('#apps a img').evaluateAll(imgs=>Promise.all(imgs.map(im=>im.decode())));assert.equal(await page.getByRole('link',{name:'All',exact:true}).locator('img').count(),0);if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-desktop.png',fullPage:true});}await page.getByRole('link',{name:'Homestead',exact:true}).click();await page.getByRole('button',{name:'Approve Batch'}).waitFor();assert.equal(await page.getByRole('link',{name:'Homestead',exact:true}).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(21, 96, 200)');assert.equal(await page.getByRole('button',{name:'Publish Website'}).isDisabled(),true);await page.getByRole('button',{name:'Approve Batch'}).click();await page.getByRole('button',{name:'Publish Website'}).click();await page.locator('article.card .activity').getByText('Action Disabled',{exact:true}).waitFor();
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,2);assert.match(await page.locator('#status').innerText(),/disabled/);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-mobile.png',fullPage:true});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:800});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-desktop.png',fullPage:true});}
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
