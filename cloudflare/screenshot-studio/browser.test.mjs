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
 const files=[];for(const [k,n] of [['comparison',2],['website-responsive',30],['website-replacement',app==='renfo'?8:10],['zip',4]])for(let i=1;i<=n;i++)files.push({path:k==='comparison'?(i===1?'App-Store-Comparison.jpg':'Website-Comparison.jpg'):k+'-'+i+(k==='zip'?'.zip':'.webp'),sha256:digest,bytes:3,kind:k});
 for(const gallery of ['iphone','duo','ipad'])for(let i=1;i<=5;i++)files.push({path:gallery+'/'+i+'.png',sha256:digest,bytes:3,kind:'store',order:i,gallery});
 return {schemaVersion:1,app,batchId:id,createdAt:'2026-12-22T00:00:00Z',files};
}
test('desktop and mobile: review before queueing a delivery',async()=>{
 const map=new Map();for(const app of ['iwatch','homestead','renfo']){if(process.env.STUDIO_VISUAL_BATCHES){const name={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'}[app];const root=path.join(process.env.STUDIO_VISUAL_BATCHES,name);const m=JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));map.set('studio/batches/'+app+'/'+m.batchId+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>f.kind==='comparison'))map.set('studio/batches/'+app+'/'+m.batchId+'/files/'+f.path,readFileSync(path.join(root,f.path)));}else map.set('studio/batches/'+app+'/'+id+'/manifest.json',JSON.stringify(fixture(app)));}
 // Synthetic capture history only; no remote state or delivery.
 const captureId='f'.repeat(64);
 map.set('studio/requests/'+captureId+'.json',JSON.stringify({schemaVersion:1,requestId:captureId,app:'iwatch',action:'capture',status:'queued',requestedAt:'2026-12-22T07:04:00Z'}));
 const completeId='c'.repeat(64),runningId='d'.repeat(64);
 for(const [requestId,app,requestedAt,status] of [[completeId,'iwatch','2026-12-21T20:00:00Z','complete'],[runningId,'renfo','2026-12-22T08:00:00Z','running']]){
   map.set('studio/requests/'+requestId+'.json',JSON.stringify({schemaVersion:1,requestId,app,action:'capture',status:'queued',requestedAt}));
   const claim={schemaVersion:1,requestId,app,action:'capture',runId:'9123',updatedAt:requestedAt,status:'running'};
   map.set('studio/results/'+requestId+'/claim.json',JSON.stringify(claim));
   if(status==='complete')map.set('studio/results/'+requestId+'/terminal.json',JSON.stringify({...claim,status}));
 }
 const env={STUDIO_HOST:'studio.example.test',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_OWNER_ID:'123',STUDIO_SESSION_KEY:'a'.repeat(64),STUDIO_BUCKET:{get:async k=>map.has(k)?{size:Buffer.byteLength(map.get(k)),text:async()=>map.get(k).toString(),body:map.get(k)}:null,put:async(k,v,o)=>{if(o?.onlyIf&&map.has(k))return null;map.set(k,v);return {}},list:async({prefix})=>({truncated:false,objects:[...map.keys()].filter(x=>x.startsWith(prefix)).map(key=>({key}))})}};
 const session=(await issueSession(env)).split(';')[0];const ctx={};
 const server=http.createServer(async(req,res)=>{const parts=[];for await(const chunk of req)parts.push(chunk);const r=await worker.fetch(new Request('https://'+env.STUDIO_HOST+req.url,{method:req.method,headers:{...req.headers,cookie:session,...(req.headers.origin?{origin:'https://'+env.STUDIO_HOST}:{})},body:parts.length?Buffer.concat(parts):undefined}),env,ctx);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try {browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('article.card').getByRole('heading',{name:'iWatch',exact:true}).waitFor();await page.locator('article.card').getByRole('heading',{name:'Homestead',exact:true}).waitFor();await page.locator('article.card').getByRole('heading',{name:'Renfo',exact:true}).waitFor();
 assert.equal(await page.locator('#apps a').count(),4);
 assert.equal(await page.getByRole('heading',{name:'Batches'}).count(),1);
 assert.equal(await page.getByRole('heading',{name:'All Apps'}).count(),0);assert.equal(await page.getByText('Review and deliver screenshots for your apps.',{exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Sign Out'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'New Batch',exact:true}).count(),1);
 const more=page.getByRole('button',{name:'More Actions'});
 assert.equal(await more.getAttribute('aria-expanded'),'false');
 await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');
 assert.equal(await page.getByRole('button',{name:'Import Batch'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Workflow Status',exact:true}).count(),1);
 await page.keyboard.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');
 assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 const requestsBefore=[...map.keys()].filter(k=>k.startsWith('studio/requests/')).length;
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 const workflows=page.getByRole('dialog',{name:'Workflow Status',exact:true});
 await workflows.waitFor();await workflows.getByRole('heading',{name:'iWatch'}).waitFor();
 assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),1);
 assert.equal(await workflows.getByText('Capturing',{exact:true}).count(),1);
 assert.equal(await workflows.getByText('Batch Created',{exact:true}).count(),1);
 assert.equal(await workflows.getByText('Not Started',{exact:true}).count(),1);
 assert.equal(await workflows.getByRole('button',{name:'Verify Workflow'}).count(),0);
 assert.equal(await workflows.getByText('Tracks new batches and delivery requests. Viewing status does not start a workflow.',{exact:true}).count(),1);
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,requestsBefore);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/workflow-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/workflow-mobile.png'});await page.setViewportSize({width:1280,height:800});}
 await page.keyboard.press('Escape');assert.equal(await workflows.isVisible(),false);assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 assert.equal(await page.locator('#apps').evaluate(e=>getComputedStyle(e).borderBottomWidth),'0px');
 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 const picker=page.getByRole('dialog',{name:'New Batch'});
 await picker.waitFor();
 assert.equal(await picker.getByRole('checkbox').count(),3);
 assert.equal(await picker.locator('input:checked').count(),0);
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 await picker.getByRole('checkbox',{name:'Homestead'}).check();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 assert.equal(await picker.getByText('Cloud capture is not enabled yet.',{exact:true}).count(),1);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/picker-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/picker-mobile.png'});await page.setViewportSize({width:1280,height:800});}
 await picker.getByRole('button',{name:'Cancel'}).click();
 assert.equal(await picker.isVisible(),false);
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,3);

 assert.equal(await page.getByText('Private',{exact:true}).count(),0);
 assert.equal(await page.locator('.brand img').count(),1);await page.locator('.brand img').evaluate(i=>i.decode());
 assert.equal(await page.locator('article.card').count(),3);
 assert.equal(await page.getByRole('link',{name:/Open (iWatch|Homestead|Renfo)/}).count(),0);
 assert.equal(await page.locator('article.card .activity').count(),0);
 const iw=page.locator('.app-group').filter({has:page.getByRole('heading',{name:'iWatch',exact:true})});
 const ren=page.locator('.app-group').filter({has:page.getByRole('heading',{name:'Renfo',exact:true})});
 assert.equal(await iw.locator('article.card .badge').innerText(),'Awaiting Approval');
 assert.equal(await iw.locator('.incoming-batch .badge').innerText(),'Not Started');
 assert.equal(await iw.locator('.incoming-batch .row h2').innerText(),'iWatch');
 assert.equal(await iw.locator('.incoming-batch .row img').getAttribute('src'),await iw.locator('article.card .row img').getAttribute('src'));
 assert.equal(await iw.locator('.incoming-batch .row time').count(),1);
 assert.equal(await iw.locator('.incoming-batch .incoming-description').getByText('New Batch',{exact:true}).count(),1);
 assert.equal(await iw.locator('.incoming-batch .row .badge').count(),1);
 assert.ok(await iw.locator('.card').first().evaluate(e=>e.classList.contains('incoming-batch')));
 assert.equal(await iw.locator('article.card .row .badge').count(),1);
 assert.equal(await iw.locator('.incoming-batch').getByText('Cloud capture was not enabled when this batch was requested.',{exact:true}).count(),1);
 assert.equal(await ren.locator('.incoming-batch .badge').innerText(),'Capturing');
 assert.equal(await ren.locator('.incoming-batch .row h2').innerText(),'Renfo');
 assert.equal(await ren.locator('.incoming-batch').getByText('The workflow is running. Images will appear once the batch is verified.',{exact:true}).count(),1);
 await iw.locator('.incoming-batch').getByRole('button',{name:'View Workflow Status'}).click();
 await workflows.getByRole('heading',{name:'iWatch'}).waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);await workflows.getByRole('button',{name:'Close'}).click();
 assert.equal(await page.locator('.incoming-batch').count(),2);
 assert.equal(await page.locator('figure figcaption').count(),6);
 assert.deepEqual(await page.locator('figure figcaption').allTextContents(),['App Store','Website','App Store','Website','App Store','Website']);
 assert.equal(await page.locator('figure a figcaption').count(),0);
 assert.ok((await page.locator('figure a').first().getAttribute('href')).startsWith('/api/assets/iwatch/'));
 assert.notEqual(await page.locator('figure a').nth(0).getAttribute('href'),await page.locator('figure a').nth(1).getAttribute('href'));
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({requests:[{app:'iwatch',action:'capture',requestId:'fake',requestedAt:'2026-12-22T09:00:00Z',status:'needs-review',githubConclusion:'cancelled',runId:'123',retryAllowed:false}]})})});
 await page.reload();await page.getByText('Interrupted',{exact:true}).first().waitFor();
 const stopped=page.locator('.incoming-batch');assert.equal(await stopped.getByText('The workflow was canceled before a reviewable batch was confirmed.',{exact:true}).count(),1);
 assert.equal(await stopped.getByRole('button',{name:'View Workflow Status'}).count(),1);
 assert.equal(await stopped.getByText('Screenshots captured',{exact:false}).count(),0);
 await page.unroute('**/api/requests');await page.reload();await page.locator('.incoming-batch').first().waitFor();
 await page.getByRole('link',{name:'iWatch',exact:true}).click();
 await page.locator('.incoming-batch').waitFor();
 assert.ok(await page.locator('#batches>.card').first().evaluate(e=>e.classList.contains('incoming-batch')));
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'iWatch'}).waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);await workflows.getByRole('button',{name:'Close'}).click();assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 assert.equal(await picker.getByRole('checkbox',{name:'iWatch'}).isChecked(),true);
 assert.equal(await picker.locator('input:checked').count(),1);
 await picker.getByRole('button',{name:'Cancel'}).click();
 assert.equal(await page.locator('.incoming-batch .badge').innerText(),'Not Started');
 assert.equal(await page.locator('article.card .activity').count(),0);
 assert.equal(await page.locator('article.card .badge').innerText(),'Awaiting Approval');
 assert.deepEqual(await page.locator('figure figcaption').allTextContents(),['App Store','Website']);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/incoming-detail-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/incoming-detail-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:800});}
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('.incoming-batch').first().waitFor();
 assert.equal(await page.locator('details.troubleshooting').count(),0);
 assert.equal(await page.getByRole('link',{name:'All',exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await page.locator('#capture').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(52, 95, 145)');
 assert.equal(await page.locator('#moreButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
 assert.equal(await page.locator('#apps a img').count(),3);await page.locator('#apps a img').evaluateAll(imgs=>Promise.all(imgs.map(im=>im.decode())));assert.equal(await page.getByRole('link',{name:'All',exact:true}).locator('img').count(),0);if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-desktop.png',fullPage:true});}await page.getByRole('link',{name:'Homestead',exact:true}).click();await page.getByRole('button',{name:'Approve Batch'}).waitFor();assert.equal(await page.getByRole('link',{name:'Homestead',exact:true}).evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(21, 96, 200)');assert.equal(await page.getByRole('button',{name:'Publish Website'}).isDisabled(),true);await page.getByRole('button',{name:'Approve Batch'}).click();await page.getByRole('button',{name:'Publish Website'}).click();await page.locator('article.card .activity').getByText('Action Disabled',{exact:true}).waitFor();
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,4);assert.match(await page.locator('#status').innerText(),/disabled/);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
 // Mock an explicitly configured capture-ready page only. Every POST is intercepted before the Worker can see it.
 const sent=[];
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='POST')return route.continue();sent.push(route.request().postDataJSON());return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({dispatchStatus:'dispatched'})})});
 Object.assign(env,{STUDIO_DISPATCH_ENABLED:'true',STUDIO_CAPTURE_EXECUTE_ENABLED:'true',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('article.card').getByRole('heading',{name:'iWatch',exact:true}).waitFor();
 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 await picker.getByRole('checkbox',{name:'iWatch'}).check();await picker.getByRole('checkbox',{name:'Renfo'}).check();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),false);
 await picker.getByRole('button',{name:'Start Capture'}).click();await picker.waitFor({state:'hidden'});
 assert.deepEqual(sent,[{app:'iwatch',action:'capture'},{app:'renfo',action:'capture'}]);assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,4);
 assert.deepEqual(errors,[]);
 // Smoke UI proof: fake configuration and intercept all smoke requests before the Worker.
 Object.assign(env,{STUDIO_CAPTURE_EXECUTE_ENABLED:'false',STUDIO_SMOKE_ENABLED:'true'});
 const smokeId='12345678-abcd-4abc-8abc-123456789abc';let smokePosts=0;
 await page.route(/\/api\/smoke(?:\/[^?]+)?$/,async route=>{if(route.request().method()==='POST'){smokePosts++;assert.deepEqual(route.request().postDataJSON(),{});return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({requestId:smokeId,status:'dispatched',runId:'99'})})}return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({dispatch:{requestId:smokeId,status:'dispatched',runId:'99'},result:{status:'verified'}})})});
 await page.reload();await page.getByRole('heading',{name:'Batches',exact:true}).waitFor();
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 await workflows.getByRole('button',{name:'Verify Workflow'}).click();
 await workflows.getByText('Connection Check',{exact:true}).waitFor();
 assert.equal(smokePosts,1);assert.equal(await workflows.getByText('Verification 99',{exact:true}).count(),0);
 await workflows.getByRole('button',{name:'Refresh Verification'}).click();await workflows.getByText('Verified',{exact:true}).waitFor();
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/smoke/')).length,0);
 await workflows.getByRole('button',{name:'Close'}).click();
 assert.deepEqual(errors,[]);if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-mobile.png',fullPage:true});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:800});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-desktop.png',fullPage:true});}
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});
