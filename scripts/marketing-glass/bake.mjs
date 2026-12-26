import {getGlassEngine, DESIGN_HEIGHT} from './engine.mjs';
import {faceOf,FROSTED} from './face.mjs';
import {sourceColors,opticalDark,primaryTintFor,publicPrimarySheen,lightCircleSheen,padding} from './material-contract.mjs';
const stats=window.glassMetrics={engine:'Liquid Glass UI / exact upstream 38ed8b9b2792e',start:performance.now(),rendered:0,cacheHits:0,failed:0,paintCalls:0,active:0,maxActive:0,firstFrameMs:null};
const cache=new Map(), limit=24;
const quiet=()=>['(prefers-reduced-motion: reduce)','(prefers-reduced-transparency: reduce)','(forced-colors: active)','(prefers-contrast: more)'].some(q=>matchMedia(q).matches);
const theme=()=>document.documentElement.dataset.theme==='dark'?'dark':'light';
function makeBackdrop(w,h,pad,dark,region){
  // Pure local geometry, no images, text, videos, DOM traversal or arbitrary URLs.
  const colors=sourceColors(dark?'dark':'light',region);
  return function paint(ctx){
    stats.paintCalls++;
    const g=ctx.createLinearGradient(0,0,w+padding.left+padding.right,h+padding.top+padding.bottom);
    g.addColorStop(0,colors[0]);g.addColorStop(.58,colors[1]);g.addColorStop(1,colors[2]);
    ctx.fillStyle=g;ctx.fillRect(0,0,w+padding.left+padding.right,h+padding.top+padding.bottom);
  };
}
export async function render(w,h,radius,scheme,region,variant='frosted'){
 const key=[w,h,radius,scheme,region,variant,Math.min(devicePixelRatio||1,2)].join(':');
 if(cache.has(key)){stats.cacheHits++;return cache.get(key)}
 const job=new Promise(resolve=>{
  if(quiet()||!w||!h||w>420||h>360){resolve(null);return}
  let engine;try{engine=getGlassEngine()}catch{stats.failed++;resolve(null);return}
  if(!engine){stats.failed++;resolve(null);return}
  const dark=scheme==='dark',tone=opticalDark(scheme,region),pad=27,face={...faceOf(variant,w,h,tone,false,.5),...(region.startsWith('primary-')?{tint:primaryTintFor(scheme,region),sheen:publicPrimarySheen}:{}),...(region==='circle'&&scheme==='light'?{sheen:lightCircleSheen}:{})},surface=tone?[.11,.12,.13]:[.96,.96,.95],color=tone?[0,0,0]:[1,1,1];
  const sandbox=document.createElement('div');sandbox.className='glass-render-sandbox';sandbox.setAttribute('aria-hidden','true');
  const canvas=document.createElement('canvas');sandbox.append(canvas);document.body.append(sandbox);const ctx=canvas.getContext('2d');
  if(!ctx){sandbox.remove();resolve(null);return}
  const begin=performance.now();let settled=false;
  const lens={left:0,top:0,width:w+padding.left+padding.right,height:h+padding.top+padding.bottom,unit:h/DESIGN_HEIGHT,cx:padding.left+w/2,cy:padding.top+h/2,hx:w/2,hy:h/2,radius,bodyX:0,bevel:Math.min(50.4,radius/(h/DESIGN_HEIGHT)*1.2),band:17.64,face,shadow:.066,shadowSoftness:20,shadowOffset:11,strength:1,color,surface,edgeClear:.2,cursorLight:false,pointerLight:false,screenX:-10000,screenY:-10000,scale:1,refraction:{paint:makeBackdrop(w,h,pad,dark,region),refract:44,magnify:0,dispersion:.12,blurCenter:.35,blurEdge:2.2,frost:0,blur:face.frost??FROSTED.frost}};
  const finish=(ok)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    // Remove the engine view after this one actual frame. Keep only local synthetic pixels.
    engine.remove(view);stats.active--;let image=null;
    if(ok){image=document.createElement('canvas');image.width=canvas.width;image.height=canvas.height;image.getContext('2d').drawImage(canvas,0,0);stats.rendered++;if(stats.firstFrameMs===null)stats.firstFrameMs=performance.now()-stats.start;stats.lastRenderMs=performance.now()-begin}
    else stats.failed++;
    sandbox.remove();resolve(image?{image,pad}:null)
  };
  const view={canvas,ctx,dirty:true,visible:true,step:()=>false,lens:()=>lens,drawn:()=>queueMicrotask(()=>finish(true)),lost:()=>finish(false),button:false,choices:false,pull:false};
  const timer=setTimeout(()=>finish(false),30000);
  stats.active++;stats.maxActive=Math.max(stats.maxActive,stats.active);engine.add(view);
 });
 cache.set(key,job);while(cache.size>limit)cache.delete(cache.keys().next().value);
 return job;
}

export async function bake(w,h,radius,scheme,region){
 const result=await render(w,h,radius,scheme,region);
 if(!result)throw Error('Actual shader frame absent');
 const scale=Math.min(devicePixelRatio||1,2),out=document.createElement('canvas');
 out.width=Math.round(w*scale);out.height=Math.round(h*scale);
 out.getContext('2d').drawImage(result.image,Math.round(result.pad*scale),Math.round(result.pad*scale),out.width,out.height,0,0,out.width,out.height);
 return out.toDataURL('image/png');
}
window.bake=bake;
