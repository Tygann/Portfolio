import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import homestead from '../cloudflare/homestead-site/worker.js';
import renfo from '../cloudflare/renfo-site/worker.js';

const root = resolve('dist');
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory()
    ? files(resolve(directory, entry.name)) : resolve(directory, entry.name)))).flat();
}

test('static output contains thirteen content pages, three error pages, and an OAuth fallback, without authoring files', async () => {
  const output = await files(root);
  assert.equal(output.filter(path => path.endsWith('.html')).length, 17);
  for (const path of output) {
    const relative = path.slice(root.length + 1).replaceAll('\\', '/');
    assert.ok(!/^(src|docs|scripts|source-assets|cloudflare|node_modules|_astro)\//.test(relative), relative);
    assert.ok(!/\.(astro|docx|mjs|rtf)$/.test(relative), relative);
  }
});

test('generated pages resolve local assets, links, and content-versioned shared files', async () => {
  for (const path of (await files(root)).filter(path => path.endsWith('.html'))) {
    const html = await readFile(path, 'utf8');
    for (const [, attribute, value] of html.matchAll(/\b(src|srcset|href)="([^"]*)"/g)) {
      for (const url of (attribute === 'srcset' ? value.split(',').map(item => item.trim().split(/\s+/)[0]) : [value]).filter(url => url.startsWith('/'))) {
        const pathname = url.split(/[?#]/)[0];
        let target = resolve(root, '.' + pathname);
        if (pathname.endsWith('/')) target = resolve(target, 'index.html');
        assert.ok((await stat(target)).isFile(), `${path}: ${attribute}=${url}`);
      }
    }
    // The OAuth fallback intentionally loads no shared scripts or navigation.
    if (path.endsWith('/iwatch/oauth/trakt/index.html')) continue;
    const loader=html.match(/<link rel="modulepreload" href="([^"]*glasskit\/entry\.js\?v=[a-f0-9]{12})"/);
    const script=html.match(/<script type="module" src="([^"]*glasskit\/entry\.js\?v=[a-f0-9]{12})"/);
    assert.ok(loader&&script&&loader[1]===script[1],path+' early preload matches exact executed module identity');
    for (const name of ['styles.css', 'glasskit/entry.js', 'navigation.js']) {
      const version = createHash('sha256').update(await readFile(resolve(root, name))).digest('hex').slice(0, 12);
      assert.ok(html.includes(`/${name}?v=${version}`), `${path}: ${name} version`);
    }
  }
});

test('asset compatibility and retired collaboration redirects have valid destinations', async () => {
  const redirects = await readFile(resolve(root, '_redirects'), 'utf8');
  const lines = redirects.split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  assert.equal(lines.length, 40);
  for (const line of lines) {
    const [from, to, status] = line.split(/\s+/);
    assert.ok(from.startsWith('/'));
    assert.equal(status, '301');
    if (to.startsWith('/')) assert.ok((await stat(resolve(root, '.' + to))).isFile(), to);
    else assert.equal(to, from.startsWith('/reeve') ? 'https://reevemoney.com' : 'https://dishfork.com');
  }
});

test('branded Workers serve the assets referenced by generated landing pages', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async request => {
    const url = new URL(typeof request === 'string' ? request : request.url);
    assert.equal(url.hostname, 'tylerkeegan.com');
    assert.ok((await stat(resolve(root, '.' + url.pathname))).isFile(), url.pathname);
    return new Response('ok');
  };
  try {
    for (const [app, host, worker] of [['homestead', 'homesteadcontrol.com', homestead], ['renfo', 'renfo.app', renfo]]) {
      const html = await readFile(resolve(root, app, 'index.html'), 'utf8');
      for (const [, url] of html.matchAll(/\b(?:src|srcset)="(\/[^"\s]*)"/g)) {
        assert.equal((await worker.fetch(new Request(`https://${host}${url}`))).status, 200);
      }
      assert.equal((await worker.fetch(new Request(`https://${host}/styles.css`))).status, 200);
    }
  } finally { globalThis.fetch = originalFetch; }
});


test('iWatch callback association is restricted to the app, OAuth and Friends paths', async () => {
  const association = JSON.parse(await readFile(resolve(root, '.well-known/apple-app-site-association'), 'utf8'));
  assert.deepEqual(association.webcredentials.apps, ['XKQ424HQ33.com.tyler.iWatch']);
  assert.deepEqual(association.applinks.details[0].appIDs, ['XKQ424HQ33.com.tyler.iWatch']);
  assert.deepEqual(association.applinks.details[0].components, [
    {'/': '/iwatch/oauth/trakt'}, {'/': '/iwatch/oauth/trakt/'},
    {'/': '/iwatch/friends/invite/' + '?'.repeat(32)},
    {'/': '/iwatch/friends/card/' + '?'.repeat(32)},
  ]);
  const html = await readFile(resolve(root, 'iwatch/oauth/trakt/index.html'), 'utf8');
  assert.ok(html.includes('noindex, nofollow'));
  assert.ok(html.includes('no-referrer'));
  assert.ok(!html.includes('<script'));
});

test('owned app icon variants are generated from current source and all static icon surfaces use a light fallback',async()=>{
  const {default:sharp}=await import('sharp');
  const {studioIcon}=await import('../cloudflare/screenshot-studio/icons.mjs');
  for(const app of ['iwatch','homestead','renfo']){
    for(const appearance of ['light','dark']){
      const source=resolve('source-assets/icons/'+app+'-'+appearance+'.png');
      const actual=await readFile(resolve(root,'icons',app+'-'+appearance+'-web.png'));
      const expected=await sharp(source).resize(264,264,{fit:'fill'}).png().toBuffer();
      assert.deepEqual(actual,expected,app+' '+appearance+' web icon');
    }
    assert.deepEqual(await readFile(resolve(root,'icons',app+'-web.png')),await readFile(resolve(root,'icons',app+'-light-web.png')));
    assert.deepEqual(Buffer.from(studioIcon(app)),await sharp(resolve('source-assets/icons/'+app+'-light.png')).resize(64,64,{fit:'fill'}).png().toBuffer());
    const dark=await readFile(resolve(root,'icons',app+'-dark-web.png'));
    assert.notDeepEqual(dark,await readFile(resolve(root,'icons',app+'-light-web.png')));
    const touch=await sharp(resolve(root,'icons','touch-'+app+'.png')).metadata();
    assert.equal(touch.width,180);assert.equal(touch.height,180);assert.equal(touch.hasAlpha,false);
    for(const suffix of ['', 'privacy/', 'support/', 'legal/', '404/'].filter(s=>app!=='iwatch'||s!=='404/')){
      const html=await readFile(resolve(root,app,suffix,'index.html'),'utf8');
      assert.match(html,new RegExp('rel="icon"[^>]*href="/icons/'+app+'-light-web.png"'));
      assert.match(html,new RegExp('<picture>[^<]*<source[^>]*srcset="/icons/'+app+'-dark-web.png"[^>]*>[^<]*<img[^>]*src="/icons/'+app+'-light-web.png"'));
    }
  }
});

test('public baked glass assets match the reviewed lossless source manifest', async () => {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const { default: sharp } = await import('sharp');
  const manifest = JSON.parse(readFileSync('scripts/marketing-glass/manifest.json','utf8'));
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(manifest.schemaVersion,1);
  assert.equal(manifest.entries.length,28);
  for (const e of manifest.entries) {
    const path = e.output.path.split('/').at(-1);
    if(e.shape.startsWith('header-')){assert.equal(e.geometry.radius,e.geometry.height/2,'fully round baked header');assert.deepEqual(e.cssSlice,[26,28]);}
    if(e.theme==='light'&&e.shape==='circle'){assert.equal(e.region,'circle','distinct owned light neutral input');assert.equal(e.sourceTexture.sheen,.46,'genuine light neutral directional sheen');}
    const bytes=readFileSync('dist/icons/glass/v1/'+path);
    assert.equal(digest(bytes),e.output.sha256);
    const {data,info}=await sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(digest(data),e.output.pixelSha256);
    // Check actual reviewed label-safe pixels against the existing semantic text
    // colors, in addition to the browser's unmodified full WCAG axe sweep.
    const dark=e.theme==='dark';
    const darkFg={'primary-brand':'172536','primary-iwatch':'021A33','primary-homestead':'0A2A55','primary-renfo':'2A1F02','primary-reeve':'011C24','primary-dishfork':'201C19','primary-app-renfo':'321416','primary-app-homestead':'0B2545','primary-app-iwatch':'102A4C','header-renfo':'FFF4DF','header-homestead':'EEF4FF','header-iwatch':'FAF6EF'};
    const lightFg={'header-renfo':'321416','header-homestead':'17263D','header-iwatch':'152640'};
    const fg=e.shape.startsWith('primary-')?'FFFFFF':dark?(darkFg[e.shape]||'F5F4F0'):(lightFg[e.shape]||'22252A');
    const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
    const foreground=lum([...Buffer.from(fg,'hex')]);
    if(e.shape.startsWith('primary-')){
      assert.equal(e.sourceTexture.opticalDark,dark,'genuine tint uses the actual theme: '+path);
      assert.ok(e.sourceTexture.tint?.alpha>0&&e.sourceTexture.tint.alpha<1,'explicit upstream GlassFace tint: '+path);
      assert.equal(e.sourceTexture.tint.color.length,3);
      assert.equal(e.sourceTexture.sheen,.36,'actual shader sheen calibrated for desktop rasterization: '+path);
      const at=y=>[...data.subarray((y*info.width+Math.floor(info.width/2))*4,(y*info.width+Math.floor(info.width/2))*4+4)];
      const edge=at(0),body=at(Math.floor(info.height/2));
      const [r,g,b]=body;
      if(dark&&e.region.includes('renfo'))assert.ok(r>g&&g>b,'preserve dark Renfo gold hue '+path);
      else if(e.region.includes('dishfork')||(!dark&&e.region.includes('renfo')))assert.ok(r>g&&r>b,'preserve warm semantic hue '+path);
      else if(e.region.includes('reeve'))assert.ok(g>r&&b>r,'preserve teal semantic hue '+path);
      else assert.ok(b>r&&b>=g,'preserve blue semantic hue '+path);
      const background=e.region==='primary-app-renfo'?(dark?[28,9,11]:[252,248,240]):e.region==='primary-app-homestead'?(dark?[11,21,38]:[245,248,253]):e.region==='primary-app-iwatch'?(dark?[12,22,40]:[247,249,253]):dark?[25,26,28]:[248,247,244];
      const rim=edge.slice(0,3).map((v,i)=>v*edge[3]/255+background[i]*(1-edge[3]/255));
      assert.ok((lum(rim)+.05)/(lum(body.slice(0,3))+.05)>=(dark?1.5:1.8),'visible genuine directional rim on actual theme: '+path);
    }
    if(e.shape!=='circle')for(let y=20;y<info.height-20;y++)for(let x=44;x<info.width-44;x++){
      const i=(y*info.width+x)*4, backdrop=lum([...data.subarray(i,i+3)]);
      assert.equal(data[i+3],255,'label-safe plate is opaque: '+path);
      assert.ok((Math.max(foreground,backdrop)+.05)/(Math.min(foreground,backdrop)+.05)>=4.5,'actual optical label contrast: '+path);
    }
  }
});


test('versioned GlassKit loader has one hashed module identity',async()=>{
  const wrapper=await readFile(resolve(root,'glasskit','entry.js'),'utf8');
  const match=wrapper.match(/^import '\.\/(marketing-[a-zA-Z0-9_-]+\.js)';\n$/);
  assert.ok(match,'expected tiny stable loader importing hashed entry');
  assert.ok((await stat(resolve(root,'glasskit',match[1]))).isFile());
  for(const path of (await files(resolve(root,'glasskit'))).filter(path=>path.endsWith('.js')&&!path.endsWith('/entry.js')))assert.doesNotMatch(await readFile(path,'utf8'),/from[\s]*["']\.\/entry\.js["']/,path);
});
