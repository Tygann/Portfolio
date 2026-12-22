// GitHub owner login and restricted installation dispatch share one App.
// OAuth bearer/refresh tokens are discarded; cookies remain signed, short-lived,
// and bound to this host and the verified numeric account ID.
const STATE='__Host-studio_oauth', SESSION='__Host-studio_session';
const TEN_MINUTES=600000, EIGHT_HOURS=28800000;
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
  const x=JSON.parse(td.decode(un64(p)));if(x.kind!==kind||x.host!==env.STUDIO_HOST||!Number.isSafeInteger(x.iat)||!Number.isSafeInteger(x.exp)||x.exp-x.iat!==maxAge||x.iat>now||x.exp<=now)return null;return x;
 }catch{return null;}
}
export async function issueSession(env,now=Date.now(),provider=authProvider(env)){
 if(!ready(env,provider))throw Error('Authentication is not configured');
 return cookie(SESSION,await sign({kind:'session',host:env.STUDIO_HOST,sub:String(env.GITHUB_OWNER_ID),provider,iat:now,exp:now+EIGHT_HOURS,nonce:random()},env),EIGHT_HOURS/1000);
}
export async function authenticated(req,env){
 if(!onHost(req,env))return false;
 const session=await verify(getCookie(req,SESSION),env,'session',EIGHT_HOURS);
 return session?.sub===String(env.GITHUB_OWNER_ID)&&(authProvider(env)!=='app'||session.provider==='app');
}
export const loginPage='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Screenshot Studio</title><link rel="stylesheet" href="/auth.css"></head><body><main><span>PRIVATE REVIEW HUB</span><h1>Screenshot Studio</h1><p>Sign in with your GitHub account to review and deliver your app screenshots.</p><a href="/login">Continue with GitHub</a><small>Identity only. No repository permissions.</small></main></body></html>';
export const authCSS=`*{box-sizing:border-box}html{color-scheme:light dark;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;background:#F8F7F4;color:#22252A;--panel:#fff;--muted:#656970;--button:#345F91;--line:rgba(34,37,42,.1)}body{display:grid;min-height:100dvh;place-items:center;margin:0;padding:24px;background:radial-gradient(80% 70% at 50% 0%,rgba(52,95,145,.09),transparent)}main{width:min(100%,420px);background:var(--panel);border:1px solid var(--line);border-radius:24px;padding:32px;box-shadow:0 8px 26px rgba(34,37,42,.06)}span,small{font-size:13px;color:var(--muted)}h1{letter-spacing:-.035em;font-size:34px;line-height:1.12;margin:12px 0}p{color:var(--muted);line-height:1.55}a{display:block;background:var(--button);color:#fff;text-align:center;font-weight:600;text-decoration:none;padding:13px 18px;border-radius:999px;margin:24px 0 12px}a:focus-visible{outline:3px solid #79A8E5;outline-offset:3px}@media(prefers-color-scheme:dark){html{background:#15171B;color:#F5F4F0;--panel:#202329;--muted:#A7ABB1;--button:#365F90;--line:rgba(255,255,255,.12)}main{box-shadow:none}}@media(max-width:480px){main{padding:26px}h1{font-size:29px}}`;
export async function authRoute(req,env,fetcher=fetch){
 const url=new URL(req.url);const path=url.pathname;
 if(!['/login','/oauth/callback','/logout','/auth.css'].includes(path))return null;
 if(!onHost(req,env))return error('Authentication is not configured',401);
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
  return redirect('/',cookie(STATE,'',0),await issueSession(env,Date.now(),provider));
 }catch{return error('GitHub login is temporarily unavailable',503);}
}
export function signInResponse(req,env){
 if(!onHost(req,env))return error('Authentication required',401);
 return new Response(authProvider(env)==='app'?loginPage.replace('Identity only. No repository permissions.','Workflow access is limited to Portfolio.'):loginPage,{status:401,headers:{...base,'content-type':'text/html; charset=utf-8'}});
}
