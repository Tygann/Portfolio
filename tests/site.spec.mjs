import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const routes = ['', 'renfo/', 'homestead/', 'iwatch/', 'iwatch/privacy/', 'iwatch/support/', 'iwatch/legal/', 'renfo/support/', 'renfo/privacy/', 'renfo/legal/', 'homestead/support/', 'homestead/privacy/', 'homestead/legal/'];

// Axe's contrast rule does not composite a translucent border-image pseudo-face.
// Preserve the complete axe result for every route, and replace only this exact
// known false-positive with measurements of the actual text backdrop pixels.
async function verifyCompositedContrast(page, locator, theme) {
  await locator.scrollIntoViewIfNeeded();
  await page.mouse.move(0,0);
  const inspect=()=>locator.evaluate(e=>{
    const style=getComputedStyle(e), face=getComputedStyle(e,'::after');
    const text=[];const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
    for(let n=walker.nextNode();n;n=walker.nextNode())if(n.textContent.trim()){
      const range=document.createRange();range.selectNodeContents(n);
      const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>({x:r.x,y:r.y,w:r.width,h:r.height}));
      if(rects.length)text.push({color:getComputedStyle(n.parentElement).color,rects});
    }
    const b=e.getBoundingClientRect();return {label:e.innerText,style:e.getAttribute('style'),children:[...e.querySelectorAll('*')].map(c=>c.getAttribute('style')),text,box:{x:b.x,y:b.y,w:b.width,h:b.height},fg:style.color,bg:style.backgroundColor,face:face.borderImageSource,content:face.content,opacity:Number(face.opacity),isPrimary:e.matches('a.button,.nav-links > a.pill'),shadow:style.boxShadow,ready:document.documentElement.dataset.siteGlassReady,quiet:document.documentElement.hasAttribute('data-site-glass-quiet')};
  });
  const normal=await inspect();
  // Only exact actual rendered material links qualify: ordinary/fallback
  // color-contrast failures still fail the original scan below.
  expect(normal.isPrimary).toBe(true);expect(normal.ready).toBe(theme);expect(normal.quiet).toBe(false);
  expect(normal.bg).toBe('rgba(0, 0, 0, 0)');expect(normal.fg).toBe('rgb(255, 255, 255)');
  expect(normal.face).toMatch(/\/icons\/glass\/v1\/(light|dark)-primary-[a-z-]+\.webp/);expect(normal.content).not.toBe('none');expect(normal.opacity).toBeLessThan(1);expect(normal.shadow).toBe('none');
  const channel=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};
  const luminance=rgb=>rgb.reduce((a,v,i)=>a+channel(v)*[.2126,.7152,.0722][i],0);
  async function measure(state) {
    await locator.evaluate(e=>Promise.all(e.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));const actual=await inspect();expect(actual.text.length).toBeGreaterThan(0);expect(actual.text.every(t=>t.color==='rgb(255, 255, 255)')).toBe(true);
    const before=await sharp(await locator.screenshot({animations:'disabled',scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
    let after;
    try {
      // Hide glyphs only; preserve identical real geometry, shader and backdrop.
      await locator.evaluate(e=>{e.style.setProperty('-webkit-text-fill-color','transparent','important');for(const c of e.querySelectorAll('*'))c.style.setProperty('-webkit-text-fill-color','transparent','important')});
      after=await sharp(await locator.screenshot({animations:'disabled',scale:'css'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
    } finally {await locator.evaluate((e,a)=>{a.style===null?e.removeAttribute('style'):e.setAttribute('style',a.style);[...e.querySelectorAll('*')].forEach((c,i)=>a.children[i]===null?c.removeAttribute('style'):c.setAttribute('style',a.children[i]))},actual)}
    expect(after.info.width).toBe(before.info.width);expect(after.info.height).toBe(before.info.height);
    const {width,height,channels}=after.info;let min=Infinity,pixels=0;
    for(const {rects} of actual.text)for(const r of rects){
      const x0=Math.max(0,Math.floor((r.x-actual.box.x)*width/actual.box.w)-1),x1=Math.min(width,Math.ceil((r.x+r.w-actual.box.x)*width/actual.box.w)+1);
      const y0=Math.max(0,Math.floor((r.y-actual.box.y)*height/actual.box.h)-1),y1=Math.min(height,Math.ceil((r.y+r.h-actual.box.y)*height/actual.box.h)+1);
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const i=(y*width+x)*channels;const back=[...after.data.subarray(i,i+3)],front=[...before.data.subarray(i,i+3)];
        // Measure all pixels inside the label bounds, including whitespace.
        // The glyph-difference count independently proves text was rendered and
        // hidden; it does not filter which underlying pixels meet contrast.
        min=Math.min(min,1.05/(luminance(back)+.05));
        if(front.every((v,j)=>v>=back[j])&&Math.max(...front.map((v,j)=>v-back[j]))>=20)pixels++;
      }
    }
    expect(pixels,actual.label+' '+state+' measurable actual glyph pixels').toBeGreaterThan(8);
    if(min<4.5)console.log('contrast failure diagnostic',JSON.stringify({label:actual.label,state,min,box:actual.box,text:actual.text,center:[...after.data.subarray((Math.floor(height/2)*width+Math.floor(width/2))*channels,(Math.floor(height/2)*width+Math.floor(width/2))*channels+3)]}));
    expect(min,actual.label+' '+state+' actual composed text contrast').toBeGreaterThanOrEqual(4.5);
    const center=[...after.data.subarray((Math.floor(height/2)*width+Math.floor(width/2))*channels,(Math.floor(height/2)*width+Math.floor(width/2))*channels+3)];
    console.log('Composited contrast (axe pseudo-face diagnostic)',JSON.stringify({theme,label:actual.label,state,min,pixels,opacity:actual.opacity,center}));
    return {opacity:actual.opacity,center};
  }
  const resting=await measure('normal');
  await locator.hover();const hovered=await measure('hover');
  // Hold the real active state; move outside before releasing so no link opens.
  try{await page.mouse.down();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));expect(await locator.evaluate(e=>e.matches(':active'))).toBe(true);const pressed=await measure('active');expect(pressed.opacity).toBeGreaterThan(hovered.opacity);expect(hovered.opacity).toBeGreaterThan(resting.opacity);expect(Math.max(...pressed.center.map((v,i)=>Math.abs(v-hovered.center[i]))),'visible press changes the actual material pixels').toBeGreaterThanOrEqual(4)}finally{await page.mouse.move(0,0);await page.mouse.up()}
  await locator.focus();await measure('focus');await locator.evaluate(e=>e.blur());
}


for (const width of [1440, 390, 320]) for (const theme of ['light', 'dark']) for (const route of routes) {
  test(`${route || 'portfolio'} ${width}px ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(route || '/');
    await expect(page.locator('h1')).toHaveCount(1);
    if (!route) {
      const links = page.getByRole('navigation', { name: 'Professional background' });
      await expect(links.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/Tygann');
      await expect(links.getByRole('link')).toHaveCount(3);
    }
    if (await page.locator('body.app-site').count()) {
      await expect(page.getByRole('button', { name: 'Navigation', exact: true })).toHaveCount(0);
      const appearance = page.locator('.nav-links > .appearance');
      const action = page.locator('.nav-links > .pill');
      await expect(appearance).toBeVisible();
      await expect(action).toBeVisible();
      const pickerBox = await appearance.boundingBox();
      const actionBox = await action.boundingBox();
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
        const exact=await flagged.evaluateAll(els=>els.length>0&&els.every(e=>e.matches('a.button,.nav-links > a.pill')&&getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(e,'::after').borderImageSource.includes('-primary-')&&getComputedStyle(e,'::after').content!=='none'));
        if(!exact){remaining.push(target);continue}
        for(const control of await flagged.all())await verifyCompositedContrast(page,control,theme);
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

test('shared primary material keeps real contrast through pointer interaction in both appearances', async ({page})=>{
  test.setTimeout(120_000); // 14 real controls, four states, two appearances.
  await page.setViewportSize({width:1440,height:900});
  for(const theme of ['light','dark'])for(const route of ['/','/iwatch/','/homestead/','/renfo/']){
    await page.emulateMedia({colorScheme:theme});await page.goto(route);
    await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);
    for(const control of await page.locator('.nav-links > a.pill,a.button').all())if(await control.isVisible())await verifyCompositedContrast(page,control,theme);
  }
});

test('composited contrast proof rejects a real failing optical surface and preserves fallback axe', async ({ page }) => {
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});await page.goto('/');
  await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe('light');
  const control=page.locator('.nav-links > a.pill');await expect(control).toBeVisible();
  // A retained genuine face with insufficient opacity really becomes unreadable.
  await control.evaluate(e=>e.style.setProperty('--site-primary-face-opacity','.40','important'));
  await expect(verifyCompositedContrast(page,control,'light')).rejects.toThrow(/actual composed text contrast/);
  await control.evaluate(e=>e.style.removeProperty('--site-primary-face-opacity'));
  await page.emulateMedia({colorScheme:'light',contrast:'more',reducedMotion:'reduce'});await page.reload();
  await expect.poll(()=>control.evaluate(e=>getComputedStyle(e,'::after').content)).toBe('none');
  await page.addScriptTag({path:axePath});
  const violations=await page.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})));
  expect(violations).toEqual([]);
});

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
    await expect(card.getByRole('link')).toHaveCount(1);
    await expect(card.getByRole('link', { name: label, exact: true })).toHaveAttribute('href', destination);
    await expect(card.getByRole('link')).not.toHaveAttribute('target', '_blank');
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
      await expect(github).toHaveCSS('background-color', appearance === 'dark' ? 'rgb(36, 38, 41)' : 'rgb(255, 255, 255)');
      const heights = await links.getByRole('link').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().height));
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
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
  await expect(page.locator('.nav-links > .pill')).toBeVisible();
  await page.locator('#features').evaluate(el => { location.hash = el.id; });
  await expect.poll(() => page.locator('#features').evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(90);
  await page.locator('.contact .button').evaluate(el => { scrollTo(0, el.getBoundingClientRect().top + scrollY - 20); el.focus({ preventScroll: true }); });
  expect(await page.locator('.contact .button').evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(80);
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
    const action = page.locator('.nav-links > .pill');
    await expect(action).toBeVisible();
    const left = await page.locator('.nav-name').evaluate(el => el.getBoundingClientRect().left);
    await page.evaluate(() => scrollTo(0, 1500));
    await expect(action).toBeVisible();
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

test('baked glass surfaces preserve public actions, header geometry, and fallback', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const foreign = [];
  page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:8766/')) foreign.push(r.url()); });
  const ready = () => expect.poll(() => page.locator('html').evaluate(el => el.dataset.siteGlassReady === el.dataset.theme)).toBe(true);
  const paint = (locator, pseudo) => locator.evaluate((el, p) => ({
    bg: getComputedStyle(el).backgroundColor,
    image: getComputedStyle(el,p).borderImageSource,
    clip: getComputedStyle(el,p).clipPath,
    backingClip: getComputedStyle(el).backgroundClip,
    pointer: getComputedStyle(el,p).pointerEvents,
    shadow: getComputedStyle(el).boxShadow,
    filter: getComputedStyle(el).backdropFilter,
    position: getComputedStyle(el).position,
    opacity: Number(getComputedStyle(el,p).opacity),
    neutral: el.classList.contains('professional-pill'),
    contact: el.matches('.theme-portfolio:not(.app-site) .nav-links > .pill'),
    insetBacking: {bg:getComputedStyle(el,'::before').backgroundColor,filter:getComputedStyle(el,'::before').backdropFilter,pointer:getComputedStyle(el,'::before').pointerEvents,shadow:getComputedStyle(el,'::before').boxShadow,top:getComputedStyle(el,'::before').top,bottom:getComputedStyle(el,'::before').bottom},
  }), pseudo);
  for (const theme of ['light','dark']) {
    await page.emulateMedia({ colorScheme: theme });
    for (const route of ['/', '/renfo/', '/homestead/', '/iwatch/']) {
      await page.goto(route);
      await ready();
      for (const width of [1440,390,320,844,...(route==='/renfo/'?[811,797,799]:[])]) {
        await page.setViewportSize({ width, height: [844,811,797,799].includes(width)?390:900 });
        const action=page.locator('.nav-links > .pill').first();
        await page.evaluate(() => scrollTo(0,0));
        await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);
        const appearance=page.getByRole('button',{name:'Appearance',exact:true});
        expect(await appearance.evaluate(e=>getComputedStyle(e,'::before').backgroundImage)).toContain(theme+'-circle.webp');
        if(route==='/'&&width<=760){
          const navigation=page.getByRole('button',{name:'Navigation',exact:true});
          expect(await navigation.evaluate(e=>getComputedStyle(e,'::before').backgroundImage)).toContain(theme+'-circle.webp');
        }
        if (route !== '/') {
          const left=await page.locator('.nav-name').evaluate(el => el.getBoundingClientRect().left);
          await page.evaluate(() => scrollTo(0, 650));
          await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
          const header=await paint(page.locator('.nav-inner'),'::before');
          expect(header.bg).toBe('rgba(0, 0, 0, 0)');
          expect(header.image).toContain(theme+'-header-'+route.split('/')[1]+'.webp');
          expect(header.clip).toContain('round');
          expect(header.pointer).toBe('none');
          expect(header.shadow).toBe('none');
          expect(header.filter).toContain('blur');
          // Landscape removes the previous transform containing block. The
          // optical face must still be positioned against its own header.
          expect(header.position).toBe('relative');
          expect(await appearance.evaluate(e=>getComputedStyle(e,'::before').backgroundImage)).toContain(theme+'-circle.webp');
          expect(await appearance.evaluate(e=>getComputedStyle(e).boxShadow)).toBe('none');
          expect(await page.locator('.nav-name').evaluate(el => el.getBoundingClientRect().left)).toBeCloseTo(left,0);
        }
        for (const el of await page.locator('.button,.professional-pill,.nav-links > .pill').all()) {
          if (!(await el.isVisible())) continue;
          const p=await paint(el,'::after');
          if(p.neutral){expect(p.bg).not.toBe('rgba(0, 0, 0, 0)');expect(p.backingClip).toBe('content-box');expect(p.filter).toBe('none');expect(p.opacity).toBe(1);}
          else if(p.contact){expect(p.bg).toBe('rgba(0, 0, 0, 0)');expect(p.filter).toBe('none');expect(p.opacity).toBeLessThan(1);expect(p.insetBacking.bg).toBe('rgba(0, 0, 0, 0)');expect(p.insetBacking.filter).toContain('blur');expect(p.insetBacking.pointer).toBe('none');expect(p.insetBacking.shadow).toBe('none');expect(p.insetBacking.top).toBe('0px');expect(p.insetBacking.bottom).toBe('0px');}
          else{expect(p.bg).toBe('rgba(0, 0, 0, 0)');expect(p.filter).toContain('blur');expect(p.opacity).toBeLessThan(1);}
          expect(p.image).toContain('/icons/glass/v1/'+theme+'-');
          expect(p.pointer).toBe('none');
          expect(p.shadow).toBe('none');
          expect(await el.getAttribute('href')).toBeTruthy();
        }
        // Layout after rapid landscape/portrait transitions is asynchronous.
        // Require the settled viewport's exact width, with diagnostics on failure.
        await expect.poll(() => page.evaluate(() => ({
          width: innerWidth, overflow: Math.max(0,document.documentElement.scrollWidth-innerWidth),
          diagnostic:document.documentElement.scrollWidth>innerWidth?(() => {
            const h=document.querySelector('.nav-inner'), p=getComputedStyle(h,'::before');
            return {header:h.getBoundingClientRect().toJSON(),position:getComputedStyle(h).position,transform:getComputedStyle(h).transform,face:{width:p.width,left:p.left,right:p.right,content:p.content},bodyWidth:document.body.scrollWidth};
          })():null
        })).then(x=>{if(x.overflow)console.log('Optical layout overflow:',JSON.stringify({route,theme,width,...x}));return x.overflow}), {message:route+' '+theme+' '+width+'px must not overflow after resize'}).toBe(0);
        expect(await page.locator('canvas').count()).toBe(0);
        if(width===1440||width===390) {
          await page.screenshot({path:'.codex-previews/'+testInfo.project.name+'-glass-'+theme+'-'+(route.split('/')[1]||'portfolio')+'-'+width+'.png'});
          if(route==='/') {
            await page.locator('.professional-links').scrollIntoViewIfNeeded();
            await page.screenshot({path:'.codex-previews/'+testInfo.project.name+'-glass-'+theme+'-professional-'+width+'.png'});
          }
        }
      }
    }
  }
  expect(foreign).toEqual([]);
  await page.route(/\/icons\/glass\/v1\/[^/]+\.webp(?:\?.*)?$/,route=>route.abort());
  await page.goto('/renfo/');
  await page.evaluate(() => scrollTo(0,650));
  await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
  await expect(page.locator('html')).not.toHaveAttribute('data-site-glass-ready',/./);
  const fallback=await paint(page.locator('.nav-inner'),'::before');
  const action=page.locator('.nav-links > .pill');await expect(action).toHaveCSS('color','rgb(255, 255, 255)');
  expect(fallback.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(fallback.image).toBe('none');
  await page.locator('.nav-links > .pill').focus();
  await expect(page.locator('.nav-links > .pill')).toBeFocused();
});

test('floating optical header stays inside its host in short landscape at fractional DPR', async ({ browser }) => {
  for (const [scale, formerWidth] of [[1,811],[1.25,797],[2,799]]) {
    const context=await browser.newContext({viewport:{width:formerWidth,height:390},deviceScaleFactor:scale,colorScheme:'light'});
    const page=await context.newPage();
    try {
      await page.goto('http://127.0.0.1:8766/renfo/');
      await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe('light');
      await page.evaluate(()=>scrollTo({top:650,behavior:'instant'}));
      await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
      for(const width of [formerWidth,844]){
        await page.setViewportSize({width,height:390});
        await expect.poll(()=>page.locator('.nav-inner').evaluate(h=>{const t=getComputedStyle(h).transform;return t==='none'||new DOMMatrix(t).isIdentity})).toBe(true);
        const face=await page.locator('.nav-inner').evaluate(h=>{
          const r=h.getBoundingClientRect(),p=getComputedStyle(h,'::before'),host=getComputedStyle(h);
          const px=v=>parseFloat(v);
          const w=px(p.width)+(p.boxSizing==='border-box'?0:px(p.borderLeftWidth)+px(p.borderRightWidth));
          const hi=px(p.height)+(p.boxSizing==='border-box'?0:px(p.borderTopWidth)+px(p.borderBottomWidth));
          return {hostWidth:r.width,hostHeight:r.height,faceWidth:w,faceHeight:hi,position:host.position,transform:host.transform,transformIdentity:host.transform==='none'||new DOMMatrix(host.transform).isIdentity,left:p.left,right:p.right,top:p.top,bottom:p.bottom,raster:p.borderImageSource};
        });
        expect(face.position).toBe('relative');
        expect(face.transformIdentity).toBe(true);
        expect(face.left).toBe('-1px');expect(face.right).toBe('-1px');
        expect(face.top).toBe('-1px');expect(face.bottom).toBe('-1px');
        expect(face.raster).toContain('light-header-renfo.webp');
        expect(Math.abs(face.faceWidth-face.hostWidth)).toBeLessThan(1);
        expect(Math.abs(face.faceHeight-face.hostHeight)).toBeLessThan(1);
        await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
        expect(await page.evaluate(()=>document.body.scrollWidth-innerWidth)).toBe(0);
      }
    } finally {await context.close()}
  }
});

test('public floating header transmits the actual changing backdrop with readable text', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  const capture=async()=>{
    const {data,info}=await sharp(await page.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const bounds=await page.locator('.nav-inner').evaluate(h=>{
      const r=h.getBoundingClientRect(),label=h.querySelector('.nav-name'),l=label.getBoundingClientRect();
      return {left:r.left,top:r.top,w:r.width,h:r.height,labelRight:l.right,fg:getComputedStyle(label).color.match(/[0-9.]+/g).slice(0,3).map(Number),opacity:getComputedStyle(h,'::before').opacity,filter:getComputedStyle(h).backdropFilter||getComputedStyle(h).webkitBackdropFilter};
    });
    const pixel=(x,y)=>[...data.subarray((Math.floor(y)*info.width+Math.floor(x))*info.channels,(Math.floor(y)*info.width+Math.floor(x))*info.channels+3)];
    return {middle:pixel(bounds.left+bounds.w/2,bounds.top+bounds.h/2),nearLabel:[pixel(bounds.labelRight-5,bounds.top+bounds.h/2-14),pixel(bounds.labelRight-5,bounds.top+bounds.h/2+14)],bounds};
  };
  for(const theme of ['light','dark']) for(const route of ['/renfo/','/homestead/','/iwatch/']){
    await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await page.setViewportSize({width:844,height:480});
    await page.goto(route);
    await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);
    await page.evaluate(()=>scrollTo({top:650,behavior:'instant'}));
    await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
    // Test-only synthetic public content directly behind the real floating nav.
    await page.evaluate(()=>{const d=document.createElement('div');d.id='header-test-backdrop';d.style.cssText='position:fixed;inset:0;background:#00c6ec;z-index:9;pointer-events:none';document.body.append(d)});
    const a=await capture();
    await page.locator('#header-test-backdrop').evaluate(d=>d.style.background='#ed297b');
    const b=await capture();
    const delta=Math.max(...a.middle.map((n,i)=>Math.abs(n-b.middle[i])));
    expect(delta,route+' '+theme+' actual underlying color reaches the optical face').toBeGreaterThan(20);
    for (const rgb of [...a.nearLabel,...b.nearLabel]) expect(contrast(a.bounds.fg,rgb),route+' '+theme+' colored background label contrast').toBeGreaterThanOrEqual(4.5);
    await page.locator('#header-test-backdrop').evaluate((d,c)=>d.style.background=c,theme==='dark'?'#ffffff':'#000000');
    const worst=await capture();
    for (const rgb of worst.nearLabel) expect(contrast(worst.bounds.fg,rgb),route+' '+theme+' worst-case label contrast').toBeGreaterThanOrEqual(4.5);
    expect(a.bounds.filter).toContain('blur');
    expect(Number(a.bounds.opacity)).toBeLessThan(1);
    console.log('Public header optics',JSON.stringify({route,theme,opacity:Number(a.bounds.opacity),transmittedColorDelta:delta,minContrast:Math.min(...[...a.nearLabel,...b.nearLabel,...worst.nearLabel].map(rgb=>contrast(a.bounds.fg,rgb)))}));
    await page.locator('#header-test-backdrop').evaluate(d=>d.remove());
    await page.screenshot({path:'.codex-previews/'+testInfo.project.name+'-translucent-'+theme+'-'+route.split('/')[1]+'.png'});
  }
  // Higher contrast must select the real solid fallback. A fresh query and
  // the browser's actual resume lifecycle are important: Firefox's dynamic
  // emulation can leave existing MediaQueryList objects and CSS stale.
  await page.emulateMedia({contrast:'more'});
  if(await page.evaluate(()=>matchMedia('(prefers-contrast: more)').matches)){
    const fallback=async()=>{
      await expect(page.locator('html')).toHaveAttribute('data-site-glass-quiet','');
      await expect(page.locator('html')).not.toHaveAttribute('data-site-glass-ready',/./);
      await page.evaluate(()=>{const d=document.createElement('div');d.id='header-test-backdrop';d.style.cssText='position:fixed;inset:0;background:#00c6ec;z-index:9;pointer-events:none';document.body.append(d)});
      for(const marker of ['dark',null]){
        await page.evaluate(value=>{if(value)document.documentElement.dataset.siteGlassReady=value;else delete document.documentElement.dataset.siteGlassReady},marker);
        await expect.poll(()=>page.locator('.nav-inner').evaluate(e=>({filter:getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter,face:getComputedStyle(e,'::before').content}))).toEqual({filter:'none',face:'none'});
        const color=await page.locator('.nav-inner').evaluate(e=>getComputedStyle(e).backgroundColor);
        expect(color).toMatch(/^rgb\(/);
        await page.locator('#header-test-backdrop').evaluate(d=>d.style.background='#00c6ec');
        const a=await capture();
        await page.locator('#header-test-backdrop').evaluate(d=>d.style.background='#ed297b');
        const b=await capture();
        expect(a.middle).toEqual(b.middle);
        for(const rgb of [...a.nearLabel,...b.nearLabel]) expect(contrast(a.bounds.fg,rgb)).toBeGreaterThanOrEqual(4.5);
      }
      await page.locator('#header-test-backdrop').evaluate(d=>d.remove());
    };
    // Test a resumed page whose existing media-query state may be stale.
    // Do not mutate the preference marker; the production focus handler
    // must read fresh system preference values and set it itself.
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await fallback();
    // Test a genuine initial navigation with the preference already set.
    await page.reload();
    await page.evaluate(()=>scrollTo({top:650,behavior:'instant'}));
    await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
    await fallback();
    // The ordinary optical face returns after leaving the quiet preference.
    await page.emulateMedia({contrast:'no-preference'});
    await page.reload();
    await page.evaluate(()=>scrollTo({top:650,behavior:'instant'}));
    await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
    await expect.poll(()=>page.locator('html').evaluate(e=>e.hasAttribute('data-site-glass-quiet'))).toBe(false);
    await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe('dark');
    expect((await capture()).bounds.filter).toContain('blur');
  }
});


test('public primary actions render genuine tinted optical depth and readable labels', async ({ page, browser }, testInfo) => {
  test.setTimeout(120000);
  const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  const materialRequests=[];const track=r=>{const u=new URL(r.url());if(/\/icons\/glass\/v1\/(?:light|dark)-primary-.*\.webp$/.test(u.pathname))materialRequests.push(u);};page.on('request',track);
  const surfaces=[['/','article.accent-renfo .button','primary-renfo'],['/','article.accent-homestead .button','primary-homestead'],['/','article.accent-iwatch .button','primary-iwatch'],['/','article.accent-reeve .button','primary-reeve'],['/','article.accent-dishfork .button','primary-dishfork'],['/','#contact .button','primary-brand'],...['renfo','homestead','iwatch'].flatMap(app=>[[`/${app}/`,'.button','primary-app-'+app],[`/${app}/`,'.nav-links > .pill','primary-app-'+app]])];
  for(const theme of ['light','dark'])for(const [width,dpr] of [[1440,1],[390,1],[390,2]]){
    const mobile=dpr===2?await browser.newContext({baseURL:testInfo.project.use.baseURL,viewport:{width,height:900},deviceScaleFactor:dpr}):null;
    const p=mobile?await mobile.newPage():page;
    if(mobile)p.on('request',track);
    try{
    await p.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await p.setViewportSize({width,height:900});
    let route=null;
    for(const [path,selector,material] of surfaces){
      if(path!==route){await p.goto(path);await expect.poll(()=>p.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);route=path;}
      const el=p.locator(selector).first();await el.scrollIntoViewIfNeeded();
      const actual=await el.evaluate(e=>({href:e.getAttribute('href'),color:getComputedStyle(e).color.match(/[0-9.]+/g).slice(0,3).map(Number),image:getComputedStyle(e,'::after').borderImageSource,shadow:getComputedStyle(e).boxShadow,old:e.getAttribute('style')}));
      expect(actual.href).toBeTruthy();expect(actual.image).toContain(`${theme}-${material}.webp?v=5`);expect(actual.color).toEqual([255,255,255]);expect(actual.shadow).toBe('none');
      // Temporarily hide only glyph paint, retaining geometry and actual CSS
      // optical face. Sample the real browser's label-safe region and rim.
      let data,info;try{await el.evaluate(e=>e.style.setProperty('color','transparent','important'));({data,info}=await sharp(await el.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true}));}finally{await el.evaluate((e,style)=>{if(style===null)e.removeAttribute('style');else e.setAttribute('style',style)},actual.old);}
      const pixel=(x,y)=>[...data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)];
      const mid=Math.floor(info.width/2),cy=Math.floor(info.height/2);
      const values=[];for(let y=cy-5*dpr;y<=cy+5*dpr;y++)for(let x=mid-5*dpr;x<=mid+5*dpr;x++)values.push(pixel(x,y));
      const body=values.reduce((a,v)=>a+lum(v),0)/values.length;
      let rim=0;for(let y=0;y<6*dpr;y++){const row=[];for(let x=mid-5*dpr;x<=mid+5*dpr;x++)row.push(lum(pixel(x,y)));rim=Math.max(rim,row.reduce((a,v)=>a+v,0)/row.length);}
      const depth=(rim+.05)/(body+.05),minimum=Math.min(...values.map(v=>contrast(actual.color,v)));
      // Retain the exact prior opaque material test on the unchanged optical
      // source. The normal face is now intentionally alpha-composited; its
      // real body/rim physics is verified separately over real backdrops.
      let opaque;try{await el.evaluate(e=>{e.style.setProperty('--site-primary-face-opacity','1','important');e.style.setProperty('background','var(--button)','important');e.style.setProperty('background-clip','content-box','important');e.style.setProperty('backdrop-filter','none','important');e.style.setProperty('-webkit-backdrop-filter','none','important');e.style.setProperty('color','transparent','important')});opaque=await sharp(await el.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true})}finally{await el.evaluate((e,style)=>style===null?e.removeAttribute('style'):e.setAttribute('style',style),actual.old)}
      const opPixel=(x,y)=>[...opaque.data.subarray((y*opaque.info.width+x)*opaque.info.channels,(y*opaque.info.width+x)*opaque.info.channels+3)];
      const opBody=[];for(let y=cy-5*dpr;y<=cy+5*dpr;y++)for(let x=mid-5*dpr;x<=mid+5*dpr;x++)opBody.push(opPixel(x,y));
      const opLum=opBody.reduce((a,v)=>a+lum(v),0)/opBody.length;let opRim=0;for(let y=0;y<6*dpr;y++){const row=[];for(let x=mid-5*dpr;x<=mid+5*dpr;x++)row.push(lum(opPixel(x,y)));opRim=Math.max(opRim,row.reduce((a,v)=>a+v,0)/row.length)}
      const opaqueDepth=(opRim+.05)/(opLum+.05);expect(opaqueDepth,`genuine opaque optical source ${theme} ${width} ${material}`).toBeGreaterThanOrEqual(theme==='dark'?1.25:1.8);
      const center=values.reduce((v,rgb)=>v.map((n,i)=>n+rgb[i]/values.length),[0,0,0]);
      if(theme==='dark'){
        const sat=(Math.max(...center)-Math.min(...center))/Math.max(...center);
        if(material.includes('renfo')){const opaqueCenter=opBody.reduce((n,rgb)=>n+rgb[0]/opBody.length,0);expect(opaqueCenter,material+' retains gold pigment').toBeGreaterThanOrEqual(50);expect(sat,material+' golden chroma').toBeGreaterThanOrEqual(.8);expect(center[0]).toBeGreaterThan(center[1]);expect(center[1]).toBeGreaterThan(center[2]);}
        else if(/brand|iwatch|homestead/.test(material))expect(sat,material+' clear blue/teal hue').toBeGreaterThanOrEqual(.72);
      }
      console.log('Primary optical paint',JSON.stringify({theme,width,dpr,material,selector,depth,minContrast:minimum}));
      expect(depth,`${theme} ${width} dpr${dpr} ${material} actual visible translucent rim`).toBeGreaterThan(1);
      expect(minimum,`${theme} ${width} dpr${dpr} ${material} label contrast`).toBeGreaterThanOrEqual(4.5);
      if(width===1440&&dpr===1){
       await el.hover();let hoverPaint;try{await el.evaluate(e=>e.style.setProperty('color','transparent','important'));hoverPaint=await sharp(await el.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true})}finally{await el.evaluate((e,style)=>style===null?e.removeAttribute('style'):e.setAttribute('style',style),actual.old)}
       const ho=(x,y)=>[...hoverPaint.data.subarray((y*hoverPaint.info.width+x)*hoverPaint.info.channels,(y*hoverPaint.info.width+x)*hoverPaint.info.channels+3)];const hover=[];for(let y=cy-5;y<=cy+5;y++)for(let x=mid-5;x<=mid+5;x++)hover.push(ho(x,y));
       expect(Math.min(...hover.map(v=>contrast(actual.color,v))),`actual ${theme} ${material} hovered label contrast`).toBeGreaterThanOrEqual(4.5);await p.mouse.move(0,0);
      }
    }
    }finally{if(mobile)await mobile.close();}
  }
  expect(new Set(materialRequests.map(u=>u.pathname)).size).toBe(18);
  expect(materialRequests.every(u=>u.search==='?v=5'),'preload and CSS must both bypass stale original primary assets').toBe(true);
});

test('app marketing header has proportional controls in normal and floating states', async ({ page }) => {
  test.setTimeout(120000);
  for(const theme of ['light','dark'])for(const route of ['/renfo/','/homestead/','/iwatch/']){
    await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await page.goto(route);await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);
    for(const [width,height] of [[1440,900],[390,900],[320,900],[844,390]]){
      await page.setViewportSize({width,height});
      let originalHeight,originalControlPositions;
      for(const floating of [false,true]){
        await page.evaluate(y=>scrollTo(0,y),floating?650:0);
        if(floating)await expect(page.locator('.nav')).toHaveClass(/nav-floating/);else await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);
        const geometry=await page.locator('.nav-inner').evaluate(h=>{const box=e=>{const r=e.getBoundingClientRect();return {h:r.height,w:r.width,cY:r.top+r.height/2,left:r.left,right:r.right,top:r.top,bottom:r.bottom}};const brand=h.querySelector('.nav-name .tile'),name=h.querySelector('.nav-name'),appearance=h.querySelector('.appearance-trigger'),action=h.querySelector('.nav-links > .pill');return {host:box(h),brand:box(brand),name:box(name),appearance:box(appearance),action:box(action),appearanceFace:getComputedStyle(appearance,'::before').backgroundImage,appearancePointer:getComputedStyle(appearance,'::before').pointerEvents,appearanceShadow:getComputedStyle(appearance).boxShadow,actionHref:action.getAttribute('href'),filter:getComputedStyle(h).backdropFilter,hostRadius:parseFloat(getComputedStyle(h).borderTopLeftRadius),faceClip:getComputedStyle(h,'::before').clipPath};});
        expect(geometry.action.h,`${route} ${theme} ${width}px App Store visible height`).toBeGreaterThanOrEqual(44);
        expect(geometry.appearance.h).toBeCloseTo(geometry.action.h,0);
        expect(geometry.appearance.w).toBeCloseTo(geometry.appearance.h,0);
        expect(geometry.brand.h/geometry.action.h).toBeGreaterThanOrEqual(.75);
        expect(geometry.brand.h/geometry.action.h).toBeLessThanOrEqual(.85);
        expect(geometry.brand.w).toBeCloseTo(geometry.brand.h,0);
        expect(geometry.name.h).toBeGreaterThanOrEqual(44);
        for(const target of [geometry.brand,geometry.appearance,geometry.action])expect(Math.abs(target.cY-geometry.host.cY)).toBeLessThan(1.1);
        expect(geometry.appearance.right).toBeLessThanOrEqual(geometry.action.left);
        expect(geometry.name.right).toBeLessThanOrEqual(geometry.appearance.left);
        expect(geometry.actionHref).toContain('https://apps.apple.com/');
        expect(geometry.appearanceFace).toContain(theme+'-circle.webp');expect(geometry.appearancePointer).toBe('none');expect(geometry.appearanceShadow).toBe('none');
        if(!floating){originalHeight=geometry.host.h;originalControlPositions=[geometry.brand.left,geometry.action.right,geometry.appearance.left];}
        else{expect(geometry.host.h).toBeCloseTo(originalHeight,0);const gaps=[geometry.action.top-geometry.host.top,geometry.host.bottom-geometry.action.bottom,geometry.host.right-geometry.action.right,geometry.brand.left-geometry.host.left];for(const gap of gaps)expect(gap).toBeGreaterThanOrEqual(4);expect(Math.max(...gaps)-Math.min(...gaps),'floating edge insets match actual visible controls').toBeLessThanOrEqual(1.1);for(const [i,x] of [geometry.brand.left,geometry.action.right,geometry.appearance.left].entries())expect(Math.abs(x-originalControlPositions[i]),'controls retain horizontal alignment').toBeLessThanOrEqual(1.1);expect(geometry.filter).toContain('blur');expect(geometry.hostRadius).toBeGreaterThanOrEqual(geometry.host.h/2);expect(geometry.faceClip).toMatch(/round (?:[3-9][0-9]|[1-9][0-9]{2,})px/);}
        expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
      }
    }
  }
});


test('white primary foreground remains readable without optical assets and in quiet mode',async({page})=>{
 const lum=rgb=>rgb.match(/[0-9.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
 for(const theme of ['light','dark'])for(const mode of ['missing','quiet']){
  await page.emulateMedia({colorScheme:theme,contrast:mode==='quiet'?'more':'no-preference'});
  if(mode==='missing')await page.route(/\/icons\/glass\/v1\/[^/]+\.webp(?:\?.*)?$/,r=>r.abort());else await page.unroute(/\/icons\/glass\/v1\/[^/]+\.webp(?:\?.*)?$/);
  for(const route of ['/','/renfo/','/homestead/','/iwatch/']){
   await page.goto(route);await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBeNull();
   for(const el of await page.locator('.button,.nav-links > .pill').all()){
    if(!await el.isVisible())continue;
    const c=await el.evaluate(e=>({fg:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor,face:getComputedStyle(e,'::after').content,href:e.getAttribute('href')}));expect(c.fg).toBe('rgb(255, 255, 255)');expect(c.face).toBe('none');expect(c.href).toBeTruthy();expect(1.05/(lum(c.bg)+.05)).toBeGreaterThanOrEqual(4.5);
   }
   if(route==='/'){const contact=page.locator('.nav-links > .pill');const backing=await contact.evaluate(e=>{const b=getComputedStyle(e,'::before');return {bg:b.backgroundColor,filter:b.backdropFilter||b.webkitBackdropFilter}});expect(backing.bg).toBe('rgba(0, 0, 0, 0)');expect(backing.filter).toBe('none');}
   if(route!=='/'){await page.evaluate(()=>scrollTo(0,650));await expect(page.locator('.nav')).toHaveClass(/nav-floating/);expect(await page.getByRole('button',{name:'Appearance',exact:true}).evaluate(e=>getComputedStyle(e,'::before').content)).toBe('none');}
  }
 }
});


test('Portfolio header Contact and Appearance share 40px visual faces with full targets',async({page})=>{
 for(const theme of ['light','dark'])for(const width of [1440,800,390,320]){
  await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});await page.setViewportSize({width,height:900});await page.goto('/');
  await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);
  const p=await page.locator('.nav-inner').evaluate(h=>{
   const bounds=e=>{const r=e.getBoundingClientRect();return {height:r.height,width:r.width,left:r.left,right:r.right,cy:r.y+r.height/2}};
   const a=h.querySelector('.appearance-trigger'),c=h.querySelector('.nav-links > .pill');
   const face=(e,pseudo)=>{const p=getComputedStyle(e,pseudo),n=v=>parseFloat(v);return n(p.height)+(p.boxSizing==='border-box'?0:n(p.borderTopWidth)+n(p.borderBottomWidth))};
   return {appearance:bounds(a),contact:bounds(c),appearanceFace:face(a,'::before'),contactFace:face(c,'::after'),plain:[...h.querySelectorAll('.nav-links > a:not(.pill)')].filter(e=>e.getClientRects().length).map(e=>({face:getComputedStyle(e,'::after').content,background:getComputedStyle(e).backgroundColor})),visible:c.getClientRects().length>0};
  });
  expect(p.appearance.height).toBeGreaterThanOrEqual(44);expect(p.appearanceFace).toBeCloseTo(40,0);
  if(p.visible){expect(p.contact.height).toBeGreaterThanOrEqual(44);expect(p.contactFace).toBeCloseTo(40,0);expect(Math.abs(p.contact.cy-p.appearance.cy)).toBeLessThan(1);expect(p.appearance.right<=p.contact.left||p.contact.right<=p.appearance.left).toBe(true);}
  for(const q of p.plain){expect(q.face).toBe('none');expect(q.background).toBe('rgba(0, 0, 0, 0)')}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  const a=page.getByRole('button',{name:'Appearance',exact:true});await a.focus();await expect(a).toBeFocused();await a.press('Enter');await expect(page.locator('.appearance-menu')).toBeVisible();await page.keyboard.press('Escape');await expect(a).toBeFocused();
 }
});

test('light neutral Appearance glass is visibly distinct at actual header paint',async({page},testInfo)=>{
 const lum=rgb=>rgb.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
 for(const route of ['/','/renfo/','/homestead/','/iwatch/'])for(const width of [1440,390,844]){
  await page.setViewportSize({width,height:width===844?480:900});await page.goto(route);
  await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe('light');
  for(const floating of route==='/'?[false]:[false,true]){
   await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),floating?650:0);
   if(floating)await expect(page.locator('.nav')).toHaveClass(/nav-floating/);else await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const el=page.getByRole('button',{name:'Appearance',exact:true});
   const old=await el.getAttribute('style');let data,info;
   const face=await el.evaluate(e=>{const r=e.getBoundingClientRect(),p=getComputedStyle(e,'::before');return{x:r.x+parseFloat(p.left),y:r.y+parseFloat(p.top),w:parseFloat(p.width),h:parseFloat(p.height)}});
   try{await el.evaluate(e=>e.style.setProperty('color','transparent','important'));({data,info}=await sharp(await page.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true}));}finally{await el.evaluate((e,s)=>s===null?e.removeAttribute('style'):e.setAttribute('style',s),old)}
   const pixel=(x,y)=>[...data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)];
   const cx=face.x+face.w/2,cy=face.y+face.h/2,body=lum(pixel(Math.floor(cx),Math.floor(cy))),rim=[];
   // Use exact viewport coordinates, not locator screenshots whose rounded
   // clip can shift a subpixel-positioned 40px face by a full pixel. Sample
   // the visible upper shader arc. Require source alpha >= 86% so unrelated
   // bright page pixels outside the glass cannot fake a highlight.
   const raw=await sharp('public/icons/glass/v1/light-circle.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true});
   for(let y=Math.floor(face.y);y<Math.ceil(cy);y++)for(let x=Math.floor(face.x);x<Math.ceil(face.x+face.w);x++){
    const nx=(x+.5-face.x)/face.w,ny=(y+.5-face.y)/face.h,d=Math.hypot(nx-.5,ny-.5);
    if(nx<0||nx>=1||ny<0||ny>=1||d<.39||d>.5||ny>.3)continue;
    const sx=Math.floor(nx*raw.info.width),sy=Math.floor(ny*raw.info.height);
    if(raw.data[(sy*raw.info.width+sx)*4+3]<220)continue;
    rim.push(lum(pixel(x,y)));
   }
   expect(rim.length,route+' actual painted optical arc samples').toBeGreaterThan(8);
   rim.sort((a,b)=>b-a);
   const highlight=rim.slice(0,3).reduce((a,b)=>a+b,0)/3;
   const ratio=(highlight+.05)/(body+.05);console.log('Light neutral optical paint',JSON.stringify({route,width,floating,body,ratio,samples:rim.length}));
   expect(ratio,route+' visible light neutral rim').toBeGreaterThanOrEqual(1.13);
   expect(body,route+' less washed-out optical body').toBeLessThan(.88);
   if(width===390)await page.screenshot({path:'.codex-previews/'+testInfo.project.name+'-light-refined-'+(route.split('/')[1]||'portfolio')+'-'+floating+'.png'});
  }
 }
});


test('public primary glass transmits real underlying color without losing white-label contrast',async({page},testInfo)=>{
 test.setTimeout(180000);
 const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
 const controls=[['/','#contact .button','brand'],['/','article.accent-renfo .button','gold'],['/','article.accent-iwatch .button','blue'],['/','article.accent-homestead .button','teal'],['/','article.accent-reeve .button','teal'],['/','article.accent-dishfork .button','warm'],['/renfo/','.nav-links > .pill','gold'],['/iwatch/','.nav-links > .pill','blue'],['/homestead/','.nav-links > .pill','teal']];
 const paint=async(el)=>{
   const original=await el.evaluate(e=>({fg:getComputedStyle(e).color,face:getComputedStyle(e,'::after').borderImageSource,opacity:Number(getComputedStyle(e,'::after').opacity),bg:getComputedStyle(e).backgroundColor,filter:getComputedStyle(e).backdropFilter||getComputedStyle(e).webkitBackdropFilter,shadow:getComputedStyle(e).boxShadow,style:e.getAttribute('style')}));
   let data,info;try{await el.evaluate(e=>e.style.setProperty('color','transparent','important'));({data,info}=await sharp(await el.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true}));}finally{await el.evaluate((e,style)=>style===null?e.removeAttribute('style'):e.setAttribute('style',style),original.style)}
   const pixel=(x,y)=>[...data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)];
   const cx=Math.floor(info.width/2),cy=Math.floor(info.height/2),samples=[];for(let y=cy-5;y<=cy+5;y++)for(let x=cx-5;x<=cx+5;x++)samples.push(pixel(x,y));
   const center=samples.reduce((a,rgb)=>a.map((n,i)=>n+rgb[i]/samples.length),[0,0,0]);
   const rimRows=[];for(let y=0;y<6;y++){const row=[];for(let x=cx-5;x<=cx+5;x++)row.push(pixel(x,y));rimRows.push(row.reduce((a,rgb)=>a.map((n,i)=>n+rgb[i]/row.length),[0,0,0]))}
   return {...original,center,rimRows,minContrast:Math.min(...samples.map(rgb=>1.05/(lum(rgb)+.05)))}
 };
 for(const theme of ['light','dark'])for(const width of [1440,390]){
  await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});await page.setViewportSize({width,height:900});
  for(const [route,selector,accent] of controls){
   await page.goto(route);await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);const el=page.locator(selector).first();await el.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
   const parent=await el.evaluate(e=>({style:e.parentElement.getAttribute('style')}));
   const samples=[];
   try{
    for(const backdrop of ['#00c6ec','#ed297b','#ffffff','#000000']){
     await el.evaluate((e,c)=>e.parentElement.style.setProperty('background',c,'important'),backdrop);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     const a=await paint(el);expect(a.fg).toBe('rgb(255, 255, 255)');expect(a.bg).toBe('rgba(0, 0, 0, 0)');expect(a.filter).toContain('blur');expect(a.opacity).toBeLessThan(1);expect(a.shadow).toBe('none');expect(a.face).toContain('primary-');expect(a.minContrast,theme+' '+route+' '+backdrop+' white label').toBeGreaterThanOrEqual(4.5);samples.push(a);
     if(backdrop==='#ffffff'||backdrop==='#000000'){
      let opaque,backing;
      try{await el.evaluate(e=>e.style.setProperty('--site-primary-face-opacity','1','important'));opaque=await paint(el);await el.evaluate(e=>e.style.setProperty('--site-primary-face-opacity','0','important'));backing=await paint(el);}
      finally{await el.evaluate(e=>e.style.removeProperty('--site-primary-face-opacity'))}
      // Actual RGB alpha equation for body AND every genuine upper optical row.
      const expected=(o,b)=>o.map((v,i)=>a.opacity*v+(1-a.opacity)*b[i]);
      const error=(actual,pred)=>Math.max(...actual.map((v,i)=>Math.abs(v-pred[i])));
      expect(error(a.center,expected(opaque.center,backing.center)),'actual body alpha composite').toBeLessThanOrEqual(4);
      for(let i=0;i<a.rimRows.length;i++)expect(error(a.rimRows[i],expected(opaque.rimRows[i],backing.rimRows[i])),'actual optical rim alpha composite').toBeLessThanOrEqual(5);
      if(backdrop==='#000000'){const source=Math.max(...opaque.rimRows.map(lum))-lum(opaque.center),composed=Math.max(...a.rimRows.map(lum))-lum(a.center);expect(source,'actual opaque source has genuine directional rim').toBeGreaterThan(.04);expect(composed,'translucent retains optical rim').toBeGreaterThan(0);}
     }
     if(backdrop==='#ffffff'&&width===1440){await el.hover();const hovered=await paint(el);expect(hovered.minContrast,'white label on brightest hovered surface').toBeGreaterThanOrEqual(4.5);await page.mouse.move(0,0)}
    }
    const delta=Math.max(...samples[0].center.map((v,i)=>Math.abs(v-samples[1].center[i]))),range=Math.max(...samples[2].center.map((v,i)=>Math.abs(v-samples[3].center[i])));
    console.log('Public tinted transmission',JSON.stringify({theme,width,route,accent,faceOpacity:samples[0].opacity,delta,range,minContrast:Math.min(...samples.map(x=>x.minContrast)),white:samples[2].center,black:samples[3].center}));
    expect(delta,'underlying cyan/magenta reaches actual central tinted surface').toBeGreaterThanOrEqual(theme==='dark'?60:65);
    expect(range,'underlying black/white reaches actual central tinted surface').toBeGreaterThanOrEqual(theme==='dark'?64:70);
    const base=samples[3].center;expect((Math.max(...base)-Math.min(...base))/Math.max(...base),'brand chroma remains through one translucent face').toBeGreaterThanOrEqual(.48);
    if(theme==='dark'&&accent==='gold'){expect(base[0]).toBeGreaterThan(base[1]);expect(base[1]).toBeGreaterThan(base[2]);}
    if(width===390&&route!=='/')await page.screenshot({path:'.codex-previews/'+testInfo.project.name+'-tinted-'+theme+'-'+route.split('/')[1]+'.png'});
   }finally{await el.evaluate((e,s)=>s===null?e.parentElement.removeAttribute('style'):e.parentElement.setAttribute('style',s),parent.style)}
  }
 }
});

test('Portfolio Contact clips its tinted backing to the 40px optical face without losing its full target',async({browser,baseURL})=>{
 test.setTimeout(120000);
 const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
 for(const theme of ['light','dark'])for(const dpr of [1,2]){
  const context=await browser.newContext({baseURL,viewport:{width:1440,height:900},deviceScaleFactor:dpr,colorScheme:theme,reducedMotion:'reduce'});
  try{
   const page=await context.newPage();await page.goto('/');await expect.poll(()=>page.locator('html').getAttribute('data-site-glass-ready')).toBe(theme);
   const contact=page.locator('.nav-links > .pill');await expect(contact).toBeVisible();await page.mouse.move(0,0);
   const geometry=await contact.evaluate(e=>{const r=e.getBoundingClientRect(),cs=getComputedStyle(e),face=getComputedStyle(e,'::after'),backing=getComputedStyle(e,'::before');return {x:r.x,y:r.y,w:r.width,h:r.height,borderTop:parseFloat(cs.borderTopWidth),borderBottom:parseFloat(cs.borderBottomWidth),faceTop:parseFloat(face.top),faceBottom:parseFloat(face.bottom),backingTop:parseFloat(backing.top),backingBottom:parseFloat(backing.bottom),faceLeft:face.left,faceRight:face.right,backingLeft:backing.left,backingRight:backing.right,href:e.getAttribute('href')}});
   expect(geometry.h).toBe(44);expect(geometry.borderTop+geometry.borderBottom).toBe(4);expect(geometry.faceTop).toBe(0);expect(geometry.faceBottom).toBe(0);expect(geometry.href).toBe('#contact');
   const original=await contact.evaluate(e=>({self:e.getAttribute('style'),parent:e.parentElement.getAttribute('style')}));
   const paint=async()=>sharp(await page.screenshot({animations:'disabled'})).removeAlpha().raw().toBuffer({resolveWithObject:true});
   const pixel=(shot,x,y)=>[...shot.data.subarray((y*shot.info.width+x)*shot.info.channels,(y*shot.info.width+x)*shot.info.channels+3)];
   const cx=Math.floor((geometry.x+geometry.w/2)*dpr),cy=Math.floor((geometry.y+geometry.h/2)*dpr);
   const mean=(shot,x,y)=>Array.from({length:3},(_,j)=>Array.from({length:11},(_,k)=>pixel(shot,x+k-5,y)[j]).reduce((a,b)=>a+b)/11);
   const maxDelta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
   const samples=[];
   try{
    await contact.evaluate(e=>e.style.setProperty('color','transparent','important'));
    for(const backdrop of ['#00c6ec','#ed297b','#ffffff','#000000']){
     await contact.evaluate((e,c)=>e.parentElement.style.setProperty('background',c,'important'),backdrop);
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     const painted=await paint();
     await contact.evaluate(e=>e.style.setProperty('visibility','hidden','important'));const baseline=await paint();await contact.evaluate(e=>e.style.removeProperty('visibility'));
     // Sample the middle of the top/bottom 2px hit-only inset, away from
     // antialiased corners. It must equal the page behind the control.
     const upper=Math.floor((geometry.y+.5)*dpr),lower=Math.floor((geometry.y+geometry.h-.5)*dpr);
     const topDelta=maxDelta(mean(painted,cx,upper),mean(baseline,cx,upper)),bottomDelta=maxDelta(mean(painted,cx,lower),mean(baseline,cx,lower));
     console.log('Contact hit-only edge',JSON.stringify({theme,dpr,backdrop,topDelta,bottomDelta}));
     expect(topDelta,'no painted charcoal backing above the optical face').toBeLessThanOrEqual(3);
     expect(bottomDelta,'no painted charcoal backing below the optical face').toBeLessThanOrEqual(3);
     const body=[];for(let y=cy-5;y<=cy+5;y++)for(let x=cx-5;x<=cx+5;x++)body.push(pixel(painted,x,y));
     const center=body.reduce((a,rgb)=>a.map((n,i)=>n+rgb[i]/body.length),[0,0,0]);
     const contrast=Math.min(...body.map(rgb=>1.05/(lum(rgb)+.05)));console.log('Contact optical body',JSON.stringify({theme,dpr,backdrop,contrast,center}));
     expect(contrast,'white label contrast on actual Contact optical face').toBeGreaterThanOrEqual(4.5);
     samples.push(center);
    }
    console.log('Contact transmitted color',JSON.stringify({theme,dpr,chroma:maxDelta(samples[0],samples[1]),range:maxDelta(samples[2],samples[3])}));
    expect(maxDelta(samples[0],samples[1]),'cyan/magenta transmitted through Contact').toBeGreaterThanOrEqual(theme==='dark'?60:65);
    expect(maxDelta(samples[2],samples[3]),'white/black transmitted through Contact').toBeGreaterThanOrEqual(theme==='dark'?64:70);
    const material=await contact.evaluate(e=>{const c=getComputedStyle(e),b=getComputedStyle(e,'::before'),f=getComputedStyle(e,'::after');return{hostBackground:c.backgroundColor,hostFilter:c.backdropFilter||c.webkitBackdropFilter,backingBackground:b.backgroundColor,backingFilter:b.backdropFilter||b.webkitBackdropFilter,backingShadow:b.boxShadow,face:f.borderImageSource,faceOpacity:Number(f.opacity),shadow:c.boxShadow,fg:c.color,faceTop:f.top,faceBottom:f.bottom,faceLeft:f.left,faceRight:f.right,backingTop:b.top,backingBottom:b.bottom,backingLeft:b.left,backingRight:b.right,faceClip:f.clipPath,backingRadius:b.borderTopLeftRadius}});
    expect(material.hostBackground).toBe('rgba(0, 0, 0, 0)');expect(material.hostFilter).toBe('none');expect(material.backingBackground).toBe('rgba(0, 0, 0, 0)');expect(material.backingFilter).toContain('blur');expect(material.backingShadow).toBe('none');expect(material.shadow).toBe('none');expect(material.face).toContain(theme+'-primary-brand.webp');expect(material.faceOpacity).toBeLessThan(1);
    for(const k of ['Top','Bottom','Left','Right'])expect(material['face'+k]).toBe(material['backing'+k]);
   }finally{await contact.evaluate((e,s)=>{s.self===null?e.removeAttribute('style'):e.setAttribute('style',s.self);s.parent===null?e.parentElement.removeAttribute('style'):e.parentElement.setAttribute('style',s.parent)},original)}
   expect(await contact.evaluate(e=>getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
   await contact.focus();await expect(contact).toBeFocused();
   const hit=await contact.evaluate(e=>{const r=e.getBoundingClientRect();return [r.y+.5,r.y+r.height-.5].every(y=>document.elementFromPoint(r.x+r.width/2,y)?.closest('a')===e)});
   expect(hit,'both unpainted hit-only edges remain native link targets').toBe(true);
   await contact.press('Enter');await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('#contact');
  }finally{await context.close()}
 }
});
