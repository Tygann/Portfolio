import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createRequire} from 'node:module';
const {chromium,firefox,webkit}=createRequire(import.meta.url)('playwright');
import worker from './worker.mjs';
const originalFetch=globalThis.fetch;globalThis.fetch=(request,options)=>{const url=String(request?.url||request);if(url==='https://api.github.com/user/123')return Promise.resolve(Response.json({id:123,name:'Verified Owner',login:'verified-owner',avatar_url:'https://evil.test/not-used'}));if(url.startsWith('https://tylerkeegan.com/icons/')||url.startsWith('https://avatars.githubusercontent.com/'))return Promise.resolve(new Response('offline',{status:503}));return originalFetch(request,options)};
import {issueSession} from './auth.mjs';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
const id='a'.repeat(64), digest='b'.repeat(64);
async function assertMainControlSizes(page){
 // The browser updates CSS media queries before JS's matchMedia change handler.
 // Wait for the app's responsive selection state, not an arbitrary delay.
 await page.waitForFunction(()=>{const nav=document.getElementById('apps'),compact=matchMedia('(max-width:680px)').matches;return nav.dataset.compact===String(compact)&&nav.querySelector('[data-app=all] > span:not(.filter-check)').textContent===(compact?'All Apps':'All')});
 const controls=await page.locator('#apps a,#appFilterButton,#capture,#moreButton,#batches .footer button').evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().height>0).map(e=>({label:e.textContent.trim()||e.getAttribute('aria-label'),h:e.getBoundingClientRect().height,w:e.getBoundingClientRect().width,font:getComputedStyle(e).fontSize,pad:getComputedStyle(e).paddingBlockStart,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight})));assert.ok(controls.length>=5);for(const c of controls){assert.equal(c.h,44,c.label+' height');assert.equal(c.font,'15px',c.label+' font');assert.ok(c.scrollWidth<=c.clientWidth+1&&c.scrollHeight<=c.clientHeight+1,c.label+' content fits');if(c.label==='More Actions'){assert.equal(c.w,44);assert.equal(c.pad,'0px')}else assert.equal(c.pad,'8px',c.label+' vertical padding')}}

async function markPixels(page,url){return page.evaluate(async path=>{const img=new Image();img.src=path;document.body.append(img);await img.decode();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,96,96);img.remove();const data=ctx.getImageData(0,0,96,96).data,colors={blue:0,pale:0,transparent:0};for(let i=0;i<data.length;i+=4){const [r,g,b,a]=data.slice(i,i+4);if(a===0)colors.transparent++;if(a>240&&Math.abs(r-52)<=1&&Math.abs(g-95)<=1&&Math.abs(b-145)<=1)colors.blue++;if(a>240&&Math.abs(r-172)<=1&&Math.abs(g-200)<=1&&Math.abs(b-234)<=1)colors.pale++}return colors},url)}

function luminance(rgb){const v=rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return v[0]*.2126+v[1]*.7152+v[2]*.0722}
async function assertBadge(locator,variant){assert.ok((await locator.getAttribute('class')).split(/\s+/).includes('status-'+variant));const {fg,bg}=await locator.evaluate(el=>({fg:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,'status text contrast: '+fg+' on '+bg)}

async function assertGalleryScrollEdges(gallery,page){
 for(const width of [320,390,680]){
  await page.setViewportSize({width,height:844});
  const result=await gallery.evaluate(async g=>{
   const card=g.closest('.card'),tiles=[...g.querySelectorAll('figure')],first=tiles[0],last=tiles.at(-1);
   const measure=()=>{const b=g.getBoundingClientRect(),c=card.getBoundingClientRect();return {left:b.left-c.left,right:c.right-b.right,start:first.getBoundingClientRect().left-b.left,previousRight:first.getBoundingClientRect().right-b.left,end:b.right-last.getBoundingClientRect().right,scroll:g.scrollLeft,max:g.scrollWidth-g.clientWidth,viewport:document.documentElement.scrollWidth<=innerWidth,scrollPadding:getComputedStyle(g).scrollPaddingInlineStart}};
   const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   g.scrollLeft=0;await settle();const start=measure();
   g.scrollLeft=tiles[1].getBoundingClientRect().left-first.getBoundingClientRect().left;await settle();const middle=measure();
   g.scrollLeft=g.scrollWidth;await settle();const end=measure();
   g.scrollLeft=0;await settle();return {start,middle,end};
  });
  for(const stage of [result.start,result.middle,result.end]){assert.ok(stage.left<=1.5&&stage.right<=1.5,'mobile scroll viewport reaches the card border');assert.ok(stage.viewport,'page never scrolls horizontally');assert.equal(stage.scrollPadding,'16px');}
  assert.ok(Math.abs(result.start.start-16)<=1,'first tile preserves the 16px card inset');
  if(width<=390)assert.ok(result.start.max>0,'narrow layouts actually scroll');
  if(result.start.max>0)assert.ok(result.middle.scroll>16&&result.middle.start<0&&result.middle.previousRight>0&&(result.middle.previousRight<16||Math.abs(result.middle.scroll-result.end.max)<=1.5),'previous tile remains visible inside the normal padding at the next snap point '+JSON.stringify({width,result}));
  assert.ok(Math.abs(result.end.end-16)<=1.5,'last tile preserves the 16px card inset');
  assert.ok(Math.abs(result.end.max-result.end.scroll)<=1.5,'last tile reachable at end of scroll');
  if(process.env.STUDIO_VISUAL_OUTPUT&&width===390){await gallery.scrollIntoViewIfNeeded();await gallery.evaluate(g=>g.scrollLeft=g.children[1].getBoundingClientRect().left-g.children[0].getBoundingClientRect().left);await gallery.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/edge-scroll-'+await gallery.getAttribute('data-device')+'.png'});await gallery.evaluate(g=>g.scrollLeft=0)}
 }
 await page.setViewportSize({width:1280,height:800});
 const d=await gallery.evaluate(g=>({pad:g.getBoundingClientRect().left-g.closest('.card').getBoundingClientRect().left,overflow:g.scrollWidth-g.clientWidth}));
 assert.ok(Math.abs(d.pad-25)<=1,'desktop retains the normal card inset');assert.ok(d.overflow<=1,'desktop gallery does not become a scroller');
}

function fixture(app,comparisonBytes) {
 const files=[];for(const [k,n] of [['comparison',2],['website-responsive',30],['website-replacement',app==='renfo'?8:10],['zip',4]])for(let i=1;i<=n;i++)files.push({path:k==='comparison'?(i===1?'App-Store-Comparison.jpg':'Website-Comparison.jpg'):k==='zip'?['Website-Exports.zip','iPad-Pro.zip','iPhone-Duo.zip','iPhone-18-Pro.zip'][i-1]:k==='website-responsive'?'Website/Responsive exports/'+String(Math.floor((i-1)/6)+1).padStart(2,'0')+'-scene-'+(Math.floor((i-1)/3)%2?'light':'dark')+'-'+[360,720,1206][(i-1)%3]+'w.webp':k+'-'+i+'.webp',sha256:digest,bytes:k==='zip'?3:comparisonBytes,kind:k});
 for(const gallery of ['iphone','duo','ipad'])for(let i=1;i<=5;i++)files.push({path:gallery+'/'+String(i).padStart(2,'0')+'-scene'+(gallery==='duo'?([1,3].includes(i)?'-unfolded':'-folded'):'')+'.png',sha256:digest,bytes:comparisonBytes,kind:'store',order:i,gallery});
 return {schemaVersion:1,app,batchId:id,createdAt:'2026-12-22T00:00:00Z',files};
}
test('desktop and mobile: choose and confirm a destination directly',async()=>{
 const mockJpeg=await sharp({create:{width:64,height:64,channels:3,background:'#345f91'}}).jpeg().toBuffer();
 const map=new Map();for(const app of ['iwatch','homestead','renfo']){if(process.env.STUDIO_VISUAL_BATCHES){const name={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'}[app];const root=path.join(process.env.STUDIO_VISUAL_BATCHES,name);const m=JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));map.set('studio/batches/'+app+'/'+m.batchId+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>['comparison','store','website-responsive'].includes(f.kind)))map.set('studio/batches/'+app+'/'+m.batchId+'/files/'+f.path,readFileSync(path.join(root,f.path)));}else{const m=fixture(app,mockJpeg.length);map.set('studio/batches/'+app+'/'+id+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>['comparison','store','website-responsive'].includes(f.kind)))map.set('studio/batches/'+app+'/'+id+'/files/'+f.path,mockJpeg);}}
 const syntheticSymbol=await sharp({create:{width:256,height:256,channels:4,background:'#ffffff'}}).png().toBuffer();
 for(const name of ['iphone.gen3','iphone.duo','ipad.gen2'])map.set('studio/ui/device-symbols/'+name+'.png',process.env.STUDIO_DEVICE_SYMBOLS?readFileSync(path.join(process.env.STUDIO_DEVICE_SYMBOLS,name+'.png')):syntheticSymbol);
 const completedCount=process.env.STUDIO_VISUAL_BATCHES?3:4,iwCompletedCount=completedCount-2;
 if(!process.env.STUDIO_VISUAL_BATCHES){const m={...fixture('iwatch',mockJpeg.length),batchId:'e'.repeat(64),createdAt:'2026-12-20T00:00:00Z'};map.set('studio/batches/iwatch/'+m.batchId+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>['comparison','store','website-responsive'].includes(f.kind)))map.set('studio/batches/iwatch/'+m.batchId+'/files/'+f.path,mockJpeg)}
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
 const env={STUDIO_HOST:'studio.example.test',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_OWNER_ID:'123',STUDIO_SESSION_KEY:'a'.repeat(64),STUDIO_VERSION_METADATA:{tag:'studio-build-61-c32df19'},STUDIO_BUCKET:{get:async k=>map.has(k)?{size:Buffer.byteLength(map.get(k)),text:async()=>map.get(k).toString(),body:map.get(k)}:null,put:async(k,v,o)=>{if(o?.onlyIf&&map.has(k))return null;map.set(k,v);return {}},list:async({prefix})=>({truncated:false,objects:[...map.keys()].filter(x=>x.startsWith(prefix)).map(key=>({key}))})}};
 const session=(await issueSession(env)).split(';')[0];const ctx={};
 const server=http.createServer(async(req,res)=>{const parts=[];for await(const chunk of req)parts.push(chunk);const r=await worker.fetch(new Request('https://'+env.STUDIO_HOST+req.url,{method:req.method,headers:{...req.headers,cookie:session,...(req.headers.origin?{origin:'https://'+env.STUDIO_HOST}:{})},body:parts.length?Buffer.concat(parts):undefined}),env,ctx);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try {browser=process.env.STUDIO_LAYOUT_BROWSER==='firefox'?await firefox.launch():process.env.STUDIO_LAYOUT_BROWSER==='webkit'?await webkit.launch(process.env.STUDIO_WEBKIT_PATH?{executablePath:process.env.STUDIO_WEBKIT_PATH}:{}):await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],assetRequests=new Map();page.on('request',r=>{const u=new URL(r.url());if(u.pathname.startsWith('/api/assets/'))assetRequests.set(u.pathname,(assetRequests.get(u.pathname)||0)+1)});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const foreignRequests=[];page.on('request',r=>{if(new URL(r.url()).origin!=='http://127.0.0.1:'+server.address().port)foreignRequests.push(r.url())});
 await page.addInitScript(()=>{window.__materialCanvasCalls=0;const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...args){window.__materialCanvasCalls++;return original.apply(this,args)}});
 // Controlled test-only scheduling: prove CSS can update before the responsive
 // client callback, so size assertions must wait for the genuine toolbar state.
 await page.addInitScript(()=>{
  window.__holdAppFilterResize=false;window.__heldFilterResize=[];
  const original=window.matchMedia.bind(window);
  window.matchMedia=query=>{
   const result=original(query);
   if(query==='(max-width:680px)'){
    const add=result.addEventListener.bind(result);
    result.addEventListener=(type,listener,options)=>add(type,type==='change'?event=>{
     if(window.__holdAppFilterResize)window.__heldFilterResize.push(()=>listener.call(result,event));
     else listener.call(result,event);
    }:listener,options);
   }
   return result;
  };
 });

 await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('article.card').getByRole('heading',{name:'iWatch',exact:true}).first().waitFor();await page.locator('article.card').getByRole('heading',{name:'Homestead',exact:true}).waitFor();await page.locator('article.card').getByRole('heading',{name:'Renfo',exact:true}).waitFor();
 const fallback=await browser.newPage({viewport:{width:390,height:844}});
 try{
  await fallback.route('**/ui/glass/*',route=>route.abort());
  await fallback.goto('http://127.0.0.1:'+server.address().port);
  await fallback.locator('article.card').first().waitFor();
  assert.equal(await fallback.locator('html').getAttribute('data-glass-ready'),null);
  assert.equal(await fallback.locator('#moreButton').evaluate(e=>getComputedStyle(e,'::before').content),'none');
  await fallback.getByRole('button',{name:'More Actions'}).click();assert.equal(await fallback.locator('#moreMenu').isVisible(),true);await fallback.keyboard.press('Escape');
  assert.equal(await fallback.locator('#moreButton').evaluate(e=>document.activeElement===e),true);
  await fallback.getByRole('button',{name:'More Actions'}).click();await fallback.getByRole('button',{name:'Workflow Status',exact:true}).click();const close=fallback.getByRole('button',{name:'Close Workflow Status'});await close.waitFor();
  assert.equal(await close.evaluate(e=>getComputedStyle(e,'::before').content),'none');assert.notEqual(await close.evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');await fallback.keyboard.press('Escape');assert.equal(await fallback.locator('#moreButton').evaluate(e=>document.activeElement===e),true);
 }finally{await fallback.close()}
 const accentFallback=await browser.newPage({viewport:{width:390,height:844}});
 try{
  await accentFallback.route('**/ui/glass/*-primary-*.webp',route=>route.abort());
  await accentFallback.goto('http://127.0.0.1:'+server.address().port);
  await accentFallback.locator('article.card').first().waitFor();
  await accentFallback.waitForFunction(()=>document.documentElement.dataset.glassReady===document.documentElement.dataset.theme);
  assert.equal(await accentFallback.locator('html').getAttribute('data-accent-glass-ready'),null);
  assert.notEqual(await accentFallback.locator('#capture').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await accentFallback.locator('#capture').evaluate(e=>getComputedStyle(e,'::before').content),'none');
  for(const scheme of ['light','dark']){await accentFallback.emulateMedia({colorScheme:scheme});await accentFallback.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);for(const el of await accentFallback.locator('button.primary:not(:disabled)').all()){if(!await el.isVisible())continue;const p=await el.evaluate(e=>({fg:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor}));assert.equal(p.fg,'rgb(255, 255, 255)');assert.ok(1.05/(luminance(p.bg)+.05)>=4.5,'white primary fallback contrast')}}
 }finally{await accentFallback.close()}

 assert.equal(await page.locator('#apps a').count(),4);
 // Comparison-style header is a separate, neutral surface with the same
 // rounded top edge as its card and readable text in both appearances.
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:844});
  for(const scheme of ['light','dark']){
   await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);
   const headerTops=[];
   for(const app of ['iwatch','homestead','renfo']){
    const card=page.locator('article.card[data-app='+app+']').first(),row=card.locator(':scope > .row');
    const info=await row.evaluate(e=>{const s=getComputedStyle(e);return {image:s.backgroundImage,header:s.backgroundColor,radius:s.borderTopLeftRadius,bottomRadius:s.borderBottomLeftRadius,body:getComputedStyle(e.closest('.card')).backgroundColor,heading:getComputedStyle(e.querySelector('h2')).color,date:getComputedStyle(e.querySelector('.batch-date')).color}});
    const inset=width<=680?'16px':'24px';
    assert.deepEqual(await row.evaluate(e=>{const s=getComputedStyle(e),icon=e.querySelector('.app-icon').getBoundingClientRect();return [s.paddingTop,s.paddingBottom,s.paddingLeft,s.paddingRight,icon.width,icon.height]}),['12px','12px',inset,inset,40,40],'compact header preserves icon and horizontal inset');
    const footer=card.locator(':scope > .footer');
    assert.deepEqual(await footer.evaluate(e=>{const s=getComputedStyle(e);return [s.paddingTop,s.paddingBottom,s.paddingLeft,s.paddingRight]}),['12px','12px',inset,inset],'compact footer preserves horizontal inset');
    await assertMainControlSizes(page);
    assert.equal(info.image,'none');assert.notEqual(info.header,info.body);assert.equal(info.radius,'23px');assert.equal(info.bottomRadius,'0px');
    assert.deepEqual(await card.locator('.screenshot-gallery').evaluate(e=>[getComputedStyle(e).backgroundImage,getComputedStyle(e).paddingTop]),['none','16px']);
    const {data,info:raw}=await sharp(await row.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const pixel=(x,y)=>Array.from(data.subarray((y*raw.width+x)*raw.channels,(y*raw.width+x)*raw.channels+3));
    const center=Math.floor(raw.width/2),top=pixel(center,2),bottom=pixel(center,raw.height-2),body=info.body.match(/[\d.]+/g).slice(0,3).map(Number),corner=pixel(0,0);
    assert.ok(top.some((v,i)=>Math.abs(v-body[i])>=6),'neutral header differs from body');
    assert.ok(bottom.every((v,i)=>Math.abs(v-top[i])<=2),'header is a distinct uniform band, not a fading gradient');
    assert.notDeepEqual(corner,top,'upper corner is clipped rather than painted square');
    for(const color of [info.heading,info.date]){const a=luminance(color),b=luminance('rgb('+top.join(',')+')');assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,'text contrast stays readable on raised surface')}
    headerTops.push(top.join(','));
    if(process.env.STUDIO_VISUAL_OUTPUT)await card.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/header-'+app+'-'+scheme+'-'+width+'.png'});
   }
   assert.equal(new Set(headerTops).size,1,'all apps use the same neutral surface');
   assert.ok(await page.locator('.incoming-batch[data-app] > .row').evaluateAll(els=>els.length>0&&els.every(e=>getComputedStyle(e).backgroundColor!==getComputedStyle(e.closest('.card')).backgroundColor)),'incoming batches share the same header');
  }
 }
 // Glass is paint-only, not a snapshot/backdrop sampler. Test the actual Worker
 // fixture in both appearances and rotated/narrow widths; retain primary colors,
 // unmodified screenshots, no canvas or new renderer and no dimensional changes.
 const glassSelectors='#accountButton,.account .appearance-trigger,#moreButton,#appFilterButton,nav#apps:not([data-compact=true]) a,.gallery-toggle,.download-toggle';
 const glassState=()=>page.locator(glassSelectors).evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().height>0).map(e=>{const s=getComputedStyle(e),paint=getComputedStyle(e,'::before');return {label:e.textContent||e.id||e.getAttribute('aria-label'),image:s.backgroundImage,bg:s.backgroundColor,backdrop:s.backdropFilter||s.webkitBackdropFilter,shadow:s.boxShadow,selected:e.getAttribute('aria-current')==='page',disabled:e.disabled,paint:paint.borderImageSource!=='none'?paint.borderImageSource:paint.backgroundImage,pointer:paint.pointerEvents}}));
 const awaitGlass=()=>page.waitForFunction(()=>document.documentElement.dataset.glassReady===document.documentElement.dataset.theme&&document.documentElement.dataset.accentGlassReady===document.documentElement.dataset.theme);
 const assertPrimaryPaint=async(p,scheme,dpr)=>{
  // Selected app labels transition from the old neutral color; measure only
  // after the real control reaches its exact intended white foreground.
  await p.mouse.move(0,0);await p.waitForFunction(()=>[...document.querySelectorAll('#capture,nav#apps:not([data-compact=true]) a[aria-current=page],.update-toggle')].filter(e=>e.getBoundingClientRect().height>0).every(e=>getComputedStyle(e).color==='rgb(255, 255, 255)'));
  const controls=await p.locator('#capture,nav#apps:not([data-compact=true]) a[aria-current=page],.update-toggle').all(),seen=new Set();
  for(const loc of controls){if(!await loc.isVisible())continue;const a=await loc.evaluate(e=>({fg:getComputedStyle(e).color,face:getComputedStyle(e,'::before').borderImageSource,disabled:e.disabled===true,opacity:Number(getComputedStyle(e).opacity),old:e.getAttribute('style'),children:[...e.children].map(c=>c.getAttribute('style')),label:e.textContent.trim(),icon:e.querySelector('.update-chevron')&&getComputedStyle(e.querySelector('.update-chevron')).stroke}));
   assert.equal(a.fg,'rgb(255, 255, 255)','only tinted primary labels are white in either appearance');if(a.icon)assert.equal(a.icon,'rgb(255, 255, 255)','primary chevron follows foreground');
   if(a.disabled){assert.ok(a.opacity<1,'disabled action retains muted state');continue}
   assert.match(a.face,new RegExp(scheme+'-primary-([a-z]+)\\.webp'));seen.add(a.face.match(/primary-([a-z]+)\.webp/)[1]);
   let data,info;try{await loc.evaluate(e=>{e.style.setProperty('color','transparent','important');for(const c of e.children)c.style.setProperty('visibility','hidden','important')});({data,info}=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true}));}finally{await loc.evaluate((e,styles)=>{if(styles.old===null)e.removeAttribute('style');else e.setAttribute('style',styles.old);[...e.children].forEach((c,i)=>{const prior=styles.children[i];if(prior===null)c.removeAttribute('style');else c.setAttribute('style',prior)})},{old:a.old,children:a.children})}
   const lum=(x,y)=>luminance('rgb('+Array.from(data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)).join(',')+')');const mid=Math.floor(info.width/2),cy=Math.floor(info.height/2),body=[];for(let y=cy-5*dpr;y<=cy+5*dpr;y++)for(let x=mid-5*dpr;x<=mid+5*dpr;x++)body.push(lum(x,y));const avg=body.reduce((s,v)=>s+v,0)/body.length;let rim=0;for(let y=0;y<6*dpr;y++){const row=[];for(let x=mid-5*dpr;x<=mid+5*dpr;x++)row.push(lum(x,y));rim=Math.max(rim,row.reduce((s,v)=>s+v,0)/row.length)}
   const depth=(rim+.05)/(avg+.05),contrast=Math.min(...body.map(v=>1.05/(v+.05)));console.log('Studio primary paint',JSON.stringify({scheme,dpr,label:a.label,face:a.face,contrast,depth}));assert.ok(contrast>=4.5,'actual white primary label contrast');assert.ok(depth>1,'actual directional rim remains visible');
   // The unchanged original opaque shader must still meet the original rim test.
   let op;try{await loc.evaluate(e=>{e.style.setProperty('--accent-glass-opacity','1','important');e.style.setProperty('background','none','important');e.style.setProperty('backdrop-filter','none','important');e.style.setProperty('-webkit-backdrop-filter','none','important');e.style.setProperty('color','transparent','important');for(const c of e.children)c.style.setProperty('visibility','hidden','important')});op=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true})}finally{await loc.evaluate((e,styles)=>{if(styles.old===null)e.removeAttribute('style');else e.setAttribute('style',styles.old);[...e.children].forEach((c,i)=>{const prior=styles.children[i];if(prior===null)c.removeAttribute('style');else c.setAttribute('style',prior)})},{old:a.old,children:a.children})}
   const oplum=(x,y)=>luminance('rgb('+Array.from(op.data.subarray((y*op.info.width+x)*op.info.channels,(y*op.info.width+x)*op.info.channels+3)).join(',')+')');const opbody=[];for(let y=cy-5*dpr;y<=cy+5*dpr;y++)for(let x=mid-5*dpr;x<=mid+5*dpr;x++)opbody.push(oplum(x,y));let opr=0;for(let y=0;y<6*dpr;y++){const row=[];for(let x=mid-5*dpr;x<=mid+5*dpr;x++)row.push(oplum(x,y));opr=Math.max(opr,row.reduce((s,v)=>s+v,0)/row.length)}
   const opaqueDepth=(opr+.05)/(opbody.reduce((s,v)=>s+v,0)/opbody.length+.05);assert.ok(opaqueDepth>=(scheme==='dark'?1.25:1.5),'unchanged opaque source retains original directional rim '+JSON.stringify({scheme,label:a.label,dpr,opaqueDepth}));
  }
  for(const control of await p.locator('#moreButton,#appFilterButton,.download-toggle').all()){if(await control.isVisible())assert.equal(await control.evaluate(e=>getComputedStyle(e).color),scheme==='dark'?'rgb(245, 244, 240)':'rgb(34, 37, 42)','neutral controls retain appearance-aware foreground')};
  assert.ok(seen.has('brand'),'brand primary actions rendered');return seen;
 };
 const assertSelectedPrimaryFamilies=async(p,scheme,dpr)=>{for(const app of ['iwatch','homestead','renfo']){await p.locator('#apps a[data-app='+app+']').click();await p.waitForFunction(slug=>document.querySelector('#apps a[aria-current=page]')?.dataset.app===slug,app);await p.locator('#batches[aria-busy=false]').waitFor();assert.ok((await assertPrimaryPaint(p,scheme,dpr)).has(app),'selected desktop filter uses its own genuine accent '+app)}await p.locator('#apps a[data-app=all]').click();await p.locator('#batches[aria-busy=false]').waitFor()};
 const assertSelectedPrimaryTransmission=async(p,scheme)=>{for(const app of ['iwatch','homestead','renfo']){await p.locator('#apps a[data-app='+app+']').click();await p.waitForFunction(slug=>document.querySelector('#apps a[aria-current=page]')?.dataset.app===slug,app);await p.locator('#batches[aria-busy=false]').waitFor();await p.mouse.move(0,0);await assertPrimaryTransmission(p,scheme,'nav#apps:not([data-compact=true]) a[aria-current=page]')}await p.locator('#apps a[data-app=all]').click();await p.locator('#batches[aria-busy=false]').waitFor()};
 const assertPrimaryTransmission=async(p,scheme,selector='#capture,nav#apps:not([data-compact=true]) a[aria-current=page],.update-toggle')=>{
  const controls=await p.locator(selector).all();
  const luminanceRgb=rgb=>luminance('rgb('+rgb.join(',')+')');
  for(const loc of controls){
   if(!await loc.isVisible()||await loc.isDisabled())continue;
   await p.mouse.move(0,0);await p.waitForFunction(({e,opacity})=>getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'&&Number(getComputedStyle(e,'::before').opacity)===opacity,{e:await loc.elementHandle(),opacity:scheme==='dark'?.74:.70});
   const old=await loc.evaluate(e=>({style:e.getAttribute('style'),parent:e.parentElement.getAttribute('style'),children:[...e.children].map(c=>c.getAttribute('style')),label:e.textContent.trim()}));
   const samples=[];
   try{
    for(const bgcolor of ['#00c6ec','#ed297b','#ffffff','#000000']){
     await loc.evaluate((e,c)=>{e.parentElement.style.setProperty('background',c,'important');e.style.setProperty('color','transparent','important');for(const child of e.children)child.style.setProperty('visibility','hidden','important')},bgcolor);
     await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     const style=await loc.evaluate(e=>({background:getComputedStyle(e).backgroundColor,filter:getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter,opacity:Number(getComputedStyle(e,'::before').opacity),face:getComputedStyle(e,'::before').borderImageSource,shadow:getComputedStyle(e).boxShadow}));
     assert.equal(style.background,'rgba(0, 0, 0, 0)');assert.match(style.filter,/blur/);assert.equal(style.opacity,scheme==='dark'?.74:.70);assert.match(style.face,/primary-/);assert.equal(style.shadow,'none');
     const {data,info}=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});const cx=Math.floor(info.width/2),cy=Math.floor(info.height/2),values=[];
     for(let y=cy-5;y<=cy+5;y++)for(let x=cx-5;x<=cx+5;x++)values.push([...data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)]);
     const center=values.reduce((a,rgb)=>a.map((n,i)=>n+rgb[i]/values.length),[0,0,0]),minContrast=Math.min(...values.map(rgb=>1.05/(luminanceRgb(rgb)+.05)));
     assert.ok(minContrast>=4.5,old.label+' '+scheme+' '+bgcolor+' white label contrast');samples.push({center,minContrast});
     if(bgcolor==='#ffffff'){
      await loc.hover();const h=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});const centerPixels=a=>{const v=[];for(let y=cy-5;y<=cy+5;y++)for(let x=cx-5;x<=cx+5;x++)v.push([...a.data.subarray((y*a.info.width+x)*a.info.channels,(y*a.info.width+x)*a.info.channels+3)]);return v};const v=centerPixels(h);assert.ok(Math.min(...v.map(rgb=>1.05/(luminanceRgb(rgb)+.05)))>=4.5,'actual hovered primary white-label contrast');try{await p.mouse.down();assert.ok(await loc.evaluate(e=>e.matches(':active')&&getComputedStyle(e).transform==='none'));const a=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});const pressed=centerPixels(a);assert.ok(Math.min(...pressed.map(rgb=>1.05/(luminanceRgb(rgb)+.05)))>=4.5,'actual pressed primary white-label contrast');assert.ok(Math.max(...pressed[60].map((n,i)=>Math.abs(n-v[60][i])))>=4,'visible pressed material changes actual pixels')}finally{await p.mouse.move(0,0);await p.mouse.up()}
     }
     if(bgcolor==='#ffffff'||bgcolor==='#000000'){
      const read=async()=>{const a=await sharp(await loc.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});const px=(x,y)=>[...a.data.subarray((y*a.info.width+x)*a.info.channels,(y*a.info.width+x)*a.info.channels+3)];const body=[],rim=[];for(let y=cy-5;y<=cy+5;y++)for(let x=cx-5;x<=cx+5;x++)body.push(px(x,y));for(let y=0;y<6;y++){const row=[];for(let x=cx-5;x<=cx+5;x++)row.push(px(x,y));rim.push(row.reduce((v,rgb)=>v.map((a,i)=>a+rgb[i]/row.length),[0,0,0]))}return {body:body.reduce((v,rgb)=>v.map((a,i)=>a+rgb[i]/body.length),[0,0,0]),rim}};
      const current=await read();let opaque,backing;
      try{await loc.evaluate(e=>e.style.setProperty('--accent-glass-opacity','1','important'));opaque=await read();await loc.evaluate(e=>e.style.setProperty('--accent-glass-opacity','0','important'));backing=await read()}finally{await loc.evaluate(e=>e.style.removeProperty('--accent-glass-opacity'))}
      const predict=(a,b)=>a.map((n,i)=>style.opacity*n+(1-style.opacity)*b[i]),err=(a,b)=>Math.max(...a.map((n,i)=>Math.abs(n-b[i])));
      assert.ok(err(current.body,predict(opaque.body,backing.body))<=4,'actual center alpha physics');
      for(let i=0;i<6;i++)assert.ok(err(current.rim[i],predict(opaque.rim[i],backing.rim[i]))<=5,'actual optical rim alpha physics');
     }
    }
    const delta=Math.max(...samples[0].center.map((v,i)=>Math.abs(v-samples[1].center[i]))),range=Math.max(...samples[2].center.map((v,i)=>Math.abs(v-samples[3].center[i])));
    console.log('Studio tinted transmission',JSON.stringify({scheme,label:old.label,delta,range,minContrast:Math.min(...samples.map(x=>x.minContrast)),white:samples[2].center,black:samples[3].center}));
    // Pixel-channel means accumulate binary floating point error (e.g. 19.99999999999997 for exactly 20). Preserve the enhanced 60-level requirement at sub-channel precision.
    assert.ok(Math.round(delta*1000)/1000>=60,'actual changing underlying color reaches primary body');assert.ok(Math.round(range*1000)/1000>=60,'actual black/white backdrop reaches primary body');if(['All','New Batch','Update'].includes(old.label)){const rgb=samples[3].center;assert.ok(rgb[2]-rgb[0]>=75&&rgb[2]-rgb[1]>=35,'actual Studio primary retains saturated system-inspired blue '+JSON.stringify({scheme,label:old.label,rgb}));}
   }finally{await loc.evaluate((e,o)=>{if(o.style===null)e.removeAttribute('style');else e.setAttribute('style',o.style);if(o.parent===null)e.parentElement.removeAttribute('style');else e.parentElement.setAttribute('style',o.parent);[...e.children].forEach((c,i)=>o.children[i]===null?c.removeAttribute('style'):c.setAttribute('style',o.children[i]))},old)}
  }
 };
 const assertGlass=async()=>{await awaitGlass();await page.waitForFunction(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getBoundingClientRect().height>0).every(e=>e.getAttribute("aria-current")==="page"?getComputedStyle(e).backgroundColor==="rgba(0, 0, 0, 0)":getComputedStyle(e).backgroundColor==="rgba(0, 0, 0, 0)"),glassSelectors);const controls=await glassState();assert.ok(controls.length>=4);for(const c of controls){assert.equal(c.image,'none');if(c.selected){assert.equal(c.bg,'rgba(0, 0, 0, 0)',JSON.stringify(c));assert.match(c.paint,/primary-brand\.webp/);assert.equal(c.pointer,'none')}else{assert.equal(c.bg,'rgba(0, 0, 0, 0)');assert.match(c.paint,/\/ui\/glass\/(light|dark)-(pill|circle|selector|download)\.webp/);assert.equal(c.pointer,'none')}if(c.selected)assert.match(c.backdrop,/blur/);else assert.equal(c.backdrop,'none');assert.equal(c.shadow,'none')}};
 for(const scheme of ['light','dark']){
  await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);
  for(const [width,height] of [[1280,800],[390,844],[844,390],[390,844],[320,800],[1280,800]]){
   await page.setViewportSize({width,height});await page.waitForFunction(w=>document.getElementById('apps').dataset.compact===String(w<=680),width);
   await assertGlass();await assertMainControlSizes(page);
   assert.equal(await page.locator('.screenshot-tile').first().evaluate(e=>getComputedStyle(e).backgroundImage),'none');
   assert.equal(await page.locator('#capture').evaluate(e=>getComputedStyle(e).backgroundImage),'none');
   assert.equal(await page.locator('.update-toggle').first().evaluate(e=>getComputedStyle(e).backgroundImage),'none');
   for(const id of ['#accountButton','.account .appearance-trigger']){
    const button=page.locator(id);const bounds=await button.boundingBox();assert.equal(bounds.width,44);assert.equal(bounds.height,44);
    assert.match(await button.evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/\/ui\/glass\/(dark|light)-circle\.webp/);
   }
   const proportions=await page.evaluate(()=>{const measure=(host,child)=>{const h=document.querySelector(host).getBoundingClientRect(),c=document.querySelector(child).getBoundingClientRect();const hostStyle=getComputedStyle(document.querySelector(host)),childElement=document.querySelector(child);return {host:[h.width,h.height],content:[c.width,c.height],insets:[c.left-h.left,h.right-c.right,c.top-h.top,h.bottom-c.bottom],slot:[hostStyle.gridTemplateColumns,hostStyle.gridTemplateRows],viewBox:childElement.getAttribute('viewBox')}};return {avatar:measure('#accountButton','#accountAvatar'),appearance:measure('.account .appearance-trigger','.account .appearance-trigger svg'),more:measure('#moreButton','#moreButton svg'),view:[...document.querySelectorAll('#galleryView .gallery-selected-icon')].map(e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height]),chevron:document.querySelector('#galleryView .gallery-chevron').getBoundingClientRect().width,mask:getComputedStyle(document.querySelector('#galleryView .device-symbol')).maskSize||getComputedStyle(document.querySelector('#galleryView .device-symbol')).webkitMaskSize}});for(const key of ['avatar','appearance','more']){assert.deepEqual(proportions[key].host,[44,44],key+' target unchanged');assert.deepEqual(proportions[key].slot,['36px','36px'],key+' same common content slot');const size=key==='avatar'?36:key==='appearance'?18:20;assert.deepEqual(proportions[key].content,[size,size],key+' original nominal artwork size');assert.ok(proportions[key].insets.every(x=>Math.abs(x-(44-size)/2)<1),key+' centered content');if(key!=='avatar')assert.equal(proportions[key].viewBox,'0 0 24 24','intrinsic vector canvas unchanged')}assert.deepEqual(proportions.view,[[18,18],[18,18],[18,18]]);assert.equal(proportions.chevron,16);assert.equal(proportions.mask,'contain','respect full transparent device canvas');
   assert.equal(await page.locator('canvas').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  // Sample rendered paint away from text on synthetic controls. No harsh
  // gradient or double rim, while enabled text remains readable.
  for(const sel of ['#moreButton','#apps a[aria-current=page]','.gallery-toggle:not(:disabled)','.download-toggle','#capture','.update-toggle:not(:disabled)']){
   const loc=page.locator(sel).first(),fg=luminance(await loc.evaluate(e=>getComputedStyle(e).color));
   const {data,info}=await sharp(await loc.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
   const pixel=y=>Array.from(data.subarray((y*info.width+Math.floor(info.width/2))*info.channels,(y*info.width+Math.floor(info.width/2))*info.channels+3));
   const top=pixel(9),bottom=pixel(info.height-10);
   // Genuine directional rim is intentionally not the old flat gradient.
   for(const rgb of [top,bottom]){const bg=luminance('rgb('+rgb.join(',')+')');assert.ok((Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)>=4.5,sel+' enabled control remains readable on rendered material '+JSON.stringify({scheme,fg,bg,rgb,ratio:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)}))}
  }
  for(const width of [1280,390]){await page.setViewportSize({width,height:844});await assertGlass();await assertPrimaryPaint(page,scheme,1);if(width===1280)await assertSelectedPrimaryFamilies(page,scheme,1);await assertPrimaryTransmission(page,scheme);if(width===1280)await assertSelectedPrimaryTransmission(page,scheme)}
  const high=await browser.newPage({viewport:{width:1280,height:844},deviceScaleFactor:2,colorScheme:scheme});try{await high.goto('http://127.0.0.1:'+server.address().port);await high.locator('article.card').first().waitFor();await high.waitForFunction(()=>document.documentElement.dataset.accentGlassReady===document.documentElement.dataset.theme);await assertPrimaryPaint(high,scheme,2);await assertSelectedPrimaryFamilies(high,scheme,2);await high.setViewportSize({width:390,height:844});await high.waitForFunction(()=>document.getElementById('apps').dataset.compact==='true');await assertPrimaryPaint(high,scheme,2)}finally{await high.close()}
  await page.setViewportSize({width:1280,height:800});
  if(process.env.STUDIO_GLASS_OUTPUT){
   await page.locator('.intro').scrollIntoViewIfNeeded();
   await page.mouse.click(3,75);
   await page.screenshot({path:process.env.STUDIO_GLASS_OUTPUT+'/glass-'+scheme+'-desktop.png'});
   await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_GLASS_OUTPUT+'/glass-'+scheme+'-mobile.png'});
   const more=page.getByRole('button',{name:'More Actions'});await more.click();
   await page.screenshot({path:process.env.STUDIO_GLASS_OUTPUT+'/glass-'+scheme+'-menu.png'});await page.keyboard.press('Escape');
  }
 }
 assert.equal(await page.evaluate(()=>window.__materialCanvasCalls),0,'material never starts a runtime canvas renderer');
 assert.deepEqual(foreignRequests,[],'material and native controls issue only same-origin requests');
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});await page.setViewportSize({width:1280,height:800});
 await assertGlass();assert.equal(await page.locator('#moreButton').evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
 if(process.env.STUDIO_LAYOUT_BROWSER!=='webkit'){
  const assertQuiet=async target=>{await target.waitForFunction(()=>matchMedia('(prefers-contrast: more)').matches&&document.documentElement.hasAttribute('data-glass-quiet'));assert.equal(await target.locator('#moreButton').evaluate(e=>getComputedStyle(e,'::before').content),'none');assert.equal(await target.locator('#capture').evaluate(e=>getComputedStyle(e,'::before').content),'none');assert.notEqual(await target.locator('#moreButton').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');const primary=await target.locator('#capture').evaluate(e=>({fg:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor}));assert.equal(primary.fg,'rgb(255, 255, 255)');assert.ok(1.05/(luminance(primary.bg)+.05)>=4.5,'quiet primary foreground stays legible')};
  // Initial preference and lifecycle reconciliation are independently verified.
  // Firefox's emulated contrast can omit change events until focus (real resume).
  const quietPage=await browser.newPage({contrast:'more',colorScheme:'dark'});try{await quietPage.goto('http://127.0.0.1:'+server.address().port);await quietPage.locator('#batches[aria-busy=false]').waitFor();await assertQuiet(quietPage)}finally{await quietPage.close()}
  await page.emulateMedia({contrast:'more'});await page.evaluate(()=>dispatchEvent(new Event('focus')));await assertQuiet(page);
  await page.emulateMedia({contrast:'no-preference'});await page.evaluate(()=>dispatchEvent(new Event('focus')));await awaitGlass();assert.equal(await page.locator('html').getAttribute('data-glass-quiet'),null);
 }
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:1280,height:800});

 const appearance=page.getByRole('button',{name:'Appearance',exact:true}),appearanceMenu=page.getByRole('menu',{name:'Appearance',exact:true});
 const menuStyle=locator=>locator.evaluate(e=>{const s=getComputedStyle(e),p=getComputedStyle(e,'::before');return [s.backgroundColor,s.backgroundImage,s.backdropFilter,s.boxShadow,s.borderRadius,s.borderColor,s.padding,p.borderImageSource,p.pointerEvents]});
 async function assertSharedMenu(locator){await awaitGlass();const props=await menuStyle(locator);assert.deepEqual(props,await menuStyle(page.locator('.appearance-menu')));assert.equal(props[0],'rgba(0, 0, 0, 0)');assert.equal(props[1],'none');assert.equal(props[2],'none');assert.equal(props[3],'none');assert.match(props[7],/\/ui\/glass\/(light|dark)-menu\.webp/);assert.equal(props[8],'none')}


 // Match Portfolio's final nav appearance state: no filled hover circle, secondary icon color.
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);await page.mouse.move(0,0);await page.waitForFunction(()=>{const e=document.querySelector('.appearance-trigger'),s=getComputedStyle(e);return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.color===(document.documentElement.dataset.theme==='dark'?'rgb(245, 244, 240)':'rgb(34, 37, 42)')});await appearance.hover();await page.waitForFunction(()=>{const e=document.querySelector('.appearance-trigger'),s=getComputedStyle(e);return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.color===(document.documentElement.dataset.theme==='dark'?'rgb(173, 177, 184)':'rgb(101, 105, 112)')});assert.deepEqual(await appearance.locator('svg').evaluate(e=>({width:getComputedStyle(e).width,stroke:getComputedStyle(e).strokeWidth})),{width:'18px',stroke:'1.75px'});await appearance.click();assert.equal(await appearanceMenu.isVisible(),true);assert.equal(await appearance.evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');await page.keyboard.press('Escape');await page.mouse.move(0,0);await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');assert.equal(await appearance.evaluate(e=>document.activeElement===e&&e.matches(':focus-visible')),true);assert.equal(await appearance.evaluate(e=>getComputedStyle(e).outlineOffset),'4px')}await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');

 await appearance.click();assert.equal(await appearanceMenu.getByRole('menuitemradio',{name:'Auto'}).getAttribute('aria-checked'),'true');await page.keyboard.press('End');assert.equal(await appearanceMenu.getByRole('menuitemradio',{name:'Dark'}).evaluate(e=>document.activeElement===e),true);await page.keyboard.press('Enter');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),'dark');assert.equal(await appearance.evaluate(e=>document.activeElement===e),true);await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 await page.reload();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.locator('.brand-mark svg').evaluate(e=>getComputedStyle(e).stroke),'rgb(172, 200, 234)');assert.equal(await page.locator('html').evaluate(e=>getComputedStyle(e).getPropertyValue('--bg').trim()),'#191A1C');await appearance.click();await appearanceMenu.getByRole('menuitemradio',{name:'Light'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await page.emulateMedia({colorScheme:'dark'});assert.equal(await page.locator('html').getAttribute('data-theme'),'light');assert.equal(await page.locator('.brand-mark svg').evaluate(e=>getComputedStyle(e).stroke),'rgb(52, 95, 145)');await appearance.click();await appearanceMenu.getByRole('menuitemradio',{name:'Auto'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
 await appearance.click();await page.keyboard.press('Escape');assert.equal(await appearanceMenu.isVisible(),false);assert.equal(await appearance.evaluate(e=>document.activeElement===e),true);await appearance.click();await page.locator('.brand').click({position:{x:3,y:3}});await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await appearanceMenu.isVisible(),false);
 await page.setViewportSize({width:320,height:800});assert.ok(await appearance.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));assert.ok(await page.locator('.account').evaluate(e=>e.scrollWidth<=e.clientWidth+1));await appearance.click();assert.ok(await appearanceMenu.evaluate(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth));await page.keyboard.press('Escape');await page.setViewportSize({width:1280,height:800});

 const rootUrl='http://127.0.0.1:'+server.address().port;
 const iwImages=page.locator('article.card').filter({has:page.getByRole('heading',{name:'iWatch',exact:true})}).locator('figure img');
 await iwImages.evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode()})));
 const exactImages=await iwImages.evaluateAll(imgs=>imgs.map(img=>new URL(img.src).pathname)),counts=exactImages.map(u=>assetRequests.get(u));
 await page.evaluate(()=>{window.__studioNavigationMarker='one-document'});
 // Hold a known filter's metadata refresh and assert no in-flow status causes a layout jump.
 let releaseKnown,doneKnown;const knownGate=new Promise(resolve=>{releaseKnown=resolve}),knownDone=new Promise(resolve=>{doneKnown=resolve});
 await page.route('**/api/batches/iwatch',async route=>{await knownGate;try{await route.continue()}finally{doneKnown()}});
 await page.getByRole('link',{name:'iWatch',exact:true}).click();await page.waitForURL(rootUrl+'/iwatch');
 await page.locator('#batches[aria-busy=true]>.card').first().waitFor();
 assert.equal(await page.getByText('Loading batches…',{exact:true}).count(),0);
 const topDuring=(await page.locator('#batches>.card').first().boundingBox()).y;
 releaseKnown();await knownDone;await page.unroute('**/api/batches/iwatch');
 await page.locator('#batches[aria-busy=false]').waitFor();await page.locator('article.card figure img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));
 const topAfter=(await page.locator('#batches>.card').first().boundingBox()).y;
 assert.ok(Math.abs(topAfter-topDuring)<=1,'loaded gallery must remain at same vertical position during refresh');
 assert.equal(await page.evaluate(()=>window.__studioNavigationMarker),'one-document');
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 await page.goBack();await page.waitForURL(rootUrl+'/');await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 await page.goForward();await page.waitForURL(rootUrl+'/iwatch');await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 assert.equal(await page.getByRole('link',{name:/View iWatch batch dated/}).count(),0);
 assert.equal(await page.locator('article.card').count(),completedCount);
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);for(const selector of ['#accountMenu','#moreMenu','.download-links','.update-links','.gallery-menu-links'])await assertSharedMenu(page.locator(selector).first());await page.setViewportSize({width:390,height:844});await page.locator('nav#apps[data-compact=true]').waitFor({state:'attached'});await assertSharedMenu(page.locator('nav#apps'));await page.setViewportSize({width:1280,height:800});await page.locator('nav#apps[data-compact=false]').waitFor({state:'attached'})}
 await page.emulateMedia({colorScheme:'light'});

 const allIw=page.locator('article.card[data-app=iwatch]').first();
 const gallery=allIw.locator('.gallery'),view=page.getByRole('button',{name:/^View:/}),format=view,device=view,theme=view,menu=page.getByRole('menu',{name:'Screenshot View'});
 const pick=async(trigger,label)=>{await trigger.click();await menu.getByRole('menuitemradio',{name:label,exact:true}).click();assert.equal(await trigger.getAttribute('aria-expanded'),'false');assert.equal(await trigger.evaluate(e=>document.activeElement===e),true)};
 const allGalleries=page.locator('article.card .screenshot-gallery .gallery');
 const requestKeys=()=>[...map.keys()].filter(k=>k.startsWith('studio/requests/')).sort(),beforeViewRequests=requestKeys();
 assert.equal(await view.count(),1);assert.equal(await page.locator('article.card .gallery-toggle').count(),0);
 assert.equal(await allIw.getByText('Unframed iPhone screenshots',{exact:true}).count(),0);
 const assertViewMenu=async trigger=>{await awaitGlass();assert.equal(await trigger.locator('.gallery-selected-icon').count(),3);assert.ok(await trigger.locator('.gallery-selected-icon').evaluateAll(icons=>icons.every(e=>e.getBoundingClientRect().width===18&&e.getBoundingClientRect().height===18&&getComputedStyle(e).display!=='none')));assert.equal(await trigger.locator('.gallery-value').count(),0);assert.equal(await trigger.getAttribute('title'),(await trigger.getAttribute('aria-label')).slice(6));assert.ok(await trigger.evaluate(b=>b.getBoundingClientRect().height===44&&b.scrollWidth<=b.clientWidth+1&&parseFloat(getComputedStyle(b).borderTopLeftRadius)>=22&&getComputedStyle(b,'::before').borderImageSource.includes('-pill.webp')));await trigger.click();assert.deepEqual(await menu.getByRole('group').evaluateAll(groups=>groups.map(g=>g.getAttribute('aria-label'))),['Destination','Device','Appearance']);assert.equal(await menu.getByRole('menuitemradio',{checked:true}).count(),3);const bounds=await menu.evaluate(m=>{const r=m.getBoundingClientRect(),scroller=m.querySelector('.view-menu-scroll');return {left:r.left,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,outerX:m.scrollWidth-m.clientWidth,innerX:scroller.scrollWidth-scroller.clientWidth,innerY:scroller.scrollHeight-scroller.clientHeight}});assert.ok(bounds.left>=0&&bounds.right<=bounds.width+1&&bounds.bottom<=bounds.height+1,JSON.stringify(bounds));assert.equal(bounds.innerX,0,'no horizontal menu content overflow');assert.ok(bounds.outerX<=1,'optical face remains outside inner scroll container');if(bounds.height>=568)assert.equal(bounds.innerY,0,'normal portrait menu has no unnecessary vertical scroll');else{await page.keyboard.press('End');assert.ok(await menu.getByRole('menuitemradio').last().evaluate(e=>{const r=e.getBoundingClientRect(),p=e.closest('.view-menu-scroll').getBoundingClientRect();return document.activeElement===e&&r.bottom<=p.bottom+1&&r.top>=p.top-1}),'keyboard scrolls last visible choice into the short viewport')};return bounds};
 for(const [width,height] of [[320,568],[390,844],[680,844],[844,390],[1280,800]]){
  await page.setViewportSize({width,height});assert.equal(await view.getAttribute('aria-label'),'View: Website · iPhone · Dark');await page.waitForFunction(w=>document.getElementById('apps').dataset.compact===String(w<=680),width);if(width<=680){const toolbar=await page.locator('.intro').evaluate(e=>{const r=id=>document.getElementById(id).getBoundingClientRect();return {app:r('appFilterButton').y,capture:r('capture').y,view:r('galleryViewButton').y}});assert.ok(Math.abs(toolbar.app-toolbar.capture)<=1,'app and capture remain together on first row');if(width>=390)assert.ok(Math.abs(toolbar.app-toolbar.view)<=1,'compact icons fit all controls on one row '+JSON.stringify(toolbar));else assert.ok(toolbar.view>toolbar.app,'narrow fallback wraps only View')}await assertViewMenu(view);
  assert.deepEqual(await menu.getByRole('group',{name:'Device'}).getByRole('menuitemradio').allTextContents(),['iPhone']);assert.deepEqual(await menu.getByRole('group',{name:'Appearance'}).getByRole('menuitemradio').allTextContents(),['Dark','Light']);await page.keyboard.press('Escape');
  await pick(theme,'Light');assert.ok(await allGalleries.locator('img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-360w.webp'))));
  await pick(format,'App Store');assert.match(await view.getAttribute('aria-label'),/^View: App Store · iPhone · Dark$/);await assertViewMenu(view);assert.deepEqual(await menu.getByRole('group',{name:'Device'}).getByRole('menuitemradio').allTextContents(),['iPhone','iPhone Duo','iPad']);assert.deepEqual(await menu.getByRole('group',{name:'Appearance'}).getByRole('menuitemradio').allTextContents(),['Dark']);await page.keyboard.press('Escape');
  await pick(device,'iPad');assert.ok(await allGalleries.evaluateAll(els=>els.every(e=>e.dataset.device==='ipad')));await pick(format,'Website');assert.equal(await view.getAttribute('aria-label'),'View: Website · iPhone · Light');assert.ok(await allGalleries.locator('img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-360w.webp'))));await pick(format,'App Store');assert.equal(await view.getAttribute('aria-label'),'View: App Store · iPad · Dark');await pick(device,'iPhone');await pick(format,'Website');await pick(theme,'Dark');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await view.focus();await page.keyboard.press('ArrowDown');assert.equal(await view.getAttribute('aria-expanded'),'true');assert.equal(await menu.getByRole('menuitemradio',{name:'Website'}).getAttribute('aria-checked'),'true');assert.ok(await menu.getByRole('menuitemradio',{name:'Website'}).evaluate(e=>{const c=e.querySelector('.gallery-check'),i=e.querySelector('.menu-icon');return c.getBoundingClientRect().left<i.getBoundingClientRect().left&&getComputedStyle(c).visibility==='visible'}));assert.equal(await menu.getByRole('menuitemradio',{name:'App Store'}).locator('.gallery-check').evaluate(e=>getComputedStyle(e).visibility),'hidden');await page.keyboard.press('ArrowDown');assert.equal(await menu.getByRole('menuitemradio',{name:'App Store'}).evaluate(e=>document.activeElement===e),true);await page.keyboard.press('Escape');assert.equal(await view.evaluate(e=>document.activeElement===e),true);
 await pick(theme,'Light');assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('studioGalleryView'))),{format:'website',device:'iphone',theme:'light',websiteTheme:'light',storeDevice:'iphone'});await pick(theme,'Dark');const rememberedPage=await browser.newPage({viewport:{width:390,height:844}});try{await rememberedPage.goto('http://127.0.0.1:'+server.address().port);await rememberedPage.locator('#batches[aria-busy=false]').waitFor();const rememberedView=rememberedPage.getByRole('button',{name:/^View:/});await rememberedView.click();await rememberedPage.getByRole('menu',{name:'Screenshot View'}).getByRole('menuitemradio',{name:'Light',exact:true}).click();await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await rememberedView.click();await rememberedPage.getByRole('menuitemradio',{name:'App Store',exact:true}).click();await rememberedView.click();await rememberedPage.getByRole('menuitemradio',{name:'iPad',exact:true}).click();await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: App Store · iPad · Dark');await rememberedView.click();await rememberedPage.getByRole('menuitemradio',{name:'Website',exact:true}).click();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await rememberedPage.evaluate(()=>localStorage.setItem('studioGalleryView',JSON.stringify({format:'website',device:'duo',theme:'light'})));await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await rememberedPage.evaluate(()=>localStorage.setItem('studioGalleryView',JSON.stringify({format:'store',device:'duo',theme:'light'})));await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: App Store · iPhone Duo · Dark');await rememberedView.click();await rememberedPage.getByRole('menuitemradio',{name:'Website',exact:true}).click();await rememberedView.click();await rememberedPage.getByRole('menuitemradio',{name:'Light',exact:true}).click();await rememberedPage.locator('#appFilterButton').click();await rememberedPage.locator('#apps a[href="/homestead"]').click();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');assert.ok(await rememberedPage.locator('article.card .gallery img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-360w.webp'))));}finally{await rememberedPage.close()}assert.deepEqual(requestKeys(),beforeViewRequests,'Changing global View must not create a workflow request');
 const missingPage=await browser.newPage({viewport:{width:390,height:844}});try{await missingPage.route('**/api/batches/homestead',async route=>{const result=await route.fetch(),payload=await result.json();for(const batch of payload.batches)batch.files=batch.files.filter(f=>!(f.kind==='website-responsive'&&f.path.includes('-light-')));await route.fulfill({response:result,json:payload})});await missingPage.goto('http://127.0.0.1:'+server.address().port);await missingPage.locator('#batches[aria-busy=false]').waitFor();await missingPage.getByRole('button',{name:/^View:/}).click();await missingPage.getByRole('menuitemradio',{name:'Light',exact:true}).click();assert.equal(await missingPage.locator('article.card[data-app=homestead] .gallery-empty').textContent(),'No screenshots available for this selection.');assert.equal(await missingPage.locator('article.card[data-app=homestead] .gallery img').count(),0);assert.ok(await missingPage.locator('article.card[data-app=iwatch] .gallery img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-'))));}finally{await missingPage.close()}assert.deepEqual(requestKeys(),beforeViewRequests,'No request for unavailable batch view');
 await assertGalleryScrollEdges(gallery,page);assert.equal(await gallery.locator('figure').count(),5);assert.ok(await gallery.locator('img').evaluateAll(els=>els.every(i=>decodeURIComponent(i.src).includes('-dark-360w.webp'))));assert.ok([...assetRequests.keys()].every(u=>!u.includes('Comparison')));
 await pick(theme,'Light');await pick(theme,'Dark');await pick(format,'App Store');await pick(device,'iPhone Duo');assert.ok(await gallery.locator('img').evaluateAll(els=>els.every(i=>decodeURIComponent(i.src).includes('/duo/')||decodeURIComponent(i.src).includes('/iPhone Duo/'))));
 // Unfolded Duo images preserve the actual landscape rectangle, with no
 // portrait-height background; all captions share a baseline. Folded shots keep theirs.
 for(const width of [1280,390]){await page.setViewportSize({width,height:844});const geometry=await gallery.locator('figure').evaluateAll(figures=>figures.map(f=>{const b=f.querySelector('button'),r=b.getBoundingClientRect(),c=f.querySelector('figcaption').getBoundingClientRect(),i=f.querySelector('img'),fr=f.getBoundingClientRect();return {src:decodeURIComponent(i.getAttribute('src')),x:r.x,y:r.y,w:r.width,h:r.height,captionGap:c.top-r.bottom,captionTop:c.top,center:r.top+r.height/2,fit:getComputedStyle(i).objectFit}}));const landscape=geometry.filter(x=>x.src.endsWith('-unfolded.png')),portrait=geometry.filter(x=>x.src.endsWith('-folded.png'));assert.ok(landscape.length&&portrait.length);for(const item of landscape){assert.ok(Math.abs(item.w/item.h-2853/2007)<.01,'unfolded image uses landscape ratio');assert.ok(item.captionGap>8,'landscape caption stays on shared row');assert.equal(item.fit,'contain')}for(const item of portrait)assert.ok(Math.abs(item.w/item.h-1398/2034)<.01,'folded image uses portrait ratio');assert.ok(Math.abs(landscape[0].center-portrait[0].center)<=1.5,'mixed Duo images vertically centered');assert.ok(geometry.every(x=>Math.abs(x.captionTop-portrait[0].captionTop)<=1),'all captions share a baseline');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(process.env.STUDIO_VISUAL_OUTPUT)await allIw.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/duo-gallery-'+width+'.png'})}
 await page.setViewportSize({width:1280,height:800});await assertGalleryScrollEdges(gallery,page);

 const viewer=page.getByRole('dialog',{name:'Screenshot Preview'});await gallery.locator('button').first().click();await viewer.waitFor();for(const b of await viewer.locator('button.panel-close').all()){const info=await b.evaluate(e=>{const s=getComputedStyle(e);return [getComputedStyle(e,'::before').backgroundImage,s.backdropFilter||s.webkitBackdropFilter,s.boxShadow,e.getBoundingClientRect().height]});assert.match(info[0],/\/ui\/glass\/(light|dark)-circle\.webp/);assert.equal(info[1],'none');assert.equal(info[2],'none');assert.equal(info[3],44)}assert.equal(await viewer.getByText('1 of 5',{exact:true}).count(),1);await viewer.getByRole('button',{name:'Next Screenshot'}).click();assert.equal(await viewer.getByText('2 of 5',{exact:true}).count(),1);await page.keyboard.press('ArrowLeft');assert.equal(await viewer.getByText('1 of 5',{exact:true}).count(),1);await page.keyboard.press('Escape');await viewer.waitFor({state:'hidden'});assert.equal(await gallery.locator('button').first().evaluate(e=>document.activeElement===e),true);
 await pick(device,'iPad');assert.equal(await gallery.getAttribute('data-device'),'ipad');await assertGalleryScrollEdges(gallery,page);await pick(format,'Website');await pick(device,'iPhone');await pick(theme,'Dark');assert.equal(await view.getAttribute('aria-label'),'View: Website · iPhone · Dark');
 await gallery.locator('button').first().click();await viewer.waitFor();assert.match(decodeURIComponent(await viewer.locator('img').getAttribute('src')),/-dark-1206w.webp$/);await viewer.locator('img').evaluate(i=>i.decode());assert.ok(await viewer.locator('img').evaluate(i=>{const a=i.getBoundingClientRect(),b=i.parentElement.getBoundingClientRect();return a.width<=b.width+1&&a.height<=b.height+1}));await viewer.locator('.preview-stage').evaluate(e=>{const make=(type,list,x)=>{const point={identifier:1,target:e,clientX:x,clientY:180};try{return new TouchEvent(type,{[list]:[new Touch(point)],bubbles:true})}catch{const event=new Event(type,{bubbles:true});Object.defineProperty(event,list,{value:[point]});return event}};e.dispatchEvent(make('touchstart','touches',230));e.dispatchEvent(make('touchend','changedTouches',70))});assert.equal(await viewer.getByText('2 of 5',{exact:true}).count(),1);await viewer.getByRole('button',{name:'Close Screenshot Preview'}).click();assert.equal(await allIw.locator('.download-links a[download]').count(),2);assert.equal(await allIw.locator('.download-links .comparison-heading').textContent(),'Comparisons');assert.deepEqual(await allIw.locator('.download-links .download-group-heading').allTextContents(),['Exports','Comparisons']);for(const width of [320,390]){await page.setViewportSize({width,height:844});await theme.click();assert.ok(await page.locator('#galleryView[data-open=true] .gallery-menu-links').evaluate(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth}));await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)}await page.setViewportSize({width:1280,height:800});
assert.equal(await allIw.getByRole('button',{name:'Approve Batch'}).count(),0);
 assert.equal(await allIw.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);
 assert.equal(await allIw.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),true);
 const updateTrigger=allIw.getByRole('button',{name:'Update',exact:true}),updateGroup=allIw.getByRole('group',{name:'Update destinations'});
 assert.equal(await updateTrigger.getAttribute('aria-expanded'),'false');
 assert.equal(await allIw.getByRole('button',{name:'Website',exact:true}).count(),0);
 assert.equal(await allIw.getByRole('button',{name:'App Store',exact:true}).count(),0);
 assert.equal(await updateTrigger.locator('svg').getAttribute('aria-hidden'),'true');
 // The Update and gallery controls share actual spacing, not merely similar glyphs.
 for(const [width,gap] of [[1280,4],[681,4],[680,4],[390,4],[320,4]]){
  await page.setViewportSize({width,height:844});
  const gaps=await view.or(updateTrigger).evaluateAll(buttons=>buttons.map(b=>{const label=b.querySelector('.gallery-icon-summary')||b.querySelector(':scope > span'),arrow=b.querySelector('.gallery-chevron,.update-chevron'),l=label.getBoundingClientRect(),a=arrow.getBoundingClientRect();return {css:parseFloat(getComputedStyle(b).gap),actual:a.left-l.right,arrow:a.width}}));
  assert.equal(gaps.length,2);assert.ok(gaps.every(g=>g.css===gap&&Math.abs(g.actual-gap)<1&&g.arrow===16),'each dropdown shares its label-to-arrow gap');
 }
 await page.setViewportSize({width:1280,height:800});
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.mouse.move(0,0);await page.waitForFunction(v=>{const a=getComputedStyle(document.querySelector('.update-toggle')),b=getComputedStyle(document.querySelector('#capture')),fg='rgb(255, 255, 255)';return document.documentElement.dataset.theme===v&&a.backgroundColor==='rgba(0, 0, 0, 0)'&&b.backgroundColor==='rgba(0, 0, 0, 0)'&&a.color===fg&&b.color===fg&&getComputedStyle(document.querySelector('.update-toggle'),'::before').borderImageSource.includes(v+'-primary-brand.webp')&&getComputedStyle(document.querySelector('#capture'),'::before').borderImageSource.includes(v+'-primary-brand.webp')},scheme)}

 await page.emulateMedia({colorScheme:'light'});

 await updateTrigger.click();assert.equal(await updateTrigger.getAttribute('aria-expanded'),'true');
 assert.deepEqual(await updateGroup.getByRole('button').allTextContents(),['App Store','Website']);assert.deepEqual(await updateGroup.locator('button svg.menu-icon').evaluateAll(els=>els.map(e=>[e.dataset.glyph,e.getAttribute('aria-hidden')])),[['app-store','true'],['website','true']]);
 await page.keyboard.press('Escape');assert.equal(await updateTrigger.getAttribute('aria-expanded'),'false');assert.equal(await updateTrigger.evaluate(e=>document.activeElement===e),true);
 await updateTrigger.click();await allIw.getByRole('button',{name:'Downloads',exact:true}).click();assert.equal(await updateTrigger.getAttribute('aria-expanded'),'false');await page.keyboard.press('Escape');

 assert.equal(await allIw.locator('.downloads .download').count(),6);assert.deepEqual(await allIw.locator('.downloads .download').allTextContents(),['iPhone 18 Pro','iPhone Duo','iPad Pro','Website','App Store','Website']);const downloadGroup=allIw.getByRole('group',{name:'Downloads'}),desktopDownload=downloadGroup.getByRole('button',{name:'Downloads',exact:true});assert.deepEqual(await downloadGroup.locator('.download-links [data-device-symbol]').evaluateAll(els=>els.map(e=>[e.dataset.deviceSymbol,e.getAttribute('aria-hidden')])),[['iphone.gen3','true'],['iphone.duo','true'],['ipad.gen2','true']]);assert.equal(await downloadGroup.locator('.download-links svg[data-glyph=website]').count(),2);for(const name of ['iphone.gen3','iphone.duo','ipad.gen2']){const r=await page.request.get(rootUrl+'/icons/devices/'+name+'.png');assert.equal(r.status(),200);assert.equal(r.headers()['content-type'],'image/png')}assert.equal(await downloadGroup.getByRole('link').count(),0);assert.equal(await desktopDownload.getAttribute('aria-expanded'),'false');assert.equal(await desktopDownload.locator('svg.download-glyph').getAttribute('aria-hidden'),'true');assert.equal(await downloadGroup.locator('.download-separator').count(),0);assert.equal(await downloadGroup.locator('.comparison-heading').count(),1);assert.deepEqual(await downloadGroup.locator('.download-group-heading').allTextContents(),['Exports','Comparisons']);for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.mouse.move(0,0);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);await awaitGlass();const paint=await desktopDownload.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,material:getComputedStyle(e,'::before').borderImageSource}));assert.equal(paint.bg,'rgba(0, 0, 0, 0)');assert.ok(paint.material.includes(scheme+'-download.webp'));await desktopDownload.hover();await page.waitForFunction(()=>getComputedStyle(document.querySelector('article.card[data-app=iwatch] .download-toggle'),'::before').filter!=='none');await desktopDownload.click();assert.equal(await desktopDownload.getAttribute('aria-expanded'),'true');assert.deepEqual(await downloadGroup.getByRole('link').allTextContents(),['iPhone 18 Pro','iPhone Duo','iPad Pro','Website','App Store','Website']);assert.ok(await downloadGroup.getByRole('link').evaluateAll(links=>links.every(a=>a.getAttribute('href').startsWith('/api/assets/iwatch/'))));assert.equal(await downloadGroup.getByRole('link').first().evaluate(e=>document.activeElement===e),true);assert.equal(await downloadGroup.getByRole('link',{name:'Website Exports',exact:true}).count(),1);assert.equal(await downloadGroup.getByRole('link',{name:'Website Comparison',exact:true}).count(),1);assert.ok(await downloadGroup.getByRole('link').evaluateAll(els=>els.every(e=>getComputedStyle(e).whiteSpace==='nowrap'&&e.scrollWidth<=e.clientWidth+1)));const menu=await downloadGroup.locator('.download-links').boundingBox(),card=await allIw.boundingBox(),btn=await desktopDownload.boundingBox();assert.ok(menu.x>=card.x&&menu.x+menu.width<=card.x+card.width&&menu.y>=card.y&&menu.y+menu.height<=btn.y,'desktop menu fits inside its card');if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/desktop-download-'+scheme+'.png'});await page.keyboard.press('Escape');assert.equal(await desktopDownload.getAttribute('aria-expanded'),'false');assert.equal(await desktopDownload.evaluate(e=>document.activeElement===e),true)}await page.emulateMedia({colorScheme:'light'});await desktopDownload.click();await allIw.locator('.row').click();assert.equal(await desktopDownload.getAttribute('aria-expanded'),'false');
 const downloadBox=await allIw.locator('.downloads').boundingBox(),controlsBox=await allIw.locator('.delivery-controls').boundingBox(),cardBox=await allIw.boundingBox();
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertMainControlSizes(page)}await page.emulateMedia({colorScheme:'light'});
 assert.ok(controlsBox.x>downloadBox.x);assert.ok(Math.abs(cardBox.x+cardBox.width-controlsBox.x-controlsBox.width-24)<=2);assert.ok(Math.abs(controlsBox.y-downloadBox.y)<28);
 const mobileUrls=await allIw.locator('.download-links a').evaluateAll(a=>a.map(e=>e.getAttribute('href')));
 await page.setViewportSize({width:390,height:844});for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertMainControlSizes(page)}await page.emulateMedia({colorScheme:'light'});const appNav=page.locator('#apps'),filter=page.getByRole('button',{name:'Filter apps: All Apps'}),actionBox=await page.locator('.title-tools').boundingBox(),filterBox=await filter.boundingBox();
 for(const width of [320,390,680]){
  await page.setViewportSize({width,height:844});
  await page.waitForFunction(()=>{const n=document.getElementById('apps'),e=document.getElementById('appFilterButton'),r=e.getBoundingClientRect();return n.dataset.compact==='true'&&r.width<88&&r.height===44});
  // Firefox protocol rounding may return 43.999999px when y is fractional.
  // Assert exact DOM CSS-pixel height (not rounded protocol coordinates).
  const bounds=await filter.evaluate(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height}});assert.ok(bounds.width<88&&bounds.height===44,'compact app trigger retains a 44px target without visible text '+JSON.stringify({width,bounds}));
  assert.equal(await filter.locator('#appFilterLabel').isVisible(),false);assert.equal(await filter.locator('#appFilterIcon svg').isVisible(),true);
  await filter.click();assert.deepEqual(await appNav.locator('a > span:not(.filter-check)').allTextContents(),['All Apps','iWatch','Homestead','Renfo']);assert.ok(await appNav.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}));await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:390,height:844});
 assert.equal(await appNav.isVisible(),false);assert.equal(await filter.getAttribute('aria-expanded'),'false');assert.equal(await filter.locator('img').count(),0);assert.ok(Math.abs(actionBox.y-filterBox.y)<=1&&actionBox.x>=filterBox.x+filterBox.width);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await filter.click();assert.equal(await appNav.isVisible(),true);assert.deepEqual(await appNav.locator('a > span:not(.filter-check)').allTextContents(),['All Apps','iWatch','Homestead','Renfo']);assert.equal(await appNav.locator('[aria-current=page] .filter-check').getAttribute('aria-hidden'),'true');assert.ok(await appNav.locator('[aria-current=page]').evaluate(e=>e.querySelector('.filter-check').getBoundingClientRect().left<e.querySelector('span:not(.filter-check)').getBoundingClientRect().left));assert.equal(await appNav.locator('a:not([aria-current=page]) .filter-check').first().evaluate(e=>getComputedStyle(e).visibility),'hidden');assert.equal(await appNav.locator('img').count(),3);assert.equal(await appNav.getByRole('link',{name:'All Apps'}).getAttribute('aria-current'),'page');assert.equal(await appNav.getByRole('link',{name:'All Apps'}).locator('svg.all-apps-icon').count(),1);assert.equal(await filter.locator('svg.all-apps-icon').count(),1);for(const icon of [appNav.getByRole('link',{name:'All Apps'}).locator('svg.all-apps-icon'),filter.locator('svg.all-apps-icon')]){const style=await icon.evaluate(e=>({w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height,r:getComputedStyle(e).borderRadius,bg:getComputedStyle(e).backgroundColor,rects:[...e.querySelectorAll('rect')].map(r=>({fill:getComputedStyle(r).fill,stroke:getComputedStyle(r).stroke,rx:r.getAttribute('rx')}))}));assert.equal(style.w,24);assert.equal(style.h,24);assert.equal(style.r,'25%');assert.notEqual(style.bg,'rgba(0, 0, 0, 0)');assert.equal(style.rects.length,4);assert.ok(style.rects.every(r=>r.fill!=='none'&&r.stroke==='none'&&Number(r.rx)>0),'four filled rounded squares');}assert.equal(await appNav.getByRole('link',{name:'All Apps'}).locator('svg.all-apps-icon').getAttribute('aria-hidden'),'true');if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/mobile-app-filter.png'});await page.keyboard.press('Escape');assert.equal(await filter.evaluate(e=>document.activeElement===e),true);assert.equal(await appNav.isVisible(),false);
 await filter.click();await appNav.getByRole('link',{name:'Renfo',exact:true}).click();await page.waitForURL(rootUrl+'/renfo');await page.locator('#batches[aria-busy=false]').waitFor();const chosen=page.getByRole('button',{name:'Filter apps: Renfo'});assert.equal(await chosen.locator('img').getAttribute('src'),'/icons/renfo.png');assert.equal(await chosen.locator('#appFilterLabel').isVisible(),false);assert.ok(Math.abs((await chosen.boundingBox()).width-filterBox.width)<1,'selected app trigger does not resize');assert.equal(await appNav.isVisible(),false);assert.equal(await chosen.evaluate(e=>document.activeElement===e),true);await page.goBack();await page.waitForURL(rootUrl+'/');await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await filter.isVisible(),true);await page.goForward();await page.waitForURL(rootUrl+'/renfo');await page.locator('#batches[aria-busy=false]').waitFor();await chosen.click();await appNav.getByRole('link',{name:'All Apps'}).click();await page.locator('#batches[aria-busy=false]').waitFor();assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);await filter.click();await page.locator('#moreButton').click();assert.equal(await appNav.isVisible(),false);await page.keyboard.press('Escape');

 const mobileDate=allIw.locator('.batch-date time');assert.equal(await mobileDate.locator('.date-wide').isVisible(),false);assert.equal(await mobileDate.locator('.date-compact').isVisible(),true);assert.equal(await mobileDate.locator('.compact-time').evaluate(e=>getComputedStyle(e).whiteSpace),'nowrap');assert.ok(await mobileDate.getAttribute('datetime'));assert.ok(await mobileDate.getAttribute('title'));assert.equal(await mobileDate.getAttribute('aria-label'),await mobileDate.getAttribute('title'));
 const mobileGroup=allIw.getByRole('group',{name:'Downloads'}),downloadButton=mobileGroup.getByRole('button',{name:'Downloads',exact:true});assert.equal(await downloadButton.getAttribute('aria-expanded'),'false');assert.equal(await mobileGroup.getByRole('link').count(),0);const mobileButtonBox=await downloadButton.boundingBox(),deliveryBox=await allIw.getByRole('button',{name:'Update',exact:true}).boundingBox();assert.ok(Math.abs(mobileButtonBox.y-deliveryBox.y)<=4&&mobileButtonBox.x<deliveryBox.x);
 await downloadButton.click();assert.equal(await downloadButton.getAttribute('aria-expanded'),'true');assert.deepEqual(await mobileGroup.getByRole('link').allTextContents(),['iPhone 18 Pro','iPhone Duo','iPad Pro','Website','App Store','Website']);assert.deepEqual(await mobileGroup.getByRole('link').evaluateAll(a=>a.map(e=>e.getAttribute('href'))),mobileUrls);assert.equal(await mobileGroup.getByRole('link').first().evaluate(e=>document.activeElement===e),true);
 if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/mobile-download-menu.png'});await page.keyboard.press('Escape');assert.equal(await downloadButton.getAttribute('aria-expanded'),'false');assert.equal(await downloadButton.evaluate(e=>document.activeElement===e),true);await downloadButton.click();await allIw.locator('.row').click();assert.equal(await downloadButton.getAttribute('aria-expanded'),'false');
 await page.setViewportSize({width:1280,height:800});assert.equal(await mobileGroup.getByRole('link').count(),0);assert.equal(await downloadButton.count(),1);

 // Merely browsing verified batches must never create an approval or delivery request.
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/state/')).length,0);
 const timestamps=await page.locator('#batches>.card[data-batch-timestamp]').evaluateAll(cards=>cards.map(c=>Date.parse(c.dataset.batchTimestamp)));assert.deepEqual(timestamps,[...timestamps].sort((a,b)=>b-a));
 assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),'/favicon.svg');assert.equal(await page.locator('.brand-mark svg').getAttribute('stroke'),'#345F91');const favicon=await page.request.get(rootUrl+'/favicon.svg');assert.equal(favicon.status(),200);assert.match(favicon.headers()['content-type'],/^image\/svg\+xml/);
 const delayed='**/api/batches/homestead';
 let release,finished;const gate=new Promise(resolve=>{release=resolve}),handled=new Promise(resolve=>{finished=resolve});await page.route(delayed,async route=>{await gate;try{await route.continue()}finally{finished()}});
 await page.getByRole('link',{name:'Homestead',exact:true}).click();await page.waitForURL(rootUrl+'/homestead');
 await page.getByRole('link',{name:'Renfo',exact:true}).click();await page.waitForURL(rootUrl+'/renfo');
 await page.locator('#batches[aria-busy=false]').waitFor();release();await handled;await page.unroute(delayed);
 assert.equal(await page.locator('article.card .row h2').first().innerText(),'Renfo');
 await page.route('**/api/batches/homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Studio operation failed'})}));
 await page.getByRole('link',{name:'Homestead',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 assert.equal(await page.locator('article.card .row h2').first().innerText(),'Homestead');assert.match(await page.locator('#status').innerText(),/Could not refresh batches/);
 await page.unroute('**/api/batches/homestead');
 await page.getByRole('button',{name:'Retry Loading Batches'}).click();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('#status').textContent(),'');assert.equal(await page.locator('article.card .row h2').first().innerText(),'Homestead');
 // First-load failure has a reachable recovery action, not a blank page.
 await page.route('**/api/batches/homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Studio operation failed'})}));await page.reload();await page.getByRole('button',{name:'Retry Loading Batches'}).waitFor();assert.equal(await page.getByText('Loading batches…',{exact:true}).count(),0);
 await page.route('**/api/requests?app=homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary workflow status error'})}));await page.getByRole('button',{name:'More Actions'}).click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();const firstErrorDialog=page.getByRole('dialog',{name:'Workflow Status'});await firstErrorDialog.getByRole('button',{name:'Retry Loading Workflow Status'}).waitFor();assert.equal(await firstErrorDialog.getByText('Loading workflow status…',{exact:true}).count(),0);await page.unroute('**/api/requests?app=homestead');await firstErrorDialog.getByRole('button',{name:'Retry Loading Workflow Status'}).click();await firstErrorDialog.getByText('No workflow requests yet.').waitFor();await firstErrorDialog.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.unroute('**/api/batches/homestead');await page.getByRole('button',{name:'Retry Loading Batches'}).click();await page.locator('article.card[data-app=homestead]').waitFor();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('#status').textContent(),'');
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();

 assert.equal(await page.getByRole('heading',{name:'Batches'}).count(),1);assert.equal(await page.locator('h1.sr-only').count(),1);assert.equal(await page.locator('.intro #apps').count(),1);assert.equal(await page.locator('.intro .title-tools').count(),1);assert.ok((await page.locator('#moreButton').boundingBox()).x<(await page.locator('#capture').boundingBox()).x);
 assert.equal(await page.getByRole('heading',{name:'All Apps'}).count(),0);assert.equal(await page.getByText('Review and deliver screenshots for your apps.',{exact:true}).count(),0);
 const account=page.getByRole('button',{name:'Account menu'});assert.equal(await account.getAttribute('aria-expanded'),'false');await page.waitForFunction(()=>document.getElementById('accountName').textContent==='Verified Owner');assert.equal(await account.innerText(),'');assert.equal((await account.boundingBox()).width,44);assert.equal((await account.boundingBox()).height,44);const headerBefore=await page.locator('.topbar-inner').boundingBox();await page.setViewportSize({width:320,height:800});assert.ok(await account.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));assert.ok(await page.locator('.brand').evaluate(e=>e.getBoundingClientRect().right<=innerWidth));await page.setViewportSize({width:1280,height:800});assert.deepEqual(await page.locator('.topbar-inner').boundingBox(),headerBefore);assert.equal(await account.locator('img').getAttribute('src'),'/api/account/avatar');await account.locator('img').evaluate(i=>i.decode());
 assert.equal(await page.getByRole('button',{name:'Sign Out'}).count(),0);await account.click();assert.equal(await page.getByRole('heading',{name:'Verified Owner',exact:true}).isVisible(),true);assert.equal(await page.locator('#accountMenu > :first-child').getAttribute('id'),'accountName');assert.equal(await page.locator('#accountMenu > :last-child').getAttribute('id'),'studioBuild');assert.equal(await page.getByRole('button',{name:'Sign Out'}).count(),1);assert.equal(await page.locator('#studioBuild').innerText(),'Build 61 · c32df19');assert.equal(await page.locator('#studioBuild').isVisible(),true);assert.equal(await account.getAttribute('aria-expanded'),'true');const accountSignOut=page.getByRole('button',{name:'Sign Out',exact:true});assert.equal(await accountSignOut.locator('svg.menu-icon').getAttribute('aria-hidden'),'true');assert.equal(await accountSignOut.locator('svg.menu-icon').getAttribute('focusable'),'false');if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/account-menu-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/account-menu-mobile.png'});await page.setViewportSize({width:1280,height:800});}await page.keyboard.press('Escape');assert.equal(await account.getAttribute('aria-expanded'),'false');assert.equal(await account.evaluate(e=>document.activeElement===e),true);await account.click();await page.locator('.intro').click({position:{x:1,y:1}});assert.equal(await account.getAttribute('aria-expanded'),'false');
 assert.equal(await page.getByRole('button',{name:'New Batch',exact:true}).count(),1);
 const more=page.getByRole('button',{name:'More Actions'});
 assert.equal(await more.getAttribute('aria-expanded'),'false');
 await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');
 assert.equal(await page.getByRole('button',{name:'Import Batch'}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Workflow Status',exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Verify Connection',exact:true}).count(),0);
 for(const label of ['Import Batch','Workflow Status']){const row=page.getByRole('button',{name:label,exact:true}),icon=row.locator('svg.menu-icon');assert.equal(await icon.count(),1);assert.equal(await icon.getAttribute('aria-hidden'),'true');assert.equal(await icon.getAttribute('focusable'),'false');assert.equal((await icon.boundingBox()).width,18);assert.equal(await row.evaluate(e=>e.textContent.trim()),label)}
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/more-menu-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/more-menu-mobile.png'});await page.setViewportSize({width:1280,height:800});}
 await page.keyboard.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');
 assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 const requestsBefore=[...map.keys()].filter(k=>k.startsWith('studio/requests/')).length;
 assert.equal(await page.locator('#batchCount').evaluate(e=>getComputedStyle(e).position),'absolute');
 assert.equal(await page.locator('#batchCount').getAttribute('aria-live'),'polite');
 let releaseWorkflow,finishWorkflow;const workflowGate=new Promise(r=>{releaseWorkflow=r}),workflowDone=new Promise(r=>{finishWorkflow=r});
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();await workflowGate;try{await route.continue()}finally{finishWorkflow()}});
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 const workflows=page.getByRole('dialog',{name:'Workflow Status',exact:true});
 await workflows.waitFor();await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();
 assert.equal(await page.locator('#workflowMessage').textContent(),'');
 assert.equal(await workflows.getByText('Loading workflow status…',{exact:true}).count(),0);
 const workflowBefore=await workflows.boundingBox();
 const rowBefore=await workflows.locator('.workflow-entry').first().boundingBox();
 releaseWorkflow();await workflowDone;await page.unroute('**/api/requests');
 await workflows.locator('#requests[aria-busy=false]').waitFor();
 for(const key of ['x','y','width','height']){assert.ok(Math.abs((await workflows.boundingBox())[key]-workflowBefore[key])<=1,'cached dialog geometry '+key);assert.ok(Math.abs((await workflows.locator('.workflow-entry').first().boundingBox())[key]-rowBefore[key])<=1,'cached row geometry '+key)}

 assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),1);
 const workflowHeader=workflows.locator('.panel-header'),workflowBody=workflows.locator('.panel-body'),workflowClose=workflows.getByRole('button',{name:'Close Workflow Status'});
 assert.equal(await workflowHeader.getByRole('heading',{name:'Workflow Status'}).count(),1);assert.equal(await workflowHeader.getByRole('button',{name:'Close Workflow Status'}).count(),1);assert.equal(await workflowClose.locator('svg').getAttribute('aria-hidden'),'true');
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);await awaitGlass();await page.waitForFunction(e=>getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)',await workflowClose.elementHandle());const paint=await workflowClose.evaluate(e=>({bg:getComputedStyle(e).backgroundColor,face:getComputedStyle(e,'::before').backgroundImage,shadow:getComputedStyle(e).boxShadow,pointer:getComputedStyle(e,'::before').pointerEvents,filter:getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter}));assert.equal(paint.bg,'rgba(0, 0, 0, 0)');assert.match(paint.face,new RegExp(scheme+'-circle\.webp'));assert.equal(paint.shadow,'none');assert.equal(paint.pointer,'none');assert.equal(paint.filter,'none')}
 await page.emulateMedia({colorScheme:'light'});await awaitGlass();
 const closeBox=await workflowClose.boundingBox(),titleBox=await workflowHeader.getByRole('heading').boundingBox();assert.equal(closeBox.width,44);assert.equal(closeBox.height,44);assert.ok(closeBox.x>titleBox.x);assert.ok(await workflowClose.evaluate(e=>parseFloat(getComputedStyle(e).borderRadius)>=22));assert.equal(await workflowBody.evaluate(e=>getComputedStyle(e).overflowY),'auto');assert.equal(await workflowBody.getByRole('button',{name:'Close Workflow Status'}).count(),0);
 await page.setViewportSize({width:390,height:300});const mobileHeader=await workflowHeader.boundingBox();assert.ok(await workflowBody.evaluate(e=>e.scrollHeight>e.clientHeight));await workflowBody.evaluate(e=>e.scrollTop=e.scrollHeight);assert.deepEqual(await workflowHeader.boundingBox(),mobileHeader);assert.ok(mobileHeader.x>=0&&mobileHeader.x+mobileHeader.width<=390);await page.setViewportSize({width:1280,height:800});

 assert.equal(await workflows.getByText('Capturing',{exact:true}).count(),1);
 assert.equal(await workflows.getByText('Batch Created',{exact:true}).count(),1);
 assert.equal(await workflows.getByText('Not Started',{exact:true}).count(),1);
 assert.equal(await workflows.locator('.workflow-group').count(),0);
 assert.equal(await workflows.locator('.workflow-entry.card .row .app-title').count(),3);
 assert.equal(await workflows.locator('.workflow-entry.card .row .batch-date time').count(),3);
 assert.equal(await workflows.locator('.workflow-entry.card .job-description').count(),3);
 assert.deepEqual(await workflows.locator('.workflow-entry .row h3').allTextContents(),['Renfo','iWatch','iWatch']);assert.ok(await workflows.locator('.workflow-entry .batch-date').evaluateAll(els=>els.every(e=>e.textContent.startsWith('New Batch · '))));
 assert.equal(await workflows.locator('.workflow-entry .row img').first().getAttribute('src'),'/icons/renfo.png');assert.equal(await workflows.locator('.workflow-entry .batch-date').first().evaluate(e=>getComputedStyle(e).fontSize),'12px');await page.setViewportSize({width:320,height:800});assert.ok(await workflows.locator('.panel-body').evaluate(e=>e.scrollWidth<=e.clientWidth));assert.ok(await workflows.locator('.workflow-entry .row').evaluateAll(els=>els.every(e=>e.scrollWidth<=e.clientWidth)));await page.setViewportSize({width:1280,height:800});
 assert.equal(await workflows.getByText('The workflow is running. Images appear once verified.',{exact:true}).count(),1);
 assert.equal(await workflows.getByText('A reviewable batch was created.',{exact:true}).count(),1);
 const runningJob=workflows.locator('.workflow-entry').filter({has:page.getByText('Capturing',{exact:true})});assert.equal(await runningJob.getByRole('link',{name:'View Run'}).getAttribute('href'),'https://github.com/Tygann/Portfolio/actions/runs/9123');
 assert.equal(await runningJob.locator('.row .badge').count(),1);for(const job of await workflows.locator('.workflow-entry .row').all()){const row=await job.boundingBox(),pill=await job.locator('.badge').boundingBox();assert.ok(Math.abs(row.x+row.width-pill.x-pill.width-16)<=1,'status pill aligns to trailing edge')}assert.equal(await runningJob.locator('.job-detail .download').count(),1);assert.equal(await runningJob.getByRole('button',{name:'Retry Run'}).count(),0);

 await assertBadge(workflows.getByText('Capturing',{exact:true}),'progress');await assertBadge(workflows.getByText('Batch Created',{exact:true}),'success');await assertBadge(workflows.getByText('Not Started',{exact:true}),'neutral');
 assert.equal(await workflows.getByRole('button',{name:'Verify Workflow'}).count(),0);
 assert.equal(await workflows.getByText('Tracks new batches and delivery requests. Viewing status does not start a workflow.',{exact:true}).count(),1);
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,requestsBefore);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/workflow-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/workflow-mobile.png'});await page.setViewportSize({width:1280,height:800});}
 await page.keyboard.press('Escape');assert.equal(await workflows.isVisible(),false);assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();
 await workflows.getByRole('heading',{name:'Workflow Status'}).click();assert.equal(await workflows.isVisible(),true);
 const bounds=await workflows.boundingBox();await page.mouse.move(bounds.x+20,bounds.y+20);await page.mouse.down();await page.mouse.move(4,4);await page.mouse.up();assert.equal(await workflows.isVisible(),true);
 await page.mouse.click(4,4);await workflows.waitFor({state:'hidden'});assert.equal(await more.evaluate(e=>document.activeElement===e),true);

 await page.route('**/api/requests',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary workflow status error'})}));
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 await workflows.getByRole('heading',{name:'Renfo'}).waitFor();await workflows.getByText(/Could not refresh workflow status/).waitFor();
 assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);
 await page.unroute('**/api/requests');await workflows.getByRole('button',{name:'Retry Loading Workflow Status'}).click();await workflows.locator('#requests[aria-busy=false]').waitFor();assert.equal(await workflows.locator('#workflowMessage').textContent(),'');assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);
 await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 // An older All response must not overwrite a reopened app-scoped dialog.
 let staleRelease,staleFinish;const staleGate=new Promise(r=>{staleRelease=r}),staleDone=new Promise(r=>{staleFinish=r});let staleObserved=false;
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();staleObserved=true;await staleGate;try{await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({requests:[{app:'renfo',action:'capture',requestedAt:'2026-12-22T09:00:00Z',status:'queued'}]})})}finally{staleFinish()}});
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'Renfo'}).waitFor();
 assert.equal(staleObserved,true);await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.getByRole('link',{name:'iWatch',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);
 staleRelease();await staleDone;await page.unroute('**/api/requests');await workflows.locator('#requests[aria-busy=false]').waitFor();
 assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);
 await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();


 assert.equal(await page.locator('#apps').evaluate(e=>getComputedStyle(e).borderBottomWidth),'0px');
 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 const picker=page.getByRole('dialog',{name:'New Batch'});
 await picker.waitFor();
 assert.equal(await picker.getByRole('checkbox').count(),3);
 assert.equal(await picker.locator('input:checked').count(),0);
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 const inactivePrimary=await picker.getByRole('button',{name:'Start Capture'}).evaluate(e=>({fg:getComputedStyle(e).color,opacity:Number(getComputedStyle(e).opacity)}));assert.equal(inactivePrimary.fg,'rgb(255, 255, 255)');assert.ok(inactivePrimary.opacity<1,'disabled primary remains visibly inactive');
 await picker.getByRole('checkbox',{name:'Homestead'}).check();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 assert.equal(await picker.getByText('Cloud capture is not enabled yet.',{exact:true}).count(),1);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/picker-desktop.png'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/picker-mobile.png'});await page.setViewportSize({width:1280,height:800});}
 await picker.getByRole('button',{name:'Cancel'}).click();
 assert.equal(await picker.isVisible(),false);
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,3);

 assert.equal(await page.getByText('Private',{exact:true}).count(),0);
 assert.equal(await page.locator('.brand-mark svg').count(),1);
 assert.equal(await page.locator('article.card').count(),completedCount);
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);for(const selector of ['#accountMenu','#moreMenu','.download-links','.update-links','.gallery-menu-links'])await assertSharedMenu(page.locator(selector).first());await page.setViewportSize({width:390,height:844});await page.locator('nav#apps[data-compact=true]').waitFor({state:'attached'});await assertSharedMenu(page.locator('nav#apps'));await page.setViewportSize({width:1280,height:800});await page.locator('nav#apps[data-compact=false]').waitFor({state:'attached'})}
 await page.emulateMedia({colorScheme:'light'});

 assert.equal(await page.getByRole('link',{name:/Open (iWatch|Homestead|Renfo)/}).count(),0);
 assert.equal(await page.locator('article.card .activity').count(),0);
 const iw=page.locator('article.card[data-app=iwatch]').first(),iwIncoming=page.locator('.incoming-batch[data-app=iwatch]'),renIncoming=page.locator('.incoming-batch[data-app=renfo]');
 assert.equal(await iw.locator('.row .badge').innerText(),'Ready');
 assert.equal(await iwIncoming.locator('.badge').innerText(),'Not Started');
 assert.equal(await iwIncoming.locator('.row h2').innerText(),'iWatch');
 assert.equal(await iwIncoming.locator('.row img').getAttribute('src'),await iw.locator('.row img').getAttribute('src'));
 assert.equal(await iwIncoming.locator('.row time').count(),1);
 assert.equal(await iwIncoming.locator('.incoming-description').getByText('New Batch',{exact:true}).count(),0);assert.equal(await iwIncoming.locator('.incoming-description p').count(),1);
 assert.equal(await iwIncoming.locator('.row .badge').count(),1);
 assert.ok(await page.locator('.card[data-app=iwatch]').first().evaluate(e=>e.classList.contains('incoming-batch')));
 assert.equal(await iw.locator('.row .badge').count(),1);
 assert.match(await iwIncoming.locator('.incoming-description p').innerText(),/^Cloud capture was not enabled for this request\.\s+Details$/);assert.equal(await iwIncoming.locator('.incoming-description p button').count(),1);
 assert.equal(await renIncoming.locator('.badge').innerText(),'Capturing');
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertBadge(iw.locator('.row .badge'),'success');await assertBadge(iwIncoming.locator('.row .badge'),'neutral');await assertBadge(renIncoming.locator('.row .badge'),'progress')}await page.emulateMedia({colorScheme:'light'});
 assert.equal(await renIncoming.locator('.row h2').innerText(),'Renfo');
 assert.equal(await renIncoming.locator('.badge').evaluate(e=>getComputedStyle(e,'::before').animationName),'status-spin');
 assert.equal(await iwIncoming.locator('.badge').evaluate(e=>getComputedStyle(e,'::before').animationName),'none');
 await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await renIncoming.locator('.badge').evaluate(e=>getComputedStyle(e,'::before').animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});
 assert.equal(await iwIncoming.locator('.incoming-description button').innerText(),'Details');
 assert.equal(await renIncoming.getByText('The workflow is running. Images appear once verified.',{exact:true}).count(),1);
 await iwIncoming.getByRole('button',{name:'Details for iWatch New Batch'}).click();
 await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 assert.equal(await page.locator('.incoming-batch').count(),2);
 assert.equal(await page.locator('figure figcaption').count(),completedCount*5);
 assert.ok((await page.locator('figure figcaption').allTextContents()).every(Boolean));
 assert.equal(await page.locator('figure a figcaption').count(),0);assert.ok(await page.locator('figure figcaption').evaluateAll(els=>els.every(e=>getComputedStyle(e).textAlign==='center')));
 assert.ok((await page.locator('article.card[data-app=iwatch] figure button').first().getAttribute('data-full-src')).startsWith('/api/assets/iwatch/'));
 assert.notEqual(await page.locator('figure button').nth(0).getAttribute('data-full-src'),await page.locator('figure button').nth(1).getAttribute('data-full-src'));
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({requests:[{app:'iwatch',action:'capture',requestId:'fake',requestedAt:'2026-12-22T09:00:00Z',status:'needs-review',githubConclusion:'cancelled',runId:'123',retryAllowed:false}]})})});
 await page.reload();await page.getByText('Interrupted',{exact:true}).first().waitFor();
 const stopped=page.locator('.incoming-batch');assert.match(await stopped.locator('.incoming-description p').innerText(),/^The workflow was canceled before a batch was verified\.\s+Details$/);
 assert.equal(await stopped.getByRole('button',{name:'Details for iWatch New Batch'}).count(),1);
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertBadge(stopped.locator('.row .badge'),'danger')}await page.emulateMedia({colorScheme:'light'});
 assert.equal(await stopped.getByText('Screenshots captured',{exact:false}).count(),0);
 await page.unroute('**/api/requests');await page.reload();await page.locator('.incoming-batch').first().waitFor();
 await page.getByRole('link',{name:'iWatch',exact:true}).click();
 await page.locator('.incoming-batch').waitFor();
 assert.ok(await page.locator('#batches>.card').first().evaluate(e=>e.classList.contains('incoming-batch')));
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);await workflows.getByRole('button',{name:'Close Workflow Status'}).click();assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 assert.equal(await picker.getByRole('checkbox',{name:'iWatch'}).isChecked(),true);
 assert.equal(await picker.locator('input:checked').count(),1);
 await picker.getByRole('button',{name:'Cancel'}).click();
 assert.equal(await page.locator('.incoming-batch .badge').innerText(),'Not Started');
 assert.equal(await page.locator('article.card .activity').count(),0);
 assert.equal(await page.locator('article.card .row .badge').first().innerText(),'Ready');
 assert.equal(await page.locator('article.card').count(),iwCompletedCount);assert.ok(await page.locator('figure figcaption').evaluateAll(els=>els.every(e=>getComputedStyle(e).textAlign==='center')));assert.equal(await page.locator('figure figcaption').count(),iwCompletedCount*5);assert.equal(await page.locator('article.card').first().getByRole('button',{name:'Approve Batch'}).count(),0);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/incoming-detail-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/incoming-detail-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:800});}
 await page.getByRole('link',{name:'All',exact:true}).click();await page.locator('.incoming-batch').first().waitFor();
 assert.equal(await page.locator('details.troubleshooting').count(),0);
 assert.equal(await page.getByRole('link',{name:'All',exact:true}).getAttribute('aria-current'),'page');
 await awaitGlass();assert.match(await page.locator('#capture').evaluate(e=>getComputedStyle(e,'::before').borderImageSource),/light-primary-brand\.webp/);
 await awaitGlass();assert.match(await page.locator('#moreButton').evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/light-circle\.webp/);
 assert.equal(await page.locator('#apps a img').count(),3);await page.locator('#apps a img').evaluateAll(imgs=>Promise.all(imgs.map(im=>im.decode())));assert.equal(await page.getByRole('link',{name:'All',exact:true}).locator('svg.all-apps-icon').count(),1);if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-desktop.png',fullPage:true});}await page.getByRole('link',{name:'Homestead',exact:true}).click();await page.getByRole('button',{name:'Update',exact:true}).waitFor();await page.waitForFunction(()=>getComputedStyle(document.querySelector('#apps a[data-app=homestead]'),'::before').borderImageSource.includes('light-primary-homestead.webp'));assert.equal(await page.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);assert.equal(await page.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),true);assert.equal(await page.locator('.downloads .download').count(),6);assert.deepEqual(await page.locator('.downloads .download').allTextContents(),['iPhone 18 Pro','iPhone Duo','iPad Pro','Website','App Store','Website']);assert.equal(await page.getByRole('group',{name:'Downloads'}).getByRole('link').count(),0);assert.equal(await page.getByRole('group',{name:'Downloads'}).getByRole('button',{name:'Downloads'}).count(),1);await page.locator('article.card .row .status-success').waitFor();for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertBadge(page.locator('article.card .row .badge'),'success')}await page.emulateMedia({colorScheme:'light'});
 assert.equal(await page.getByRole('button',{name:'Approve Batch'}).count(),0);assert.equal(await page.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);assert.equal(await page.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),true);assert.equal(await page.getByText('Delivery setup is still being verified.',{exact:true}).count(),1);assert.equal(await page.locator('.downloads .download').count(),6);
 if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/approved-disabled.png',fullPage:true});
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,3);assert.equal([...map.keys()].filter(k=>k.startsWith('studio/state/')).length,0);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.equal(await page.locator('article.card .download-separator').count(),0);const mobileDownloads=await page.locator('article.card .downloads').boundingBox(),mobileControls=await page.locator('article.card .delivery-controls').boundingBox();assert.ok(Math.abs(mobileControls.y-mobileDownloads.y)<=4||Math.abs((await page.getByRole('button',{name:'Update',exact:true}).boundingBox()).y-mobileDownloads.y)<=4);assert.equal(await page.locator('article.card .downloads').getByRole('button',{name:'Downloads',exact:true}).count(),1);assert.deepEqual(errors,[]);
 // Mock an explicitly configured capture-ready page only. Every POST is intercepted before the Worker can see it.
 const sent=[];
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='POST')return route.continue();const payload=route.request().postDataJSON();sent.push(payload);return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({...payload,requestId:payload.requestId||'a'.repeat(64),dispatchStatus:'dispatched'})})});
 Object.assign(env,{STUDIO_DISPATCH_ENABLED:'true',STUDIO_CAPTURE_EXECUTE_ENABLED:'true',STUDIO_WEBSITE_EXECUTE_ENABLED:'true',STUDIO_APPSTORE_EXECUTE_ENABLED:'false',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 await page.getByRole('button',{name:'Filter apps: Homestead'}).click();await page.getByRole('link',{name:'All Apps',exact:true}).click();await page.reload();await page.locator('article.card').getByRole('heading',{name:'iWatch',exact:true}).first().waitFor();
 const approved=page.locator('article.card[data-app=homestead]');await approved.locator('.status-success').waitFor();assert.equal(await approved.getByRole('button',{name:'Approve Batch'}).count(),0);
 const update=approved.getByRole('button',{name:'Update',exact:true});
 await update.focus();await update.press('Enter');assert.equal(await approved.getByRole('button',{name:'Website',exact:true}).evaluate(e=>document.activeElement===e),true);assert.equal(await update.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await update.evaluate(e=>document.activeElement===e),true);assert.deepEqual(sent,[]);
 assert.equal(await approved.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),false);assert.equal(await approved.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),true);assert.equal(await approved.getByText('App Store staging setup is still being verified.',{exact:true}).count(),1);
 const approvedId=await approved.getAttribute('data-batch-id'),manifest=map.get('studio/batches/homestead/'+approvedId+'/manifest.json'),approvedSha=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(manifest))).toString('hex');
 page.removeAllListeners('dialog');let confirmationText='';page.once('dialog',async d=>{confirmationText=d.message();await d.dismiss()});await approved.getByRole('button',{name:'Update',exact:true}).click();await approved.getByRole('button',{name:'Website',exact:true}).click();assert.match(confirmationText,/Publish.*Homestead.*live site/);assert.deepEqual(sent,[]);page.on('dialog',d=>d.accept());
 await approved.getByRole('button',{name:'Update',exact:true}).click();await approved.getByRole('button',{name:'Website',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();assert.deepEqual(sent,[{app:'homestead',action:'website',batchId:approvedId,manifestSha256:approvedSha,confirmation:'website'}]);await approved.getByText(/Website: a workflow request already exists/).waitFor();assert.equal(await approved.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);
 env.STUDIO_APPSTORE_EXECUTE_ENABLED='true';await page.reload();await approved.locator('.status-success').waitFor();assert.equal(await approved.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),false);// Force the exact CI breakpoint race once: from narrow reload to wide,
 // with the existing mobile menu callback queued but not yet delivered.
 await page.waitForFunction(()=>document.getElementById('apps').dataset.compact==='true');
 await page.evaluate(()=>{window.__holdAppFilterResize=true});
 await page.setViewportSize({width:1280,height:844});
 await page.waitForFunction(()=>window.__heldFilterResize.length>0);
 const interim=await page.locator('#apps a[data-app=all]').evaluate(e=>({compact:e.closest('nav').dataset.compact,font:getComputedStyle(e).fontSize,label:e.querySelector('span').textContent,width:innerWidth}));
 assert.deepEqual(interim,{compact:'true',font:'14px',label:'All Apps',width:1280});
 const sizes=assertMainControlSizes(page);
 await page.evaluate(()=>{window.__holdAppFilterResize=false;for(const deliver of window.__heldFilterResize.splice(0))deliver()});
 await sizes;
 for(const width of [1280,390,320]){await page.setViewportSize({width,height:844});for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await assertMainControlSizes(page)}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)}await page.setViewportSize({width:390,height:844});await page.emulateMedia({colorScheme:'light'});assert.equal(await approved.getByText(/setup is still being verified/).count(),0);assert.equal(await approved.locator('.downloads .download').count(),6);
 await approved.getByRole('button',{name:'Update',exact:true}).click();const updatePanel=await approved.locator('.update-links').boundingBox(),updateBox=await update.boundingBox(),batchBox=await approved.boundingBox();assert.ok(updatePanel.x>=batchBox.x&&updatePanel.x+updatePanel.width<=batchBox.x+batchBox.width&&updatePanel.y+updatePanel.height<=updateBox.y);assert.deepEqual(await approved.locator('.update-links button').allTextContents(),['App Store','Website']);
 if(process.env.STUDIO_VISUAL_OUTPUT)await approved.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/update-menu-mobile.png'});
 await approved.getByRole('button',{name:'App Store',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();assert.deepEqual(sent,[{app:'homestead',action:'website',batchId:approvedId,manifestSha256:approvedSha,confirmation:'website'},{app:'homestead',action:'appstore',batchId:approvedId,manifestSha256:approvedSha,confirmation:'appstore'}]);sent.length=0;
 if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/approved-ready.png',fullPage:true});
 // Verified receipts, not approval records or a successful dispatch, drive historical badges.
 const deliveryKeys=[];
 for(const [action,label] of [['website','Previously Published'],['appstore','Previously Delivered']]){
   const requestId=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(['homestead',approvedId,approvedSha,action].join(':')))).toString('hex');
   const requestedAt='2026-12-22T10:00:00Z',record={schemaVersion:1,requestId,app:'homestead',batchId:approvedId,manifestSha256:approvedSha,action,status:'queued',requestedAt},claim={schemaVersion:1,requestId,app:'homestead',action,runId:'1234',status:'running',updatedAt:requestedAt};
   for(const [key,value] of [['studio/requests/'+requestId+'.json',record],['studio/results/'+requestId+'/claim.json',claim],['studio/results/'+requestId+'/terminal.json',{...claim,status:'complete'}]]){map.set(key,JSON.stringify(value));deliveryKeys.push(key)}
   await page.reload();await approved.locator('.row .badge').filter({hasText:new RegExp('^'+label+'$')}).waitFor();
   assert.equal(await approved.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);
   assert.equal(await approved.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),action==='appstore');
   assert.ok(await approved.getByText(/historical delivery receipt; not a check of what is currently live/).count());
 }
 for(const key of deliveryKeys)map.delete(key);
 // An exact dispatched request is locked after refresh, even if it falls
 // outside the 20 most recent workflow rows. No second POST is needed.
 const priorId=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(['homestead',approvedId,approvedSha,'website'].join(':')))).toString('hex'),priorTime='2026-12-18T10:00:00Z';
 const priorKeys=['studio/requests/'+priorId+'.json','studio/dispatch/'+priorId+'.json'];
 map.set(priorKeys[0],JSON.stringify({schemaVersion:1,requestId:priorId,app:'homestead',action:'website',batchId:approvedId,manifestSha256:approvedSha,status:'queued',requestedAt:priorTime}));map.set(priorKeys[1],JSON.stringify({schemaVersion:1,requestId:priorId,status:'dispatched',runId:'1234',updatedAt:priorTime}));
 await page.reload();await approved.getByText(/Website: a workflow request already exists/).waitFor();assert.equal(await approved.locator('.update-links button').filter({hasText:/^Website$/}).isDisabled(),true);assert.equal(await approved.locator('.update-links button').filter({hasText:/^App Store$/}).isDisabled(),false);assert.equal(await approved.locator('.row .badge').textContent(),'Ready');assert.deepEqual(sent,[]);
 for(const key of priorKeys)map.delete(key);
 await page.reload();await approved.locator('.row .badge').filter({hasText:/^Ready$/}).waitFor();

 await page.getByRole('button',{name:'New Batch',exact:true}).click();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),true);
 await picker.getByRole('checkbox',{name:'iWatch'}).check();await picker.getByRole('checkbox',{name:'Renfo'}).check();
 assert.equal(await picker.getByRole('button',{name:'Start Capture'}).isDisabled(),false);
 await picker.getByRole('button',{name:'Start Capture'}).click();await picker.waitFor({state:'hidden'});
 assert.deepEqual(sent.map(({requestId,...r})=>r),[{app:'iwatch',action:'capture'},{app:'renfo',action:'capture'}]);assert.ok(sent.every(r=>/^[a-f0-9-]{36}$/.test(r.requestId)));assert.notEqual(sent[0].requestId,sent[1].requestId);assert.equal([...map.keys()].filter(k=>k.startsWith('studio/requests/')).length,3);
 // Simulate a lost response after the request could have been sent.
 let captureAttempt=0;const uncertainIds=[];
 await page.unroute('**/api/requests');
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='POST')return route.continue();uncertainIds.push(route.request().postDataJSON().requestId);if(++captureAttempt===1)return route.abort();return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({...route.request().postDataJSON(),requestId:uncertainIds.at(-1),dispatchStatus:'dispatched'})})});
 for(let attempt=0;attempt<2;attempt++){await page.getByRole('button',{name:'New Batch',exact:true}).click();await picker.getByRole('checkbox',{name:'iWatch'}).check();await picker.getByRole('button',{name:'Start Capture'}).click();await picker.waitFor({state:'hidden'});await page.locator('#batches[aria-busy=false]').waitFor();if(attempt===0)assert.match(await page.locator('#status').textContent(),/Check Workflow Status before repeating/)}
 assert.equal(uncertainIds.length,2);assert.equal(uncertainIds[0],uncertainIds[1]);await page.unroute('**/api/requests');
 assert.deepEqual(errors,[]);
 // Smoke UI proof: fake configuration and intercept all smoke requests before the Worker.
 Object.assign(env,{STUDIO_CAPTURE_EXECUTE_ENABLED:'false',STUDIO_WEBSITE_EXECUTE_ENABLED:'false',STUDIO_APPSTORE_EXECUTE_ENABLED:'false',STUDIO_SMOKE_ENABLED:'true'});
 const smokeId='12345678-abcd-4abc-8abc-123456789abc';let smokePosts=0;
 await page.route(/\/api\/smoke(?:\/[^?]+)?$/,async route=>{if(route.request().method()==='POST'){smokePosts++;assert.deepEqual(route.request().postDataJSON(),{});return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({requestId:smokeId,status:'dispatched',runId:'99'})})}return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({dispatch:{requestId:smokeId,status:'dispatched',runId:'99'},result:{status:'verified'}})})});
 await page.reload();await page.getByRole('heading',{name:'Batches',exact:true}).waitFor();
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();
 assert.equal(await workflows.getByRole('button',{name:'Verify Workflow'}).count(),0);assert.equal(smokePosts,0);await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 await more.click();const connectionMenu=page.getByRole('button',{name:'Verify Connection',exact:true});assert.equal(await connectionMenu.locator('svg.menu-icon').getAttribute('aria-hidden'),'true');await connectionMenu.click();
 const connection=page.getByRole('dialog',{name:'Verify Connection',exact:true});await connection.waitFor();assert.equal(smokePosts,0);assert.equal(await connection.getByText(/without creating images or publishing anything/).count(),1);assert.equal(await connection.locator('.panel-header').count(),1);assert.equal(await workflows.isVisible(),false);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/verify-connection.png'});}
 await page.mouse.click(4,4);await connection.waitFor({state:'hidden'});assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 await more.click();await connectionMenu.click();await connection.getByRole('button',{name:'Verify Workflow'}).click();
 await connection.getByText('Connection Check',{exact:true}).waitFor();
 assert.equal(smokePosts,1);assert.equal(await connection.getByText('Verification 99',{exact:true}).count(),0);
 await connection.getByRole('button',{name:'Refresh Verification'}).click();await connection.getByText('Verified',{exact:true}).waitFor();await assertBadge(connection.getByText('Verified',{exact:true}),'success');
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/smoke/')).length,0);
 await connection.getByRole('button',{name:'Close Verify Connection'}).click();assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 if(process.env.STUDIO_VISUAL_OUTPUT){await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/light-mobile.png',fullPage:true});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-mobile.png',fullPage:true});await page.setViewportSize({width:1280,height:800});await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/dark-desktop.png',fullPage:true});}
 const deep=await browser.newPage({viewport:{width:390,height:844}});let releaseFirst;const firstGate=new Promise(resolve=>{releaseFirst=resolve});await deep.route('**/api/batches/renfo',async route=>{await firstGate;return route.continue()});await deep.goto(rootUrl+'/renfo');const skeleton=deep.locator('#batches>.card.batch-skeleton');await skeleton.waitFor();
 assert.equal(await deep.getByText('Loading batches…',{exact:true}).count(),1);assert.equal(await deep.locator('#batches [role=status]').textContent(),'Loading batches…');assert.equal(await deep.locator('#batches [role=status]').evaluate(e=>getComputedStyle(e).position),'absolute');
 assert.equal(await skeleton.locator('.row .app-title').count(),1);assert.equal(await skeleton.locator('.gallery figure').count(),5);assert.equal(await skeleton.locator('a,button,img').count(),0);assert.equal(await skeleton.locator('[aria-hidden=true]').count(),2);
 assert.equal(await skeleton.locator('.gallery').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),5);
 assert.ok(await skeleton.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));await deep.setViewportSize({width:1280,height:800});assert.equal(await skeleton.locator('.gallery').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),5);await deep.setViewportSize({width:390,height:844});releaseFirst();await deep.locator('#batches[aria-busy=false]').waitFor();assert.equal(await deep.getByText('Loading batches…',{exact:true}).count(),0);assert.equal(await skeleton.count(),0);assert.equal(await deep.locator('article.card .row h2').first().innerText(),'Renfo');assert.equal(await deep.getByRole('button',{name:'Filter apps: Renfo'}).locator('img').getAttribute('src'),'/icons/renfo.png');await deep.getByRole('button',{name:'Filter apps: Renfo'}).click();assert.equal(await deep.getByRole('button',{name:'Filter apps: Renfo'}).getAttribute('aria-expanded'),'true');assert.equal(await deep.getByRole('link',{name:'Renfo',exact:true}).getAttribute('aria-current'),'page');await deep.close();
 await page.route('**/api/requests',route=>route.request().method()==='GET'?route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:'Authentication required'})}):route.continue());
 await more.click();await page.getByRole('button',{name:'Workflow Status',exact:true}).click();await page.getByText('Your Studio session has expired.',{exact:true}).waitFor();
 assert.equal(await workflows.isVisible(),false);assert.equal(await page.locator('#requests').textContent(),'');assert.equal(await page.locator('#accountName').textContent(),'Account');assert.equal(await page.locator('#accountAvatar').getAttribute('src'),null);assert.equal(await page.getByRole('button',{name:'Account menu'}).isDisabled(),true);
 assert.equal(await page.locator('article.card').count(),0);assert.equal(await page.locator('img[src*="/api/assets/"]').count(),0);
 assert.equal(await page.getByRole('link',{name:'Sign In'}).count(),1);assert.deepEqual(errors,[]);

 }finally{await browser?.close();await new Promise(r=>server.close(r));}
});

test('real browser Sign Out keeps strict Origin protection and clears the synthetic session',async()=>{
 const env={STUDIO_HOST:'studio.example.test',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test-secret',GITHUB_OWNER_ID:'123',STUDIO_SESSION_KEY:'a'.repeat(64),STUDIO_BUCKET:{list:async()=>({truncated:false,objects:[]}),get:async()=>null}};
 const signed=(await issueSession(env)).split(';')[0],value=signed.slice(signed.indexOf('=')+1),seen=[];let localOrigin,rejectNext=false;
 const server=http.createServer(async(req,res)=>{const parts=[];for await(const chunk of req)parts.push(chunk);const headers={...req.headers};if(req.headers.origin===localOrigin)headers.origin='https://'+env.STUDIO_HOST;if(req.url==='/logout'){const observation={origin:req.headers.origin??null,cookie:!!headers.cookie,contentType:req.headers['content-type']??null};seen.push(observation);if(rejectNext){rejectNext=false;res.writeHead(503,{'content-type':'text/plain'});res.end('Temporarily unavailable');return}}
 const result=await worker.fetch(new Request('https://'+env.STUDIO_HOST+req.url,{method:req.method,headers,body:parts.length?Buffer.concat(parts):undefined}),env,{});
 const outgoing=Object.fromEntries(result.headers),setCookies=result.headers.getSetCookie();if(setCookies.length)outgoing['set-cookie']=setCookies;if(req.url==='/logout')Object.assign(seen.at(-1),{status:result.status,cookieExpires:setCookies.filter(c=>c.includes('Max-Age=0')).length});
 res.writeHead(result.status,outgoing);res.end(Buffer.from(await result.arrayBuffer()))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));localOrigin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{const isFirefox=process.env.STUDIO_LOGOUT_BROWSER==='firefox';browser=isFirefox?await firefox.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox']});const context=await browser.newContext();await context.addCookies([{name:'__Host-studio_session',value,domain:'127.0.0.1',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);const page=await context.newPage();await page.goto(localOrigin);for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(expected=>document.documentElement.dataset.theme===expected,scheme);assert.equal(await page.locator('.brand-mark svg').evaluate(e=>getComputedStyle(e).stroke),scheme==='dark'?'rgb(172, 200, 234)':'rgb(52, 95, 145)');if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/header-'+scheme+'.png'});}await page.emulateMedia({colorScheme:'light'});await page.getByRole('button',{name:'Account menu'}).click();await page.getByRole('button',{name:'Sign Out'}).waitFor();
 // Native navigation POST reproduces the reported failure without weakening CSRF.
 if(!isFirefox){await page.evaluate(()=>document.querySelector('form[action="/logout"]').submit());await page.getByText('Invalid request',{exact:true}).waitFor();assert.equal(seen[0].origin,'null');assert.equal(seen[0].status,403);assert.equal(seen[0].cookieExpires,0);assert.equal((await page.request.get(localOrigin+'/api/batches/iwatch')).status(),200);await page.goto(localOrigin);await page.getByRole('button',{name:'Account menu'}).click();await page.getByRole('button',{name:'Sign Out'}).waitFor();}
 rejectNext=true;await page.getByRole('button',{name:'Sign Out'}).click();await page.getByText('Sign-out request was not accepted (HTTP 503). Please try again.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Sign Out'}).isEnabled(),true);assert.equal(seen.at(-1).origin,localOrigin);assert.equal((await page.request.get(localOrigin+'/api/batches/iwatch')).status(),200);
 await page.getByRole('button',{name:'Sign Out'}).click();await page.getByRole('link',{name:'Sign In with GitHub'}).waitFor();assert.deepEqual(seen.at(-1),{origin:localOrigin,cookie:true,contentType:'application/json',status:200,cookieExpires:2});
 assert.equal((await page.request.get(localOrigin+'/api/batches/iwatch')).status(),401);assert.equal((await context.cookies()).some(c=>c.name==='__Host-studio_session'),false);assert.equal(await page.locator('#batches').count(),0);
 const signIn=page.getByRole('link',{name:'Sign In with GitHub',exact:true});assert.equal(await signIn.getAttribute('href'),'/login');assert.equal(await signIn.locator('svg[aria-hidden=true]').count(),1);assert.equal(await page.getByRole('heading',{name:'Screenshot Studio',exact:true}).count(),1);assert.equal(await page.getByText('Review and deliver app screenshots.',{exact:true}).count(),1);assert.equal(await page.locator('main .studio-mark svg').count(),1);
 assert.equal(await page.getByText('PRIVATE REVIEW HUB',{exact:true}).count(),0);assert.equal(await page.getByText(/Identity only|No repository permissions|Workflow access is limited/).count(),0);assert.equal(await page.locator('main small').count(),0);assert.equal(await page.locator('img,form').count(),0);assert.equal(await page.locator('script').count(),1);assert.equal(await page.getByRole('button',{name:'Appearance',exact:true}).count(),1);assert.equal((await page.request.get(localOrigin+'/icons/me.png')).status(),401);assert.equal((await page.request.get(localOrigin+'/api/account')).status(),401);assert.equal((await page.request.get(localOrigin+'/api/account/avatar')).status(),401);const publicMark=await page.request.get(localOrigin+'/favicon.svg');assert.equal(publicMark.status(),200);assert.match(publicMark.headers()['content-type'],/^image\/svg\+xml/);assert.ok((await publicMark.text()).includes('viewBox="0 0 32 32"'));assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),'/favicon.svg');
 assert.equal(await page.locator('.studio-mark svg').getAttribute('stroke'),'#345F91');assert.equal(await page.locator('.studio-mark svg rect').count(),0);
 const loginAppearance=page.getByRole('button',{name:'Appearance',exact:true}),loginMenu=page.getByRole('menu',{name:'Appearance',exact:true});await loginAppearance.click();await loginMenu.getByRole('menuitemradio',{name:'Dark'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('.studio-mark svg').evaluate(e=>getComputedStyle(e).stroke),'rgb(172, 200, 234)');await page.reload();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');await loginAppearance.click();await loginMenu.getByRole('menuitemradio',{name:'Light'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await loginAppearance.click();await loginMenu.getByRole('menuitemradio',{name:'Auto'}).click();assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),'auto');assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),['theme']);

 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.waitForFunction(expected=>document.documentElement.dataset.theme===expected,scheme);assert.equal(await page.locator('.studio-mark svg').evaluate(e=>getComputedStyle(e).stroke),scheme==='dark'?'rgb(172, 200, 234)':'rgb(52, 95, 145)');const auto=await markPixels(page,'/favicon.svg?test-scheme='+scheme),fixed=await markPixels(page,'/favicon.svg?appearance=light&test-scheme='+scheme);assert.ok(auto.transparent>3000&&fixed.transparent>3000,'mark must have transparent backing');assert.ok(fixed.blue>100&&fixed.pale===0,'fixed Studio light mark');const iconPage=await context.newPage();await iconPage.emulateMedia({colorScheme:scheme});await iconPage.goto(localOrigin+'/favicon.svg?document-scheme='+scheme);const stroke=await iconPage.locator('svg').evaluate(e=>({color:getComputedStyle(e).stroke,dark:matchMedia('(prefers-color-scheme:dark)').matches}));await iconPage.close();assert.equal(stroke.dark,scheme==='dark');assert.equal(stroke.color,scheme==='dark'?'rgb(172, 200, 234)':'rgb(52, 95, 145)');if(!isFirefox)assert.ok(scheme==='dark'?auto.pale>100&&auto.blue===0:auto.blue>100&&auto.pale===0,'favicon follows system scheme '+scheme+' '+JSON.stringify(auto))}

 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});const palette=await signIn.evaluate(e=>({foreground:getComputedStyle(e).color,background:getComputedStyle(e).backgroundColor}));const first=luminance(palette.foreground),second=luminance(palette.background);assert.ok((Math.max(first,second)+.05)/(Math.min(first,second)+.05)>=7);for(const width of [1280,390]){await page.setViewportSize({width,height:width===390?844:800});assert.ok(await page.locator('main').evaluate(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth));const box=await signIn.boundingBox(),card=await page.locator('main').boundingBox();assert.ok(box.width<=260&&box.height>=44);assert.ok(Math.abs(box.x+box.width/2-card.x-card.width/2)<=1);const vh=await page.evaluate(()=>visualViewport?.height||innerHeight);assert.ok(Math.abs(card.y+card.height/2-vh/2)<=2);if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/signin-'+scheme+'-'+width+'.png'});}}

 await page.setViewportSize({width:320,height:240});assert.ok(await signIn.isVisible());assert.ok(await page.locator('main').evaluate(e=>e.getBoundingClientRect().top>=0&&document.documentElement.scrollHeight>=e.getBoundingClientRect().bottom));}finally{await browser?.close();await new Promise(r=>server.close(r))}
});
