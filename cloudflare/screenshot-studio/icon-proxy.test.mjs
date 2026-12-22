import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {studioIcon} from './icons.mjs';
import {resolveStudioIcon} from './icon-proxy.mjs';
test('Studio requests the canonical fixed light public image without forwarding credentials and cache',async()=>{
 for(const app of ['iwatch','homestead','renfo']){
  const png=await readFile(new URL('../../public/icons/'+app+'-light-web.png',import.meta.url));
  const actual=await resolveStudioIcon(app,async req=>{
   assert.equal(req.url,'https://tylerkeegan.com/icons/'+app+'-light-web.png');
   assert.equal(req.redirect,'error');assert.equal(req.cache,'no-store');assert.equal(req.headers.get('cookie'),null);assert.equal(req.headers.get('authorization'),null);
   return new Response(png,{headers:{'content-type':'image/png'}});
  });assert.deepEqual(Buffer.from(actual),png);
 }
});
test('invalid apps, missing images, oversized, non-PNG, redirects and failures fail closed to fixed light fallback',async()=>{
 assert.equal(await resolveStudioIcon('../other',()=>{throw Error('no fetch')}),null);
 for(const response of [new Response('not PNG',{headers:{'content-type':'image/png'}}),new Response('missing',{status:404}),new Response(null,{status:302,headers:{location:'https://other.example'}}),new Response(new Uint8Array(600000),{headers:{'content-type':'image/png'}}),new Response(studioIcon('iwatch'),{headers:{'content-type':'image/png'}})]){
  assert.deepEqual(await resolveStudioIcon('iwatch',async()=>response),studioIcon('iwatch'));
 }
 assert.deepEqual(await resolveStudioIcon('iwatch',async()=>{throw Error('private error')}),studioIcon('iwatch'));
});

test('Portfolio avatar uses the same canonical public header artwork and private fallback',async()=>{
 const png=await readFile(new URL('../../public/icons/me-web.png',import.meta.url));
 const actual=await resolveStudioIcon('me',async req=>{
  assert.equal(req.url,'https://tylerkeegan.com/icons/me-web.png');
  assert.equal(req.headers.get('cookie'),null);assert.equal(req.headers.get('authorization'),null);
  return new Response(png,{headers:{'content-type':'image/png'}});
 });
 assert.deepEqual(Buffer.from(actual),png);
 const fallback=await resolveStudioIcon('me',async()=>new Response('',{status:503}));
 assert.ok(fallback);assert.deepEqual(fallback,studioIcon('me'));
});
