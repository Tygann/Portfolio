// Offline-only material baker: uses exact pinned engine on isolated synthetic
// geometry. Run manually from this directory; creates a candidate in output
// rather than overwriting the reviewed Worker module automatically.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import {stripTypeScriptTypes} from 'node:module';
import {chromium} from 'playwright';
import sharp from 'sharp';
import {upstream,sourceColors,opticalDark,primaryTintFor,primarySheen,studioShapes,padding} from './material-contract.mjs';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const engine=fs.readFileSync(new URL('./engine.ts',import.meta.url));
const face=fs.readFileSync(new URL('./glass-surface.tsx',import.meta.url));
if(sha(engine)!==upstream.engineSha256||sha(face)!==upstream.faceSourceSha256)throw Error('Wrong upstream inputs');
const js=stripTypeScriptTypes(engine.toString(),{mode:'transform'});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-neutral-material-'));
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||'bake.html';
 if(!['bake.html','bake.css','bake.mjs','engine.mjs','face.mjs','material-contract.mjs'].includes(name)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':{'.html':'text/html','.mjs':'text/javascript','.css':'text/css'}[path.extname(name)],'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'"});
 res.end(name==='engine.mjs'?js:fs.readFileSync(new URL('./'+name,import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 const url='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const page=await browser.newPage({viewport:{width:800,height:600},deviceScaleFactor:2});
 const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(url))external.push(r.url())});
 await page.goto(url);await page.waitForFunction(()=>typeof window.bake==='function');
 const entries=[],images={};
 for(const theme of ['dark','light'])for(const {shape,width,height,radius,region,slice,cssSlice} of studioShapes.filter(shape=>process.argv.includes("--brand-only")?shape.region==="primary-brand":!process.argv.includes("--accent-only")||shape.region.startsWith("primary-"))){
  const uri=await page.evaluate(args=>window.bake(...args),[width,height,radius,theme,region]);
  const png=Buffer.from(uri.split(',')[1],'base64'),raw=await sharp(png).ensureAlpha().raw().toBuffer();
  const webp=await sharp(png).webp({lossless:true,quality:100,effort:6}).toBuffer();
  const decoded=await sharp(webp).ensureAlpha().raw().toBuffer();
  if(!raw.equals(decoded))throw Error('Lossless output altered pixels');
  const name=theme+'-'+shape+'.webp';images[name]=webp.toString('base64');
  entries.push({shape,theme,region,sourceTexture:{theme,region,colors:sourceColors(theme,region),...(region.startsWith("primary-")?{opticalDark:opticalDark(theme,region),tint:primaryTintFor(theme,region),sheen:primarySheen}:{})},geometry:{width,height,radius,padding},slice,cssSlice,sourcePngSha256:sha(png),output:{path:'baked/'+name,width:width*2,height:height*2,mime:'image/webp',sha256:sha(webp),bytes:webp.length,pixelSha256:sha(raw)},exactDecodedPixels:true});
 }
 if(errors.length||external.length)throw Error(JSON.stringify({errors,external}));
 entries.sort((a,b)=>a.output.path.localeCompare(b.output.path));
 const ordered=Object.fromEntries(Object.entries(images).sort(([a],[b])=>a.localeCompare(b)));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schemaVersion:1,upstream,entries},null,2)+'\n');
 fs.writeFileSync(path.join(dir,'glass-material.mjs'),'// Generated neutral material pixels; see material-source/manifest.json and MIT notices.\nconst images=Object.freeze('+JSON.stringify(ordered,null,2)+');\nexport function glassMaterial(name){return Object.hasOwn(images,name)?Uint8Array.from(atob(images[name]),c=>c.charCodeAt(0)):null}\n');
 console.log('Candidate generated at '+dir+'; compare decoded pixels and review visual changes before replacing checked assets.');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
