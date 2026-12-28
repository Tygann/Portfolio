// Only published marketing CTA destinations are eligible for JavaScript button navigation.
// Ordinary anchors and the static fallback retain their original native link semantics.
const publicHosts=new Set(['tylerkeegan.com','renfo.app','homesteadcontrol.com','reevemoney.com','dishfork.com','apps.apple.com','web.renfo.app']);
export function validatedAction(raw,base,target=''){
 if(typeof raw!=='string'||!raw.trim()||raw!==raw.trim()||!['','_self','_blank'].includes(target))return null;
 if(/[\u0000-\u001f\u007f\\\\]/.test(raw))return null;
 let url,origin;try{url=new URL(raw,base);origin=new URL(base).origin}catch{return null}
 if(url.username||url.password)return null;
 if(url.protocol==='mailto:')return url.href.toLowerCase()==='mailto:tyler@keegan.me'&&target!=='_blank'?{href:url.href,target:'_self'}:null;
 if(url.origin!==origin&&(url.protocol!=='https:'||url.port||!publicHosts.has(url.hostname)))return null;
 if(!['http:','https:'].includes(url.protocol))return null;
 return {href:url.href,target:target==='_blank'?'_blank':'_self'};
}

// Brand colors remain their original hue. Only bright accents are deepened enough
// to provide a white-label safety margin under the stock translucent material.
export function accessibleStockTint(color){
 const hex=/^#([0-9a-f]{6})$/i.exec(color);
 if(!hex)return color||undefined;
 const original=hex[1].match(/../g).map(channel=>parseInt(channel,16));
 const linear=channel=>{const x=channel/255;return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)};
 const luminance=rgb=>rgb.reduce((sum,channel,i)=>sum+linear(channel)*[.2126,.7152,.0722][i],0);
 // Keep the full existing brand color if it already meets the material allowance.
 let scale=1, result=original;
 while(luminance(result)>.08){scale-=.01;result=original.map(channel=>Math.round(channel*scale))}
 return '#'+result.map(channel=>channel.toString(16).padStart(2,'0')).join('');
}
