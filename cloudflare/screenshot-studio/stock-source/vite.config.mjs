import {defineConfig} from 'vite';
export default defineConfig({base:'./',define:{'process.env.NODE_ENV':JSON.stringify('production')},worker:{format:'es'},build:{target:'es2023',minify:true,lib:{entry:'stock.jsx',formats:['es'],fileName:()=> 'stock.js'},rolldownOptions:{output:{chunkFileNames:'[name]-[hash].js'}}}});
