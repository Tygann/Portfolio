import {appearanceScript,appearanceHash,appearanceStyles} from './appearance.mjs';
import { ownerProfile } from './account.mjs';
// GitHub owner login and restricted installation dispatch share one App.
// OAuth bearer/refresh tokens are discarded; cookies remain signed, short-lived,
// and bound to this host and the verified numeric account ID.
const STATE='__Host-studio_oauth', SESSION='__Host-studio_session';
const TEN_MINUTES=600000, LEGACY_SESSION_AGE=28800000, SESSION_AGE=604800000;
const te=new TextEncoder(),td=new TextDecoder();
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const key=env=>crypto.subtle.importKey('raw',te.encode(env.STUDIO_SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const authProvider=env=>env.STUDIO_AUTH_PROVIDER==='app'?'app':'legacy';
const credentials=(env,provider)=>provider==='app'?{id:env.GITHUB_APP_CLIENT_ID,secret:env.GITHUB_APP_CLIENT_SECRET}:{id:env.GITHUB_CLIENT_ID,secret:env.GITHUB_CLIENT_SECRET};
const ready=(env,provider=authProvider(env))=>{const c=credentials(env,provider);return typeof env.STUDIO_HOST==='string'&&env.STUDIO_HOST.length>0&&typeof c.id==='string'&&!!c.id&&typeof c.secret==='string'&&!!c.secret&&typeof env.STUDIO_SESSION_KEY==='string'&&/^[0-9a-f]{64}$/.test(env.STUDIO_SESSION_KEY)&&/^[1-9][0-9]*$/.test(String(env.GITHUB_OWNER_ID||''))&&(provider!=='app'||/^[1-9][0-9]*$/.test(String(env.DISPATCH_INSTALLATION_ID||'')));};
const onHost=(req,env)=>ready(env)&&new URL(req.url).origin==='https://'+env.STUDIO_HOST;
const base={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const cookie=(name,value,maxAge)=>name+'='+value+'; Path=/; Max-Age='+maxAge+'; HttpOnly; Secure; SameSite=Lax';
const getCookie=(req,name)=>{const matches=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));return matches.length===1?matches[0].slice(name.length+1):'';};
const error=(message,status=403)=>new Response(message,{status,headers:{...base,'content-type':'text/plain; charset=utf-8'}});
const redirect=(location,...cookies)=>{const h=new Headers({...base,location});for(const c of cookies)h.append('set-cookie',c);return new Response(null,{status:302,headers:h});};
async function sign(obj,env){const payload=b64(te.encode(JSON.stringify(obj)));const sig=b64(await crypto.subtle.sign('HMAC',await key(env),te.encode(payload)));return payload+'.'+sig;}
async function verify(value,env,kind,maxAge,now=Date.now()){
 try{
  if(typeof value!=='string'||value.length>2048||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value))return null;
  const [p,s]=value.split('.');if(!await crypto.subtle.verify('HMAC',await key(env),un64(s),te.encode(p)))return null;
  const x=JSON.parse(td.decode(un64(p)));if(x.kind!==kind||x.host!==env.STUDIO_HOST||!Number.isSafeInteger(x.iat)||!Number.isSafeInteger(x.exp)||!(Array.isArray(maxAge)?maxAge:[maxAge]).includes(x.exp-x.iat)||x.iat>now||x.exp<=now)return null;return x;
 }catch{return null;}
}
export async function issueSession(env,now=Date.now(),provider=authProvider(env),user=null){
 if(!ready(env,provider))throw Error('Authentication is not configured');
 const profile=ownerProfile(user,String(env.GITHUB_OWNER_ID));
 return cookie(SESSION,await sign({kind:'session',host:env.STUDIO_HOST,sub:String(env.GITHUB_OWNER_ID),provider,iat:now,exp:now+SESSION_AGE,nonce:random(),...(profile?{profile}:{})},env),SESSION_AGE/1000);
}
export async function authenticatedSession(req,env){
 if(!onHost(req,env))return null;
 const session=await verify(getCookie(req,SESSION),env,'session',[SESSION_AGE,LEGACY_SESSION_AGE]);
 return session?.sub===String(env.GITHUB_OWNER_ID)&&(authProvider(env)!=='app'||session.provider==='app')?session:null;
}
export async function authenticated(req,env){return !!await authenticatedSession(req,env)}
// One static Studio symbol, shared by the public favicon and inline on login.
// Login's existing restrictive CSP and all private asset gates remain unchanged.
export const studioMark='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="#345F91" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 11V9a4.5 4.5 0 0 1 4.5-4.5h2 M14.2 4.5h3.6 M21 4.5h2A4.5 4.5 0 0 1 27.5 9v2 M27.5 14.2v2.8 M4.5 14.2v3.6 M4.5 21v2A4.5 4.5 0 0 0 9 27.5h2 M14.2 27.5h2.8 M23.7 19v10 M18.7 24h10"/></svg>';
// Rasterized from the same Studio mark, on an opaque neutral background for iOS Home Screen masking.
const touchIcon=Uint8Array.from(atob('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'),c=>c.charCodeAt(0));
const faviconStyle='@media (prefers-color-scheme: dark){svg{stroke:#ACC8EA}}';
const adaptiveFavicon=studioMark.replace('<path','<style>'+faviconStyle+'</style><path');
const adaptiveFaviconCSP=base['content-security-policy'].replace("style-src 'self'","style-src 'self' 'sha256-hHRtsfTeAdpAPQhFSfEhWQGILY6uNIK5wamabK0fQ3E='");
const githubMark='<svg width="20" height="20" viewBox="0 0 98.4 95" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d=" M41.6394 69.3848C29.0066 67.8535 20.1062 58.7617 20.1062 46.9902C20.1062 42.2051 21.8289 37.0371 24.7 33.5918C23.4558 30.4336 23.6472 23.7344 25.0828 20.959C28.9109 20.4805 34.0789 22.4902 37.1414 25.2656C40.7781 24.1172 44.6062 23.543 49.2957 23.543C53.9851 23.543 57.8132 24.1172 61.2585 25.1699C64.2253 22.4902 69.489 20.4805 73.3171 20.959C74.657 23.543 74.8484 30.2422 73.6042 33.4961C76.6667 37.1328 78.2937 42.0137 78.2937 46.9902C78.2937 58.7617 69.3933 67.6621 56.5691 69.2891C59.823 71.3945 62.0242 75.9883 62.0242 81.252L62.0242 91.2051C62.0242 94.0762 64.4167 95.7031 67.2878 94.5547C84.6101 87.9512 98.2 70.6289 98.2 49.1914C98.2 22.1074 76.1882 6.69539e-07 49.1042 4.309e-07C22.0203 1.92261e-07 0.199951 22.1074 0.199951 49.1914C0.199951 70.4375 13.6941 88.0469 31.8777 94.6504C34.4617 95.6074 36.95 93.8848 36.95 91.3008L36.95 83.6445C35.6101 84.2188 33.8875 84.6016 32.3562 84.6016C26.0398 84.6016 22.3074 81.1563 19.6277 74.7441C18.575 72.1602 17.4265 70.6289 15.2253 70.3418C14.0769 70.2461 13.6941 69.7676 13.6941 69.1934C13.6941 68.0449 15.6082 67.1836 17.5222 67.1836C20.2976 67.1836 22.6902 68.9063 25.1785 72.4473C27.0925 75.2227 29.1023 76.4668 31.4949 76.4668C33.8875 76.4668 35.4187 75.6055 37.6199 73.4043C39.2468 71.7773 40.491 70.3418 41.6394 69.3848Z" fill="currentColor"/></svg>';
export const loginPage=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>Screenshot Studio</title><script>${appearanceScript}</script><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"><link rel="stylesheet" href="/auth.css"></head><body><div class="appearance-host"></div><main><div class="studio-mark" aria-hidden="true">${studioMark}</div><h1>Screenshot Studio</h1><p>Review and deliver app screenshots.</p><a href="/login">${githubMark}Sign In with GitHub</a></main></body></html>`;
export const authCSS=`*{box-sizing:border-box}html{color-scheme:light dark;font-family:"SF Pro Text",-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;font-size:16px;line-height:1.47;letter-spacing:-.008em;-webkit-font-smoothing:antialiased;background:var(--bg);color:var(--text);--bg:#F8F7F4;--card:#FFFFFF;--text:#22252A;--text-2:#656970;--hairline:rgba(34,37,42,.09);--accent:#345F91;--github:#24292F;--on-github:#fff;--field:radial-gradient(560px 520px at 10% -4%,rgba(137,166,200,.28),transparent 70%),radial-gradient(520px 480px at 92% 2%,rgba(224,210,187,.25),transparent 70%),linear-gradient(#EAF0F6,#F8F7F4 62%)}body{display:flex;flex-direction:column;align-items:center;min-height:100vh;min-height:100svh;min-height:100dvh;margin:0;padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left));background:var(--field) no-repeat top/100% 720px}main{width:min(100%,420px);flex:none;margin-block:auto;background:var(--card);border:1px solid color-mix(in srgb,var(--card) 94%,var(--text));border-radius:24px;padding:32px;text-align:center}.studio-mark{width:56px;height:56px;margin:0 auto 18px}.studio-mark svg{display:block;width:100%;height:100%;stroke:var(--accent)}h1{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;font-weight:600;letter-spacing:-.025em;font-size:1.75rem;line-height:1.12;margin:0}p{color:var(--text-2);margin:12px 0 0;line-height:1.47}a{display:flex;justify-content:center;align-items:center;gap:10px;min-height:48px;background:var(--github);color:var(--on-github);font-size:.9375rem;font-weight:600;text-decoration:none;padding:12px 18px;border-radius:999px;width:min(100%,260px);margin:24px auto 0}a svg{display:block;flex:none}a:hover{filter:brightness(1.1)}a:focus-visible{outline:2px solid var(--accent);outline-offset:4px}html[data-theme=light]{color-scheme:light}html[data-theme=dark]{color-scheme:dark;--bg:#191A1C;--card:#242629;--text:#F5F4F0;--text-2:#ADB1B8;--hairline:rgba(245,244,240,.08);--accent:#ACC8EA;--github:#F5F4F0;--on-github:#24292F;--field:radial-gradient(560px 520px at 10% -4%,rgba(97,128,167,.18),transparent 70%),radial-gradient(520px 480px at 92% 2%,rgba(160,145,123,.10),transparent 70%),linear-gradient(#202329,#191A1C 62%)}@media(prefers-color-scheme:dark){html:not([data-theme]){--bg:#191A1C;--card:#242629;--text:#F5F4F0;--text-2:#ADB1B8;--hairline:rgba(245,244,240,.08);--accent:#ACC8EA;--github:#F5F4F0;--on-github:#24292F;--field:radial-gradient(560px 520px at 10% -4%,rgba(97,128,167,.18),transparent 70%),radial-gradient(520px 480px at 92% 2%,rgba(160,145,123,.10),transparent 70%),linear-gradient(#202329,#191A1C 62%)}}@media(max-width:480px){main{padding:28px 24px}h1{font-size:1.625rem}}@media(prefers-contrast:more){main{border-color:var(--text-2)}}.appearance-host{position:absolute;top:max(12px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right))}@media(max-height:380px){body{padding-top:max(64px,env(safe-area-inset-top))}}${appearanceStyles}`;
export async function authRoute(req,env,fetcher=fetch){
 const url=new URL(req.url);const path=url.pathname;
 if(!['/login','/oauth/callback','/logout','/auth.css','/favicon.svg','/apple-touch-icon.png'].includes(path))return null;
 if(!onHost(req,env))return error('Authentication is not configured',401);
 // Only fixed, generic branding assets are public so tabs and Home Screen installs have icons.
 // The request never reaches any authenticated image or account route.
 if(path==='/favicon.svg'){
  if(!['GET','HEAD'].includes(req.method))return error('Method not allowed',405);
  const fixed=url.searchParams.get('appearance')==='light';
  return new Response(req.method==='HEAD'?null:fixed?studioMark:adaptiveFavicon,{headers:{...base,...(!fixed?{'content-security-policy':adaptiveFaviconCSP}:{}),'content-type':'image/svg+xml; charset=utf-8'}});
 }
 if(path==='/apple-touch-icon.png'){
  if(!['GET','HEAD'].includes(req.method))return error('Method not allowed',405);
  return new Response(req.method==='HEAD'?null:touchIcon,{headers:{...base,'content-type':'image/png','content-length':String(touchIcon.byteLength)}});
 }
 if(path==='/auth.css'&&req.method==='GET')return new Response(authCSS,{headers:{...base,'content-type':'text/css; charset=utf-8'}});
 if(path==='/logout'){
  if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return error('Invalid request');
  const expired=[cookie(SESSION,'',0),cookie(STATE,'',0)];
  // A fetch uses a plain JSON response, not a filtered manual redirect;
  // browsers can acknowledge the same-origin request and expire both cookies.
  if(req.headers.get('content-type')==='application/json'){
    if(await req.text()!=='{}')return error('Invalid request',400);
    const headers=new Headers({...base,'content-type':'application/json; charset=utf-8'});for(const c of expired)headers.append('set-cookie',c);
    return new Response(JSON.stringify({signedOut:true}),{status:200,headers});
  }
  return redirect('/',...expired);
 }
 if(req.method!=='GET')return error('Method not allowed',405);
 const callback=url.origin+'/oauth/callback';
 if(path==='/login'){
  const provider=url.searchParams.get('provider')==='app'?'app':authProvider(env);if(!ready(env,provider))return error('Authentication is not configured',401);
  const creds=credentials(env,provider),now=Date.now(),state=random(),verifier=random();
  const c=await sign({kind:'oauth',host:env.STUDIO_HOST,state,verifier,provider,iat:now,exp:now+TEN_MINUTES},env);
  const authorize=new URL('https://github.com/login/oauth/authorize');
  authorize.search=new URLSearchParams({client_id:creds.id,redirect_uri:callback,state,code_challenge:b64(await crypto.subtle.digest('SHA-256',te.encode(verifier))),code_challenge_method:'S256',...(provider==='legacy'?{scope:''}:{}),allow_signup:'false'}).toString();
  return redirect(authorize.toString(),cookie(STATE,c,TEN_MINUTES/1000));
 }
 const transaction=await verify(getCookie(req,STATE),env,'oauth',TEN_MINUTES);
 if(!transaction||!['legacy','app'].includes(transaction.provider)||!ready(env,transaction.provider)||transaction.state!==url.searchParams.get('state')||!url.searchParams.get('code')||url.searchParams.has('error'))return error('Sign-in failed. Return to the studio and try again.');
 try{
  const provider=transaction.provider,creds=credentials(env,provider);
  const response=await fetcher('https://github.com/login/oauth/access_token',{method:'POST',redirect:'error',headers:{accept:'application/json','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:creds.id,client_secret:creds.secret,code:url.searchParams.get('code'),redirect_uri:callback,code_verifier:transaction.verifier})});
  if(!response.ok)return error('GitHub sign-in failed');
  const token=await response.json();
  if(token.error||typeof token.access_token!=='string'||token.scope!==''||String(token.token_type).toLowerCase()!=='bearer')return error('Unexpected GitHub permissions');
  const profile=await fetcher('https://api.github.com/user',{redirect:'error',headers:{authorization:'Bearer '+token.access_token,accept:'application/vnd.github+json','user-agent':'Portfolio Screenshot Studio'}});
  if(!profile.ok)return error('GitHub identity verification failed');
  const user=await profile.json();
  if(!Number.isSafeInteger(user.id)||String(user.id)!==String(env.GITHUB_OWNER_ID))return error('This GitHub account is not authorized.');
  if(provider==='app'){
   const access=await fetcher('https://api.github.com/user/installations/'+env.DISPATCH_INSTALLATION_ID+'/repositories?per_page=100',{redirect:'error',headers:{authorization:'Bearer '+token.access_token,accept:'application/vnd.github+json','user-agent':'Portfolio Screenshot Studio'}});
   if(!access.ok)return error('GitHub installation verification failed');
   const repos=await access.json();if(repos.total_count!==1||!Array.isArray(repos.repositories)||repos.repositories.length!==1||repos.repositories[0].full_name!=='Tygann/Portfolio')return error('GitHub installation scope did not match Portfolio');
  }
  // User and refresh tokens are deliberately not stored, returned, logged, or used again.
  return redirect('/',cookie(STATE,'',0),await issueSession(env,Date.now(),provider,user));
 }catch{return error('GitHub login is temporarily unavailable',503);}
}
export function signInResponse(req,env){
 if(!onHost(req,env))return error('Authentication required',401);
 return new Response(loginPage,{status:401,headers:{...base,'content-security-policy':base['content-security-policy']+"; img-src 'self'; script-src '"+appearanceHash+"'",'content-type':'text/html; charset=utf-8'}});
}
