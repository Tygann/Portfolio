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
