import {readStoredZip,uploadReviewEntries} from './archive.mjs';
export const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Screenshot Studio</title><link rel="stylesheet" href="/style.css"><script type="module" src="/client.js"></script></head><body><header class="topbar"><div class="topbar-inner"><a class="brand" href="/"><img src="/icons/me.png" width="24" height="24" alt="">Screenshot Studio</a><div class="account"><form method="post" action="/logout"><button class="signout" type="submit">Sign Out</button></form></div></div></header><main><div class="intro"><h1>Marketing Screenshots</h1><p class="lede">Review and deliver screenshots for your apps.</p></div><nav aria-label="Apps" id="apps"></nav><section class="toolbar"><p id="batchCount"></p><div class="tools"><button id="capture">New Capture</button><button id="importButton">Import Batch</button><input id="importFolder" type="file" accept=".zip,application/zip" multiple hidden></div></section><div id="status" role="status" aria-live="polite"></div><div id="batches"></div><details class="troubleshooting"><summary>Troubleshooting</summary><section class="jobs"><h2>Workflow Details</h2><div id="requests"></div></section><!-- studio-diagnostic --></details></main></body></html>`;
export const styles=`/* Portfolio palette, adapted from public/styles.css. */
:root{
  color-scheme:light dark;
  --bg:#F8F7F4;--card:#FFFFFF;--text:#22252A;--text-2:#656970;
  --hairline:rgba(34,37,42,.09);--nav-bg:rgba(248,247,244,.74);
  --accent:#345F91;--button:#345F91;--on-button:#FFFFFF;
  --field:radial-gradient(560px 520px at 10% -4%,rgba(137,166,200,.28),transparent 70%),radial-gradient(520px 480px at 92% 2%,rgba(224,210,187,.25),transparent 70%),linear-gradient(#EAF0F6,#F8F7F4 62%);
  --font-display:system-ui,-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;
  --font-text:"SF Pro Text",-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;
  --radius-card:24px;--radius-control:8px;--radius-menu:16px;
}
@media(prefers-color-scheme:dark){:root{--bg:#191A1C;--card:#242629;--text:#F5F4F0;--text-2:#ADB1B8;--hairline:rgba(245,244,240,.08);--nav-bg:rgba(25,26,28,.74);--accent:#ACC8EA;--button:#ACC8EA;--on-button:#172536;--field:radial-gradient(560px 520px at 10% -4%,rgba(97,128,167,.18),transparent 70%),radial-gradient(520px 480px at 92% 2%,rgba(160,145,123,.10),transparent 70%),linear-gradient(#202329,#191A1C 62%);}}

/* The Portfolio app-card Explore palette (see public/styles.css). */
.accent-iwatch    { --accent: #0A74DC; --button: #0A74DC; --on-button: #FFFFFF; --glow: rgba(58, 168, 255, 0.20); }
.accent-homestead { --accent: #1560C8; --button: #1560C8; --on-button: #FFFFFF; --glow: rgba(31, 123, 230, 0.18); }
.accent-renfo     { --accent: #8C2F39; --button: #8C2F39; --on-button: #FFFFFF; --glow: rgba(201, 162, 39, 0.20); }
@media(prefers-color-scheme:dark){
:where(:root:not([data-theme])) .accent-iwatch { --accent: #4DB2FF; --button: #4DB2FF; --on-button: #021A33; --glow: rgba(58, 168, 255, 0.36); }
:where(:root:not([data-theme])) .accent-homestead { --accent: #9ED8F0; --button: #9ED8F0; --on-button: #0A2A55; --glow: rgba(31, 123, 230, 0.40); }
:where(:root:not([data-theme])) .accent-renfo { --accent: #E6C35C; --button: #E6C35C; --on-button: #2A1F02; --glow: rgba(140, 47, 57, 0.45); }
}
*{box-sizing:border-box}
html{background:var(--bg);color:var(--text);font-family:var(--font-text);font-size:16px;line-height:1.47;letter-spacing:-.008em;-webkit-font-smoothing:antialiased}
body{margin:0;background:var(--field) no-repeat top/100% 720px;min-height:100vh}
.topbar{position:sticky;top:0;z-index:10;background:var(--nav-bg);backdrop-filter:saturate(150%) blur(24px);-webkit-backdrop-filter:saturate(150%) blur(24px);border-bottom:1px solid var(--hairline)}
.topbar-inner{min-height:56px;max-width:1080px;margin:auto;padding:0 24px;display:flex;justify-content:space-between;align-items:center;gap:16px}
.brand{display:flex;align-items:center;gap:8px;min-height:44px;color:var(--text);font-size:1.0625rem;font-weight:600;line-height:1.2;white-space:nowrap}.brand img{display:block;width:24px;height:24px;flex:none;object-fit:contain}.brand:hover{text-decoration:none}
.account{display:flex;align-items:center;gap:16px}
.account form{margin:0}
button.signout{border:0;background:none;color:var(--text);padding:0 4px;min-height:44px;border-radius:var(--radius-control);font-size:.8125rem;font-weight:400}.account button.signout:hover:not(:disabled){color:var(--text-2);background:transparent}
main{max-width:1080px;margin:auto;padding:48px 24px 64px}
.intro{margin-bottom:32px}
h1,h2{font-family:var(--font-display);font-weight:600;line-height:1.12;letter-spacing:-.025em;margin:0}
h1{font-size:clamp(2rem,4vw,3.25rem);letter-spacing:-.03em}
h2{font-size:clamp(1.25rem,2.4vw,1.5rem)}
p{margin:6px 0 0;color:var(--text-2)}
.lede{font-size:clamp(1.0625rem,2vw,1.25rem);line-height:1.4;margin-top:12px}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
nav#apps{display:flex;gap:8px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--hairline);padding-bottom:20px;margin-bottom:24px}
nav#apps a,button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;font:inherit;font-size:.9375rem;font-weight:600;line-height:1.4;color:var(--text);text-decoration:none;border:1px solid color-mix(in srgb,var(--card) 92%,var(--text));background:var(--card);padding:10px 16px;border-radius:980px;cursor:pointer;transition:background-color .15s,color .15s}
nav#apps a:hover,button:hover:not(:disabled){background:color-mix(in srgb,var(--card) 94%,var(--text))}
nav#apps a[aria-current="page"],button.primary,#importButton{background:var(--button);color:var(--on-button);border-color:color-mix(in srgb,var(--button),var(--on-button) 16%)}
nav#apps a[aria-current="page"]:hover,button.primary:hover:not(:disabled),#importButton:hover:not(:disabled){background:var(--button);filter:brightness(1.06)}
#importButton{min-height:48px;font-size:1.0625rem;padding:11px 23px;letter-spacing:-.01em}
button[hidden]{display:none}
button:disabled{opacity:.48;cursor:not-allowed}
.app-icon{display:block;flex:none;border-radius:25%;object-fit:contain}
.app-title{display:flex;align-items:center;gap:12px;min-width:0}.app-title .title-copy{min-width:0}.app-title h2{font-size:1.3rem;line-height:1.2}.row .batch-date{margin:3px 0 0;font-size:.8125rem;line-height:1.4}
.toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px}
.tools{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.card{background:var(--card);border:1px solid color-mix(in srgb,var(--card) 94%,var(--text));border-radius:var(--radius-card);overflow:hidden;margin:16px 0 24px;box-shadow:none}
.card .row{padding:20px 24px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.row p{font-size:.875rem;margin:6px 0 0}
.badge{font-size:.8125rem;color:var(--text-2);white-space:nowrap;background:color-mix(in srgb,var(--text-2) 9%,var(--card));border-radius:980px;line-height:1.4;display:inline-flex;align-items:center;padding:4px 10px;font-size:.75rem;font-weight:600}
.badge.approved{color:color-mix(in srgb,var(--accent) 85%,var(--text) 15%);background:color-mix(in srgb,var(--accent) 10%,var(--card))}
.gallery{padding:0 24px 24px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.gallery a{display:block;min-width:0;text-decoration:none;color:var(--text)}
.gallery img{display:block;width:100%;height:auto;border-radius:var(--radius-menu);border:1px solid var(--hairline);background:var(--bg)}
.caption{display:block;margin:8px 0 0;font-size:.875rem;font-weight:500;color:var(--text-2)}
.activity{padding:12px 24px;border-top:1px solid var(--hairline);display:grid;gap:6px}.activity-row{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:.875rem;color:var(--text-2)}.activity-row time{font-size:.75rem}.activity-row>div{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.activity-row .badge{font-size:.75rem}
.gallery a:hover .caption{color:var(--accent);text-decoration:underline}
.footer{border-top:1px solid var(--hairline);padding:16px 24px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.footer button{font-size:.875rem}
.downloads{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;width:100%;padding-top:8px}
.download-label{color:var(--text-2);font-size:.8125rem}
.download{font-size:.875rem;font-weight:500;min-height:44px;display:inline-flex;align-items:center}
.diagnostic{border-top:1px solid var(--hairline);margin-top:32px;padding-top:24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}.diagnostic p{font-size:.875rem}.diagnostic #smokeResults{flex:1 0 100%;font-size:.875rem;color:var(--text-2)}.diagnostic #smokeResults:empty{display:none}.jobs{margin-top:16px}.troubleshooting{margin-top:32px;border-top:1px solid var(--hairline);padding-top:12px;color:var(--text-2);font-size:.875rem}.troubleshooting summary{cursor:pointer;min-height:44px;display:list-item;padding:12px 0;font-weight:500}.troubleshooting summary:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.jobs h2{margin-bottom:12px}
.job{padding:12px 0;border-bottom:1px solid var(--hairline);display:flex;gap:16px;justify-content:space-between;font-size:.9375rem}
.empty{border:1px dashed color-mix(in srgb,var(--bg) 75%,var(--text));background:var(--card);padding:24px;border-radius:var(--radius-card);color:var(--text-2)}
#status{color:var(--accent);margin-bottom:8px;overflow-wrap:anywhere;font-size:.875rem}
#status:empty{display:none}
a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
@media(max-width:680px){main{padding:32px 16px 48px}.topbar-inner{padding:0 16px}.account{gap:10px}.intro{margin-bottom:24px}nav#apps{gap:8px;margin-bottom:20px;padding-bottom:16px}nav#apps a{padding:9px 12px}.toolbar{align-items:flex-start;flex-wrap:wrap;gap:12px}.tools{justify-content:flex-start}.gallery{grid-template-columns:minmax(0,1fr);padding:0 16px 16px}.card .row,.footer,.activity{padding:16px}.brand{font-size:1rem}.activity-row>div{display:grid;gap:2px}.activity-row{gap:8px}.row .batch-date{font-size:.75rem}.row .badge{flex:none}.toolbar #batchCount:empty{display:none}.job{gap:8px;flex-wrap:wrap}.footer button{flex:auto}.downloads{gap:0 12px}.jobs{margin-top:32px}}
@media(prefers-reduced-motion:reduce){*{transition:none;scroll-behavior:auto}}
@media(prefers-contrast:more){.card,nav#apps a,button{border-color:var(--text-2)}}
`;
export const client=`
${readStoredZip.toString()}
${uploadReviewEntries.toString()}
const apps={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'};
const app=Object.hasOwn(apps,location.pathname.slice(1))?location.pathname.slice(1):null;
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const by=id=>document.getElementById(id);
const status=msg=>by('status').textContent=msg;
async function api(path,opts){const r=await fetch(path,opts);const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
for(const [slug,name] of Object.entries({all:'All',...apps})){const a=el('a');if(slug!=='all'){a.className='accent-'+slug;const icon=el('img');icon.src='/icons/'+slug+'.png';icon.alt='';icon.width=24;icon.height=24;icon.className='app-icon';a.append(icon)}a.append(el('span',name));a.href=slug==='all'?'/':'/'+slug;if(slug===app||(slug==='all'&&!app))a.setAttribute('aria-current','page');by('apps').append(a);}
by('capture').hidden=!app;
function assetUrl(batch,path){return '/api/assets/'+app+'/'+batch.batchId+'/'+encodeURIComponent(path)}
const requestMessage=r=>r.dispatchStatus==='dispatched'?'Hosted workflow started; awaiting verified result.':r.dispatchStatus==='dispatch-failed'?'Request saved, but hosted workflow could not start.':r.dispatchStatus==='disabled'?'Request saved. This action is disabled; no hosted workflow started.':r.dispatchStatus==='dispatched-unverified'?'Dispatch accepted, but the hosted run ID is unverified. Do not repeat automatically.':'Request saved to the workflow queue. Delivery is not complete until verified.';
function action(name,label,batch,ask,disabled=false){const b=el('button',label,name==='approve'?'primary':'');b.disabled=disabled;b.onclick=async()=>{if(ask&&!confirm(ask))return;b.disabled=true;try{const payload={app,action:name};if(batch)Object.assign(payload,{batchId:batch.batchId,manifestSha256:batch.manifestSha256});const result=await api('/api/requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});status(name==='approve'?'Batch approved.':requestMessage(result));await load()}catch(e){status(e.message);b.disabled=false;}};return b;}
by('importButton').onclick=()=>by('importFolder').click();
by('importFolder').onchange=async()=>{
 const picked=[...by('importFolder').files],button=by('importButton');button.disabled=true;
 try{
  if(!picked.length)throw Error('Choose the canonical stored review ZIP(s).');
  for(const archive of picked)await uploadReviewEntries(await readStoredZip(archive),api,status);
  status('Import complete. All files verified; nothing published.');await load();
 }catch(e){status(e.message)}finally{button.disabled=false;by('importFolder').value=''}
};
by('capture').onclick=async()=>{if(!confirm('Request a fresh capture for '+apps[app]+'? No publishing will occur.'))return;try{const result=await api('/api/requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({app,action:'capture'})});status(requestMessage(result));await load()}catch(e){status(e.message)}};
function batchDate(value,fallback=''){if(!value)return el('p',fallback,'batch-date');const time=el('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)));time.dateTime=value;const p=el('p',undefined,'batch-date');p.append(time);return p}
function requestStatusLabel(r){const state=r.status==='queued'&&r.dispatchStatus==='disabled'?'disabled':r.status==='queued'&&!r.runId&&r.dispatchStatus?r.dispatchStatus:r.status;return ({queued:'Queued',dispatched:'Queued in Cloud',running:'In Progress',complete:r.action==='capture'?'Capture Complete':r.action==='website'?'Website Published':'App Store Staged',failed:'Failed',blocked:'Blocked','needs-review':'Needs Review',retryable:'Retry Available','retry-requested':'Retry Requested','retry-uncertain':'Needs Review',disabled:'Action Disabled','dispatch-failed':'Could Not Start','dispatched-unverified':'Needs Review'})[state]||'Awaiting Verification'}
const requestActionLabel=r=>({capture:'Capture',website:'Website Delivery',appstore:'App Store Staging'})[r.action]||'Workflow';
function appendActivity(card,requests){if(!requests.length)return;const panel=el('section',undefined,'activity');panel.setAttribute('aria-label','Workflow Activity');const seen=new Set();for(const r of requests){if(seen.has(r.action))continue;seen.add(r.action);const row=el('div',undefined,'activity-row');const text=el('div'),time=el('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.requestedAt)));time.dateTime=r.requestedAt;text.append(el('span',requestActionLabel(r)),time);row.append(text,el('span',requestStatusLabel(r),r.status==='complete'?'badge approved':'badge'));panel.append(row)}card.append(panel)}
function renderDetails(requests){const list=by('requests');list.replaceChildren();for(const r of requests.slice(0,20)){const row=el('div',undefined,'job');row.append(el('span',(app?'':apps[r.app]+' · ')+requestActionLabel(r)+' · '+new Date(r.requestedAt).toLocaleString()),el('span',requestStatusLabel(r),'badge'));if(/^[0-9]{1,30}$/.test(r.runId||'')){const link=el('a','View Run','download');link.href='https://github.com/Tygann/Portfolio/actions/runs/'+r.runId;link.target='_blank';link.rel='noopener';row.append(link)}if(r.retryAllowed){const retry=el('button','Retry Run');retry.onclick=async()=>{if(!confirm('Retry this exact hosted run? No previous job claim or delivery was found.'))return;retry.disabled=true;try{const result=await api('/api/retry',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:r.requestId,runId:r.runId,runAttempt:r.runAttempt})});status(result.status==='retry-requested'?'Retry requested for the same run.':'Retry outcome uncertain; inspect the linked run before trying again.');await load()}catch(e){status(e.message);retry.disabled=false}};row.append(retry)}list.append(row)}if(!list.children.length)list.append(el('p','No workflow requests yet.'));}
async function loadOverview(){
const parent=by('batches');parent.replaceChildren();const [rows,{requests}]=await Promise.all([Promise.all(Object.entries(apps).map(async ([slug,name])=>({slug,name,...await api('/api/batches/'+slug)}))),api('/api/requests')]);
by('batchCount').textContent='';
for(const {slug,name,batches} of rows){const card=el('article',undefined,'card'), head=el('div',undefined,'row'),title=el('div'),latest=batches[0];const label=el('div',undefined,'app-title'),icon=el('img');icon.src='/icons/'+slug+'.png';icon.alt='';icon.width=40;icon.height=40;icon.className='app-icon';const copy=el('div',undefined,'title-copy');copy.append(el('h2',name),batchDate(latest?.createdAt,'No Complete Batches'));label.append(icon,copy);title.append(label);head.append(title,el('span',latest?(latest.approved?'Approved':'Awaiting Approval'):'Not Imported',latest?.approved?'badge approved':'badge'));card.append(head);
if(latest){const gallery=el('div',undefined,'gallery');for(const f of latest.files.filter(f=>f.kind==='comparison')){const a=el('a');a.href='/'+slug;const im=el('img');im.alt=f.path.includes('App-Store')?'App Store preview':'Website preview';im.src='/api/assets/'+slug+'/'+latest.batchId+'/'+encodeURIComponent(f.path);im.loading='lazy';a.append(im,el('span',im.alt,'caption'));gallery.append(a)}card.append(gallery)}
appendActivity(card,requests.filter(r=>r.app===slug));parent.append(card)}
renderDetails(requests);
}
async function load(){if(!app)return loadOverview();const [{batches},{requests}]=await Promise.all([api('/api/batches/'+app),api('/api/requests?app='+app)]);by('batchCount').textContent=apps[app]+' · '+batches.length+' Review Batch'+(batches.length===1?'':'es');const parent=by('batches');parent.replaceChildren();if(!batches.length){const card=el('article',undefined,'card');card.append(el('p','No completed batches stored yet. Request a capture or import the approved review exports.','empty'));appendActivity(card,requests.filter(r=>r.app===app));parent.append(card)}
for(const [index,batch] of batches.entries()){
const card=el('article',undefined,'card'), head=el('div',undefined,'row'), title=el('div');title.append(el('h2',index===0?'Latest Batch':'Previous Batch'),batchDate(batch.createdAt));head.append(title,el('span',batch.approved?'Approved':'Awaiting Approval',batch.approved?'badge approved':'badge'));card.append(head);
const gallery=el('div',undefined,'gallery');for(const f of batch.files.filter(f=>f.kind==='comparison')){const a=el('a');a.href=assetUrl(batch,f.path);a.target='_blank';a.rel='noopener';const img=el('img');img.src=a.href;img.alt=f.path.includes('App-Store')?'App Store screenshot comparison':'Website screenshot comparison';img.loading=index?'lazy':'eager';a.append(img,el('span',img.alt,'caption'));gallery.append(a)}card.append(gallery);
const foot=el('div',undefined,'footer');if(!batch.approved)foot.append(action('approve','Approve Batch',batch,'Approve this exact batch for future delivery? This does not publish anything.'));
foot.append(action('website','Publish Website',batch,'Publish these approved website assets to the live site?',!batch.approved),action('appstore','Stage App Store',batch,'Upload these screenshots to an editable App Store draft? No build submission or release.',!batch.approved));
const downloads=el('div',undefined,'downloads');downloads.append(el('span','Downloads','download-label'));for(const f of batch.files.filter(f=>f.kind==='zip')){const filename=f.path.split('/').pop(),label=filename.includes('iPhone-18-Pro')?'iPhone 18 Pro':filename.includes('iPhone-Duo')?'iPhone Duo':filename.includes('iPad')?'iPad Pro':filename.includes('Website')?'Website Exports':filename;const a=el('a',label,'download');a.title=filename;a.href=assetUrl(batch,f.path);downloads.append(a);}foot.append(downloads);card.append(foot);appendActivity(card,requests.filter(r=>r.app===app&&(r.batchId===batch.batchId||(!index&&!r.batchId))));parent.append(card);
}
renderDetails(requests.filter(r=>r.app===app));
}
const verifyButton=by('verifyWorkflow');
if(verifyButton){
 const smokes=[],resultList=by('smokeResults'),refreshButton=by('refreshSmoke');
 function drawSmokes(){
  resultList.replaceChildren();
  for(const smoke of smokes){const row=el('div',undefined,'job');const state=smoke.result?.status==='verified'?'Verified':smoke.workflow?.status==='completed'?'Completed without verified receipt ('+(smoke.workflow.conclusion||'unknown')+')':smoke.workflow?.status||smoke.dispatch.status;row.append(el('span','Verification '+(smoke.dispatch.runId||smoke.dispatch.requestId.slice(0,8))),el('span',state,'badge'));if(/^[0-9]{1,30}$/.test(smoke.dispatch.runId||'')){const link=el('a','View Run','download');link.href='https://github.com/Tygann/Portfolio/actions/runs/'+smoke.dispatch.runId;link.target='_blank';link.rel='noopener';row.append(link)}resultList.append(row)}
 }
 verifyButton.onclick=async()=>{verifyButton.disabled=true;try{const dispatch=await api('/api/smoke',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});smokes.unshift({dispatch});drawSmokes();refreshButton.hidden=false}catch(e){status(e.message)}finally{verifyButton.disabled=false}};
 refreshButton.onclick=async()=>{refreshButton.disabled=true;try{for(let i=0;i<smokes.length;i++)smokes[i]=await api('/api/smoke/'+smokes[i].dispatch.requestId);drawSmokes()}catch(e){status(e.message)}finally{refreshButton.disabled=false}};
}
load().catch(e=>status(e.message));
`;
