import { studioIcon } from './icons.mjs';
const APPS=new Set(['iwatch','homestead','renfo','me']),MAX=512*1024,PNG=[137,80,78,71,13,10,26,10];
// Fetch ONLY the owner's canonical, public, generated light artwork. Never
// propagate the incoming request, authorization, cookies or query string.
// Bypass upstream cache, so a normal Portfolio deploy changes the Studio icon.
export async function resolveStudioIcon(app,fetcher=fetch){
 if(!APPS.has(app))return null;
 try{
  const req=new Request('https://tylerkeegan.com/icons/'+(app==='me'?'me-web.png':app+'-light-web.png'),{method:'GET',headers:{Accept:'image/png'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(3000)});
  const r=await fetcher(req);
  if(r.status!==200||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='image/png'||!r.body)return studioIcon(app);
  const declared=r.headers.get('content-length');
  if(declared&&(!/^\d+$/.test(declared)||Number(declared)>MAX)){await r.body.cancel();return studioIcon(app)}
  const reader=r.body.getReader();let size=0;const chunks=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return studioIcon(app)}chunks.push(value)}
  const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength}
  if(size<33||!PNG.every((v,i)=>data[i]===v)||String.fromCharCode(...data.slice(12,16))!=='IHDR')return studioIcon(app);
  const view=new DataView(data.buffer);
  if(view.getUint32(16)!==264||view.getUint32(20)!==264)return studioIcon(app);
  return data;
 }catch{return studioIcon(app)}
}
