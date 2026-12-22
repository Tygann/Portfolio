import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerProfile,resolveOwnerProfile,resolveOwnerAvatar} from './account.mjs';
import sharp from 'sharp';
test('only exact numeric owner and bounded public identity are accepted',async()=>{
 assert.deepEqual(ownerProfile({id:123,name:' Owner ',login:'owner',email:'secret',avatar_url:'https://evil.test'},'123'),{name:'Owner',login:'owner'});
 assert.deepEqual(ownerProfile({id:123,name:'Owner\u0000',login:'owner'},'123'),{name:'',login:'owner'});
 assert.deepEqual(ownerProfile({id:123,name:'x'.repeat(200),login:'owner'},'123'),{name:'',login:'owner'});
 assert.equal(ownerProfile({id:999,name:'Wrong',login:'wrong'},'123'),null);
 assert.equal(ownerProfile({id:123,name:'',login:'<script>'},'123'),null);
 const stored={name:'Verified',login:'owner'};assert.deepEqual(await resolveOwnerProfile('123',stored,()=>{throw Error('not called')}),stored);
 assert.deepEqual(await resolveOwnerProfile('123',null,async req=>{assert.equal(req.url,'https://api.github.com/user/123');assert.equal(req.redirect,'error');assert.equal(req.headers.has('authorization'),false);return Response.json({id:123,login:'owner'})}),{name:'',login:'owner'});
 assert.deepEqual(await resolveOwnerProfile('123',null,async()=>Response.json({id:999,name:'Wrong'})),{name:'',login:''});
 assert.deepEqual(await resolveOwnerProfile('123',null,async()=>{throw Error('offline')}),{name:'',login:''});
});
test('avatar uses exact fixed owner URL, bounded PNG/JPEG and generic fallback',async()=>{
 const png=await sharp({create:{width:96,height:96,channels:3,background:'#345f91'}}).png().toBuffer();
 const avatar=await resolveOwnerAvatar('123',async req=>{assert.equal(req.url,'https://avatars.githubusercontent.com/u/123?v=4&s=96');assert.equal(req.redirect,'error');assert.equal(req.headers.has('authorization'),false);return new Response(png,{headers:{'content-type':'image/png'}})});assert.equal(avatar.type,'image/png');assert.deepEqual(Buffer.from(avatar.bytes),png);
 for(const invalid of [new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}}),new Response('invalid',{headers:{'content-type':'image/png'}}),new Response(new Uint8Array(300000),{headers:{'content-type':'image/jpeg'}})]){const result=await resolveOwnerAvatar('123',async()=>invalid);assert.equal(result.type,'image/svg+xml; charset=utf-8');}
 assert.equal((await resolveOwnerAvatar('123?url=https://evil.test',()=>{throw Error('not called')})).type,'image/svg+xml; charset=utf-8');
});
test('verified legacy owner bootstrap applies only to exact ID and unavailable public lookup',async()=>{
 const owner='125503851',configured={name:'Tyler',login:'Tygann'};
 assert.deepEqual(await resolveOwnerProfile(owner,null,async()=>new Response('limited',{status:429})),configured);
 assert.deepEqual(await resolveOwnerProfile(owner,null,async()=>{throw Error('timeout')}),configured);
 assert.deepEqual(await resolveOwnerProfile(owner,null,async()=>Response.json({id:123,login:'wrong'})),configured);
 assert.deepEqual(await resolveOwnerProfile(owner,null,async()=>Response.json({id:125503851,name:'Updated Name',login:'updated'})),{name:'Updated Name',login:'updated'});
 assert.deepEqual(await resolveOwnerProfile(owner,{name:'OAuth Name',login:'oauth'},()=>{throw Error('not called')}),{name:'OAuth Name',login:'oauth'});
 assert.deepEqual(await resolveOwnerProfile('125503852',null,async()=>new Response('limited',{status:429})),{name:'',login:''});
});
