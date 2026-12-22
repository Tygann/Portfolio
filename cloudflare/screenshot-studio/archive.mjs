// Browser-only bounded reader for the ZIP_STORED review handoff. Files are
// streamed from Blob slices; no extraction to disk and no decompression bombs.
export async function readStoredZip(file){
 if(file.size<22||file.size>150*1024*1024)throw Error('Review ZIP too large or invalid');
 const tailStart=Math.max(0,file.size-65557),tail=new DataView(await file.slice(tailStart).arrayBuffer());
 let i=tail.byteLength-22;while(i>=0&&tail.getUint32(i,true)!==0x06054b50)i--;
 if(i<0||tail.getUint16(i+4,true)!==0||tail.getUint16(i+6,true)!==0||tail.getUint16(i+8,true)!==tail.getUint16(i+10,true)||i+22+tail.getUint16(i+20,true)!==tail.byteLength)throw Error('Invalid ZIP directory');
 const count=tail.getUint16(i+10,true),size=tail.getUint32(i+12,true),offset=tail.getUint32(i+16,true);
 if(count<1||count>66||size>1024*1024||offset+size!==tailStart+i)throw Error('Unexpected ZIP directory size');
 const dir=new DataView(await file.slice(offset,offset+size).arrayBuffer()),td=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});
 const map=new Map();let p=0;
 for(let n=0;n<count;n++){
  if(p+46>dir.byteLength||dir.getUint32(p,true)!==0x02014b50)throw Error('Invalid ZIP entry');
  const flags=dir.getUint16(p+8,true),method=dir.getUint16(p+10,true),length=dir.getUint32(p+24,true),compressed=dir.getUint32(p+20,true),nameLen=dir.getUint16(p+28,true),extra=dir.getUint16(p+30,true),comment=dir.getUint16(p+32,true),start=dir.getUint32(p+42,true);
  if(flags&9||method!==0||length!==compressed||length>64*1024*1024||p+46+nameLen+extra+comment>dir.byteLength||start+30>offset)throw Error('Use an uncompressed canonical review ZIP');
  const name=td.decode(new Uint8Array(dir.buffer,p+46,nameLen));
  if(!name||name.length>300||name.split('/').some(x=>!x||x==='.'||x==='..'||/[\\\x00-\x1f\x7f]/.test(x))||map.has(name))throw Error('Invalid ZIP path or duplicate');
  const local=new DataView(await file.slice(start,start+30).arrayBuffer());
  if(local.getUint32(0,true)!==0x04034b50||local.getUint16(6,true)!==flags||local.getUint16(8,true)!==0||local.getUint32(18,true)!==length||local.getUint32(22,true)!==length||local.getUint16(26,true)!==nameLen)throw Error('ZIP local header mismatch');
  const localName=td.decode(await file.slice(start+30,start+30+nameLen).arrayBuffer());
  const dataStart=start+30+nameLen+local.getUint16(28,true);
  if(localName!==name||dataStart+length>offset)throw Error('ZIP entry bounds mismatch');
  map.set(name,file.slice(dataStart,dataStart+length));p+=46+nameLen+extra+comment;
 }
 if(p!==dir.byteLength||!map.has('manifest.json'))throw Error('Review ZIP must contain its manifest.json');
 return map;
}

// Shared browser upload loop, tested independently of the DOM and file chooser.
export async function uploadReviewEntries(lookup,api,status){
 const text=await lookup.get('manifest.json').text(),m=JSON.parse(text);
 const appNames={iwatch:'iWatch',homestead:'Homestead',renfo:'Renfo'};
 if(m.schemaVersion!==1||!Object.hasOwn(appNames,m.app)||!Array.isArray(m.files)||lookup.size!==m.files.length+1)throw Error('Unexpected review manifest.');
 for(const entry of m.files){const file=lookup.get(entry.path);if(!file||file.size!==entry.bytes)throw Error('Missing or changed file: '+entry.path);}
 status('Preparing '+appNames[m.app]+' review import…');
 const staged=await api('/api/imports',{method:'POST',headers:{'content-type':'application/json'},body:text});
 let completed=0;const base='/api/imports/'+m.app+'/'+m.batchId;
 for(const entry of m.files){await api(base+'/files/'+encodeURIComponent(entry.path),{method:'PUT',headers:{'content-type':'application/octet-stream','x-studio-manifest-sha256':staged.manifestSha256},body:lookup.get(entry.path)});completed++;status('Importing '+appNames[m.app]+' · '+completed+' / '+m.files.length);}
 return api(base+'/commit',{method:'POST',headers:{'content-type':'application/json','x-studio-manifest-sha256':staged.manifestSha256},body:'{}'});
}
