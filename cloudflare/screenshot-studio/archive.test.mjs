import test from 'node:test';
import assert from 'node:assert/strict';
import {readStoredZip} from './archive.mjs';
function zip(name,body,method=0){
 const n=Buffer.from(name),d=Buffer.from(body),local=Buffer.alloc(30),central=Buffer.alloc(46),eocd=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(method,8);local.writeUInt32LE(d.length,18);local.writeUInt32LE(d.length,22);local.writeUInt16LE(n.length,26);
 central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(method,10);central.writeUInt32LE(d.length,20);central.writeUInt32LE(d.length,24);central.writeUInt16LE(n.length,28);
 eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);eocd.writeUInt32LE(46+n.length,12);eocd.writeUInt32LE(30+n.length+d.length,16);
 return new Blob([local,n,d,central,n,eocd]);
}
test('reads canonical stored archive as bounded Blob slices',async()=>{const m=await readStoredZip(zip('manifest.json','{}'));assert.equal(await m.get('manifest.json').text(),'{}')});
test('rejects compressed, traversal, no manifest and malformed ZIPs',async()=>{for(const b of [zip('manifest.json','{}',8),zip('../manifest.json','{}'),zip('bad.txt','{}'),new Blob(['bad'])])await assert.rejects(readStoredZip(b))});
import {uploadReviewEntries} from './archive.mjs';
test('upload passes exact ZIP entry blob and completes manifest last',async()=>{
 const blob=new Blob(['file']);const m={schemaVersion:1,app:'iwatch',batchId:'a'.repeat(64),files:[{path:'App Store/iPhone 18 Pro/01-shows.png',bytes:4}]};
 const map=new Map([['manifest.json',new Blob([JSON.stringify(m)])],[m.files[0].path,blob]]);const calls=[];
 const api=async(path,opts)=>{calls.push({path,opts});return {manifestSha256:'b'.repeat(64)}};
 await uploadReviewEntries(map,api,()=>{});
 assert.equal(calls.length,3);assert.equal(calls[0].path,'/api/imports');assert.match(calls[1].path,/\/files\/App%20Store/);assert.equal(calls[1].opts.body,blob);assert.match(calls[2].path,/\/commit$/);
});
