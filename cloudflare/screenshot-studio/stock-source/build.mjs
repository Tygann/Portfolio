import {build} from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
const here=path.dirname(new URL(import.meta.url).pathname);
await build({configFile:path.join(here,'vite.config.mjs'),root:here});
const dir=path.join(here,'dist'),files=(await fs.readdir(dir)).sort();
const license=await fs.readFile(path.join(here,'LICENSE-moerat.txt'),'utf8');
const records={};for(const name of files){if(!/^[A-Za-z0-9_.-]+\.js$/.test(name))throw Error('Unexpected stock asset '+name);records[name]=(name==='stock.js'?'/*!\n'+license+'\n*/\n':'')+await fs.readFile(path.join(dir,name),'utf8')}
const hashes=Object.fromEntries(Object.entries(records).map(([n,s])=>[n,crypto.createHash('sha256').update(s).digest('hex')]));
await fs.writeFile(path.join(here,'../stock-assets.mjs'),'// Generated from exact pinned GlassKit/Moerat. Do not edit.\nconst assets=Object.freeze('+JSON.stringify(records)+');\nexport const stockAsset=(name)=>Object.hasOwn(assets,name)?assets[name]:null;\nexport const stockHashes=Object.freeze('+JSON.stringify(hashes)+');\n');
console.log(hashes);
