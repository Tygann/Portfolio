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
async function awaitFixture(promise,label,timeout=20000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Studio fixture did not finish: '+label)),timeout)})])}finally{clearTimeout(timer)}}
function luminance(rgb){const v=rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return v[0]*.2126+v[1]*.7152+v[2]*.0722}
async function assertBadge(locator,variant){assert.ok((await locator.getAttribute('class')).split(/\s+/).includes('status-'+variant));const {fg,bg}=await locator.evaluate(el=>({fg:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));const a=luminance(fg),b=luminance(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,'status text contrast: '+fg+' on '+bg)}

async function assertPageBounds(page,width){const info=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,sceneOverflow:[getComputedStyle(document.getElementById('studioScene')).overflowX,getComputedStyle(document.getElementById('studioScene')).overflowY],visibleControls:[...document.querySelectorAll('button,a')].flatMap(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility==='visible'&&!e.closest('.gallery,[inert],[hidden]')&&(r.left<-.5||r.right>innerWidth+.5)?[{label:e.getAttribute('aria-label')||e.textContent.trim(),left:r.left,right:r.right}]:[]}),offenders:[...document.querySelectorAll('*')].flatMap(e=>{const b=e.getBoundingClientRect();return b.right>innerWidth+1&&!e.closest('.gallery')?[{tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'svg',data:[...e.attributes].filter(a=>a.name.startsWith('data-lg')).map(a=>a.name),right:b.right,width:b.width,position:getComputedStyle(e).position,overflow:getComputedStyle(e).overflowX}]:[]}).slice(0,20)}));assert.deepEqual(info.sceneOverflow,['clip','visible'],'page scene clips only decorative horizontal overhang');assert.deepEqual(info.visibleControls,[],'actual button/link content is not horizontally clipped');assert.ok(info.scrollWidth<=info.width,'zero horizontal page overflow '+JSON.stringify({requested:width,...info}));}
async function assertGalleryScrollEdges(gallery,page){
 for(const width of [320,390,680]){
  await page.setViewportSize({width,height:844});await page.waitForFunction(w=>innerWidth===w&&document.getElementById('appFilter').dataset.compact==='true'&&Boolean(document.querySelector('[data-studio-control="appFilterButton"]')),width);
  const result=await awaitFixture(gallery.evaluate(async g=>{
   const card=g.closest('.card'),tiles=[...g.querySelectorAll('figure')],first=tiles[0],last=tiles.at(-1);
   const measure=()=>{const b=g.getBoundingClientRect(),c=card.getBoundingClientRect();return {left:b.left-c.left,right:c.right-b.right,start:first.getBoundingClientRect().left-b.left,previousRight:first.getBoundingClientRect().right-b.left,end:b.right-last.getBoundingClientRect().right,scroll:g.scrollLeft,max:g.scrollWidth-g.clientWidth,viewport:document.documentElement.scrollWidth<=innerWidth,docWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,offenders:document.documentElement.scrollWidth>innerWidth?[...document.querySelectorAll('*')].flatMap(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1&&!e.closest('.gallery')?[{tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'svg',data:[...e.attributes].filter(a=>a.name.startsWith('data-lg')).map(a=>a.name),right:r.right,width:r.width,position:getComputedStyle(e).position,overflow:getComputedStyle(e).overflowX}]:[]}).slice(0,20):[],scrollPadding:getComputedStyle(g).scrollPaddingInlineStart}};
   const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   g.scrollLeft=0;await settle();const start=measure();
   g.scrollLeft=tiles[1].getBoundingClientRect().left-first.getBoundingClientRect().left;await settle();const middle=measure();
   g.scrollLeft=g.scrollWidth;await settle();const end=measure();
   g.scrollLeft=0;await settle();return {start,middle,end};
  }),'gallery scroll at '+width+'px',30000);
  for(const stage of [result.start,result.middle,result.end]){assert.ok(stage.left<=1.5&&stage.right<=1.5,'mobile scroll viewport reaches the card border');assert.ok(stage.viewport,'page never scrolls horizontally '+JSON.stringify({width,stage}));assert.equal(stage.scrollPadding,'16px');}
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

// DOM appearance changes before the worker's new optical frame is presented.
// The documented native per-surface frame API is the presentation boundary.
async function selectedSegmentState(page){
 return page.evaluate(async()=>{const g=document.querySelector('#appFilter [data-lg-segmented]');if(!g)throw Error('Missing app selector');const runtime=await import('/ui/stock/stock.js');return {appearance:g.dataset.lgAppearance,tone:g.dataset.lgTone??null,entered:g.hasAttribute('data-lg-entered'),fallback:g.hasAttribute('data-lg-fallback'),frame:runtime.stockFrameOf(g),runtime:runtime.stockStatus()}});
}
async function awaitSelectedPaint(page,scheme,prior){
 // Native drawn() is scene-wide and can never settle while unrelated dashboard
 // animation runs. Read the native selected surface after the relevant submitted
 // frame, not the whole scene. Poll synchronously inside the page after the
 // module import (an async Playwright wait predicate can resolve prematurely).
 return page.evaluate(async({scheme,prior})=>{
  const {stockFrameOf,stockStatus}=await import('/ui/stock/stock.js');
  let required=null,finished=false,last=null;
  return new Promise((resolve,reject)=>{
   const watchdog=setTimeout(()=>{finished=true;reject(Error('Native selected surface did not present '+JSON.stringify(last)))},30000);
   const finish=()=>{if(finished)return;finished=true;clearTimeout(watchdog);resolve()};
   const ready=()=>{
    const g=document.querySelector('#appFilter [data-lg-segmented]'),e=g?.querySelector('[data-lg-segment][data-selected]'),s=stockStatus(),r=e?.getBoundingClientRect(),css=g?getComputedStyle(g):null,paint=css?.backgroundColor??'transparent';
    const hit=r&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),visible=Boolean(r&&r.width>0&&r.height>0&&css?.visibility==='visible'&&Number(css.opacity)>0),hitSelected=Boolean(e&&hit&&e.contains(hit)),fallbackPaint=paint!=='transparent'&&!/,\s*0(?:\.0+)?\)$/.test(paint);
    last={initialized:s.initialized,error:s.error,appearance:g?.dataset.lgAppearance,tone:g?.dataset.lgTone,entered:g?.hasAttribute('data-lg-entered'),fallback:g?.hasAttribute('data-lg-fallback'),frame:g?stockFrameOf(g):null,visible,hitSelected,paint,required};
    if(!s.initialized||!visible||!hitSelected||last.appearance!==scheme||document.documentElement.dataset.theme!==scheme)return false;
    // A native CSS face can be visible on one surface while the shared renderer
    // presents other surfaces successfully. Treat actual hit-tested, painted
    // fallback as a user-visible state, not a fabricated global renderer error.
    // A bare pending/transparent marker is insufficient. The later three-image
    // proof rejects any marker, tone, geometry or paint change during a sample.
    if(last.fallback)return fallbackPaint?(s.error?'fallback-error':'fallback-live'):false;
    if(!last.entered||!last.frame)return false;
    required??=Math.max(last.frame.next-1,prior?.appearance!==scheme&&prior?.entered?(prior.frame?.shown??-1)+1:0);
    return last.tone===scheme&&last.frame.shown>=required?'presented':false;
   };
   const poll=()=>{
    if(finished)return;
    const state=ready();if(state==='fallback-error'){finish();return}
    if(state==='presented'||state==='fallback-live'){
     // A worker message precedes the browser compositor commit. Recheck
     // presentation after two actual display frames, not a fixed sleep.
     requestAnimationFrame(()=>requestAnimationFrame(()=>{if(finished)return;if(ready()===state)finish();else poll()}));return;
    }
    setTimeout(poll,16);
   };
   poll();
  });
 },{scheme,prior});
}
// Native menu morph opacity can reach one while its content spring still
// overshoots (e.g. 36px layout rows paint at 38px). Wait for the actual
// mounted popup/content transform to settle, independently of expected sizes.
async function awaitSettledViewMenu(menu){
 return menu.evaluate(async panel=>{
  const deadline=performance.now()+12000,identity=value=>!value||value==='none'||value==='1'||value==='matrix(1, 0, 0, 1, 0, 0)'||value==='matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)';
  let previous=null,stable=0,last=null;
  while(performance.now()<deadline){
   const clip=panel.querySelector('[data-lg-menu-clip]'),content=panel.querySelector('[data-lg-menu-content]'),rows=[...panel.querySelectorAll('[role=menuitemradio]')];
   if(!panel.isConnected||!clip||!content||!rows.length)break;
   const p=panel.getBoundingClientRect(),c=content.getBoundingClientRect(),styles=[panel,clip,content].map(el=>getComputedStyle(el)),coords=[p.x,p.y,p.width,p.height,c.x,c.y,c.width,c.height],visible=[];
   for(const row of rows){const r=row.getBoundingClientRect(),g=row.querySelector('svg.menu-icon,.device-symbol'),b=g?.getBoundingClientRect();coords.push(r.x,r.y,r.width,r.height,...(b?[b.x,b.y,b.width,b.height]:[]));const x=r.x+r.width/2,y=r.y+r.height/2;if(x>=c.left&&x<c.right&&y>=c.top&&y<c.bottom&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight){const hit=document.elementFromPoint(x,y);visible.push(Boolean(r.width>0&&r.height>0&&hit&&row.contains(hit)))}}
   const native=panel.hasAttribute('data-lg-entered')||panel.hasAttribute('data-lg-fallback'),settled=!panel.inert&&native&&styles.every(s=>identity(s.transform)&&identity(s.scale)&&Number(s.opacity)>=.999)&&styles[1].clipPath==='none',usable=visible.length>0&&visible.every(Boolean);
   last={settled,usable,visibleRows:visible.length,transforms:styles.map(s=>({transform:s.transform,scale:s.scale,opacity:s.opacity,clip:s.clipPath})),panel:{x:p.x,y:p.y,w:p.width,h:p.height}};
   const same=previous&&coords.length===previous.length&&coords.every((v,i)=>Math.abs(v-previous[i])<.05);stable=settled&&usable?(same?stable+1:1):0;if(stable>=6)return last;previous=coords;
   await new Promise(r=>setTimeout(r,25));
  }
  throw Error('Native View popup did not settle at a visible hit target '+JSON.stringify(last));
 });
}
async function assertSelectedSegmentContrast(page,scheme,{prior=null,held=false}={}){
 const selected=page.locator('#appFilter [data-lg-segment][data-selected]');
 if(!held)await awaitSelectedPaint(page,scheme,prior);
 const measure=()=>selected.evaluate(async e=>{const {stockStatus,stockFrameOf}=await import('/ui/stock/stock.js'),runtime=stockStatus();const g=e.closest('[data-lg-segmented]'),r=e.getBoundingClientRect(),css=getComputedStyle(g),paint=css.backgroundColor,hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),visible=r.width>0&&r.height>0&&css.visibility==='visible'&&Number(css.opacity)>0,hitSelected=Boolean(hit&&e.contains(hit)),fallbackPaint=paint!=='transparent'&&!/,\s*0(?:\.0+)?\)$/.test(paint),n=[...e.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());if(!n)throw Error('Missing native segment label');const t=document.createRange();t.selectNodeContents(n);const b=t.getBoundingClientRect();return {runtimeError:runtime.error,frame:stockFrameOf(g),visible,hitSelected,fallbackPaint,paint,color:getComputedStyle(e).color,groupColor:getComputedStyle(g).color,style:e.getAttribute('style'),tone:g.dataset.lgTone??null,appearance:g.dataset.lgAppearance,entered:g.hasAttribute('data-lg-entered'),fallback:g.hasAttribute('data-lg-fallback'),x:b.left-r.left,y:b.top-r.top,w:b.width,h:b.height,width:r.width,height:r.height}});
 const capture=async()=>sharp(await selected.screenshot({scale:'css',caret:'initial',animations:'allow'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const settle=()=>held?page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))):awaitSelectedPaint(page,scheme,null);
 let last=null;
 for(let attempt=0;attempt<3;attempt++){
  // A retry is permitted only on objectively different frame geometry/background,
  // never on low contrast. Measure the visible, text-hidden and restored frames.
  await settle();const m=await measure();if(!m.visible||!m.hitSelected||(m.fallback?!m.fallbackPaint:!m.entered)){last={reason:'native surface not yet visible and hit-testable',m};console.log('native selected invalid frame '+JSON.stringify(last));continue}const before=await capture();let hidden,after;
  try{await selected.evaluate(e=>e.style.setProperty('-webkit-text-fill-color','transparent','important'));await settle();hidden=await capture();after=await measure()}finally{await selected.evaluate((e,v)=>v===null?e.removeAttribute('style'):e.setAttribute('style',v),m.style)}
  await settle();const restored=await capture(),restoredState=await measure();
  const sameGeometry=[after,restoredState].every(a=>a.tone===m.tone&&a.appearance===m.appearance&&a.color===m.color&&a.groupColor===m.groupColor&&a.entered===m.entered&&a.fallback===m.fallback&&a.runtimeError===m.runtimeError&&a.visible&&a.hitSelected&&(!m.fallback||a.fallbackPaint&&a.paint===m.paint)&&['x','y','w','h','width','height'].every(k=>Math.abs(a[k]-m[k])<.5))&&[hidden,restored].every(a=>a.info.width===before.info.width&&a.info.height===before.info.height&&a.info.channels===before.info.channels);
  if(!sameGeometry){last={reason:'geometry or material tone changed',m,after,restoredState};console.log('native selected invalid frame '+JSON.stringify(last));continue}
  const expected=!m.entered||m.fallback?m.groupColor:(m.tone??scheme)==='dark'?'rgb(96, 181, 255)':'rgb(0, 85, 180)';assert.equal(m.color,expected,'selected foreground follows actual native tone and uses native textual foreground without genuinely rendered glass');
  const {width,height,channels}=hidden.info,fg=luminance(expected),x0=Math.max(0,Math.ceil(m.x*width/m.width)),x1=Math.min(width,Math.floor((m.x+m.w)*width/m.width)),y0=Math.max(0,Math.ceil(m.y*height/m.height)),y1=Math.min(height,Math.floor((m.y+m.h)*height/m.height));let minimum=Infinity,pixels=0,outside=0,outsideDiff=0,restoreDiff=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=(y*width+x)*channels,b=[...hidden.data.subarray(i,i+3)],a=[...before.data.subarray(i,i+3)],r=[...restored.data.subarray(i,i+3)];
   if(Math.max(...r.map((v,j)=>Math.abs(v-a[j])))>20)restoreDiff++;
   const inLabel=x>=x0&&x<x1&&y>=y0&&y<y1;
   if(!inLabel){if(x<x0-2||x>=x1+2||y<y0-2||y>=y1+2){outside++;if(Math.max(...b.map((v,j)=>Math.abs(v-a[j])))>20)outsideDiff++}continue}
   if(Math.max(...b.map((v,j)=>Math.abs(v-a[j])))<12)continue;
   const bg=luminance('rgb('+b.join(',')+')');minimum=Math.min(minimum,(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05));pixels++;
  }
  const outsideRatio=outsideDiff/Math.max(1,outside),restoreRatio=restoreDiff/(width*height);
  last={scheme,tone:m.tone,appearance:m.appearance,entered:m.entered,fallback:m.fallback,runtimeError:m.runtimeError,frame:m.frame,hitSelected:m.hitSelected,paint:m.paint,held,attempt,minimum,pixels,outsideRatio,restoreRatio};
  if(process.env.STUDIO_VISUAL_OUTPUT){const prefix=process.env.STUDIO_VISUAL_OUTPUT+'/selected-'+scheme+(held?'-held-frame':'')+'-'+attempt;for(const [label,raw] of [['visible',before],['hidden',hidden],['restored',restored]])await sharp(raw.data,{raw:{width,height,channels}}).png().toFile(prefix+'-'+label+'.png')}
  if(outsideRatio>.02||restoreRatio>.02){console.log('native selected invalid frame '+JSON.stringify(last));continue}
  console.log('native selected segment contrast '+JSON.stringify(last));
  assert.ok(Number.isFinite(minimum)&&pixels>8&&minimum>=4.5,'actual selected segment text contrast '+minimum+' '+JSON.stringify(last));return last;
 }
 assert.fail('native selected frame pair must be geometrically and optically stable '+JSON.stringify(last));
}
// Header evidence uses locator screenshots, which may scroll the dashboard to
// a later app card. Restore the actual selected control's reachable viewport
// before a theme transition/contrast sample, not its pixel or hit assertions.
async function ensureSelectedReachable(page){
 const selected=page.locator('#appFilter [data-lg-segment][data-selected]');
 const inspect=()=>selected.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return {rect:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{width:innerWidth,height:innerHeight},scroll:{x:scrollX,y:scrollY},hitSelected:Boolean(hit&&e.contains(hit)),hit:hit?{tag:hit.tagName,id:hit.id,role:hit.getAttribute('role'),label:hit.getAttribute('aria-label'),classes:typeof hit.className==='string'?hit.className:null}:null}});
 const before=await inspect();if(before.hitSelected)return;
 console.log('selected contrast target prior to legitimate scroll '+JSON.stringify(before));
 await selected.scrollIntoViewIfNeeded();
 let after=await inspect();
 if(!after.hitSelected){
  // The sticky header can cover an otherwise in-viewport control. Center the
  // real control in the scrollport rather than bypassing pointer hit testing.
  await selected.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  await page.waitForFunction(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return Boolean(hit&&e.contains(hit))},await selected.elementHandle(),{timeout:10000});
  after=await inspect();
 }
 console.log('selected contrast target after legitimate scroll '+JSON.stringify(after));
 assert.ok(after.hitSelected,'selected control is user-reachable after scroll '+JSON.stringify({before,after}));
}
async function changeSelectedTheme(page,scheme,{delayFrame=false}={}){
 await ensureSelectedReachable(page);const prior=await selectedSegmentState(page),hold=Boolean(delayFrame&&prior.appearance!==scheme&&prior.entered&&!prior.runtime.error&&prior.tone);
 if(hold)await page.evaluate(()=>{window.__holdStockFrames=true});else if(delayFrame)console.log('native selected transition measured without holding an unavailable prior genuine frame '+JSON.stringify(prior));
 try{
  await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);
  await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);
  if(hold){
   await page.waitForFunction(v=>window.__heldStockFrames.length>0&&document.querySelector('#appFilter [data-lg-segmented]').dataset.lgAppearance===v,scheme,{timeout:10000});
   const delayed=await selectedSegmentState(page);assert.equal(delayed.tone,prior.tone,'native tone still reflects the earlier genuine optical frame');
   const readable=await assertSelectedSegmentContrast(page,scheme,{held:true});assert.equal(readable.tone,prior.tone);
  }
 }finally{if(hold)await page.evaluate(()=>window.__releaseStockFrames())}
 return assertSelectedSegmentContrast(page,scheme,{prior});
}
async function measureStockPrimaryPaint(page){
 const failures=[];for(const scheme of ['light','dark']){await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);
  const targets=[page.getByRole('button',{name:'New Batch',exact:true}),page.locator('article.card').first().getByRole('button',{name:'Update',exact:true})];
  for(const loc of targets){await loc.scrollIntoViewIfNeeded();const handle=await loc.elementHandle();await page.waitForFunction(async element=>{const state=(await import('/ui/stock/stock.js')).stockStatus();return state.initialized&&element.getAttribute('data-lg-appearance')==='dark'&&(element.hasAttribute('data-lg-entered')||Boolean(state.error&&element.hasAttribute('data-lg-fallback')))},handle,{timeout:30000});
   for(const state of ['normal','hover','focus','held']){await page.mouse.move(0,0);await handle.evaluate(e=>e.blur());if(state==='hover')await loc.hover();if(state==='focus')await loc.focus();if(state==='held'){const b=await handle.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.waitForFunction(e=>e.getAttribute('data-lg-press')==='held'||e.hasAttribute('data-lg-fallback'),handle)}
    try{let verified=false,last=null;for(let attempt=0;attempt<3&&!verified;attempt++){
      await handle.evaluate(e=>Promise.all(e.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const measure=()=>handle.evaluate(e=>{const b=e.getBoundingClientRect(),label=e.querySelector('.studio-primary-label'),text=[],w=document.createTreeWalker(label,NodeFilter.SHOW_TEXT);for(let n=w.nextNode();n;n=w.nextNode())if(n.textContent.trim()){const r=document.createRange();r.selectNodeContents(n);const rects=[...r.getClientRects()].filter(x=>x.width&&x.height).map(x=>({x:x.x-b.x,y:x.y-b.y,w:x.width,h:x.height}));if(rects.length)text.push({color:getComputedStyle(n.parentElement).color,rects})}return{box:{w:b.width,h:b.height},text,labelStyle:label.getAttribute('style'),label:e.textContent.trim(),entered:e.hasAttribute('data-lg-entered'),fallback:e.hasAttribute('data-lg-fallback'),tone:e.getAttribute('data-lg-tone')}});
      const m=await measure();assert.ok(m.text.length>0);const normal=await sharp(await handle.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});let hidden,after;
      try{await handle.evaluate(e=>e.querySelector('.studio-primary-label').style.setProperty('-webkit-text-fill-color','transparent','important'));hidden=await sharp(await handle.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});after=await measure()}finally{await handle.evaluate((e,style)=>{const label=e.querySelector('.studio-primary-label');if(style===null)label.removeAttribute('style');else label.setAttribute('style',style)},m.labelStyle)}
      const sameGeometry=hidden.info.width===normal.info.width&&hidden.info.height===normal.info.height&&Math.abs(m.box.w-after.box.w)<.5&&Math.abs(m.box.h-after.box.h)<.5&&m.text.length===after.text.length&&m.text.every((t,i)=>t.rects.length===after.text[i].rects.length&&t.rects.every((r,j)=>Object.keys(r).every(k=>Math.abs(r[k]-after.text[i].rects[j][k])<.5)));
      if(!sameGeometry){last={reason:'geometry changed',m,after};continue}let min=Infinity,diff=0,outside=0,outsideDiff=0;const {width,height,channels}=hidden.info;const rects=m.text.flatMap(t=>t.rects.map(r=>({x0:Math.floor(r.x*width/m.box.w),x1:Math.ceil((r.x+r.w)*width/m.box.w),y0:Math.floor(r.y*height/m.box.h),y1:Math.ceil((r.y+r.h)*height/m.box.h)})));
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){if(rects.some(r=>x>=r.x0-2&&x<r.x1+2&&y>=r.y0-2&&y<r.y1+2))continue;const i=(y*width+x)*channels;outside++;if(Math.max(...Array.from(hidden.data.subarray(i,i+3)).map((c,j)=>Math.abs(c-normal.data[i+j])))>20)outsideDiff++}
      for(const t of m.text){assert.equal(t.color,'rgb(255, 255, 255)');const fg=luminance(t.color);let glyphPixels=0;for(const r of t.rects)for(let y=Math.max(0,Math.floor(r.y*height/m.box.h));y<Math.min(height,Math.ceil((r.y+r.h)*height/m.box.h));y++)for(let x=Math.max(0,Math.floor(r.x*width/m.box.w));x<Math.min(width,Math.ceil((r.x+r.w)*width/m.box.w));x++){const i=(y*width+x)*channels,b=[...hidden.data.subarray(i,i+3)],delta=b.map((c,j)=>normal.data[i+j]-c),whiteward=delta.every(d=>d>=-1)&&Math.max(...delta)>5;if(!whiteward)continue;glyphPixels++;const v=luminance('rgb('+b.join(',')+')');min=Math.min(min,(Math.max(fg,v)+.05)/(Math.min(fg,v)+.05));if(Math.max(...delta)>20)diff++}assert.ok(glyphPixels>8,'each white label has actual painted glyph coverage, not blank line-box pixels')}
      const outsideRatio=outsideDiff/Math.max(1,outside);last={scheme,label:m.label,state,attempt,contrast:min,entered:m.entered,fallback:m.fallback,tone:m.tone,outsideRatio,diff};if(process.env.STUDIO_VISUAL_OUTPUT&&(state==='normal'||min<4.5||outsideRatio>.02)){const prefix=process.env.STUDIO_VISUAL_OUTPUT+'/stock-primary-'+scheme+'-'+m.label.replace(/[^A-Za-z0-9]+/g,'-')+'-'+state+'-'+attempt;await sharp(normal.data,{raw:{width:normal.info.width,height:normal.info.height,channels:normal.info.channels}}).png().toFile(prefix+'-visible.png');await sharp(hidden.data,{raw:{width,height,channels}}).png().toFile(prefix+'-hidden.png')}
      if(outsideRatio>.02){console.log('stock primary frame changed '+JSON.stringify(last));continue}assert.ok(Number.isFinite(min)&&diff>8,'actual rendered text/background evidence');console.log('stock primary contrast '+JSON.stringify(last));if(min<4.5)failures.push(last);verified=true;
     }assert.ok(verified,'stock primary frame pair must be stable, not a dropped optical frame '+JSON.stringify(last));
    }finally{if(state==='held'){await page.mouse.move(0,0);await page.mouse.up();const modal=page.getByRole('dialog',{name:'New Batch'});if(await modal.isVisible())await modal.getByRole('button',{name:'Cancel'}).click();if(await page.getByRole('menu',{name:'Update'}).isVisible())await page.keyboard.press('Escape')}}
   }
  }
 }
 await page.evaluate(()=>window.studioAppearance.setMode('auto'));await page.evaluate(()=>scrollTo(0,0));return failures;
}
function fixture(app,comparisonBytes) {
 const files=[];for(const [k,n] of [['comparison',2],['website-responsive',30],['website-replacement',app==='renfo'?8:10],['zip',4]])for(let i=1;i<=n;i++)files.push({path:k==='comparison'?(i===1?'App-Store-Comparison.jpg':'Website-Comparison.jpg'):k==='zip'?['Website-Exports.zip','iPad-Pro.zip','iPhone-Duo.zip','iPhone-18-Pro.zip'][i-1]:k==='website-responsive'?'Website/Responsive exports/'+String(Math.floor((i-1)/6)+1).padStart(2,'0')+'-scene-'+(Math.floor((i-1)/3)%2?'light':'dark')+'-'+[360,720,1206][(i-1)%3]+'w.webp':k+'-'+i+'.webp',sha256:digest,bytes:k==='zip'?3:comparisonBytes,kind:k});
 for(const gallery of ['iphone','duo','ipad'])for(let i=1;i<=5;i++)files.push({path:gallery+'/'+String(i).padStart(2,'0')+'-scene'+(gallery==='duo'?([1,3].includes(i)?'-unfolded':'-folded'):'')+'.png',sha256:digest,bytes:comparisonBytes,kind:'store',order:i,gallery});
 return {schemaVersion:1,app,batchId:id,createdAt:'2026-12-22T00:00:00Z',files};
}
// Keep real compositor work isolated from workflow fixtures: the old single 180s case
// spent most of its budget on optics and responsive layouts before testing workflows.
// Each case opens a new authenticated synthetic Worker and browser. Gallery scrolling
// samples multiple real compositor frames per device and its persistence reloads add
// a measured longer budget; deferred route/image/scroll waits remain separately bounded.
for(const phase of ['header and touch','control geometry and contrast','responsive menus and account','navigation and workflow recovery','gallery and state','delivery and authentication'])test('stock Studio '+phase+' uses actual upstream and preserves native handlers',{timeout:process.env.STUDIO_LAYOUT_BROWSER==='webkit'?360000:phase==='gallery and state'?240000:180000},async()=>{
 const mockJpeg=await sharp({create:{width:64,height:64,channels:3,background:'#345f91'}}).jpeg().toBuffer();
 const map=new Map();for(const app of ['iwatch','homestead','renfo']){if(process.env.STUDIO_VISUAL_BATCHES){const name={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'}[app];const root=path.join(process.env.STUDIO_VISUAL_BATCHES,name);const m=JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));map.set('studio/batches/'+app+'/'+m.batchId+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>['comparison','store','website-responsive'].includes(f.kind)))map.set('studio/batches/'+app+'/'+m.batchId+'/files/'+f.path,readFileSync(path.join(root,f.path)));}else{const m=fixture(app,mockJpeg.length);map.set('studio/batches/'+app+'/'+id+'/manifest.json',JSON.stringify(m));for(const f of m.files.filter(f=>['comparison','store','website-responsive'].includes(f.kind)))map.set('studio/batches/'+app+'/'+id+'/files/'+f.path,mockJpeg);}}
 const syntheticSymbol=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect x="68" y="15" width="120" height="226" rx="24" stroke="white" stroke-width="16" fill="none"/></svg>')).png().toBuffer();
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
 try {browser=process.env.STUDIO_LAYOUT_BROWSER==='firefox'?await firefox.launch():process.env.STUDIO_LAYOUT_BROWSER==='webkit'?await webkit.launch(process.env.STUDIO_WEBKIT_PATH?{executablePath:process.env.STUDIO_WEBKIT_PATH}:{}):await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],assetRequests=new Map();page.on('request',r=>{const u=new URL(r.url());if(u.pathname.startsWith('/api/assets/'))assetRequests.set(u.pathname,(assetRequests.get(u.pathname)||0)+1)});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const foreignRequests=[];page.on('request',r=>{if(!r.url().startsWith('blob:')&&!r.url().startsWith('data:')&&new URL(r.url()).origin!=='http://127.0.0.1:'+server.address().port)foreignRequests.push(r.url())});
 // Controlled test-only scheduling: delay actual outgoing optical frames, not pixels or theme/tone.
 await page.addInitScript(()=>{const post=Worker.prototype.postMessage;window.__holdStockFrames=false;window.__heldStockFrames=[];Worker.prototype.postMessage=function(message,...rest){if(window.__holdStockFrames&&message?.type==='frame'){window.__heldStockFrames.push({worker:this,args:[structuredClone(message),...rest]});return}return post.call(this,message,...rest)};window.__releaseStockFrames=()=>{window.__holdStockFrames=false;for(const {worker,args} of window.__heldStockFrames.splice(0))post.apply(worker,args)}});
 await page.addInitScript(()=>{window.__materialCanvasCalls=0;const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...args){window.__materialCanvasCalls++;return original.apply(this,args)}});
 // Controlled test-only scheduling: prove CSS can update before the responsive
 // client callback, so size assertions must wait for the genuine toolbar state.
 await page.addInitScript(()=>{
  window.__holdAppFilterResize=false;window.__heldFilterResize=[];
  const original=window.matchMedia.bind(window);
  window.matchMedia=query=>{
   const result=original(query);
   if(query==='(max-width:900px)'){
    const add=result.addEventListener.bind(result);
    result.addEventListener=(type,listener,options)=>add(type,type==='change'?event=>{
     if(window.__holdAppFilterResize)window.__heldFilterResize.push(()=>listener.call(result,event));
     else listener.call(result,event);
    }:listener,options);
   }
   return result;
  };
 });

 const violations=[];await page.addInitScript(()=>{window.stockViolations=[];addEventListener('securitypolicyviolation',e=>window.stockViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}))});await page.goto('http://127.0.0.1:'+server.address().port);try{await page.locator('article.card').getByRole('heading',{name:'iWatch',exact:true}).first().waitFor({timeout:8000})}catch(e){console.log('startup '+JSON.stringify({errors,foreignRequests,state:await page.evaluate(()=>({status:document.getElementById('status')?.textContent,root:!!document.getElementById('studioStockRoot'),body:document.body.innerText.slice(0,600),violations:window.stockViolations}))}));throw e};await page.locator('article.card').getByRole('heading',{name:'Homestead',exact:true}).waitFor();await page.locator('article.card').getByRole('heading',{name:'Renfo',exact:true}).waitFor();

 const checkEnvironment=async()=>{assert.deepEqual(await page.evaluate(()=>window.stockViolations),[]);assert.deepEqual(errors,[]);assert.deepEqual(foreignRequests,[])};
 console.log('stock Studio phase starting',phase);
 if(phase==='header and touch'){
 // An actual touch-capable browser context proves the shared native Select
 // density on Studio with real tap targets, rather than inferring touch from width.
 const touchPage=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  await touchPage.goto('http://127.0.0.1:'+server.address().port);
  const more=touchPage.getByRole('button',{name:'More Actions',exact:true});await more.waitFor();
  assert.equal(await touchPage.evaluate(()=>matchMedia('(pointer: coarse)').matches),true);
  assert.ok(await more.evaluate(e=>{const r=e.getBoundingClientRect(),g=e.querySelector('svg').getBoundingClientRect();return r.width===44&&r.height===44&&g.width===24&&g.height===24}));
  await more.tap();const popup=touchPage.getByRole('menu',{name:'More Actions'});await popup.getByRole('menuitem',{name:'Workflow Status'}).waitFor();
  assert.deepEqual(await popup.evaluate(e=>[getComputedStyle(e).fontSize,getComputedStyle(e).lineHeight]),['15px','20px']);
  assert.ok(await popup.getByRole('menuitem').evaluateAll(rows=>rows.every(row=>{const g=row.querySelector('svg');return Math.abs(row.offsetHeight-36)<=1&&g&&Math.abs(parseFloat(getComputedStyle(g).width)-16)<=1})));
  const workflowItem=popup.getByRole('menuitem',{name:'Workflow Status'});await touchPage.waitForFunction(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>0&&r.height>0&&e.contains(hit)&&!e.closest('[inert]')},await workflowItem.elementHandle());await workflowItem.tap();const dialog=touchPage.getByRole('dialog',{name:'Workflow Status'});await dialog.waitFor();assert.equal(await more.getAttribute('aria-expanded'),'false');await dialog.getByRole('button',{name:'Close Workflow Status'}).tap();await dialog.waitFor({state:'hidden'});await more.tap();await popup.waitFor();await touchPage.keyboard.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');
 }finally{await touchPage.close()}

 // Comparison-style header is a separate, neutral surface with the same
 // rounded top edge as its card and readable text in both appearances.
 for(const width of [1280,390,320]){
  await page.setViewportSize({width,height:844});
  for(const scheme of ['light','dark']){
   await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme);
   const headerTops=[];
   for(const app of ['iwatch','homestead','renfo']){
    const card=page.locator('article.card[data-app='+app+']').first(),row=card.locator(':scope > .row');
    const info=await row.evaluate(e=>{const s=getComputedStyle(e);return {image:s.backgroundImage,header:s.backgroundColor,radius:s.borderTopLeftRadius,bottomRadius:s.borderBottomLeftRadius,body:getComputedStyle(e.closest('.card')).backgroundColor,heading:getComputedStyle(e.querySelector('h2')).color,date:getComputedStyle(e.querySelector('.batch-date')).color}});
    const inset=width<=680?'16px':'24px';
    assert.deepEqual(await row.evaluate(e=>{const s=getComputedStyle(e),icon=e.querySelector('.app-icon').getBoundingClientRect();return [s.paddingTop,s.paddingBottom,s.paddingLeft,s.paddingRight,icon.width,icon.height]}),['12px','12px',inset,inset,40,40],'compact header preserves icon and horizontal inset');
    const footer=card.locator(':scope > .footer');
    assert.deepEqual(await footer.evaluate(e=>{const s=getComputedStyle(e);return [s.paddingTop,s.paddingBottom,s.paddingLeft,s.paddingRight]}),['12px','12px',inset,inset],'compact footer preserves horizontal inset');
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
 await checkEnvironment();return;
 }
 if(phase==='control geometry and contrast'){
 await page.setViewportSize({width:320,height:844});
 await page.evaluate(()=>window.studioAppearance.setMode('auto'));await page.waitForFunction(()=>document.getElementById('appFilter').dataset.compact==='true'&&Boolean(document.querySelector('[data-studio-control=\"appFilterButton\"]')));
 // Explicitly reproduce the CSS/media callback ordering, then measure only the settled stock toolbar.
 await page.evaluate(()=>{window.__holdAppFilterResize=true});await page.setViewportSize({width:1280,height:800});await page.waitForFunction(()=>window.__heldFilterResize.length>0);assert.equal(await page.locator('#appFilter').getAttribute('data-compact'),'true');await page.evaluate(()=>{window.__holdAppFilterResize=false;for(const deliver of window.__heldFilterResize.splice(0))deliver()});await page.waitForFunction(()=>document.getElementById('appFilter').dataset.compact==='false'&&document.querySelectorAll('#appFilter [data-lg-segment]').length===4);
 // The shared GlassKit contextual preset supplies documented stock geometry tokens; no consumer control CSS.
 assert.deepEqual(await page.locator('[data-lg-segmented]').evaluate(e=>[getComputedStyle(e).paddingTop,getComputedStyle(e).paddingLeft]),['2px','2px'],'stock segmented group padding');const defaults=await page.locator('[data-lg-button],[data-lg-toolbar-item],[data-lg-segment]').evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().width>0).map(n=>({label:n.getAttribute('aria-label')||n.textContent.trim(),kind:['appearanceButton','accountButton','moreButton','appFilterButton'].includes(n.dataset.studioControl)?'menuTrigger':n.hasAttribute('data-lg-toolbar-item')?'toolbar':n.hasAttribute('data-lg-segment')?'segment':'button',minHeight:getComputedStyle(n).minHeight,height:getComputedStyle(n).height,pad:getComputedStyle(n).paddingInlineStart,padBlock:getComputedStyle(n).paddingBlockStart,font:getComputedStyle(n).fontSize,parentFont:getComputedStyle(n.parentElement).fontSize,lineHeight:getComputedStyle(n).lineHeight,border:getComputedStyle(n).borderTopWidth,rect:{x:n.getBoundingClientRect().x,y:n.getBoundingClientRect().y,w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}})));assert.ok(defaults.some(x=>x.kind==='segment'));for(const c of defaults){assert.equal(c.border,'0px',c.label+' stock border');if(c.kind==='button'||c.kind==='segment'){assert.equal(c.font,'14px',c.label+' shared control-label size');assert.equal(c.lineHeight,'20px',c.label+' shared control-label line-height');}else assert.equal(c.font,c.parentFont,c.label+' stock inherited font');assert.equal(c.padBlock,'0px',c.label+' stock vertical padding');assert.ok(c.kind==='toolbar'?(c.rect.h>=36&&c.rect.w>=36):(c.rect.h>=36&&c.rect.w>=24),c.label+' actual stock desktop target');if(c.kind==='segment'){assert.equal(c.minHeight,'36px');assert.equal(c.pad,'9px')}if(c.kind==='button'){assert.equal(c.minHeight,'36px');assert.equal(c.pad,'14px')}if(c.kind==='toolbar'){assert.equal(c.height,'36px');assert.equal(c.pad,'0px')}if(c.kind==='menuTrigger'){assert.equal(c.rect.w,44);assert.equal(c.rect.h,44);assert.equal(c.pad,'0px')}}console.log('stock targets '+JSON.stringify(defaults.map(({label,kind,rect,font,parentFont,pad,padBlock,lineHeight})=>({label,kind,width:rect.w,height:rect.h,font,parentFont,pad,padBlock,lineHeight}))));
 // Real stock labels remain DOM text, preserving custom app artwork at fractional zoom.
 assert.ok(await page.locator('#appFilter [data-lg-segment]').evaluateAll(es=>es.every(e=>getComputedStyle(e).color!=='rgba(0, 0, 0, 0)'&&e.getBoundingClientRect().height>=36)));
 assert.notEqual(await page.locator('#appFilter [data-lg-segmented]').getAttribute('data-lg-native-labels'),null);
 assert.equal(await page.locator('#appFilter .all-apps-icon').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
 for(const width of [1095,390]){await page.setViewportSize({width,height:width===1095?755:844});await page.waitForFunction(w=>innerWidth===w&&document.getElementById('appFilter').dataset.compact===String(w<=900),width);for(const scheme of ['light','dark']){if(width===1095)await changeSelectedTheme(page,scheme,{delayFrame:scheme==='dark'});else{await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,scheme)}await assertPageBounds(page,width);assert.ok(await page.locator('.topbar button,.intro button,.footer button').evaluateAll(es=>es.filter(e=>e.getBoundingClientRect().width>0).every(e=>e.getBoundingClientRect().height>=(matchMedia('(max-width:680px), (pointer:coarse)').matches?44:36)-.01)));assert.ok(await page.locator('[data-studio-control="appearanceButton"] svg').evaluate(e=>Math.abs(e.getBoundingClientRect().width-24)<=.01));assert.ok(await page.locator('[data-studio-control="galleryViewButton"] .device-symbol').evaluate(e=>{const c=getComputedStyle(e);return c.backgroundColor===c.color&&e.getBoundingClientRect().width===16}),'device artwork follows actual adaptive foreground like the adjacent View glyphs');if(process.env.STUDIO_VISUAL_OUTPUT)await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/density-'+scheme+'-'+width+'.png'});}if(width===1095)await changeSelectedTheme(page,'light',{delayFrame:true});}
 await page.setViewportSize({width:1280,height:800});await page.waitForFunction(()=>document.getElementById('appFilter').dataset.compact==='false');
 const primaryContrastFailures=await measureStockPrimaryPaint(page);assert.ok(await page.getByRole('button',{name:'More Actions'}).evaluate(e=>{const r=e.getBoundingClientRect(),g=e.querySelector('svg').getBoundingClientRect();return r.width===44&&r.height===44&&g.width===24&&g.height===24}),'Moerat circular menu trigger and three-dot glyph dimensions');
 assert.deepEqual(primaryContrastFailures,[],'actual settled stock primary-label contrast must remain at least 4.5');
 await checkEnvironment();return;
 }
 if(phase==='responsive menus and account'){
 await page.waitForFunction(()=>document.getElementById('appFilter').dataset.compact==='false');
 assert.ok(await page.locator('[data-studio-control][aria-haspopup=menu][data-lg-button]').count()>=3,'menus use the genuine stock button trigger');assert.ok(await page.locator('.topbar button,.intro button').evaluateAll(nodes=>{const r=nodes.map(e=>e.getBoundingClientRect()).filter(b=>b.width>0&&b.height>0);return r.every((a,i)=>a.width>=24&&a.height>=24||r.every((b,j)=>i===j||Math.hypot(a.left+a.width/2-b.left-b.width/2,a.top+a.height/2-b.top-b.height/2)>=24))}),'small desktop stock tools have nonoverlapping 24px target circles');assert.ok(await page.locator('#appFilter [data-lg-segment]').evaluateAll(els=>els.every(e=>{const r=e.getBoundingClientRect();return e.scrollWidth<=e.clientWidth+1&&[...e.children].every(n=>{const b=n.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1})})), 'desktop segments contain their own icons and label without crowding');for(const name of ['Appearance','Account menu']){const control=page.getByRole('button',{name,exact:true});assert.notEqual(await control.getAttribute(name==='Account menu'?'data-lg-toolbar-item':'data-lg-button'),null);assert.ok(await control.evaluate(e=>{const r=e.getBoundingClientRect();return r.width===44&&r.height===44}));}const headerCenters=await page.locator('.account button[aria-haspopup=menu]').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return r.top+r.height/2}));assert.equal(headerCenters.length,2);assert.ok(Math.abs(headerCenters[0]-headerCenters[1])<=1,'distinct stock header controls vertically centered');assert.ok(await page.getByRole('button',{name:'Account menu'}).evaluate(e=>{const r=e.getBoundingClientRect(),a=e.querySelector('img').getBoundingClientRect();return a.width===36&&a.height===36&&a.top>=r.top-.5&&a.bottom<=r.bottom+.5&&a.left>=r.left-.5&&a.right<=r.right+.5}),'intrinsic avatar fits stock button without cropping or custom sizing');await page.getByRole('button',{name:'Account menu'}).click();const accountMenu=page.getByRole('menu',{name:'Account menu'});assert.ok(await accountMenu.getByRole('menuitem',{name:'Sign Out'}).isVisible());assert.equal(await page.locator('#accountAvatar').count(),1,'account popup keeps only one private avatar element');assert.match(await accountMenu.textContent(),/Build 61 · c32df19/);await page.keyboard.press('Escape');assert.equal(await page.getByRole('button',{name:'Account menu'}).evaluate(e=>document.activeElement===e),true);await page.getByRole('button',{name:'Account menu'}).click();await page.mouse.click(1,80);assert.equal(await page.getByRole('button',{name:'Account menu'}).getAttribute('aria-expanded'),'false');await page.getByRole('button',{name:'More Actions'}).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();assert.equal(await page.getByRole('button',{name:'More Actions'}).getAttribute('aria-expanded'),'false');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('menuitemradio',{name:'Dark'}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),'dark');
 await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('menuitemradio',{name:'Light'}).click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');await page.reload();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await page.getByRole('button',{name:'Appearance',exact:true}).click();assert.equal(await page.getByRole('menuitemradio',{name:'Light'}).getAttribute('aria-checked'),'true');await page.getByRole('menuitemradio',{name:'Auto'}).click();assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),'auto');
 await page.setViewportSize({width:390,height:844});const filter=page.getByRole('button',{name:/Filter apps:/});await filter.waitFor();assert.equal((await filter.innerText()).trim(),'');await filter.click();const appMenu=page.getByRole('menu',{name:/Filter apps:/});assert.deepEqual(await appMenu.getByRole('menuitemradio').allTextContents(),['All Apps','iWatch','Homestead','Renfo']);assert.equal(await appMenu.getByRole('menuitemradio',{name:'All Apps'}).getAttribute('aria-checked'),'true');for(const name of ['iWatch','Homestead','Renfo'])assert.equal(await appMenu.getByRole('menuitemradio',{name,exact:true}).locator('img').getAttribute('alt'),'');await appMenu.getByRole('menuitemradio',{name:'Homestead'}).click();await page.waitForFunction(()=>location.pathname==='/homestead');await filter.click();await appMenu.getByRole('menuitemradio',{name:'All Apps'}).click();await page.waitForFunction(()=>location.pathname==='/');await page.setViewportSize({width:1280,height:800});
 for(const [width,height] of [[320,568],[390,844],[680,844],[844,390],[900,600],[901,600],[1095,755],[1280,800]]){await page.setViewportSize({width,height});await page.waitForFunction(w=>matchMedia('(max-width:900px)').matches===Boolean(document.querySelector('[data-studio-control="appFilterButton"]'))&&innerWidth===w,width);await assertPageBounds(page,width);assert.ok(await page.locator('.topbar-inner').evaluate(e=>{const b=e.getBoundingClientRect(),brand=e.querySelector('.brand').getBoundingClientRect(),account=e.querySelector('.account').getBoundingClientRect(),end=e.querySelector('[aria-label=\"Account menu\"]').getBoundingClientRect(),style=getComputedStyle(e);return brand.right<=account.left+.5&&end.right<=b.right-parseFloat(style.paddingRight)+.5&&end.width===44&&end.height===44}),'header keeps real controls and text within its page inset');if(width<=900){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const measure=await page.locator('.intro').evaluate(e=>{const r=x=>{const b=e.querySelector(x).getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,center:b.top+b.height/2,height:b.height}};return {app:r('[data-studio-control="appFilterButton"]'),capture:r('#capture'),view:r('[data-studio-control="galleryViewButton"]'),more:r('[data-studio-control="moreButton"]')}});assert.ok(Math.abs(measure.app.center-measure.view.center)<=2,'related App and View filters remain together '+JSON.stringify({width,measure}));assert.ok(Math.abs(measure.more.center-measure.capture.center)<=2,'related More and New Batch actions remain together '+JSON.stringify({width,measure}));const sameRow=Math.abs(measure.app.center-measure.capture.center)<=2;if(width>=390)assert.ok(sameRow,'compact filters and action groups fit one row '+JSON.stringify({width,measure}));if(sameRow)assert.ok(measure.app.right<=measure.view.left+1&&measure.view.right<=measure.more.left+1&&measure.more.right<=measure.capture.left+1,'all four controls fit in order without overlap '+JSON.stringify({width,measure}));else assert.ok(measure.more.top>=Math.max(measure.app.bottom,measure.view.bottom)-1&&measure.capture.top>=Math.max(measure.app.bottom,measure.view.bottom)-1,'narrow page wraps actions as one group only when needed '+JSON.stringify({width,measure}));if(width<=680)assert.ok(await page.locator('.intro button').evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().width>0).every(e=>e.getBoundingClientRect().height>=44)),'mobile tools retain touch targets')}await page.getByRole('button',{name:/View:/}).click();const menu=page.getByRole('menu',{name:/View:/});await menu.waitFor();const measure=()=>menu.evaluate(e=>{const b=e.getBoundingClientRect(),content=e.querySelector('[data-lg-menu-content]');return {left:b.left,right:b.right,width:innerWidth,scroll:content.scrollWidth,client:content.clientWidth,outerScroll:e.scrollWidth,outerClient:e.clientWidth,overflow:getComputedStyle(content).overflowX,open:!e.inert}});let geometry;try{await page.waitForFunction(()=>{const e=document.querySelector('[data-studio-menu="galleryViewMenu"]');if(!e||e.inert)return false;const clip=e.querySelector('[data-lg-menu-clip]'),content=e.querySelector('[data-lg-menu-content]'),b=e.getBoundingClientRect();return clip&&content&&Number(getComputedStyle(clip).opacity)>=.99&&Number(getComputedStyle(e).opacity)>=.99&&(e.hasAttribute('data-lg-entered')||e.hasAttribute('data-lg-fallback'))&&b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1&&content.scrollWidth<=content.clientWidth+1},null,{timeout:15000});await awaitSettledViewMenu(menu);geometry=await measure()}catch(e){geometry=await measure();assert.fail('stock View menu geometry at '+width+'×'+height+': '+JSON.stringify(geometry)+'; '+e.message)}assert.ok(geometry.left>=-1&&geometry.right<=geometry.width+1&&geometry.scroll<=geometry.client+1);assert.deepEqual(await menu.evaluate(e=>[getComputedStyle(e).fontSize,getComputedStyle(e).lineHeight,getComputedStyle(e.querySelector('[data-lg-menu-content]')).paddingLeft]),['15px','20px','6px'],'GlassKit Select-density popup typography and unchanged stock horizontal padding');assert.ok(await menu.getByRole('menuitemradio').evaluateAll(rows=>rows.every(row=>{const h=row.getBoundingClientRect().height,g=row.querySelector('svg.menu-icon,.device-symbol');return Math.abs(h-36)<=1&&g&&Math.abs(g.getBoundingClientRect().width-16)<=1&&Math.abs(g.getBoundingClientRect().height-16)<=1&&(!g.classList.contains('device-symbol')||getComputedStyle(g).backgroundColor===getComputedStyle(g).color)})),'shared menu row and actual owned glyph sizes and foreground');if(height>=568)assert.ok(await menu.locator('[data-lg-menu-content]').evaluate(e=>e.scrollHeight<=e.clientHeight+1),'normal portrait stock menu needs no unnecessary vertical scrolling');else{await page.keyboard.press('End');assert.ok(await menu.getByRole('menuitemradio').last().evaluate(e=>{const r=e.getBoundingClientRect(),p=e.closest('[data-lg-menu-content]').getBoundingClientRect();return document.activeElement===e&&r.top>=p.top-1&&r.bottom<=p.bottom+1}),'short landscape menu keyboard scrolls the last radio into view')}if(process.env.STUDIO_VISUAL_OUTPUT&&(width===390||width===1280))await page.screenshot({path:process.env.STUDIO_VISUAL_OUTPUT+'/stock-view-'+width+'.png'});await page.keyboard.press('Escape')}
 await page.setViewportSize({width:1280,height:800});await page.evaluate(()=>scrollTo(0,500));await page.waitForFunction(()=>scrollY>100);assert.ok(await page.locator('.topbar').evaluate(e=>Math.abs(e.getBoundingClientRect().top)<=1),'scene viewport containment preserves sticky header');await page.evaluate(()=>scrollTo(0,0));
 await page.locator('.screenshot-tile').first().click();const preview=page.getByRole('dialog',{name:'Screenshot Preview'});assert.ok(await preview.isVisible());const closePreview=preview.getByRole('button',{name:'Close Screenshot Preview'});assert.notEqual(await closePreview.getAttribute('data-lg-toolbar-item'),null);await closePreview.click();assert.ok(!(await preview.isVisible()));
 await checkEnvironment();return;
 }
 await page.waitForFunction(()=>document.getElementById('appFilter').dataset.compact==='false');
 const rootUrl='http://127.0.0.1:'+server.address().port;
 console.log('stock Studio workflow: cache initial image decode',new Date().toISOString());
 if(phase==='navigation and workflow recovery'){
 const iwImages=page.locator('article.card').filter({has:page.getByRole('heading',{name:'iWatch',exact:true})}).locator('figure img');
 await awaitFixture(iwImages.evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode()}))),'initial iWatch image decode');
 const exactImages=await iwImages.evaluateAll(imgs=>imgs.map(img=>new URL(img.src).pathname)),counts=exactImages.map(u=>assetRequests.get(u));
 await page.evaluate(()=>{window.__studioNavigationMarker='one-document'});
 console.log('stock Studio workflow: held batch refresh',new Date().toISOString());
 // Hold a known filter's metadata refresh and assert no in-flow status causes a layout jump.
 let releaseKnown,doneKnown;const knownGate=new Promise(resolve=>{releaseKnown=resolve}),knownDone=new Promise(resolve=>{doneKnown=resolve});
 await page.route('**/api/batches/iwatch',async route=>{await knownGate;try{await route.continue()}finally{doneKnown()}});
 await page.getByRole('radio',{name:'iWatch',exact:true}).click();await page.waitForURL(rootUrl+'/iwatch');
 await page.locator('#batches[aria-busy=true]>.card').first().waitFor();
 assert.equal(await page.getByText('Loading batches…',{exact:true}).count(),0);
 const topDuring=(await page.locator('#batches>.card').first().boundingBox()).y;
 releaseKnown();await awaitFixture(knownDone,'knownDone');await page.unroute('**/api/batches/iwatch');
 await page.locator('#batches[aria-busy=false]').waitFor();await awaitFixture(page.locator('article.card figure img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode()))),'refreshed iWatch image decode');
 const topAfter=(await page.locator('#batches>.card').first().boundingBox()).y;
 assert.ok(Math.abs(topAfter-topDuring)<=1,'loaded gallery must remain at same vertical position during refresh');
 assert.equal(await page.evaluate(()=>window.__studioNavigationMarker),'one-document');
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 console.log('stock Studio workflow: history cache reuse',new Date().toISOString());
 await page.goBack();await page.waitForURL(rootUrl+'/');await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 await page.goForward();await page.waitForURL(rootUrl+'/iwatch');await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 await page.getByRole('button',{name:'New Batch',exact:true}).click();const scopedPicker=page.getByRole('dialog',{name:'New Batch'});assert.equal(await scopedPicker.getByRole('checkbox',{name:'iWatch'}).isChecked(),true);assert.equal(await scopedPicker.locator('input:checked').count(),1);assert.ok(await scopedPicker.getByRole('button',{name:'Start Capture'}).isDisabled());await scopedPicker.getByRole('button',{name:'Cancel'}).click();
 await page.getByRole('radio',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 assert.deepEqual(exactImages.map(u=>assetRequests.get(u)),counts);
 assert.equal(await page.getByRole('link',{name:/View iWatch batch dated/}).count(),0);
 assert.equal(await page.locator('article.card').count(),completedCount);
 const capture=page.getByRole('button',{name:'New Batch',exact:true});assert.notEqual(await capture.getAttribute('data-lg-button'),null);await capture.click();assert.ok(await page.getByRole('dialog',{name:'New Batch',exact:true}).isVisible());assert.ok(await page.getByRole('button',{name:'Start Capture'}).isDisabled());assert.notEqual(await page.getByRole('button',{name:'Start Capture'}).getAttribute('data-lg-button'),null);await page.getByRole('button',{name:'Cancel'}).click();assert.equal(await page.getByRole('dialog',{name:'New Batch',exact:true}).isVisible(),false);
 await page.getByRole('button',{name:'More Actions'}).click();for(const label of ['Import Batch','Workflow Status'])assert.equal(await page.getByRole('menuitem',{name:label,exact:true}).locator('svg').getAttribute('aria-hidden'),'true');await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();const close=page.getByRole('button',{name:'Close Workflow Status'});assert.notEqual(await close.getAttribute('data-lg-toolbar-item'),null);await close.click();assert.equal(await page.getByRole('dialog',{name:'Workflow Status'}).isVisible(),false);
 
 const view=page.getByRole('button',{name:/View:/});assert.notEqual(await view.getAttribute('data-lg-button'),null);await view.click();let vmenu=page.getByRole('menu',{name:/View:/});await vmenu.waitFor();assert.equal(await vmenu.getByRole('menuitemradio',{name:'iPad'}).count(),0);await vmenu.getByRole('menuitemradio',{name:'App Store'}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('studioGalleryView')).format==='store');await view.click();vmenu=page.getByRole('menu',{name:/View:/});await vmenu.getByRole('menuitemradio',{name:'iPad'}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('studioGalleryView')).device==='ipad');assert.equal(await page.locator('.gallery[data-device=ipad]').count(),4);await view.click();await page.getByRole('menuitemradio',{name:'Website'}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('studioGalleryView')).device==='iphone');
 const more=page.getByRole('button',{name:'More Actions'});
 const requestsBefore=[...map.keys()].filter(k=>k.startsWith('studio/requests/')).length;
 assert.equal(await page.locator('#batchCount').evaluate(e=>getComputedStyle(e).position),'absolute');
 assert.equal(await page.locator('#batchCount').getAttribute('aria-live'),'polite');
 console.log('stock Studio workflow: held workflow refresh',new Date().toISOString());
 let releaseWorkflow,finishWorkflow;const workflowGate=new Promise(r=>{releaseWorkflow=r}),workflowDone=new Promise(r=>{finishWorkflow=r});
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();await workflowGate;try{await route.continue()}finally{finishWorkflow()}});
 await more.click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();
 const workflows=page.getByRole('dialog',{name:'Workflow Status',exact:true});
 await workflows.waitFor();await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();
 assert.equal(await page.locator('#workflowMessage').textContent(),'');
 assert.equal(await workflows.getByText('Loading workflow status…',{exact:true}).count(),0);
 const workflowBefore=await workflows.boundingBox();
 const rowBefore=await workflows.locator('.workflow-entry').first().boundingBox();
 releaseWorkflow();await awaitFixture(workflowDone,'workflowDone');await page.unroute('**/api/requests');
 await workflows.locator('#requests[aria-busy=false]').waitFor();
 for(const key of ['x','y','width','height']){assert.ok(Math.abs((await workflows.boundingBox())[key]-workflowBefore[key])<=1,'cached dialog geometry '+key);assert.ok(Math.abs((await workflows.locator('.workflow-entry').first().boundingBox())[key]-rowBefore[key])<=1,'cached row geometry '+key)}

 assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),1);
 const workflowHeader=workflows.locator('.panel-header'),workflowBody=workflows.locator('.panel-body'),workflowClose=workflows.getByRole('button',{name:'Close Workflow Status'});
 assert.equal(await workflowHeader.getByRole('heading',{name:'Workflow Status'}).count(),1);assert.equal(await workflowHeader.getByRole('button',{name:'Close Workflow Status'}).count(),1);assert.equal(await workflowClose.locator('svg').getAttribute('aria-hidden'),'true');
 const closeBox=await workflowClose.boundingBox(),titleBox=await workflowHeader.getByRole('heading').boundingBox();assert.ok(closeBox.width>0&&closeBox.height>0);assert.ok(closeBox.x>titleBox.x);assert.notEqual(await workflowClose.getAttribute('data-lg-toolbar-item'),null);assert.equal(await workflowBody.evaluate(e=>getComputedStyle(e).overflowY),'auto');assert.equal(await workflowBody.getByRole('button',{name:'Close Workflow Status'}).count(),0);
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
 await page.keyboard.press('Escape');assert.equal(await workflows.isVisible(),false);assert.equal(await more.evaluate(e=>document.activeElement===e),true);
 await more.click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();
 await workflows.getByRole('heading',{name:'Workflow Status'}).click();assert.equal(await workflows.isVisible(),true);
 const bounds=await workflows.boundingBox();await page.mouse.move(bounds.x+20,bounds.y+20);await page.mouse.down();await page.mouse.move(4,4);await page.mouse.up();assert.equal(await workflows.isVisible(),true);
 await page.mouse.click(4,4);await workflows.waitFor({state:'hidden'});assert.equal(await more.evaluate(e=>document.activeElement===e),true);

 await page.route('**/api/requests',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary workflow status error'})}));
 await more.click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();
 await workflows.getByRole('heading',{name:'Renfo'}).waitFor();await workflows.getByText(/Could not refresh workflow status/).waitFor();
 assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);
 await page.unroute('**/api/requests');await workflows.getByRole('button',{name:'Retry Loading Workflow Status'}).click();await workflows.locator('#requests[aria-busy=false]').waitFor();assert.equal(await workflows.locator('#workflowMessage').textContent(),'');assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);
 await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 console.log('stock Studio workflow: stale workflow response',new Date().toISOString());
 // An older All response must not overwrite a reopened app-scoped dialog.
 let staleRelease,staleFinish;const staleGate=new Promise(r=>{staleRelease=r}),staleDone=new Promise(r=>{staleFinish=r});let staleObserved=false;
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='GET')return route.continue();staleObserved=true;await staleGate;try{await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({requests:[{app:'renfo',action:'capture',requestedAt:'2026-12-22T09:00:00Z',status:'queued'}]})})}finally{staleFinish()}});
 await more.click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();await workflows.getByRole('heading',{name:'Renfo'}).waitFor();
 assert.equal(staleObserved,true);await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.getByRole('radio',{name:'iWatch',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 await more.click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();
 await workflows.getByRole('heading',{name:'iWatch'}).first().waitFor();assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);
 staleRelease();await awaitFixture(staleDone,'staleDone');await page.unroute('**/api/requests');await workflows.locator('#requests[aria-busy=false]').waitFor();
 assert.equal(await workflows.getByRole('heading',{name:'iWatch'}).count(),2);assert.equal(await workflows.getByRole('heading',{name:'Renfo'}).count(),0);
 await workflows.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.getByRole('radio',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 // Merely browsing verified batches must never create an approval or delivery request.
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/state/')).length,0);
 const timestamps=await page.locator('#batches>.card[data-batch-timestamp]').evaluateAll(cards=>cards.map(c=>Date.parse(c.dataset.batchTimestamp)));assert.deepEqual(timestamps,[...timestamps].sort((a,b)=>b-a));
 assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),'/favicon.svg');assert.equal(await page.locator('.brand-mark svg').getAttribute('stroke'),'#345F91');const favicon=await page.request.get(rootUrl+'/favicon.svg');assert.equal(favicon.status(),200);assert.match(favicon.headers()['content-type'],/^image\/svg\+xml/);
 console.log('stock Studio workflow: delayed batch navigation',new Date().toISOString());
 const delayed='**/api/batches/homestead';
 let release,finished;const gate=new Promise(resolve=>{release=resolve}),handled=new Promise(resolve=>{finished=resolve});await page.route(delayed,async route=>{await gate;try{await route.continue()}finally{finished()}});
 await page.getByRole('radio',{name:'Homestead',exact:true}).click();await page.waitForURL(rootUrl+'/homestead');
 await page.getByRole('radio',{name:'Renfo',exact:true}).click();await page.waitForURL(rootUrl+'/renfo');
 await page.locator('#batches[aria-busy=false]').waitFor();release();await awaitFixture(handled,'handled');await page.unroute(delayed);
 assert.equal(await page.locator('article.card .row h2').first().innerText(),'Renfo');
 await page.route('**/api/batches/homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Studio operation failed'})}));
 await page.getByRole('radio',{name:'Homestead',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 assert.equal(await page.locator('article.card .row h2').first().innerText(),'Homestead');assert.match(await page.locator('#status').innerText(),/Could not refresh batches/);
 await page.unroute('**/api/batches/homestead');
 await page.getByRole('button',{name:'Retry Loading Batches'}).click();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('#status').textContent(),'');assert.equal(await page.locator('article.card .row h2').first().innerText(),'Homestead');
 // First-load failure has a reachable recovery action, not a blank page.
 await page.route('**/api/batches/homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Studio operation failed'})}));await page.reload();await page.getByRole('button',{name:'Retry Loading Batches'}).waitFor();assert.equal(await page.getByText('Loading batches…',{exact:true}).count(),0);
 await page.route('**/api/requests?app=homestead',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary workflow status error'})}));await page.getByRole('button',{name:'More Actions'}).click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();const firstErrorDialog=page.getByRole('dialog',{name:'Workflow Status'});await firstErrorDialog.getByRole('button',{name:'Retry Loading Workflow Status'}).waitFor();assert.equal(await firstErrorDialog.getByText('Loading workflow status…',{exact:true}).count(),0);await page.unroute('**/api/requests?app=homestead');await firstErrorDialog.getByRole('button',{name:'Retry Loading Workflow Status'}).click();await firstErrorDialog.getByText('No workflow requests yet.').waitFor();await firstErrorDialog.getByRole('button',{name:'Close Workflow Status'}).click();
 await page.unroute('**/api/batches/homestead');await page.getByRole('button',{name:'Retry Loading Batches'}).click();await page.locator('article.card[data-app=homestead]').waitFor();await page.locator('#batches[aria-busy=false]').waitFor();assert.equal(await page.locator('#status').textContent(),'');
 await page.getByRole('radio',{name:'All',exact:true}).click();await page.locator('#batches[aria-busy=false]').waitFor();
 await checkEnvironment();return;
 }
 if(phase==='gallery and state'){
 const view=page.getByRole('button',{name:/^View:/});
 const workflows=page.getByRole('dialog',{name:'Workflow Status',exact:true});
 // Establish the same remembered device through actual user-facing stock View selections.
 for(const label of ['App Store','iPad','Website']){await view.click();await page.getByRole('menuitemradio',{name:label,exact:true}).click();await page.waitForFunction(value=>{const v=JSON.parse(localStorage.getItem('studioGalleryView'));return value==='App Store'?v?.format==='store':value==='iPad'?v?.device==='ipad':v?.format==='website'&&v?.device==='iphone'},label)}
 console.log('stock Studio workflow: gallery and View persistence',new Date().toISOString());
 // Existing gallery geometry, scroll edge, content selection and viewer behavior.
 const allIw=page.locator('article.card[data-app=iwatch]').first(),gallery=allIw.locator('.gallery');const chooseView=async name=>{await view.click();await page.getByRole('menuitemradio',{name,exact:true}).click();assert.equal(await view.getAttribute('aria-expanded'),'false')};
 assert.equal(await allIw.getByText('Unframed iPhone screenshots',{exact:true}).count(),0);console.log('stock Studio gallery: actual gallery scrolling',new Date().toISOString());await assertGalleryScrollEdges(gallery,page);await chooseView('App Store');await chooseView('iPhone Duo');assert.equal(await gallery.getAttribute('data-device'),'duo');for(const width of [1280,390]){await page.setViewportSize({width,height:844});const geometry=await gallery.locator('figure').evaluateAll(figures=>figures.map(f=>{const b=f.querySelector('button').getBoundingClientRect(),c=f.querySelector('figcaption').getBoundingClientRect();return {orientation:f.querySelector('button').dataset.orientation,height:b.height,caption:c.top}}));assert.ok(geometry.some(x=>x.orientation==='landscape'));assert.ok(geometry.some(x=>x.orientation!=='landscape'));assert.ok(Math.max(...geometry.map(x=>x.caption))-Math.min(...geometry.map(x=>x.caption))<=1,'caption baselines remain aligned');assert.ok(geometry.filter(x=>x.orientation==='landscape').every(x=>x.height<Math.max(...geometry.map(y=>y.height))),'landscape previews retain natural shorter frame')}await assertGalleryScrollEdges(gallery,page);await chooseView('iPad');assert.equal(await gallery.getAttribute('data-device'),'ipad');await assertGalleryScrollEdges(gallery,page);await chooseView('Website');assert.equal(await gallery.getAttribute('data-device'),'iphone');await chooseView('Dark');assert.equal(await view.getAttribute('aria-label'),'View: Website · iPhone · Dark');
 await gallery.locator('button').first().click();const viewer=page.getByRole('dialog',{name:'Screenshot Preview'});await viewer.waitFor();assert.match(decodeURIComponent(await viewer.locator('img').getAttribute('src')),/-dark-1206w.webp$/);await awaitFixture(viewer.locator('img').evaluate(i=>i.decode()),'full preview image decode');assert.ok(await viewer.locator('img').evaluate(i=>{const a=i.getBoundingClientRect(),b=i.parentElement.getBoundingClientRect();return a.width<=b.width+1&&a.height<=b.height+1}));assert.equal(await viewer.getByText('1 of 5',{exact:true}).count(),1);await viewer.getByRole('button',{name:'Next Screenshot'}).click();assert.equal(await viewer.getByText('2 of 5',{exact:true}).count(),1);await page.keyboard.press('ArrowLeft');assert.equal(await viewer.getByText('1 of 5',{exact:true}).count(),1);await viewer.locator('.preview-stage').evaluate(e=>{const make=(type,list,x)=>{const point={identifier:1,target:e,clientX:x,clientY:180};try{return new TouchEvent(type,{[list]:[new Touch(point)],bubbles:true})}catch{const event=new Event(type,{bubbles:true});Object.defineProperty(event,list,{value:[point]});return event}};e.dispatchEvent(make('touchstart','touches',230));e.dispatchEvent(make('touchend','changedTouches',70))});assert.equal(await viewer.getByText('2 of 5',{exact:true}).count(),1);await page.keyboard.press('Escape');await viewer.waitFor({state:'hidden'});assert.equal(await gallery.locator('button').first().evaluate(e=>document.activeElement===e),true);
 console.log('stock Studio gallery: missing asset state',new Date().toISOString());const requestKeys=()=>[...map.keys()].filter(k=>k.startsWith('studio/requests/')).sort(),beforeViewRequests=requestKeys();const missingPage=await browser.newPage({viewport:{width:390,height:844}});try{await missingPage.route('**/api/batches/homestead',async route=>{const result=await route.fetch(),payload=await result.json();for(const batch of payload.batches)batch.files=batch.files.filter(f=>!(f.kind==='website-responsive'&&f.path.includes('-light-')));await route.fulfill({response:result,json:payload})});await missingPage.goto(rootUrl);await missingPage.locator('#batches[aria-busy=false]').waitFor();await missingPage.getByRole('button',{name:/^View:/}).click();await missingPage.getByRole('menuitemradio',{name:'Light',exact:true}).click();assert.equal(await missingPage.locator('article.card[data-app=homestead] .gallery-empty').textContent(),'No screenshots available for this selection.');assert.equal(await missingPage.locator('article.card[data-app=homestead] .gallery img').count(),0);assert.ok(await missingPage.locator('article.card[data-app=iwatch] .gallery img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-'))));}finally{await missingPage.close()}assert.deepEqual(requestKeys(),beforeViewRequests,'No request for unavailable batch view');
 assert.equal(await view.locator('[data-lg-menu-face]').evaluate(e=>e.children.length),3);assert.equal(await view.getAttribute('title'),await view.getAttribute('aria-label'));await view.focus();await page.keyboard.press('ArrowDown');const selectedView=page.getByRole('menu',{name:/View:/});await selectedView.waitFor();assert.deepEqual(await selectedView.locator('[data-lg-menu-heading]').allTextContents(),['Destination','Device','Appearance']);assert.equal(await selectedView.getByRole('menuitemradio',{checked:true}).count(),3);assert.equal(await selectedView.getByRole('menuitemradio',{name:'Website'}).getAttribute('aria-checked'),'true');await page.keyboard.press('ArrowDown');assert.equal(await selectedView.getByRole('menuitemradio',{name:'App Store'}).evaluate(e=>document.activeElement===e),true);await page.keyboard.press('Escape');assert.equal(await view.evaluate(e=>document.activeElement===e),true);
 console.log('stock Studio gallery: remembered View state',new Date().toISOString());await chooseView('Light');assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('studioGalleryView'))),{format:'website',device:'iphone',theme:'light',websiteTheme:'light',storeDevice:'ipad'});await chooseView('App Store');assert.equal(await view.getAttribute('aria-label'),'View: App Store · iPad · Dark');await chooseView('Website');assert.equal(await view.getAttribute('aria-label'),'View: Website · iPhone · Light');await chooseView('Dark');const rememberedPage=await browser.newPage({viewport:{width:390,height:844}});try{await rememberedPage.goto('http://127.0.0.1:'+server.address().port);await rememberedPage.locator('#batches[aria-busy=false]').waitFor();const rememberedView=rememberedPage.getByRole('button',{name:/^View:/});await rememberedPage.bringToFront();const selectRememberedView=async name=>{await rememberedView.click();assert.equal(await rememberedView.getAttribute('aria-expanded'),'true');const menu=rememberedPage.getByRole('menu',{name:/View:/}),row=menu.getByRole('menuitemradio',{name,exact:true});await menu.waitFor();try{await rememberedPage.waitForFunction(async label=>{const popup=document.querySelector('[data-studio-menu=galleryViewMenu]'),clip=popup?.querySelector('[data-lg-menu-clip]'),content=popup?.querySelector('[data-lg-menu-content]'),item=[...(popup?.querySelectorAll('[role=menuitemradio]')||[])].find(e=>e.dataset.lgLabel===label);if(!popup||!clip||!content||!item||popup.inert||Number(getComputedStyle(popup).opacity)<.99||Number(getComputedStyle(clip).opacity)<.99)return false;/* Upstream deliberately paints the menu clip while the worker produces its first frame. It is already a usable stock menu, not an entered-frame requirement. */const background=getComputedStyle(clip).backgroundColor,painted=popup.hasAttribute('data-lg-entered')||popup.hasAttribute('data-lg-fallback')||(!['transparent','rgba(0, 0, 0, 0)'].includes(background)&&!/^rgba\([^)]*,\s*0\s*\)$/.test(background));if(!painted)return false;const r=item.getBoundingClientRect(),b=content.getBoundingClientRect();if(!(r.width>0&&r.height>0&&r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1&&['true','false'].includes(item.getAttribute('aria-checked'))))return false;await new Promise(requestAnimationFrame);if(!item.isConnected||popup.inert)return false;const next=item.getBoundingClientRect(),hit=document.elementFromPoint(next.left+next.width/2,next.top+next.height/2);return Math.abs(next.left-r.left)<=.1&&Math.abs(next.top-r.top)<=.1&&Math.abs(next.width-r.width)<=.1&&Math.abs(next.height-r.height)<=.1&&item.contains(hit)},name,{timeout:15000})}catch(e){const state=await menu.evaluate(el=>{const clip=el.querySelector('[data-lg-menu-clip]'),r=el.getBoundingClientRect();return {entered:el.hasAttribute('data-lg-entered'),fallback:el.hasAttribute('data-lg-fallback'),inert:el.inert,opacity:getComputedStyle(el).opacity,clipOpacity:clip&&getComputedStyle(clip).opacity,clipBackground:clip&&getComputedStyle(clip).backgroundColor,rect:{x:r.x,y:r.y,width:r.width,height:r.height},rows:[...el.querySelectorAll('[role=menuitemradio]')].map(n=>({text:n.textContent,checked:n.getAttribute('aria-checked'),rect:n.getBoundingClientRect().toJSON()}))}});assert.fail('Remembered View popup did not settle for '+name+': '+JSON.stringify(state))}assert.ok(await row.isVisible());await row.click();assert.equal(await rememberedView.getAttribute('aria-expanded'),'false')};await selectRememberedView('Light');await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await selectRememberedView('App Store');await selectRememberedView('iPad');await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: App Store · iPad · Dark');await selectRememberedView('Website');assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await rememberedPage.evaluate(()=>localStorage.setItem('studioGalleryView',JSON.stringify({format:'website',device:'duo',theme:'light'})));await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');await rememberedPage.evaluate(()=>localStorage.setItem('studioGalleryView',JSON.stringify({format:'store',device:'duo',theme:'light'})));await rememberedPage.reload();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: App Store · iPhone Duo · Dark');await selectRememberedView('Website');await selectRememberedView('Light');await rememberedPage.getByRole('button',{name:/Filter apps:/}).click();await rememberedPage.getByRole('menuitemradio',{name:'Homestead',exact:true}).click();await rememberedPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await rememberedView.getAttribute('aria-label'),'View: Website · iPhone · Light');assert.ok(await rememberedPage.locator('article.card .gallery img').evaluateAll(els=>els.length>0&&els.every(i=>decodeURIComponent(i.src).includes('-light-360w.webp'))));}finally{await rememberedPage.close()}assert.deepEqual(requestKeys(),beforeViewRequests,'Changing global View must not create a workflow request');
 console.log('stock Studio gallery: download and Update menu',new Date().toISOString());const card=page.locator('article.card').first();await card.getByRole('button',{name:'Downloads',exact:true}).click();const downloads=page.getByRole('menu',{name:'Downloads'});assert.ok(await downloads.isVisible());const file=downloads.getByRole('menuitem',{name:'iPhone 18 Pro',exact:true});assert.match(await file.getAttribute('href'),/^\/api\/assets\//);assert.deepEqual(await downloads.locator('[data-lg-menu-heading]').allTextContents(),['Exports','Comparisons']);assert.deepEqual(await downloads.getByRole('menuitem').allTextContents(),['iPhone 18 Pro','iPhone Duo','iPad Pro','Website','App Store','Website']);assert.equal(await downloads.locator('a[download]').count(),2);await page.keyboard.press('Escape');await card.getByRole('button',{name:'Update',exact:true}).click();const update=page.getByRole('menu',{name:'Update'});await update.waitFor();assert.deepEqual(await update.getByRole('menuitem').allTextContents(),['App Store','Website']);for(const name of ['Website','App Store'])assert.equal(await update.getByRole('menuitem',{name,exact:true}).locator('svg').getAttribute('aria-hidden'),'true');for(const name of ['Website','App Store'])assert.equal(await update.getByRole('menuitem',{name,exact:true}).getAttribute('aria-disabled'),'true');await page.keyboard.press('Escape');assert.equal([...map.keys()].filter(x=>x.startsWith('studio/requests/')).length,3);
 console.log('stock Studio gallery: incoming state',new Date().toISOString());const iw=page.locator('article.card[data-app=iwatch]').first(),iwIncoming=page.locator('.incoming-batch[data-app=iwatch]'),renIncoming=page.locator('.incoming-batch[data-app=renfo]');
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
 for(const scheme of ['light','dark']){await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);await assertBadge(iw.locator('.row .badge'),'success');await assertBadge(iwIncoming.locator('.row .badge'),'neutral');await assertBadge(renIncoming.locator('.row .badge'),'progress')}await page.evaluate(()=>window.studioAppearance.setMode('light'));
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
 for(const scheme of ['light','dark']){await page.evaluate(mode=>window.studioAppearance.setMode(mode),scheme);await assertBadge(stopped.locator('.row .badge'),'danger')}await page.evaluate(()=>window.studioAppearance.setMode('light'));
 assert.equal(await stopped.getByText('Screenshots captured',{exact:false}).count(),0);
 await page.unroute('**/api/requests');await page.reload();await page.locator('.incoming-batch').first().waitFor();

 const emptyPage=await browser.newPage({viewport:{width:390,height:844}});try{await emptyPage.route('**/api/batches/**',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({batches:[]})}));await emptyPage.route('**/api/requests',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({requests:[]})}));await emptyPage.goto(rootUrl);await emptyPage.locator('#batches[aria-busy=false]').waitFor();assert.equal(await emptyPage.getByText('No completed batches stored yet. Request a new batch or import review exports.',{exact:true}).count(),1);assert.equal(await emptyPage.locator('article.card').count(),0);assert.ok(await emptyPage.getByRole('button',{name:'New Batch',exact:true}).isVisible());}finally{await emptyPage.close()}
 // Recoverable read error: actual status retry must remain a stock control.
 let failBatch=true;await page.route('**/api/batches/iwatch',route=>failBatch?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporarily unavailable'})}):route.continue());await page.reload();const recovery=page.getByRole('button',{name:'Retry Loading Batches'});await recovery.waitFor();assert.notEqual(await recovery.getAttribute('data-lg-button'),null);failBatch=false;await recovery.click();await page.locator('#batches[aria-busy=false]').waitFor();await page.unroute('**/api/batches/iwatch');assert.equal(await page.locator('#status').textContent(),'');
 await checkEnvironment();return;
 }
 console.log('stock Studio workflow: synthetic delivery operations',new Date().toISOString());
 // Real UI request entry points; intercept all POSTs before any Worker mutation.
 const sent=[];let releaseWebsite,observeWebsite;const websiteGate=new Promise(r=>{releaseWebsite=r}),websiteObserved=new Promise(r=>{observeWebsite=r});Object.assign(env,{STUDIO_DISPATCH_ENABLED:'true',STUDIO_CAPTURE_EXECUTE_ENABLED:'true',STUDIO_WEBSITE_EXECUTE_ENABLED:'true',STUDIO_APPSTORE_EXECUTE_ENABLED:'false',DISPATCH_APP_ID:'123',DISPATCH_INSTALLATION_ID:'456',DISPATCH_PRIVATE_KEY_PKCS8:'x'.repeat(1001)});
 await page.route('**/api/requests',async route=>{if(route.request().method()!=='POST')return route.continue();const payload=route.request().postDataJSON();sent.push(payload);if(payload.action==='website'){observeWebsite();await websiteGate}return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({...payload,requestId:payload.requestId||'a'.repeat(64),dispatchStatus:'dispatched'})})});
 await page.reload();await page.locator('#batches[aria-busy=false]').waitFor();const approved=page.locator('article.card[data-app=homestead]');const approvedId=await approved.getAttribute('data-batch-id'),manifest=map.get('studio/batches/homestead/'+approvedId+'/manifest.json'),approvedSha=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(manifest))).toString('hex');
 const approvedUpdate=approved.getByRole('button',{name:'Update',exact:true});await approvedUpdate.click();const approvedMenu=page.getByRole('menu',{name:'Update'});assert.equal(await approvedMenu.getByRole('menuitem',{name:'App Store'}).getAttribute('aria-disabled'),'true');let confirmation='';page.removeAllListeners('dialog');page.once('dialog',async d=>{confirmation=d.message();await d.dismiss()});await approvedMenu.getByRole('menuitem',{name:'Website'}).click();assert.match(confirmation,/Publish.*Homestead.*live site/);assert.deepEqual(sent,[]);
 await approvedUpdate.click();page.once('dialog',d=>d.accept());await approvedMenu.getByRole('menuitem',{name:'Website'}).click();await awaitFixture(websiteObserved,'websiteObserved');await approvedUpdate.click();assert.equal(await approvedMenu.getByRole('menuitem',{name:'Website'}).getAttribute('aria-disabled'),'true','pending exact destination visibly disabled');assert.equal(sent.length,1);await page.keyboard.press('Escape');releaseWebsite();await approved.getByText(/Website: a workflow request already exists/).waitFor();assert.deepEqual(sent,[{app:'homestead',action:'website',batchId:approvedId,manifestSha256:approvedSha,confirmation:'website'}]);await approvedUpdate.click();assert.equal(await approvedMenu.getByRole('menuitem',{name:'Website'}).getAttribute('aria-disabled'),'true');await page.keyboard.press('Escape');sent.length=0;
 env.STUDIO_APPSTORE_EXECUTE_ENABLED='true';await page.reload();await approved.locator('.row .badge').waitFor();await approvedUpdate.click();assert.equal(await approvedMenu.getByRole('menuitem',{name:'App Store',exact:true}).getAttribute('aria-disabled'),null);page.once('dialog',d=>d.accept());await approvedMenu.getByRole('menuitem',{name:'App Store',exact:true}).click();await approved.getByText(/App Store: a workflow request already exists/).waitFor();assert.deepEqual(sent,[{app:'homestead',action:'appstore',batchId:approvedId,manifestSha256:approvedSha,confirmation:'appstore'}]);sent.length=0;
 const deliveryKeys=[];
 for(const [action,label] of [['website','Previously Published'],['appstore','Previously Delivered']]){
   const requestId=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(['homestead',approvedId,approvedSha,action].join(':')))).toString('hex');
   const requestedAt='2026-12-22T10:00:00Z',record={schemaVersion:1,requestId,app:'homestead',batchId:approvedId,manifestSha256:approvedSha,action,status:'queued',requestedAt},claim={schemaVersion:1,requestId,app:'homestead',action,runId:'1234',status:'running',updatedAt:requestedAt};
   for(const [key,value] of [['studio/requests/'+requestId+'.json',record],['studio/results/'+requestId+'/claim.json',claim],['studio/results/'+requestId+'/terminal.json',{...claim,status:'complete'}]]){map.set(key,JSON.stringify(value));deliveryKeys.push(key)}
   await page.reload();await approved.locator('.row .badge').filter({hasText:new RegExp('^'+label+'$')}).waitFor();
   await approvedUpdate.click();assert.equal(await approvedMenu.getByRole('menuitem',{name:'Website',exact:true}).getAttribute('aria-disabled'),'true');
   assert.equal(await approvedMenu.getByRole('menuitem',{name:'App Store',exact:true}).getAttribute('aria-disabled'),action==='appstore'?'true':null);await page.keyboard.press('Escape');
   assert.ok(await approved.getByText(/historical delivery receipt; not a check of what is currently live/).count());
 }
 for(const key of deliveryKeys)map.delete(key);
 // An exact dispatched request is locked after refresh, even if it falls
 // outside the 20 most recent workflow rows. No second POST is needed.
 const priorId=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(['homestead',approvedId,approvedSha,'website'].join(':')))).toString('hex'),priorTime='2026-12-18T10:00:00Z';
 const priorKeys=['studio/requests/'+priorId+'.json','studio/dispatch/'+priorId+'.json'];
 map.set(priorKeys[0],JSON.stringify({schemaVersion:1,requestId:priorId,app:'homestead',action:'website',batchId:approvedId,manifestSha256:approvedSha,status:'queued',requestedAt:priorTime}));map.set(priorKeys[1],JSON.stringify({schemaVersion:1,requestId:priorId,status:'dispatched',runId:'1234',updatedAt:priorTime}));
 await page.reload();await approved.getByText(/Website: a workflow request already exists/).waitFor();await approvedUpdate.click();assert.equal(await approvedMenu.getByRole('menuitem',{name:'Website',exact:true}).getAttribute('aria-disabled'),'true');assert.equal(await approvedMenu.getByRole('menuitem',{name:'App Store',exact:true}).getAttribute('aria-disabled'),null);await page.keyboard.press('Escape');assert.equal(await approved.locator('.row .badge').textContent(),'Ready');assert.deepEqual(sent,[]);
 for(const key of priorKeys)map.delete(key);
 await page.reload();await approved.locator('.row .badge').filter({hasText:/^Ready$/}).waitFor();
 await page.getByRole('button',{name:'New Batch',exact:true}).click();const picker=page.getByRole('dialog',{name:'New Batch'});await picker.getByRole('checkbox',{name:'iWatch'}).check();await picker.getByRole('checkbox',{name:'Renfo'}).check();await picker.getByRole('button',{name:'Start Capture'}).click();await picker.waitFor({state:'hidden'});assert.deepEqual(sent.map(({requestId,...rest})=>rest),[{app:'iwatch',action:'capture'},{app:'renfo',action:'capture'}]);assert.ok(sent.every(r=>/^[a-f0-9-]{36}$/.test(r.requestId)));assert.notEqual(sent[0].requestId,sent[1].requestId);assert.equal([...map.keys()].filter(x=>x.startsWith('studio/requests/')).length,3);
 const uncertainIds=[];let captureAttempt=0;await page.unroute('**/api/requests');await page.route('**/api/requests',async route=>{if(route.request().method()!=='POST')return route.continue();uncertainIds.push(route.request().postDataJSON().requestId);if(++captureAttempt===1)return route.abort();return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({...route.request().postDataJSON(),requestId:uncertainIds.at(-1),dispatchStatus:'dispatched'})})});
 for(let attempt=0;attempt<2;attempt++){await page.getByRole('button',{name:'New Batch',exact:true}).click();await picker.getByRole('checkbox',{name:'iWatch'}).check();await picker.getByRole('button',{name:'Start Capture'}).click();await picker.waitFor({state:'hidden'});await page.locator('#batches[aria-busy=false]').waitFor();if(attempt===0)assert.match(await page.locator('#status').textContent(),/Check Workflow Status before repeating/)}assert.equal(uncertainIds.length,2);assert.equal(uncertainIds[0],uncertainIds[1]);await page.unroute('**/api/requests');
await page.waitForFunction(async()=>{const {stockStatus}=await import('/ui/stock/stock.js'),state=stockStatus();return state.initialized&&(document.querySelector('#capture').hasAttribute('data-lg-entered')||state.error)},null,{timeout:20000});
 const proof=await page.evaluate(async()=>({entered:document.querySelector('#capture').hasAttribute('data-lg-entered'),fallback:document.querySelector('#capture').hasAttribute('data-lg-fallback'),error:(await import('/ui/stock/stock.js')).stockStatus().error,violations:window.stockViolations}));console.log(JSON.stringify(proof));assert.ok(proof.entered||proof.fallback);assert.deepEqual(proof.violations,[]);assert.deepEqual(errors,[]);assert.deepEqual(foreignRequests,[]);
 console.log('stock Studio workflow: synthetic connection verification',new Date().toISOString());
 // Smoke UI proof: fake configuration and intercept all smoke requests before the Worker.
 Object.assign(env,{STUDIO_CAPTURE_EXECUTE_ENABLED:'false',STUDIO_WEBSITE_EXECUTE_ENABLED:'false',STUDIO_APPSTORE_EXECUTE_ENABLED:'false',STUDIO_SMOKE_ENABLED:'true'});
 const smokeId='12345678-abcd-4abc-8abc-123456789abc';let smokePosts=0;
 await page.route(/\/api\/smoke(?:\/[^?]+)?$/,async route=>{if(route.request().method()==='POST'){smokePosts++;assert.deepEqual(route.request().postDataJSON(),{});return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({requestId:smokeId,status:'dispatched',runId:'99'})})}return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({dispatch:{requestId:smokeId,status:'dispatched',runId:'99'},result:{status:'verified'}})})});
 await page.reload();await page.getByRole('heading',{name:'Batches',exact:true}).waitFor();
 await page.getByRole('button',{name:'More Actions'}).click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();
 assert.equal(await page.getByRole('dialog',{name:'Workflow Status'}).getByRole('button',{name:'Verify Workflow'}).count(),0);assert.equal(smokePosts,0);await page.getByRole('dialog',{name:'Workflow Status'}).getByRole('button',{name:'Close Workflow Status'}).click();
 await page.getByRole('button',{name:'More Actions'}).click();const connectionMenu=page.getByRole('menuitem',{name:'Verify Connection',exact:true});assert.equal(await connectionMenu.locator('svg.menu-icon').getAttribute('aria-hidden'),'true');await connectionMenu.click();
 const connection=page.getByRole('dialog',{name:'Verify Connection',exact:true});await connection.waitFor();assert.equal(smokePosts,0);assert.equal(await connection.getByText(/without creating images or publishing anything/).count(),1);assert.equal(await connection.locator('.panel-header').count(),1);assert.equal(await page.getByRole('dialog',{name:'Workflow Status'}).isVisible(),false);
 await page.mouse.click(4,4);await connection.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'More Actions'}).evaluate(e=>document.activeElement===e),true);
 await page.getByRole('button',{name:'More Actions'}).click();await connectionMenu.click();await connection.getByRole('button',{name:'Verify Workflow'}).click();
 await connection.getByText('Connection Check',{exact:true}).waitFor();
 assert.equal(smokePosts,1);assert.equal(await connection.getByText('Verification 99',{exact:true}).count(),0);
 await connection.getByRole('button',{name:'Refresh Verification'}).click();await connection.getByText('Verified',{exact:true}).waitFor();await assertBadge(connection.getByText('Verified',{exact:true}),'success');
 assert.equal([...map.keys()].filter(k=>k.startsWith('studio/smoke/')).length,0);
 await connection.getByRole('button',{name:'Close Verify Connection'}).click();assert.equal(await page.getByRole('button',{name:'More Actions'}).evaluate(e=>document.activeElement===e),true);
 const deep=await browser.newPage({viewport:{width:390,height:844}});let releaseFirst;const firstGate=new Promise(resolve=>{releaseFirst=resolve});await deep.route('**/api/batches/renfo',async route=>{await firstGate;return route.continue()});await deep.goto(rootUrl+'/renfo');const skeleton=deep.locator('#batches>.card.batch-skeleton');await skeleton.waitFor();
 assert.equal(await deep.getByText('Loading batches…',{exact:true}).count(),1);assert.equal(await deep.locator('#batches [role=status]').textContent(),'Loading batches…');assert.equal(await deep.locator('#batches [role=status]').evaluate(e=>getComputedStyle(e).position),'absolute');
 assert.equal(await skeleton.locator('.row .app-title').count(),1);assert.equal(await skeleton.locator('.gallery figure').count(),5);assert.equal(await skeleton.locator('a,button,img').count(),0);assert.equal(await skeleton.locator('[aria-hidden=true]').count(),2);
 assert.equal(await skeleton.locator('.gallery').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),5);
 assert.ok(await skeleton.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));await deep.setViewportSize({width:1280,height:800});assert.equal(await skeleton.locator('.gallery').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),5);await deep.setViewportSize({width:390,height:844});releaseFirst();await deep.locator('#batches[aria-busy=false]').waitFor();assert.equal(await deep.getByText('Loading batches…',{exact:true}).count(),0);assert.equal(await skeleton.count(),0);assert.equal(await deep.locator('article.card .row h2').first().innerText(),'Renfo');assert.equal(await deep.getByRole('button',{name:'Filter apps: Renfo'}).locator('img').getAttribute('src'),'/icons/renfo.png');await deep.getByRole('button',{name:'Filter apps: Renfo'}).click();assert.equal(await deep.getByRole('button',{name:'Filter apps: Renfo'}).getAttribute('aria-expanded'),'true');assert.equal(await deep.getByRole('menuitemradio',{name:'Renfo',exact:true}).getAttribute('aria-checked'),'true');await deep.close();
 await page.route('**/api/requests',route=>route.request().method()==='GET'?route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:'Authentication required'})}):route.continue());await page.getByRole('button',{name:'More Actions'}).click();await page.getByRole('menuitem',{name:'Workflow Status',exact:true}).click();await page.getByText('Your Studio session has expired.',{exact:true}).waitFor();assert.equal(await page.locator('#requests').textContent(),'');assert.equal(await page.locator('article.card').count(),0);assert.equal(await page.locator('img[src*="/api/assets/"]').count(),0);assert.equal(await page.locator('#accountAvatar').count(),0);assert.equal(await page.getByRole('link',{name:'Sign In'}).count(),1);assert.equal(await page.evaluate(async()=>(await import('/ui/stock/stock.js')).stockStatus().initialized),false);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(r=>server.close(r))}
});
