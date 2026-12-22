import {readStoredZip,uploadReviewEntries} from './archive.mjs';
export const page=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Screenshot Studio</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="stylesheet" href="/style.css"><script type="module" src="/client.js"></script></head><body><header class="topbar"><div class="topbar-inner"><a class="brand" href="/"><img src="/icons/me.png" width="24" height="24" alt="">Screenshot Studio</a><div class="account"><form method="post" action="/logout"><button class="signout" type="submit">Sign Out</button></form></div></div></header><main data-website-ready="false" data-appstore-ready="false"><h1 class="sr-only">Batches</h1><div class="intro"><nav aria-label="Apps" id="apps"></nav><div class="tools title-tools"><div class="more-actions"><button id="moreButton" type="button" aria-label="More Actions" aria-expanded="false" aria-controls="moreMenu"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button><div id="moreMenu" hidden><button id="importButton" type="button">Import Batch</button><button id="workflowStatusButton" type="button">Workflow Status</button></div></div><button id="capture" class="primary" type="button" data-capture-ready="false">New Batch</button><input id="importFolder" type="file" accept=".zip,application/zip" multiple hidden></div></div><p id="batchCount" class="sr-only" role="status" aria-live="polite"></p><dialog id="newBatchDialog" aria-labelledby="newBatchTitle"><form id="newBatchForm"><h2 id="newBatchTitle">New Batch</h2><p>Choose the apps to capture in the cloud. Nothing will be published.</p><fieldset id="batchApps"><legend class="sr-only">Apps</legend></fieldset><p id="captureReadiness" role="status"></p><div class="tools dialog-tools"><button id="cancelCapture" type="button">Cancel</button><button id="startCapture" type="submit" class="primary" disabled>Start Capture</button></div></form></dialog><div id="status" role="status" aria-live="polite"></div><div id="batches" aria-busy="true"></div><dialog id="workflowDialog" aria-labelledby="workflowTitle"><div class="workflow-intro"><h2 id="workflowTitle">Workflow Status</h2><p>Tracks new batches and delivery requests. Viewing status does not start a workflow.</p></div><p id="workflowMessage" role="status" aria-live="polite"></p><div id="requests"></div><!-- studio-diagnostic --><div class="tools dialog-tools workflow-close"><button id="closeWorkflow" type="button">Close</button></div></dialog></main></body></html>`;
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
main{max-width:1080px;margin:auto;padding:32px 24px 64px}
.intro{margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px 20px}.title-tools{flex:none;align-items:center}
h1,h2{font-family:var(--font-display);font-weight:600;line-height:1.12;letter-spacing:-.025em;margin:0}
h1{font-size:clamp(2rem,4vw,3.25rem);letter-spacing:-.03em}
h2{font-size:clamp(1.25rem,2.4vw,1.5rem)}
p{margin:6px 0 0;color:var(--text-2)}
.lede{font-size:clamp(1.0625rem,2vw,1.25rem);line-height:1.4;margin-top:12px}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
nav#apps{display:flex;gap:8px;flex-wrap:wrap;align-items:center;flex:1 1 auto;min-width:0}
nav#apps a,button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;font:inherit;font-size:.9375rem;font-weight:600;line-height:1.4;color:var(--text);text-decoration:none;border:1px solid color-mix(in srgb,var(--card) 92%,var(--text));background:var(--card);padding:10px 16px;border-radius:980px;cursor:pointer;transition:background-color .15s,color .15s}
nav#apps a:hover,button:hover:not(:disabled){background:color-mix(in srgb,var(--card) 94%,var(--text))}
nav#apps a[aria-current="page"],button.primary{background:var(--button);color:var(--on-button);border-color:color-mix(in srgb,var(--button),var(--on-button) 16%)}
nav#apps a[aria-current="page"]:hover,button.primary:hover:not(:disabled){background:var(--button);filter:brightness(1.06)}
#capture{min-height:48px;font-size:1.0625rem;padding:11px 23px;letter-spacing:-.01em}.more-actions{position:relative}#moreButton{width:48px;height:48px;padding:0}#moreMenu{position:absolute;z-index:11;right:0;top:calc(100% + 8px);min-width:160px;padding:6px;background:var(--card);border:1px solid var(--hairline);border-radius:var(--radius-menu);box-shadow:0 8px 24px rgba(0,0,0,.10)}#importButton,#workflowStatusButton{width:100%;justify-content:flex-start;border:0;border-radius:var(--radius-control);font-weight:500;padding:10px 12px;white-space:nowrap}
#newBatchDialog,#workflowDialog{background:var(--card);color:var(--text);border:1px solid var(--hairline);border-radius:var(--radius-card);padding:24px;width:min(420px,calc(100% - 32px));max-height:calc(100% - 32px);box-shadow:0 20px 70px rgba(0,0,0,.24)}#newBatchDialog::backdrop,#workflowDialog::backdrop{background:rgba(0,0,0,.4);backdrop-filter:blur(4px)}#newBatchDialog p,#workflowDialog p{font-size:.9375rem}#batchApps{margin:20px 0 12px;padding:0;border:0;display:grid;gap:8px}.batch-app-option{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--hairline);border-radius:var(--radius-menu);cursor:pointer;min-height:52px;font-weight:600}.batch-app-option:has(input:checked){border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,var(--card))}.batch-app-option input{margin:0 0 0 auto;accent-color:var(--accent);width:20px;height:20px;flex:none}.batch-app-option:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}.dialog-tools{margin-top:20px}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}#captureReadiness{min-height:1.4em;color:var(--text-2);font-size:.875rem}
button[hidden]{display:none}
button:disabled{opacity:.48;cursor:not-allowed}
.app-icon{display:block;flex:none;border-radius:25%;object-fit:contain}
.app-title{display:flex;align-items:center;gap:12px;min-width:0}.app-title .title-copy{min-width:0}.app-title h2{font-size:1.3rem;line-height:1.2}.row .batch-date{margin:3px 0 0;font-size:.8125rem;line-height:1.4}

.tools{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.card{background:var(--card);border:1px solid color-mix(in srgb,var(--card) 94%,var(--text));border-radius:var(--radius-card);overflow:hidden;margin:16px 0 24px;box-shadow:none}
.card .row{padding:20px 24px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.row p{font-size:.875rem;margin:6px 0 0}
.badge{font-size:.8125rem;color:var(--text-2);white-space:nowrap;background:color-mix(in srgb,var(--text-2) 9%,var(--card));border-radius:980px;line-height:1.4;display:inline-flex;align-items:center;padding:4px 10px;font-size:.75rem;font-weight:600}
.badge.status-neutral{color:#575D65;background:#EFF0F1}
.badge.status-progress{color:#235B91;background:#E8F0FA}
.badge.status-progress::before{content:"";display:inline-block;width:10px;height:10px;flex:none;border:1.5px solid currentColor;border-right-color:transparent;border-radius:50%;margin-inline-end:5px;animation:status-spin .9s linear infinite}
@keyframes status-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.badge.status-progress::before{animation:none}}
.badge.status-warning{color:#865600;background:#FFF3D8}
.badge.status-success{color:#25643D;background:#E8F4EB}
.badge.status-danger{color:#9B3434;background:#FCEBEC}
@media(prefers-color-scheme:dark){
.badge.status-neutral{color:#C0C4CB;background:#33363A}
.badge.status-progress{color:#9DCBFF;background:#21364D}
.badge.status-warning{color:#F1C66E;background:#392E1B}
.badge.status-success{color:#88D5A4;background:#20382B}
.badge.status-danger{color:#F3A0A0;background:#43272B}
}
.gallery{padding:0 24px 24px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.gallery figure{margin:0;min-width:0}.gallery a{display:block;min-width:0;text-decoration:none;color:var(--text)}
.gallery img{display:block;width:100%;height:auto;border-radius:var(--radius-menu);border:1px solid var(--hairline);background:var(--bg)}
.caption{display:block;margin:8px 0 0;text-align:center;font-size:.875rem;font-weight:500;color:var(--text-2)}
.batch-skeleton{--skeleton:color-mix(in srgb,var(--text-2) 10%,var(--card))}.skeleton-icon,.skeleton-line,.skeleton-preview,.skeleton-caption{background:var(--skeleton)}.skeleton-icon{width:40px;height:40px;border-radius:25%;flex:none}.skeleton-title{display:grid;gap:7px;min-width:0}.skeleton-line{height:12px;width:120px;border-radius:5px}.skeleton-line+ .skeleton-line{height:9px;width:84px}.skeleton-preview{width:100%;aspect-ratio:1.13;border-radius:var(--radius-menu);border:1px solid var(--hairline)}.gallery figure+figure .skeleton-preview{aspect-ratio:1.11}.skeleton-caption{width:64px;height:12px;border-radius:5px;margin:12px auto 4px}
.activity{padding:12px 24px;border-top:1px solid var(--hairline);display:grid;gap:6px}.activity-row{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:.875rem;color:var(--text-2)}.activity-row time{font-size:.75rem}.activity-row>div{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.activity-row .badge{font-size:.75rem}
.incoming-description{padding:0 24px 16px}.incoming-description p{margin:0;font-size:.875rem}.incoming-description .incoming-details{display:inline-flex;vertical-align:baseline;font-size:.875rem;font-weight:500;min-height:24px;padding:0 2px;color:var(--accent);background:none;border:0;border-radius:var(--radius-control)}.incoming-description .incoming-details:hover:not(:disabled){background:none;text-decoration:underline;text-underline-offset:3px}
.gallery a:hover img{border-color:var(--accent)}
.footer{border-top:1px solid var(--hairline);padding:16px 24px;display:flex;justify-content:space-between;gap:12px 16px;flex-wrap:wrap;align-items:center}
.footer button{font-size:.875rem}
.downloads{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;flex:1 1 330px}.delivery-controls{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 1 auto;margin-left:auto;min-width:0}.delivery-buttons{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.delivery-reason{font-size:.75rem;color:var(--text-2);text-align:right;margin:0}
.download-glyph{color:var(--text-2);display:block;width:18px;height:18px;flex:none}.download-separator{display:block;width:4px;height:4px;border-radius:50%;background:var(--text-2);opacity:.65;flex:none;margin-inline:-7px}
.download{font-size:.875rem;font-weight:500;min-height:44px;display:inline-flex;align-items:center}
.diagnostic{border-top:1px solid var(--hairline);margin-top:32px;padding-top:24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}.diagnostic p{font-size:.875rem}.diagnostic #smokeResults{flex:1 0 100%;font-size:.875rem;color:var(--text-2)}.diagnostic #smokeResults:empty{display:none}#workflowDialog{width:min(640px,calc(100% - 32px));overscroll-behavior:contain}#workflowDialog .workflow-intro{margin-bottom:20px}#workflowMessage:empty{display:none}#workflowMessage{color:var(--accent);overflow-wrap:anywhere}.workflow-group{padding:12px 0 4px}.workflow-group h3{margin:0 0 8px;font-size:.9375rem;display:flex;align-items:center;gap:8px}.workflow-group h3 img{width:24px;height:24px;object-fit:contain}.job{padding:12px 0;border-bottom:1px solid var(--hairline);display:flex;gap:12px;justify-content:space-between;align-items:center;font-size:.9375rem}.job:last-child{border-bottom:0}.job-copy{min-width:0;display:grid;gap:3px}.job-copy time{font-size:.75rem;color:var(--text-2)}.job-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}.job-actions .download{font-size:.8125rem}.job-actions button{font-size:.8125rem;min-height:44px;padding:6px 12px}.workflow-close{border-top:1px solid var(--hairline);padding-top:16px;margin-top:12px}.workflow-close button{min-width:88px}
.empty{border:1px dashed color-mix(in srgb,var(--bg) 75%,var(--text));background:var(--card);padding:24px;border-radius:var(--radius-card);color:var(--text-2)}
#status{color:var(--accent);margin-bottom:8px;overflow-wrap:anywhere;font-size:.875rem}
#status:empty{display:none}
a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
@media(max-width:680px){main{padding:24px 16px 48px}.topbar-inner{padding:0 16px}.account{gap:10px}.intro{margin-bottom:16px;align-items:center;gap:12px}nav#apps{gap:8px;flex-basis:100%}#moreMenu{left:0;right:auto}nav#apps a{padding:9px 12px}.tools{justify-content:flex-start}.dialog-tools{justify-content:flex-end}.gallery{grid-template-columns:minmax(0,1fr);padding:0 16px 16px}.card .row,.footer,.activity{padding:16px}.incoming-description{padding:0 16px 16px}.brand{font-size:1rem}.activity-row>div{display:grid;gap:2px}.activity-row{gap:8px}.row .batch-date{font-size:.75rem}.row .badge{flex:none}.job{gap:8px;align-items:flex-start;flex-wrap:wrap}.job-actions{justify-content:flex-start}.workflow-group h3{font-size:.875rem}.footer button{flex:none}.downloads{gap:0 12px;flex-basis:100%}.download-separator{display:none}.delivery-controls{max-width:100%}.delivery-buttons{flex-wrap:wrap}}
@media(prefers-reduced-motion:reduce){*{transition:none;scroll-behavior:auto}}
@media(prefers-contrast:more){.card,nav#apps a,button{border-color:var(--text-2)}}
`;
export const client=`
${readStoredZip.toString()}
${uploadReviewEntries.toString()}
const apps={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'};
const appFromPath=()=>Object.hasOwn(apps,location.pathname.slice(1))?location.pathname.slice(1):null;
let app=appFromPath(),viewRevision=0,sessionExpired=false,signingOut=false;
// Memory only: never persist review metadata or private previews to browser storage.
const batchMetadata=new Map(),requestMetadata=new Map(),previewImages=new Map();
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const by=id=>document.getElementById(id);
const status=msg=>by('status').textContent=msg;
async function api(path,opts){if(signingOut)throw Error('Sign-out is in progress.');const r=await fetch(path,{...opts,cache:'no-store'});if(r.status===401){expireSession();throw Error('Authentication required')}const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function clearReviewMemory(){workflowRevision++;workflowRendered=null;pendingActions.clear();batchMetadata.clear();requestMetadata.clear();previewImages.clear();by('batches').replaceChildren();by('requests').replaceChildren();by('batchCount').textContent='';by('status').textContent='';const smoke=by('smokeResults');if(smoke)smoke.replaceChildren()}
function expireSession(){if(sessionExpired)return;sessionExpired=true;viewRevision++;clearReviewMemory();if(dialog.open)dialog.close();if(workflowDialog.open)workflowDialog.close();closeMore();captureButton.disabled=true;moreButton.disabled=true;by('batches').setAttribute('aria-busy','false');const panel=el('div',undefined,'empty'),link=el('a','Sign In','download');link.href=location.pathname;panel.append(el('p','Your Studio session has expired.'),link);by('batches').append(panel)}
const signoutForm=document.querySelector('form[action="/logout"]'),signoutButton=signoutForm.querySelector('button');
signoutForm.addEventListener('submit',async event=>{event.preventDefault();if(signingOut)return;signingOut=true;signoutButton.disabled=true;
 try{
  // Native navigation POSTs can send Origin:null with no-referrer. Use an
  // explicit CORS-mode same-origin JSON POST and a same-origin-only referrer,
  // so the strict server Origin comparison remains unchanged in every browser.
  // No manual redirect/opaqueredirect dependency: the server sends JSON plus
  // both expiry cookies, and we separately confirm the real session is absent.
  const response=await fetch('/logout',{method:'POST',mode:'cors',credentials:'same-origin',referrerPolicy:'same-origin',redirect:'error',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json'},body:'{}'});
  if(response.status!==200){status('Sign-out request was not accepted (HTTP '+response.status+'). Please try again.');return}
  const result=await response.json();if(result.signedOut!==true){status('Sign-out was not acknowledged. Please try again.');return}
  viewRevision++;clearReviewMemory();if(workflowDialog.open)workflowDialog.close();if(dialog.open)dialog.close();
  const check=await fetch('/api/batches/iwatch',{method:'GET',mode:'cors',credentials:'same-origin',referrerPolicy:'same-origin',redirect:'error',cache:'no-store'});
  if(check.status!==401){status('Sign-out could not be confirmed. Please try again.');return}
  sessionExpired=true;location.replace('/');
 }catch{status('Could not sign out. Please try again.')}finally{signingOut=false;signoutButton.disabled=false}
});
window.addEventListener('pagehide',()=>{viewRevision++;clearReviewMemory()});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
function selectTab(){for(const a of by('apps').querySelectorAll('a')){if(a.dataset.app===(app||'all'))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')}}
function navigate(next,push=false){if(sessionExpired||signingOut)return;const dest=next?'/'+next:'/';if(push&&location.pathname+location.hash!==dest)history.pushState(null,'',dest);app=next;selectTab();status('');if(dialog.open)dialog.close();if(workflowDialog.open)closeWorkflow();closeMore();void load({cached:true})}
window.addEventListener('popstate',()=>navigate(appFromPath()));
for(const [slug,name] of Object.entries({all:'All',...apps})){const a=el('a');if(slug!=='all'){a.className='accent-'+slug;const icon=el('img');icon.src='/icons/'+slug+'.png';icon.alt='';icon.width=24;icon.height=24;icon.className='app-icon';a.append(icon)}a.append(el('span',name));a.href=slug==='all'?'/':'/'+slug;a.dataset.app=slug;a.onclick=event=>{if(sessionExpired||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();navigate(slug==='all'?null:slug,true)};by('apps').append(a);}
selectTab();
const captureButton=by('capture'),captureReady=captureButton.dataset.captureReady==='true',dialog=by('newBatchDialog'),form=by('newBatchForm'),start=by('startCapture'),moreButton=by('moreButton'),moreMenu=by('moreMenu');
function closeMore(focus=false){moreMenu.hidden=true;moreButton.setAttribute('aria-expanded','false');if(focus)moreButton.focus()}
moreButton.onclick=()=>{if(moreMenu.hidden){moreMenu.hidden=false;moreButton.setAttribute('aria-expanded','true');by('importButton').focus()}else closeMore(true)};
document.addEventListener('click',event=>{if(!moreMenu.hidden&&!event.target.closest('.more-actions'))closeMore()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!moreMenu.hidden){event.preventDefault();closeMore(true)}});
const workflowDialog=by('workflowDialog'),workflowMessage=msg=>by('workflowMessage').textContent=msg;
let workflowScope=app,workflowTrigger=moreButton,workflowRevision=0,workflowRendered=null;
function cachedRequests(scope){if(scope&&requestMetadata.has(scope))return requestMetadata.get(scope);const all=requestMetadata.get('all');return all?(scope?all.filter(r=>r.app===scope):all):null}
function displayWorkflow(requests,scope){const fingerprint=JSON.stringify([scope,requests]);if(fingerprint===workflowRendered)return;renderDetails(requests,scope);workflowRendered=fingerprint}
async function refreshWorkflow(scope=workflowScope){const revision=++workflowRevision,list=by('requests'),current=()=>workflowDialog.open&&!sessionExpired&&!signingOut&&revision===workflowRevision&&scope===workflowScope;list.setAttribute('aria-busy','true');try{const {requests}=await api('/api/requests'+(scope?'?app='+scope:''));if(!current())return;requestMetadata.set(scope||'all',requests);displayWorkflow(requests,scope)}catch(e){if(current())workflowMessage('Could not refresh workflow status. '+e.message)}finally{if(current())list.setAttribute('aria-busy','false')}}
function openWorkflow(scope=app,trigger=moreButton){closeMore();workflowScope=scope;workflowTrigger=trigger;workflowMessage('');const cached=cachedRequests(scope);if(cached!==null)displayWorkflow(cached,scope);else{workflowRendered=null;by('requests').replaceChildren(el('p','Loading workflow status…'))}workflowDialog.showModal();by('closeWorkflow').focus();void refreshWorkflow(scope)}
by('workflowStatusButton').onclick=()=>openWorkflow(app,moreButton);
function restoreWorkflowFocus(){if(workflowTrigger.isConnected)workflowTrigger.focus();else moreButton.focus()}
function closeWorkflow(){workflowRevision++;workflowDialog.close();restoreWorkflowFocus()}
by('closeWorkflow').onclick=closeWorkflow;
workflowDialog.addEventListener('cancel',event=>{event.preventDefault();closeWorkflow()});
workflowDialog.addEventListener('close',restoreWorkflowFocus);
const options=[];for(const [slug,name] of Object.entries(apps)){const label=el('label',undefined,'batch-app-option'),icon=el('img');icon.className='app-icon';icon.src='/icons/'+slug+'.png';icon.width=28;icon.height=28;icon.alt='';const checkbox=el('input');checkbox.type='checkbox';checkbox.name='app';checkbox.value=slug;label.append(icon,el('span',name),checkbox);options.push(checkbox);by('batchApps').append(label)}
const selectedApps=()=>options.filter(c=>c.checked).map(c=>c.value);
function updateSelection(){start.disabled=!captureReady||!selectedApps().length;by('captureReadiness').textContent=captureReady?'':'Cloud capture is not enabled yet.';}
for(const checkbox of options)checkbox.onchange=updateSelection;
captureButton.onclick=()=>{closeMore();for(const checkbox of options)checkbox.checked=checkbox.value===app;updateSelection();dialog.showModal();options[0].focus()};
by('cancelCapture').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>captureButton.focus());
function assetUrl(batch,path,slug=app){return '/api/assets/'+slug+'/'+batch.batchId+'/'+encodeURIComponent(path)}
function previewImage(url,label,lazy){let img=previewImages.get(url);if(!img){img=el('img');img.loading=lazy?'lazy':'eager';img.src=url;img.alt=label+' screenshot comparison';previewImages.set(url,img)}else{previewImages.delete(url);previewImages.set(url,img);if(!lazy)img.loading='eager'}return img}
function trimPreviewMemory(){// Bound detached image retention without removing currently displayed previews.
 for(const [url,img] of previewImages){if(previewImages.size<=48)break;if(!img.isConnected)previewImages.delete(url)}
}
function comparisonGallery(batch,slug,lazy=false){const gallery=el('div',undefined,'gallery');for(const f of batch.files.filter(f=>f.kind==='comparison')){const figure=el('figure'),a=el('a'),label=f.path.includes('App-Store')?'App Store':'Website';a.href=assetUrl(batch,f.path,slug);a.target='_blank';a.rel='noopener';a.append(previewImage(a.href,label,lazy));figure.append(a,el('figcaption',label,'caption'));gallery.append(figure)}return gallery}
const requestMessage=r=>r.dispatchStatus==='dispatched'?'Hosted workflow started; awaiting verified result.':r.dispatchStatus==='dispatch-failed'?'Request saved, but hosted workflow could not start.':r.dispatchStatus==='disabled'?'Request saved. This action is disabled; no hosted workflow started.':r.dispatchStatus==='dispatched-unverified'?'Dispatch accepted, but the hosted run ID is unverified. Do not repeat automatically.':'Request saved to the workflow queue. Delivery is not complete until verified.';
const pendingActions=new Set();
const main= document.querySelector('main'),deliveryReady={website:main.dataset.websiteReady==='true',appstore:main.dataset.appstoreReady==='true'};
function action(slug,name,label,batch,ask,disabled=false){const key=[slug,batch.batchId,name].join(':'),b=el('button',label,name==='approve'?'primary':'');b.disabled=disabled||pendingActions.has(key);b.onclick=async()=>{if(sessionExpired||pendingActions.has(key)||disabled||ask&&!confirm(ask))return;b.disabled=true;pendingActions.add(key);try{const payload={app:slug,action:name,batchId:batch.batchId,manifestSha256:batch.manifestSha256};const result=await api('/api/requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});status(name==='approve'?apps[slug]+': Batch approved.':apps[slug]+': '+requestMessage(result));}catch(e){status(e.message)}finally{pendingActions.delete(key);if(!sessionExpired)await load();}};return b;}

by('importButton').onclick=()=>{closeMore(true);by('importFolder').click()};
by('importFolder').onchange=async()=>{
 const picked=[...by('importFolder').files],button=by('importButton');button.disabled=true;
 try{
  if(!picked.length)throw Error('Choose the canonical stored review ZIP(s).');
  for(const archive of picked)await uploadReviewEntries(await readStoredZip(archive),api,status);
  status('Import complete. All files verified; nothing published.');await load();
 }catch(e){status(e.message)}finally{button.disabled=false;by('importFolder').value=''}
};
form.onsubmit=async event=>{event.preventDefault();const targets=selectedApps();if(!captureReady||!targets.length||start.disabled)return;start.disabled=true;for(const option of options)option.disabled=true;by('cancelCapture').disabled=true;try{const results=[];for(const slug of targets){try{const result=await api('/api/requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({app:slug,action:'capture'})});results.push(apps[slug]+': '+requestMessage(result))}catch(e){results.push(apps[slug]+': '+e.message)}}status(results.join(' '));dialog.close();await load()}catch(e){status(e.message)}finally{for(const option of options)option.disabled=false;by('cancelCapture').disabled=false;updateSelection()}};
dialog.addEventListener('cancel',e=>{if(by('cancelCapture').disabled)e.preventDefault()});
function batchDate(value,fallback=''){if(!value)return el('p',fallback,'batch-date');const time=el('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)));time.dateTime=value;const p=el('p',undefined,'batch-date');p.append(time);return p}
function badgeClass(variant='neutral'){return 'badge status-'+variant}
function batchHeader(slug,date,label,variant='neutral',fallback='No Complete Batches'){const head=el('div',undefined,'row'),title=el('div',undefined,'app-title'),icon=el('img');icon.src='/icons/'+slug+'.png';icon.alt='';icon.width=40;icon.height=40;icon.className='app-icon';const copy=el('div',undefined,'title-copy');copy.append(el('h2',apps[slug]),batchDate(date,fallback));title.append(icon,copy);head.append(title,el('span',label,badgeClass(variant)));return head}

function requestState(r){return r.status==='queued'&&r.dispatchStatus==='disabled'?'disabled':r.status==='queued'&&!r.runId&&r.dispatchStatus?r.dispatchStatus:r.status}
const failureConclusions=new Set(['cancelled','failure','timed_out','startup_failure','stale','action_required']);
function requestVariant(r){const state=requestState(r);if(state==='complete')return 'success';if(['running','dispatching','retry-dispatching'].includes(state))return 'progress';if(['failed','dispatch-failed'].includes(state)||(['needs-review','retryable'].includes(state)&&failureConclusions.has(r.githubConclusion)))return 'danger';return 'neutral'}
function requestStatusLabel(r){const state=requestState(r);return ({queued:'Queued',dispatched:'Queued in Cloud',running:'In Progress',complete:r.action==='capture'?'Capture Complete':r.action==='website'?'Website Published':'App Store Staged',failed:'Failed',blocked:'Blocked','needs-review':'Needs Review',retryable:'Retry Available','retry-requested':'Retry Requested','retry-uncertain':'Needs Review','retry-dispatching':'Retry Requested',disabled:'Action Disabled','dispatch-failed':'Could Not Start','dispatched-unverified':'Needs Review',dispatching:'Starting'})[state]||'Awaiting Verification'}
function incomingStatus(r){const state=requestState(r);if(state==='needs-review')return ['cancelled','failure','timed_out','startup_failure','stale','action_required'].includes(r.githubConclusion)?'Interrupted':'Unverified';return ({queued:'Queued',dispatched:'Queued',dispatching:'Starting',running:'Capturing',disabled:'Not Started',failed:'Capture Failed',blocked:'Blocked',retryable:'Retry Available','retry-requested':'Retry Requested','retry-dispatching':'Retry Requested','retry-uncertain':'Unverified','dispatch-failed':'Could Not Start','dispatched-unverified':'Unverified'})[state]||'Awaiting Verification'}
function incomingDescription(r){const state=requestState(r);if(state==='needs-review'){if(r.githubConclusion==='cancelled')return 'The workflow was canceled before a batch was verified.';if(['failure','timed_out','startup_failure','stale','action_required'].includes(r.githubConclusion))return 'The workflow stopped before a batch was verified.';if(r.githubConclusion==='success')return 'The workflow ended before a batch was verified.';return 'No reviewable batch has been verified.'}return ({queued:'Waiting for the workflow to start.',dispatched:'Waiting for the cloud workflow to start.',dispatching:'The workflow request is being submitted.',running:'The workflow is running. Images appear once verified.',disabled:'Cloud capture was not enabled for this request.',failed:'The workflow reported a failure before completing this batch.',blocked:'The workflow reported a block before completing this batch.',retryable:r.retryAllowed?'The workflow stopped before claiming this batch. The same run can be retried.':'The workflow stopped before claiming this batch. Retry is not currently available.','retry-requested':'A retry has been requested for the existing run.','retry-dispatching':'A retry is being requested for the existing run.','retry-uncertain':'The retry outcome could not be verified. Do not retry automatically.','dispatch-failed':'The workflow could not be started.','dispatched-unverified':'The workflow request was accepted, but its run could not be verified.'})[state]||'The batch status has not been verified.'}
function incomingRequests(requests){const captures=requests.filter(r=>r.action==='capture');const newestComplete=captures.find(r=>r.status==='complete')?.requestedAt;const active=new Set(['queued','dispatched','dispatching','running','retry-requested','retry-dispatching']);return captures.filter(r=>r.status!=='complete'&&(active.has(requestState(r))||!newestComplete||r.requestedAt>newestComplete));}
function sortBatchCards(parent){for(const card of [...parent.children].filter(x=>x.dataset.batchTimestamp).sort((a,b)=>Date.parse(b.dataset.batchTimestamp)-Date.parse(a.dataset.batchTimestamp)))parent.append(card)}
function appendIncoming(parent,requests){for(const r of incomingRequests(requests)){const item=el('aside',undefined,'card incoming-batch');item.dataset.batchTimestamp=r.requestedAt;item.dataset.app=r.app;item.setAttribute('aria-label',apps[r.app]+' New Batch');item.append(batchHeader(r.app,r.requestedAt,incomingStatus(r),requestVariant(r)));const body=el('div',undefined,'incoming-description'),description=el('p',incomingDescription(r));body.append(description);if(!['queued','dispatched','dispatching','running','retry-requested','retry-dispatching'].includes(requestState(r))){const link=el('button','Details','incoming-details');link.type='button';link.setAttribute('aria-label','Details for '+apps[r.app]+' New Batch');link.onclick=()=>openWorkflow(r.app,link);description.append(document.createTextNode(' '),link)}item.append(body);parent.append(item)}}

const requestActionLabel=r=>({capture:'Capture',website:'Website Delivery',appstore:'App Store Staging'})[r.action]||'Workflow';
function appendActivity(card,requests){if(!requests.length)return;const panel=el('section',undefined,'activity');panel.setAttribute('aria-label','Workflow Activity');const seen=new Set();for(const r of requests){if(seen.has(r.action))continue;seen.add(r.action);const row=el('div',undefined,'activity-row');const text=el('div'),time=el('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.requestedAt)));time.dateTime=r.requestedAt;text.append(el('span',requestActionLabel(r)),time);row.append(text,el('span',requestStatusLabel(r),badgeClass(requestVariant(r))));panel.append(row)}card.append(panel)}
function renderDetails(requests,scope=workflowDialog.open?workflowScope:app){const list=by('requests');list.replaceChildren();
 const records=requests.slice(0,20);
 for(const [slug,name] of Object.entries(apps)){if(scope&&slug!==scope)continue;const rows=records.filter(r=>r.app===slug);if(!rows.length)continue;const group=el('section',undefined,'workflow-group'),heading=el('h3'),icon=el('img');icon.src='/icons/'+slug+'.png';icon.alt='';icon.width=24;icon.height=24;icon.className='app-icon';heading.append(icon,el('span',name));group.append(heading);
 for(const r of rows){const row=el('div',undefined,'job'),copy=el('div',undefined,'job-copy'),time=el('time',new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.requestedAt)));time.dateTime=r.requestedAt;copy.append(el('span',r.action==='capture'?'New Batch':requestActionLabel(r)),time);const actions=el('div',undefined,'job-actions');actions.append(el('span',r.action==='capture'?(r.status==='complete'?'Batch Created':incomingStatus(r)):requestStatusLabel(r),badgeClass(requestVariant(r))));
 if(/^[0-9]{1,30}$/.test(r.runId||'')&&r.status!=='complete'){const link=el('a','View Run','download');link.href='https://github.com/Tygann/Portfolio/actions/runs/'+r.runId;link.target='_blank';link.rel='noopener';actions.append(link)}
 if(r.retryAllowed){const retry=el('button','Retry Run');retry.onclick=async()=>{if(!confirm('Retry this exact hosted run? No previous job claim or delivery was found.'))return;retry.disabled=true;try{const result=await api('/api/retry',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:r.requestId,runId:r.runId,runAttempt:r.runAttempt})});workflowMessage(result.status==='retry-requested'?'Retry requested for the same run.':'Retry outcome uncertain; inspect the linked run before trying again.');await load();if(workflowDialog.open)await refreshWorkflow()}catch(e){workflowMessage(e.message);retry.disabled=false}};actions.append(retry)}row.append(copy,actions);group.append(row)}list.append(group)}
 if(!list.children.length)list.append(el('p','No workflow requests yet.'));
}
function completedCard(slug,batch,requests){const card=el('article',undefined,'card');card.dataset.app=slug;card.dataset.batchId=batch.batchId;card.dataset.batchTimestamp=batch.createdAt;card.append(batchHeader(slug,batch.createdAt,batch.approved?'Approved':'Awaiting Approval',batch.approved?'success':'warning'));card.append(comparisonGallery(batch,slug,true));
 const foot=el('div',undefined,'footer'),controls=el('div',undefined,'delivery-controls'),buttons=el('div',undefined,'delivery-buttons');controls.append(buttons);
 if(!batch.approved)buttons.append(action(slug,'approve','Approve Batch',batch,'Approve this exact '+apps[slug]+' batch for future delivery? This does not publish anything.'));
 else{const website=action(slug,'website','Publish Website',batch,'Publish these approved '+apps[slug]+' website assets to the live site?',!deliveryReady.website),store=action(slug,'appstore','Stage App Store',batch,'Upload these '+apps[slug]+' screenshots to an editable App Store draft? No build submission or release.',!deliveryReady.appstore);buttons.append(website,store);
 if(!deliveryReady.website||!deliveryReady.appstore){const reason=el('p',!deliveryReady.website&&!deliveryReady.appstore?'Delivery setup is still being verified.':!deliveryReady.website?'Website delivery setup is still being verified.':'App Store staging setup is still being verified.','delivery-reason');reason.id='delivery-'+slug+'-'+batch.batchId;if(!deliveryReady.website)website.setAttribute('aria-describedby',reason.id);if(!deliveryReady.appstore)store.setAttribute('aria-describedby',reason.id);controls.append(reason)}}

 const downloads=el('div',undefined,'downloads');downloads.setAttribute('role','group');downloads.setAttribute('aria-label','Downloads');const glyph=document.createElementNS('http://www.w3.org/2000/svg','svg');for(const [k,v] of Object.entries({class:'download-glyph',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))glyph.setAttribute(k,v);const glyphPath=document.createElementNS('http://www.w3.org/2000/svg','path');glyphPath.setAttribute('d','M12 3v11m-5-5 5 5 5-5M5 16v4h14v-4');glyph.append(glyphPath);downloads.append(glyph);const order=['iPhone 18 Pro','iPhone Duo','iPad Pro','Website Exports'];const zipLinks=batch.files.filter(f=>f.kind==='zip').map(f=>{const filename=f.path.split('/').pop(),label=filename.includes('iPhone-18-Pro')?'iPhone 18 Pro':filename.includes('iPhone-Duo')?'iPhone Duo':filename.includes('iPad')?'iPad Pro':filename.includes('Website')?'Website Exports':filename;return {f,filename,label,order:order.includes(label)?order.indexOf(label):order.length}}).sort((a,b)=>a.order-b.order);for(const [index,{f,filename,label}] of zipLinks.entries()){if(index>0){const separator=el('span',undefined,'download-separator');separator.setAttribute('aria-hidden','true');downloads.append(separator)}const a=el('a',label,'download');a.title=filename;a.href=assetUrl(batch,f.path,slug);downloads.append(a)}foot.append(downloads,controls);card.append(foot);appendActivity(card,requests.filter(r=>r.app===slug&&r.action!=='capture'&&r.batchId===batch.batchId));return card
}
function renderBatches(rows,requests){const parent=by('batches');parent.replaceChildren();let completed=0;
 for(const {slug,batches} of rows){for(const batch of batches){parent.append(completedCard(slug,batch,requests));completed++}appendIncoming(parent,requests.filter(r=>r.app===slug))}
 by('batchCount').textContent=completed+' Review Batch'+(completed===1?'':'es');
 if(!parent.children.length)parent.append(el('div','No completed batches stored yet. Request a new batch or import the approved review exports.','empty'));
 sortBatchCards(parent);const first=parent.querySelector('article.card');if(first)for(const img of first.querySelectorAll('.gallery img'))img.loading='eager'
}

function cachedModel(scope){if(scope){if(!batchMetadata.has(scope))return null;return {batches:batchMetadata.get(scope),requests:requestMetadata.get(scope)||requestMetadata.get('all')?.filter(r=>r.app===scope)||[]}}const rows=Object.entries(apps).map(([slug,name])=>({slug,name,batches:batchMetadata.get(slug)}));if(rows.some(row=>!row.batches))return null;return {rows,requests:requestMetadata.get('all')||[]}}
function renderModel(scope,model){if(!model||sessionExpired)return;renderBatches(scope?[{slug:scope,batches:model.batches}]:model.rows,model.requests);trimPreviewMemory()}
function batchSkeleton(){const card=el('div',undefined,'card batch-skeleton'),announcement=el('p','Loading batches…','sr-only');announcement.setAttribute('role','status');const head=el('div',undefined,'row'),title=el('div',undefined,'app-title'),copy=el('div',undefined,'skeleton-title');head.setAttribute('aria-hidden','true');copy.append(el('div',undefined,'skeleton-line'),el('div',undefined,'skeleton-line'));title.append(el('div',undefined,'skeleton-icon'),copy);head.append(title);const gallery=el('div',undefined,'gallery');gallery.setAttribute('aria-hidden','true');for(let i=0;i<2;i++){const figure=el('figure');figure.append(el('div',undefined,'skeleton-preview'),el('div',undefined,'skeleton-caption'));gallery.append(figure)}card.append(announcement,head,gallery);return card}
async function load({cached=false}={}){if(sessionExpired||signingOut)return;const scope=app,revision=++viewRevision,parent=by('batches'),model=cachedModel(scope);const current=()=>!sessionExpired&&revision===viewRevision&&scope===app;
 parent.setAttribute('aria-busy','true');
 if(cached){if(model)renderModel(scope,model);else{parent.replaceChildren(batchSkeleton());by('batchCount').textContent=''}}
 try{if(scope){const [{batches},{requests}]=await Promise.all([api('/api/batches/'+scope),api('/api/requests?app='+scope)]);if(!current())return;batchMetadata.set(scope,batches);requestMetadata.set(scope,requests);const all=requestMetadata.get('all');if(all)requestMetadata.set('all',[...all.filter(r=>r.app!==scope),...requests].sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)).slice(0,20));renderModel(scope,{batches,requests})}else{const [rows,{requests}]=await Promise.all([Promise.all(Object.entries(apps).map(async ([slug,name])=>({slug,name,...await api('/api/batches/'+slug)}))),api('/api/requests')]);if(!current())return;for(const row of rows)batchMetadata.set(row.slug,row.batches);requestMetadata.set('all',requests);renderModel(scope,{rows,requests})}}
 catch(e){if(current()){if(!model&&cached)parent.replaceChildren();status('Could not refresh batches. '+e.message)}}
 finally{if(current())parent.setAttribute('aria-busy','false')}
}
const verifyButton=by('verifyWorkflow');
if(verifyButton){
 const smokes=[],resultList=by('smokeResults'),refreshButton=by('refreshSmoke');
 function drawSmokes(){
  resultList.replaceChildren();
  for(const smoke of smokes){const row=el('div',undefined,'job');const state=smoke.workflow?.status||smoke.dispatch.status,passed=smoke.result?.status==='verified',failed=state==='dispatch-failed'||state==='completed'&&failureConclusions.has(smoke.workflow?.conclusion),progress=['in_progress','dispatching'].includes(state),queued=['queued','dispatched','pending','requested','waiting'].includes(state);const label=passed?'Verified':failed?'Interrupted':progress?'In Progress':queued?'Queued':'Unverified';row.append(el('span','Connection Check'),el('span',label,badgeClass(passed?'success':failed?'danger':progress?'progress':'neutral')));if(/^[0-9]{1,30}$/.test(smoke.dispatch.runId||'')){const link=el('a','View Run','download');link.href='https://github.com/Tygann/Portfolio/actions/runs/'+smoke.dispatch.runId;link.target='_blank';link.rel='noopener';row.append(link)}resultList.append(row)}
 }
 verifyButton.onclick=async()=>{verifyButton.disabled=true;try{const dispatch=await api('/api/smoke',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});smokes.unshift({dispatch});drawSmokes();refreshButton.hidden=false}catch(e){workflowMessage(e.message)}finally{verifyButton.disabled=false}};
 refreshButton.onclick=async()=>{refreshButton.disabled=true;try{for(let i=0;i<smokes.length;i++)smokes[i]=await api('/api/smoke/'+smokes[i].dispatch.requestId);drawSmokes()}catch(e){workflowMessage(e.message)}finally{refreshButton.disabled=false}};
}
void load({cached:true});
`;
