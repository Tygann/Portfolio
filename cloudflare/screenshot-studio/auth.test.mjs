import test from 'node:test';
import assert from 'node:assert/strict';
import {authRoute,authenticated,authenticatedSession,issueSession} from './auth.mjs';
const origin='https://screenshots.tylerkeegan.com';
const env={STUDIO_HOST:'screenshots.tylerkeegan.com',GITHUB_CLIENT_ID:'test-id',GITHUB_CLIENT_SECRET:'secret-not-real',STUDIO_SESSION_KEY:'a'.repeat(64),GITHUB_OWNER_ID:'125503851'};
const req=(path,opts={})=>new Request(origin+path,opts);
const cookie=r=>r.headers.getSetCookie()[0].split(';')[0];
test('login uses state and S256 PKCE, no repo scope',async()=>{
 const r=await authRoute(req('/login'),env);assert.equal(r.status,302);
 const u=new URL(r.headers.get('location'));assert.equal(u.origin,'https://github.com');assert.equal(u.searchParams.get('scope'),'');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('allow_signup'),'false');assert.equal(u.searchParams.get('state').length,43);assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
});
test('callback rejects CSRF and wrong owner, rejects granted extra scopes',async()=>{
 const a=await authRoute(req('/login'),env);const state=new URL(a.headers.get('location')).searchParams.get('state');
 const bad=await authRoute(req('/oauth/callback?code=abc&state=bad',{headers:{cookie:cookie(a)}}),env,()=>{throw Error('unexpected')});assert.equal(bad.status,403);
 let requests=[];
 const fetcher=async (url,opts)=>{requests.push([url,opts]);return new Response(JSON.stringify(url.includes('access_token')?{access_token:'fake',scope:'',token_type:'bearer'}:{id:2}),{headers:{'content-type':'application/json'}})};
 const wrong=await authRoute(req('/oauth/callback?code=abc&state='+state,{headers:{cookie:cookie(a)}}),env,fetcher);assert.equal(wrong.status,403);
 assert.equal(requests.length,2);assert.equal(requests[0][1].redirect,'error');
 const broad=await authRoute(req('/oauth/callback?code=abc&state='+state,{headers:{cookie:cookie(a)}}),env,async()=>new Response(JSON.stringify({access_token:'fake',scope:'repo',token_type:'bearer'})));assert.equal(broad.status,403);
});
test('owner callback creates an expiring tamper-proof session, without token storage',async()=>{
 const a=await authRoute(req('/login'),env);const u=new URL(a.headers.get('location'));const state=u.searchParams.get('state'),calls=[];
 const r=await authRoute(req('/oauth/callback?code=code&state='+state,{headers:{cookie:cookie(a)}}),env,async(url,opts)=>{calls.push([url,opts]);return new Response(JSON.stringify(url.includes('access_token')?{access_token:'hosted-token',scope:'',token_type:'bearer'}:{id:125503851,name:'Verified Owner',login:'verified-owner',avatar_url:'https://evil.test/secret',email:'private@example.test'}))});
 assert.equal(r.status,302);const signed=r.headers.getSetCookie().find(c=>c.startsWith('__Host-studio_session='));assert.match(signed,/; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);const session=signed.split(';')[0];assert.ok(!session.includes('hosted-token'));assert.equal(await authenticated(req('/',{headers:{cookie:session}}),env),true);const verified=await authenticatedSession(req('/',{headers:{cookie:session}}),env);assert.deepEqual(verified.profile,{name:'Verified Owner',login:'verified-owner'});assert.doesNotMatch(JSON.stringify(verified),/hosted-token|evil\.test|private@example/);
 assert.equal(await authenticated(req('/',{headers:{cookie:session+'x'}}),env),false);
 assert.equal(await authenticated(req('/',{headers:{cookie:session}}),{...env,STUDIO_SESSION_KEY:'b'.repeat(64)}),false);
 assert.equal(await authenticated(req('/',{headers:{cookie:session}}),{...env,GITHUB_OWNER_ID:'12'}),false);
 const expired=await issueSession(env,Date.now()-8*86400000);assert.equal(await authenticated(req('/',{headers:{cookie:expired.split(';')[0]}}),env),false);
 const logout=await authRoute(req('/logout',{method:'POST',headers:{origin}}),env);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await authRoute(req('/logout',{method:'POST',headers:{origin:'https://evil.test'}}),env)).status,403);
 for(const opts of [{method:'POST'},{method:'POST',headers:{origin:'null'}},{method:'GET',headers:{origin}}]){const rejected=await authRoute(req('/logout',opts),env);assert.equal(rejected.status,403);assert.equal(rejected.headers.get('set-cookie'),null)}
});

test('single GitHub App uses no OAuth scopes, proves exact owner installation, and discards both tokens',async()=>{
 const appEnv={...env,GITHUB_APP_CLIENT_ID:'app-client',GITHUB_APP_CLIENT_SECRET:'app-secret-test',DISPATCH_INSTALLATION_ID:'1234'};
 const a=await authRoute(req('/login?provider=app'),appEnv);const u=new URL(a.headers.get('location'));assert.equal(u.searchParams.get('client_id'),'app-client');assert.equal(u.searchParams.has('scope'),false);
 const state=u.searchParams.get('state'),calls=[];const fetcher=async(url,opts)=>{calls.push([url,opts]);if(url.includes('access_token'))return Response.json({access_token:'user-token',refresh_token:'refresh-token',scope:'',token_type:'bearer'});if(url.includes('/repositories'))return Response.json({repositories:[{full_name:'Tygann/Portfolio'}],total_count:1});return Response.json({id:125503851})};
 const r=await authRoute(req('/oauth/callback?code=code&state='+state,{headers:{cookie:cookie(a)}}),appEnv,fetcher);
 assert.equal(r.status,302);assert.equal(calls[0][1].body.get('client_id'),'app-client');assert.equal(calls[0][1].body.get('client_secret'),'app-secret-test');assert.match(calls[2][0],/user\/installations\/1234\/repositories/);
 const session=r.headers.getSetCookie().find(c=>c.startsWith('__Host-studio_session=')).split(';')[0];assert.doesNotMatch(session,/user-token|refresh-token/);assert.equal(await authenticated(req('/',{headers:{cookie:session}}),{...appEnv,STUDIO_AUTH_PROVIDER:'app'}),true);
 const old=await issueSession(appEnv);assert.equal(await authenticated(req('/',{headers:{cookie:old.split(';')[0]}}),{...appEnv,STUDIO_AUTH_PROVIDER:'app'}),false);
 const defaultApp=await authRoute(req('/login'),{...appEnv,STUDIO_AUTH_PROVIDER:'app'});assert.equal(new URL(defaultApp.headers.get('location')).searchParams.get('client_id'),'app-client');
});
test('GitHub App login refuses widened installation repository access',async()=>{
 const e={...env,GITHUB_APP_CLIENT_ID:'app-client',GITHUB_APP_CLIENT_SECRET:'app-secret-test',DISPATCH_INSTALLATION_ID:'1234',STUDIO_AUTH_PROVIDER:'app'};
 const a=await authRoute(req('/login'),e);const state=new URL(a.headers.get('location')).searchParams.get('state');
 const r=await authRoute(req('/oauth/callback?code=code&state='+state,{headers:{cookie:cookie(a)}}),e,async(u)=>Response.json(u.includes('access_token')?{access_token:'private',scope:'',token_type:'bearer'}:u.includes('/repositories')?{repositories:[{full_name:'Tygann/Portfolio'},{full_name:'Tygann/iWatch'}],total_count:2}:{id:125503851}));assert.equal(r.status,403);
});

test('explicit JSON sign-out acknowledges both cookie expirations with no redirect, retaining exact Origin',async()=>{
 const headers={origin,'content-type':'application/json'};
 const result=await authRoute(req('/logout',{method:'POST',headers,body:'{}'}),env);assert.equal(result.status,200);assert.deepEqual(await result.json(),{signedOut:true});assert.equal(result.headers.get('location'),null);const cookies=result.headers.getSetCookie();assert.equal(cookies.length,2);assert.ok(cookies.every(c=>c.includes('Max-Age=0')&&c.includes('HttpOnly')&&c.includes('Secure')&&c.includes('SameSite=Lax')));
 for(const badOrigin of [undefined,'null','https://evil.test']){const badHeaders={'content-type':'application/json'};if(badOrigin!==undefined)badHeaders.origin=badOrigin;const denied=await authRoute(req('/logout',{method:'POST',headers:badHeaders,body:'{}'}),env);assert.equal(denied.status,403);assert.equal(denied.headers.get('set-cookie'),null)}
 const malformed=await authRoute(req('/logout',{method:'POST',headers,body:'{"unexpected":true}'}),env);assert.equal(malformed.status,400);assert.equal(malformed.headers.get('set-cookie'),null);
 const fallback=await authRoute(req('/logout',{method:'POST',headers:{origin}}),env);assert.equal(fallback.status,302);assert.equal(fallback.headers.get('location'),'/');assert.equal(fallback.headers.getSetCookie().length,2);
});

test('seven-day absolute expiry, legacy eight-hour expiry and signed owner boundaries',async t=>{
 const first=Date.UTC(2026,11,28,12),day=86400000,legacyAge=8*3600000;
 t.mock.timers.enable({apis:['Date'],now:first});
 const appEnv={...env,GITHUB_APP_CLIENT_ID:'synthetic-app',GITHUB_APP_CLIENT_SECRET:'synthetic-secret',DISPATCH_INSTALLATION_ID:'1234',STUDIO_AUTH_PROVIDER:'app'};
 const oldCookie=async(payload)=>{
  const packet=Buffer.from(JSON.stringify(payload)).toString('base64url');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(appEnv.STUDIO_SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(packet))).toString('base64url');
  return '__Host-studio_session='+packet+'.'+signature;
 };
 const signed=await issueSession(appEnv,first,'app');
 assert.match(signed,/; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);
 const session=signed.split(';')[0], oldPayload={kind:'session',host:appEnv.STUDIO_HOST,sub:appEnv.GITHUB_OWNER_ID,provider:'app',iat:first,exp:first+legacyAge,nonce:'safe-fixture'};
 const legacy=await oldCookie(oldPayload), wrongHost=await oldCookie({...oldPayload,host:'other.example.test'}),wrongOwner=await oldCookie({...oldPayload,sub:'12'}),wrongProvider=await oldCookie({...oldPayload,provider:'legacy'}),arbitraryAge=await oldCookie({...oldPayload,exp:first+30*day});
 const verified=await authenticatedSession(req('/',{headers:{cookie:session}}),appEnv);
 assert.equal(verified.iat,first);assert.equal(verified.exp,first+7*day);
 for(const c of [wrongHost,wrongOwner,wrongProvider,arbitraryAge,session+'x'])assert.equal(await authenticated(req('/',{headers:{cookie:c}}),appEnv),false);
 assert.equal(await authenticated(new Request('https://other.example.test/',{headers:{cookie:session}}),appEnv),false);
 t.mock.timers.setTime(first+legacyAge-1);assert.equal(await authenticated(req('/',{headers:{cookie:legacy}}),appEnv),true);
 t.mock.timers.setTime(first+legacyAge);assert.equal(await authenticated(req('/',{headers:{cookie:legacy}}),appEnv),false);
 assert.equal(await authenticated(req('/',{headers:{cookie:session}}),appEnv),true);
 t.mock.timers.setTime(first+7*day-1);assert.equal(await authenticated(req('/',{headers:{cookie:session}}),appEnv),true);
 const noRefresh=await authenticatedSession(req('/',{headers:{cookie:session}}),appEnv);assert.equal(noRefresh.exp,first+7*day);
 t.mock.timers.setTime(first+7*day);assert.equal(await authenticated(req('/',{headers:{cookie:session}}),appEnv),false);
 t.mock.timers.setTime(first+7*day+1);assert.equal(await authenticated(req('/',{headers:{cookie:session}}),appEnv),false);
});
