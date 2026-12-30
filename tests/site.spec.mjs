import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const routes = ['', 'renfo/', 'homestead/', 'iwatch/', 'iwatch/privacy/', 'iwatch/support/', 'iwatch/legal/', 'renfo/support/', 'renfo/privacy/', 'renfo/legal/', 'homestead/support/', 'homestead/privacy/', 'homestead/legal/'];

// Measure the actual stock-rendered background instead of assuming a specific optical recipe.
async function verifyStockContrast(page,locator,state='normal',requireWhite=true){
 await locator.scrollIntoViewIfNeeded();
 if(state==='normal')await page.mouse.move(0,0);
 if(state==='hover')await locator.hover();
 if(state==='focus')await locator.focus();
 await locator.evaluate(e=>Promise.all(e.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));

 const m=await locator.evaluate(e=>{const b=e.getBoundingClientRect(),text=[],w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);for(let n=w.nextNode();n;n=w.nextNode())if(n.textContent.trim()){const r=document.createRange();r.selectNodeContents(n);const rects=[...r.getClientRects()].filter(x=>x.width&&x.height).map(x=>({x:x.x,y:x.y,w:x.width,h:x.height}));if(rects.length)text.push({color:getComputedStyle(n.parentElement).color,rects})}return{box:{x:b.x,y:b.y,w:b.width,h:b.height},text,styles:[e,...e.querySelectorAll('*')].map(x=>x.getAttribute('style'))}});
 expect(m.text.length).toBeGreaterThan(0);
 const normal=await sharp(await locator.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});let hidden;
 try{await locator.evaluate(e=>{for(const n of [e,...e.querySelectorAll('*')])n.style.setProperty('-webkit-text-fill-color','transparent','important')});hidden=await sharp(await locator.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true})}finally{await locator.evaluate((e,styles)=>[e,...e.querySelectorAll('*')].forEach((n,i)=>styles[i]===null?n.removeAttribute('style'):n.setAttribute('style',styles[i])),m.styles)}
 expect(hidden.info.width).toBe(normal.info.width);expect(hidden.info.height).toBe(normal.info.height);
 const channel=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};const lum=rgb=>rgb.reduce((n,v,i)=>n+channel(v)*[.2126,.7152,.0722][i],0);
 let min=Infinity,diff=0;const {width,height,channels}=hidden.info;
 for(const t of m.text){const fg=(t.color.match(/[\d.]+/g)||[]).slice(0,3).map(Number);if(requireWhite)expect(fg).toEqual([255,255,255]);else expect(fg).toHaveLength(3);for(const r of t.rects){for(let y=Math.max(0,Math.floor((r.y-m.box.y)*height/m.box.h));y<Math.min(height,Math.ceil((r.y+r.h-m.box.y)*height/m.box.h));y++)for(let x=Math.max(0,Math.floor((r.x-m.box.x)*width/m.box.w));x<Math.min(width,Math.ceil((r.x+r.w-m.box.x)*width/m.box.w));x++){const i=(y*width+x)*channels,b=[...hidden.data.subarray(i,i+3)];const a=lum(fg),v=lum(b);min=Math.min(min,(Math.max(a,v)+.05)/(Math.min(a,v)+.05));if(Math.max(...b.map((c,j)=>Math.abs(c-normal.data[i+j])))>20)diff++}}}
 console.log('Stock contrast',await locator.innerText(),{state,min,diff,text:m.text.map(t=>t.color)});expect(diff).toBeGreaterThan(8);expect(min).toBeGreaterThanOrEqual(4.5);
}

for (const width of [1440, 390, 320]) for (const theme of ['light', 'dark']) for (const route of routes) {
  test(`${route || 'portfolio'} ${width}px ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(route || '/');
    await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
    await expect(page.locator('h1')).toHaveCount(1);
    if (!route) {
      const links = page.getByRole('navigation', { name: 'Professional background' });
      await expect(links.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/Tygann');
      await expect(links.getByRole('link')).toHaveCount(3);
    }
    if (await page.locator('body.app-site').count()) {
      await expect(page.getByRole('button', { name: 'Navigation', exact: true })).toHaveCount(0);
      const appearance = page.locator('[data-stock-toolbar]');
      const action = page.locator('button[data-stock-action="header"]');
      await expect(appearance).toBeVisible();
      await expect(action).toBeVisible();
      const pickerBox = await appearance.boundingBox();
      const actionBox = await action.boundingBox();
      const target=width<=760?44:36;
      expect(Math.abs(pickerBox.height-target)).toBeLessThan(1);
      expect(Math.abs(actionBox.height-target)).toBeLessThan(1);
      expect(pickerBox.x + pickerBox.width).toBeLessThanOrEqual(actionBox.x);
      expect(Math.abs(pickerBox.y + pickerBox.height / 2 - actionBox.y - actionBox.height / 2)).toBeLessThan(2);
    }
    await page.evaluate(async () => Promise.all([...document.images].filter(i => new URL(i.src).origin === location.origin).map(i => {
      i.loading = 'eager'; return i.decode();
    })));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.addScriptTag({ path: axePath });
    const violations = await page.evaluate(async () => (await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
    const unresolved=[];
    for(const violation of violations){
      const remaining=[];
      for(const target of violation.targets){
        const eligible=violation.id==='color-contrast'&&target.length===1;
        if(!eligible){remaining.push(target);continue}
        const flagged=page.locator(target[0]);
        const exact=await flagged.evaluateAll(els=>els.length>0&&els.every(e=>e.matches('button[data-stock-action][data-lg-entered]:not([data-lg-fallback])')));
        if(!exact){remaining.push(target);continue}
        for(const control of await flagged.all())await verifyStockContrast(page,control);
      }
      if(remaining.length)unresolved.push({...violation,targets:remaining});
    }
    expect(unresolved).toEqual([]);
    await mkdir('.codex-previews', { recursive: true });
    await page.screenshot({ path: `.codex-previews/${testInfo.project.name}-${route.replaceAll('/', '-') || 'portfolio-'}${width}-${theme}.png` });
    if (!route) {
      await page.locator('#about').evaluate(el => scrollTo({ top: el.offsetTop - 100, behavior: 'instant' }));
      await page.screenshot({ path: `.codex-previews/${testInfo.project.name}-portfolio-about-${width}-${theme}.png` });
    }
  });
}

test('preview excludes repository documents, source artwork, and authoring tools', async ({ request }) => {
  for (const path of ['/AGENTS.md', '/package.json', '/docs/resume/tyler-keegan-resume.docx',
    '/source-assets/icons/me.png', '/source-assets/pages/reeve/index.astro', '/source-assets/pages/dishfork/index.astro', '/cloudflare/homestead-site/worker.js', '/__tools/social/preview.html']) {
    expect((await request.get(path)).status()).toBe(404);
  }
  expect((await request.get('/assets/tyler-keegan-resume.pdf')).status()).toBe(200);
});

test('collaboration cards describe the Design Lead role and link to official sites', async ({ page, request }, testInfo) => {
  await page.goto('/');
  for (const [app, label, destination] of [['reeve', 'Visit Reeve Money', 'https://reevemoney.com'], ['dishfork', 'Visit DishFork', 'https://dishfork.com']]) {
    const card = page.locator(`.card.accent-${app}`);
    await expect(card.locator('.badge')).toHaveText('Design Lead · Peach Byte Labs');
    await expect(card.getByRole('button', { name: label, exact: true })).toHaveCount(1);
    await expect(card.getByRole('button', { name: label, exact: true })).toHaveAttribute('data-stock-destination', new URL(destination).href);
    await expect(card.getByRole('link')).toHaveCount(0);
    for (const path of [`/${app}`, `/${app}/`, `/${app}/index.html`]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers().location).toBe(destination);
    }
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 1200 : 900 });
    await page.locator('.card.accent-reeve').evaluate(el => scrollTo({ top: el.getBoundingClientRect().top + scrollY - 90, behavior: 'instant' }));
    await page.screenshot({ path: `.codex-previews/${testInfo.project.name}-collaboration-cards-${width}.png` });
  }
});

test('professional artwork and surfaces follow manual appearance overrides and Auto', async ({ page }) => {
  for (const system of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: system });
    await page.goto('/');
    const links = page.getByRole('navigation', { name: 'Professional background' });
    const github = links.getByRole('link', { name: 'GitHub', exact: true });
    const linkedin = links.getByRole('link', { name: 'LinkedIn', exact: true });
    const verify = async appearance => {
      await expect.poll(() => github.locator('img').evaluate(img => img.currentSrc ? new URL(img.currentSrc).pathname : ''))
        .toBe(`/icons/github-lockup-${appearance === 'dark' ? 'white' : 'black'}.svg`);
      await expect.poll(() => linkedin.locator('img').evaluate(img => img.currentSrc ? new URL(img.currentSrc).pathname : ''))
        .toBe(appearance === 'dark' ? '/icons/linkedin-wordmark-white.svg' : '/icons/linkedin-wordmark-blue.svg');
      await expect(github).toHaveAttribute('href','https://github.com/Tygann');
      expect(await links.getByRole('link').count()).toBe(3);
    };
    for (const mode of ['Dark', 'Light', 'Auto']) {
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await page.getByRole('menuitemradio', { name: mode, exact: true }).click();
      await verify(mode === 'Auto' ? system : mode.toLowerCase());
    }
  }
});

test('floating navigation and appearance survive scrolling and resizing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/renfo/');
  await page.evaluate(() => scrollTo({ top: 650, behavior: 'instant' }));
  await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
  await expect(page.locator('button[data-stock-action="header"]')).toBeVisible();
  await page.locator('#features').evaluate(el => { location.hash = el.id; });
  await expect.poll(() => page.locator('#features').evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(90);
  await page.locator('.contact button[data-stock-action="content"]').evaluate(el => { scrollTo(0, el.getBoundingClientRect().top + scrollY - 20); el.focus({ preventScroll: true }); });
  expect(await page.locator('.contact button[data-stock-action="content"]').evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(80);
  await page.getByRole('button', { name: 'Appearance', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toBeVisible();
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
});

test('header download action stays visible and aligned while scrolling', async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/renfo/');
    const action = page.locator('button[data-stock-action="header"]');
    await expect(action).toBeVisible();
    const left = await page.locator('.nav-name').evaluate(el => el.getBoundingClientRect().left);
    await page.evaluate(() => scrollTo(0, 1500));
    await expect(action).toBeVisible();
    const appearance=page.getByRole('button',{name:'Appearance',exact:true}),target=width<=760?44:36;
    expect(await action.evaluate(e=>e.offsetHeight)).toBe(target);
    expect(await appearance.evaluate(e=>e.offsetHeight)).toBe(target);
    await expect.poll(() => page.locator('.nav-name').evaluate(el => el.getBoundingClientRect().left)).toBe(left);
    await action.focus();
    await page.evaluate(() => scrollTo(0, 0));
    await expect(page.locator('.hero .store-badge')).toBeInViewport({ ratio: 0.5 });
    await expect(action).toBeVisible();
    await action.evaluate(el => el.blur());
    await expect(action).toBeVisible();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.locator('.nav-inner').evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
});

test.describe('mobile appearance dismissal', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 900 } });

  test('outside taps, selection, and Escape preserve the reading position', async ({ page }) => {
    // Use screen taps so the test does not scroll controls into view before touching them.
    const tap = async locator => {
      await expect(locator).toBeVisible();
      // Stock menus morph from their trigger; wait until the row can actually be hit
      // before sending a screen-coordinate tap, rather than tapping an offscreen transient rect.
      await expect.poll(()=>locator.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit!==null&&el.contains(hit)})).toBe(true);
      const box = await locator.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    for (const route of ['renfo/', 'homestead/', 'iwatch/']) {
      await page.goto(route);
      await page.evaluate(() => scrollTo({ top: 650, behavior: 'instant' }));
      await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
      const position = await page.evaluate(() => scrollY);
      const trigger = page.getByRole('button', { name: 'Appearance', exact: true });
      await tap(trigger);
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(await page.evaluate(() => scrollY)).toBe(position);
      // Tap noninteractive content: mobile browsers focus its tabindex=-1 main ancestor.
      await page.touchscreen.tap(30, 450);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(await page.evaluate(() => scrollY)).toBe(position);
      await tap(trigger);
      // Re-select the current mode to isolate focus scrolling from theme/image layout changes.
      await tap(page.getByRole('menuitemradio', { name: 'Auto', exact: true }));
      await expect(trigger).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(position);
      await tap(trigger);
      await page.keyboard.press('Escape');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(trigger).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(position);
    }
  });
});

for(const width of [390,1440]) for(const system of ['light','dark']) test(`owned app icons follow appearance ${width}px ${system}`,async({page})=>{
  test.setTimeout(60_000);
  await page.setViewportSize({width,height:900});
      await page.emulateMedia({colorScheme:system});
      for(const route of ['/','/iwatch/','/homestead/','/renfo/','/iwatch/support/','/homestead/privacy/','/renfo/legal/']){
        await page.goto(route);
        const app=route.split('/')[1];
        const icons=app?page.locator('.nav-name picture img, .tile picture img'):page.locator('#work .card:is(.accent-iwatch,.accent-homestead,.accent-renfo) .tile picture img');
        await icons.evaluateAll(imgs=>{imgs.forEach(i=>i.loading='eager')});
        const verify=async(theme)=>{
          await expect.poll(() => icons.evaluateAll((imgs, appearance) =>
            imgs.length > 0 && imgs.every(i => i.currentSrc && i.complete && i.naturalWidth > 0 &&
              new URL(i.currentSrc).pathname.endsWith('-' + appearance + '-web.png')), theme)).toBe(true);
        };
        for(const mode of ['Dark','Light','Auto']){
          await page.getByRole('button',{name:'Appearance',exact:true}).click();
          await page.getByRole('menuitemradio',{name:mode,exact:true}).click();
          await verify(mode==='Auto'?system:mode.toLowerCase());
        }
        await expect(page.locator('html')).toHaveAttribute('data-theme',system);
      }
});

test('stock primary buttons retain readable actual labels and optical material',async({page,browserName})=>{
 test.skip(browserName!=='chromium','genuine renderer on this CI host');test.setTimeout(180000);
 await page.setViewportSize({width:1440,height:900});
 for(const theme of ['light','dark']){
  await page.emulateMedia({colorScheme:theme});
  for(const route of ['/','/iwatch/','/homestead/','/renfo/']){
   await page.goto(route);await expect.poll(()=>page.locator('[data-lg-entered]:not([data-lg-fallback])').count(),{timeout:30000}).toBeGreaterThan(0);
   const headerAction=page.locator('button[data-stock-action=header]'),appearance=page.getByRole('button',{name:'Appearance',exact:true});
   await expect(headerAction).toHaveCSS('min-height','36px');
   expect(await headerAction.evaluate(e=>e.offsetHeight)).toBe(36);expect(await appearance.evaluate(e=>e.offsetHeight)).toBe(36);

   await mkdir('.codex-previews',{recursive:true});await page.screenshot({path:`.codex-previews/stock-primary-${route.replaceAll('/','-')}-${theme}.png`});
   for(const control of await page.locator('button[data-stock-action]').all())if(await control.isVisible()){
    await verifyStockContrast(page,control);await verifyStockContrast(page,control,'hover');
    await page.mouse.move(0,0);await verifyStockContrast(page,control,'focus');await control.evaluate(e=>e.blur());
   }
  }
 }
});

test('stock fallback retains white-label contrast and coherent phone header menus',async({browser,baseURL})=>{
 test.setTimeout(120000);const context=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true});const page=await context.newPage();
 try{
 // Exercise the documented built-in fallback without replacing its material.
 await page.route('**/glasskit/scene-*.js',route=>route.abort());
 for(const theme of ['light','dark'])for(const route of ['/','/iwatch/','/homestead/','/renfo/']){
  await page.emulateMedia({colorScheme:theme});await page.goto(route);
  await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
  const control=page.locator(route==='/'?'button[data-stock-action=content]':'button[data-stock-action=header]').first();
  await expect(control).toHaveAttribute('data-lg-fallback','');
  await mkdir('.codex-previews',{recursive:true});await page.screenshot({path:`.codex-previews/context-phone-${route.replaceAll('/','-')}-${theme}.png`});
  await page.getByRole('button',{name:'Appearance',exact:true}).click();
  const popup=page.getByRole('menu',{name:'Appearance',exact:true});await expect(popup).toBeVisible();
  expect(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches)).toBe(true);
  await expect(popup.getByRole('menuitemradio')).toHaveCount(3);
  for(const row of await popup.getByRole('menuitemradio').all()){await expect(row).toHaveCSS('min-height','36px');expect(await row.evaluate(e=>e.offsetHeight)).toBe(36)}
  await expect.poll(async()=>{const b=await popup.boundingBox(),t=await page.getByRole('button',{name:'Appearance',exact:true}).boundingBox();return b&&t&&Math.abs(b.y-Math.max(8,t.y))<=4&&b.x<=t.x&&b.x+b.width>=t.x+t.width-1&&b.width<=156.5}).toBe(true);
  // Geometry can settle before Moerat's opening content blur clears. Capture only
  // after the actual stock label layer is sharp and visible, not a mid-morph frame.
  await expect.poll(()=>popup.evaluate(el=>{const layers=[el,...el.querySelectorAll('[data-lg-menu-clip],[data-lg-menu-content]')];return layers.every(n=>{const s=getComputedStyle(n);return s.filter==='none'&&Number(s.opacity)>=.999&&s.clipPath==='none'})})).toBe(true);
  await page.screenshot({path:`.codex-previews/context-phone-menu-${route.replaceAll('/','-')}-${theme}.png`});
  await verifyStockContrast(page,popup.getByRole('menuitemradio',{name:'Light',exact:true}),'normal',false);
  await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Appearance',exact:true})).toBeFocused();
  await verifyStockContrast(page,control);
 }
 }finally{await context.close()}
});

test('dense desktop appearance menu remains readable in both themes',async({page})=>{
 test.setTimeout(120000);await page.setViewportSize({width:1440,height:900});await page.route('**/glasskit/scene-*.js',route=>route.abort());
 for(const theme of ['light','dark'])for(const route of ['/','/iwatch/','/homestead/','/renfo/']){
  await page.emulateMedia({colorScheme:theme});await page.goto(route);await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
  const trigger=page.getByRole('button',{name:'Appearance',exact:true});
  await trigger.click();const popup=page.getByRole('menu',{name:'Appearance',exact:true});await expect(popup).toBeVisible();
  await expect.poll(()=>popup.evaluate(el=>[el,...el.querySelectorAll('[data-lg-menu-clip],[data-lg-menu-content]')].every(n=>{const s=getComputedStyle(n);return s.filter==='none'&&Number(s.opacity)>=.999&&s.clipPath==='none'}))).toBe(true);
  await mkdir('.codex-previews',{recursive:true});await page.screenshot({path:`.codex-previews/density-desktop-menu-${route.replaceAll('/','-')}-${theme}.png`});await verifyStockContrast(page,popup.getByRole('menuitemradio',{name:'Light',exact:true}),'normal',false);
  await page.keyboard.press('Escape');await expect(trigger).toBeFocused();
  if(route==='/'){await page.getByRole('button',{name:'Email me',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:`.codex-previews/density-desktop-body-${theme}.png`})}
 }
});

test('neutral stock header glyphs are visibly readable in both themes',async({page,browserName})=>{
 test.setTimeout(90000);
 const channel=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};const lum=rgb=>rgb.reduce((n,v,i)=>n+channel(v)*[.2126,.7152,.0722][i],0);
 for(const theme of ['light','dark'])for(const width of [390,1440]){
  await page.emulateMedia({colorScheme:theme});await page.setViewportSize({width,height:844});await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
  if(browserName==='chromium')await expect.poll(()=>page.locator('[data-lg-entered]:not([data-lg-fallback])').count(),{timeout:30000}).toBeGreaterThan(0);
  for(const name of width===390?['Appearance','Navigation']:['Appearance']){
   const button=page.getByRole('button',{name,exact:true}),glyph=button.locator('svg[data-stock-neutral-glyph]');await expect(glyph).toBeVisible();
   // Escape restores focus before the stock toolbar's native spring is settled.
   // Sample the same actual visible raster, not two differently sized animation frames.
   const paint=async hidden=>button.evaluate(async(e,hidden)=>{
    const g=e.querySelector('svg[data-stock-neutral-glyph]'),group=e.closest('[data-lg-toolbar]');
    const rect=n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}};
    const identity=n=>{const s=getComputedStyle(n);return(s.transform==='none'||new DOMMatrix(s.transform).isIdentity)&&(s.scale==='none'||s.scale.split(' ').every(v=>Number(v)===1))&&Number(s.opacity)>=.999};
    const sample=()=>{const b=rect(e),box=rect(g),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return !document.querySelector('[data-lg-menu-popup]')&&!e.hasAttribute('data-lg-absorbed')&&!group?.hasAttribute('data-lg-hidden')&&[e,g,...(group?[group]:[])].every(identity)&&getComputedStyle(g).visibility===(hidden?'hidden':'visible')&&b.width>0&&b.height>0&&box.width>0&&box.height>0&&(hit===e||e.contains(hit))?{btn:b,box,stroke:getComputedStyle(g).stroke}:null};
    const first=sample();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const last=sample();return first&&last&&JSON.stringify(first)===JSON.stringify(last)?last:null;
   },hidden);
   let measured;await expect.poll(async()=>{measured=await paint(false);return measured!==null},{timeout:15000}).toBe(true);
   const {box,btn,stroke}=measured;const fg=(stroke.match(/[\d.]+/g)||[]).slice(0,3).map(Number);expect(fg).toHaveLength(3);
   const before=await sharp(await button.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});let after;
   expect(await paint(false)).toEqual(measured);
   try{await glyph.evaluate(e=>e.style.visibility='hidden');expect(await paint(true)).toEqual(measured);after=await sharp(await button.screenshot({scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});expect(await paint(true)).toEqual(measured)}finally{await glyph.evaluate(e=>e.style.removeProperty('visibility'))}
   expect(await paint(false)).toEqual(measured);
   expect([after.info.width,after.info.height,after.info.channels]).toEqual([before.info.width,before.info.height,before.info.channels]);
   const {width,height,channels}=after.info;let min=Infinity,changed=0;
   for(let y=Math.max(0,Math.floor((box.y-btn.y)*height/btn.height));y<Math.min(height,Math.ceil((box.y+box.height-btn.y)*height/btn.height));y++)for(let x=Math.max(0,Math.floor((box.x-btn.x)*width/btn.width));x<Math.min(width,Math.ceil((box.x+box.width-btn.x)*width/btn.width));x++){
    const i=(y*width+x)*channels,bg=[...after.data.subarray(i,i+3)];if(Math.max(...bg.map((v,j)=>Math.abs(v-before.data[i+j])))<25)continue;changed++;let a=lum(fg),b=lum(bg);min=Math.min(min,(Math.max(a,b)+.05)/(Math.min(a,b)+.05))
   }
   console.log('Neutral glyph contrast',theme,width,name,{min,changed,stroke});expect(changed).toBeGreaterThan(5);expect(min).toBeGreaterThanOrEqual(3);
   await button.click();await expect(page.getByRole('menu',{name:name==='Navigation'?'Site navigation':name})).toBeVisible();await page.keyboard.press('Escape');await expect(button).toBeFocused();
  }
 }
});

test('stock primary button keeps real contrast during a held press and returns afterwards',async({page,browserName})=>{
 test.skip(browserName!=='chromium','genuine renderer on this CI host');test.setTimeout(60000);
 await page.setViewportSize({width:1440,height:900});
 for(const theme of ['light','dark']){
  await page.emulateMedia({colorScheme:theme});await page.goto('/');
  const contact=page.getByRole('button',{name:'Contact',exact:true});
  await expect(contact).toHaveAttribute('data-lg-entered','');
  await contact.hover();await page.mouse.down();
  try{await expect(contact).toHaveAttribute('data-lg-press','held');await verifyStockContrast(page,contact,'active')}
  finally{await page.mouse.move(0,0);await page.mouse.up()}
  await expect(contact).not.toHaveAttribute('data-lg-press','held');
 }
});
