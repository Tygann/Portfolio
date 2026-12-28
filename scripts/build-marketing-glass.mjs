import {build} from 'vite';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
const outputDir=resolve('public/glasskit');
const result=await build({configFile:false,base:'./',publicDir:false,build:{target:'es2023',outDir:outputDir,emptyOutDir:true,rollupOptions:{input:resolve('src/scripts/marketing-glass.jsx'),output:{entryFileNames:'marketing-[hash].js',chunkFileNames:'[name]-[hash].js',assetFileNames:'[name]-[hash][extname]'}}},worker:{format:'es'}});
const chunks=(Array.isArray(result)?result:[result]).flatMap(bundle=>bundle.output);
const entry=chunks.find(chunk=>chunk.type==='chunk'&&chunk.isEntry);
if(!entry||!/^marketing-[a-zA-Z0-9_-]+\.js$/.test(entry.fileName))throw Error('Expected one hashed marketing entry');
// A versioned document script must not also be imported unversioned by its own chunks.
await writeFile(resolve(outputDir,'entry.js'),`import './${entry.fileName}';\n`);
