// Account display only: no credentials, user-selected URLs, or private GitHub data.
const MAX_PROFILE=64*1024,MAX_AVATAR=256*1024;
const fallback={name:'',login:''};
// Existing signed sessions created before display metadata was added can still
// identify the verified owner when the public GitHub API is rate-limited or
// unavailable. Verified against the connected GitHub account's exact numeric ID.
// This is cosmetic display data only, never used to authorize a session.
const LEGACY_OWNER_PROFILE=Object.freeze({'125503851':Object.freeze({name:'Tyler',login:'Tygann'})});
const legacyProfile=ownerId=>Object.hasOwn(LEGACY_OWNER_PROFILE,ownerId)?{...LEGACY_OWNER_PROFILE[ownerId]}:fallback;
const genericAvatar={type:'image/svg+xml; charset=utf-8',bytes:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><circle cx="48" cy="48" r="48" fill="#D8DCE1"/><circle cx="48" cy="35" r="17" fill="#697480"/><path d="M17 83c2-20 13-30 31-30s29 10 31 30" fill="#697480"/></svg>'};
const fixedOwner=id=>typeof id==='string'&&/^[1-9][0-9]{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
export function ownerProfile(user,ownerId){
 if(!fixedOwner(ownerId)||!Number.isSafeInteger(user?.id)||String(user.id)!==ownerId)return null;
 const raw=typeof user.name==='string'?user.name.trim():'';
 const name=raw.length<=80&&!/[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(raw)?raw:'';
 const login=typeof user.login==='string'&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(user.login)?user.login:'';
 return name||login?{name,login}:null;
}
async function boundedBytes(response,max){
 if(response.status!==200||!response.body)return null;
 const declared=response.headers.get('content-length');
 if(declared&&(!/^\d+$/.test(declared)||Number(declared)>max)){await response.body.cancel();return null}
 const reader=response.body.getReader(),chunks=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return null}chunks.push(value)}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}return bytes;
}
export async function resolveOwnerProfile(ownerId,stored,fetcher=fetch){
 if(!fixedOwner(ownerId))return fallback;
 const profile=ownerProfile({id:Number(ownerId),name:stored?.name,login:stored?.login},ownerId);
 if(profile)return profile;
 try{
  const req=new Request('https://api.github.com/user/'+ownerId,{method:'GET',headers:{accept:'application/vnd.github+json','user-agent':'Portfolio Screenshot Studio'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(3000)});
  const response=await fetcher(req),bytes=await boundedBytes(response,MAX_PROFILE);
  if(!bytes)return legacyProfile(ownerId);
  return ownerProfile(JSON.parse(new TextDecoder().decode(bytes)),ownerId)||legacyProfile(ownerId);
 }catch{return legacyProfile(ownerId)}
}
function validPng(bytes){if(!bytes||bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')return false;const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),w=v.getUint32(16),h=v.getUint32(20);return w>0&&h>0&&w<=512&&h<=512}
function validJpeg(bytes){
 if(!bytes||bytes.length<8||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return false;
 for(let i=2;i+8<bytes.length;){if(bytes[i++]!==255)return false;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===0xda||marker===0xd9)return false;if(i+2>bytes.length)return false;const length=bytes[i]*256+bytes[i+1];if(length<2||i+length>bytes.length)return false;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(length<8)return false;const h=bytes[i+3]*256+bytes[i+4],w=bytes[i+5]*256+bytes[i+6];return w>0&&h>0&&w<=512&&h<=512}i+=length}
 return false;
}
export async function resolveOwnerAvatar(ownerId,fetcher=fetch){
 if(!fixedOwner(ownerId))return genericAvatar;
 try{
  const req=new Request('https://avatars.githubusercontent.com/u/'+ownerId+'?v=4&s=96',{method:'GET',headers:{accept:'image/png,image/jpeg'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(3000)});
  const response=await fetcher(req),type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(!['image/png','image/jpeg'].includes(type)){await response.body?.cancel();return genericAvatar}
  const bytes=await boundedBytes(response,MAX_AVATAR);
  return (type==='image/png'?validPng(bytes):validJpeg(bytes))?{type,bytes}:genericAvatar;
 }catch{return genericAvatar}
}
