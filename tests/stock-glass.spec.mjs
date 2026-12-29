import {test,expect} from '@playwright/test';
const routes=['/','/iwatch/','/homestead/','/renfo/'];
// A request can arrive during reload while page.url() still describes a transient
// navigation. Always compare against the actual configured fixture origin.
function isExternalGlassKit(url,fixtureOrigin){const u=new URL(url);return ['http:','https:'].includes(u.protocol)&&u.origin!==fixtureOrigin&&u.pathname.includes('/glasskit/')}
for(const route of routes)for(const width of [320,390,1440]) test(`stock GlassKit ${route} ${width}px: correct links, theme, menus, no old optical requests`,async({page,browserName,baseURL})=>{
 const fixtureOrigin=new URL(baseURL).origin;
 expect(isExternalGlassKit(fixtureOrigin+'/glasskit/entry.js',fixtureOrigin)).toBe(false);expect(isExternalGlassKit('https://external.invalid/glasskit/entry.js',fixtureOrigin)).toBe(true);const otherPort=new URL('/glasskit/entry.js',fixtureOrigin);otherPort.port=otherPort.port==='8767'?'8768':'8767';expect(isExternalGlassKit(otherPort.href,fixtureOrigin)).toBe(true);
 const errors=[],old=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(u.pathname.includes('/glass/')||u.pathname.includes('/glass-material/'))old.push(u.pathname);if(isExternalGlassKit(r.url(),fixtureOrigin))external.push(r.url())});
 await page.setViewportSize({width,height:844});await page.goto(route);
 await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
 await expect(page.locator('#site-glass-root')).toHaveCount(1);
 await expect(page.locator('[data-stock-toolbar]')).toHaveCount(1);
 const measured=await page.evaluate(()=>[...document.querySelectorAll('[data-lg-toolbar],[data-lg-toolbar-item],button[data-stock-menu-trigger],button[data-stock-action]')].filter(e=>e.offsetWidth>0).map(e=>({type:e.hasAttribute('data-lg-toolbar')?'toolbar':e.hasAttribute('data-lg-toolbar-item')?'tool':e.hasAttribute('data-stock-menu-trigger')?'menu-trigger':'button',name:e.getAttribute('aria-label')||e.innerText.trim(),w:e.offsetWidth,h:e.offsetHeight,pad:getComputedStyle(e).padding,glyph:e.querySelector('svg[data-stock-neutral-glyph]')?.getBoundingClientRect().width,slot:e.getAttribute('data-stock-action')})));
 console.log('Contextual GlassKit product targets',route,width,measured);
 const touch=width<=760,grouped=route==='/'&&touch;
 expect(measured.filter(c=>c.type==='toolbar')).toHaveLength(grouped?1:0);
 expect(measured.filter(c=>c.type==='tool')).toHaveLength(grouped?2:0);
 expect(measured.filter(c=>c.type==='menu-trigger')).toHaveLength(grouped?0:1);
 for(const control of measured){if(control.type==='tool'){expect(control.w).toBeGreaterThanOrEqual(44);expect(control.h).toBe(44);expect(control.glyph).toBe(control.name==='Appearance'?20:23)}if(control.type==='menu-trigger'){expect(control.w).toBe(touch?44:36);expect(control.h).toBe(touch?44:36);expect(control.pad).toBe('0px');expect(control.glyph).toBe(20)}if(control.type==='button'){expect(control.h).toBe(control.slot==='content'||touch?44:36);expect(control.pad).toBe(control.slot==='content'?'0px 14px':touch?'0px 10px':'0px 14px')}if(control.type==='toolbar'){expect(control.pad).toBe('3px');expect(control.h).toBe(50)}}
 expect(await page.locator('html').evaluate(e=>e.style.getPropertyValue('--lg-button-height'))).toBe('');
 const header=page.locator('.nav');
 if(!grouped){const pair=measured.filter(c=>c.type==='menu-trigger'||c.type==='button'&&c.slot==='header');expect(pair).toHaveLength(2);expect(pair.map(c=>c.h)).toEqual([touch?44:36,touch?44:36]);}
 if(route==='/'){const professional=await page.locator('.professional-pill').evaluateAll(els=>els.filter(e=>e.offsetHeight).map(e=>e.offsetHeight));expect(professional.length).toBe(3);expect(professional.every(h=>h===44)).toBe(true);for(const c of measured.filter(x=>x.slot==='content'))expect(c.h).toBe(44)}

 if(route==='/'&&!touch){await expect(page.getByRole('link',{name:'Apps',exact:true})).toHaveCSS('font-size','14px');await expect(page.locator('button[data-stock-action=header] [data-stock-label]')).toHaveCSS('font-size','14px')}
 const trigger=page.getByRole('button',{name:'Appearance',exact:true});await expect(trigger).toHaveCount(1);
 const glyph=trigger.locator('svg[data-glasskit-appearance-glyph]');await expect(glyph).toHaveAttribute('data-mode','auto');await expect(glyph).toHaveAttribute('data-context','trigger');await expect(glyph).toHaveAttribute('viewBox','0 0 24 24');await trigger.click();
 const popup=page.getByRole('menu',{name:'Appearance',exact:true});await expect(popup).toBeVisible();
 await expect(popup).toHaveCSS('font-size','15px');
 await expect(popup.getByRole('menuitemradio',{name:'Auto'}).locator('svg path[data-auto-half]')).toHaveCSS('fill',/rgb/);
 for(const label of await popup.locator('[data-lg-menu-label]').all())expect(await label.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 await expect(popup.getByRole('menuitemradio')).toHaveCount(3);
 for(const row of await popup.getByRole('menuitemradio').all()){await expect(row).toHaveCSS('min-height','36px');expect(await row.evaluate(e=>e.offsetHeight)).toBe(36);const svg=row.locator('svg[data-marketing-menu-glyph]');await expect(svg).toHaveCSS('width','16px');await expect(svg).toHaveAttribute('data-glasskit-appearance-glyph','');await expect(svg).toHaveAttribute('data-context','menu');await expect(svg).toHaveAttribute('data-mode',(await row.innerText()).trim().toLowerCase());}
 expect(await popup.evaluate(e=>getComputedStyle(e).lineHeight)).toBe('20px');

 await expect.poll(async()=>{const m=await popup.boundingBox(),t=await trigger.boundingBox();return m&&t&&Math.abs(m.y-Math.max(8,t.y))<=4&&m.x<=t.x&&m.x+m.width>=t.x+t.width-1&&m.width<=156.5&&m.width>=155.5&&m.x>=0&&m.x+m.width<=width+1}).toBe(true);
 await page.getByRole('menuitemradio',{name:'Dark',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');await expect(glyph).toHaveAttribute('data-mode','dark');
 await trigger.click();await expect(page.getByRole('menuitemradio',{name:'Dark',exact:true})).toHaveAttribute('aria-checked','true');await page.keyboard.press('Escape');await expect(trigger).toBeFocused();
 await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');
 if(route==='/'&&width<=760){await page.getByRole('button',{name:'Navigation',exact:true}).click();const navPopup=page.getByRole('menu',{name:'Site navigation',exact:true});await expect(navPopup).toBeVisible();await expect.poll(async()=>{const m=await navPopup.boundingBox(),h=await header.boundingBox();return m&&h&&m.y>=h.y+h.height-1&&m.width<=192.5&&m.x>=0&&m.x+m.width<=width+1}).toBe(true);const nav=page.getByRole('menuitem',{name:'Apps',exact:true});await expect(nav).toHaveAttribute('href','#work');await nav.click();await expect.poll(()=>new URL(page.url()).hash).toBe('#work')}
 else {const expected=route==='/'?new URL('#contact',page.url()).href:/^https:\/\/apps.apple.com/;const action=page.locator('button[data-stock-action="header"]');await expect(action).toBeVisible();await expect(action).toHaveAttribute('data-stock-destination',expected)}
 const links=await page.locator('button[data-stock-action="content"]').all();expect(links.length).toBeGreaterThan(0);for(const l of links){await expect(l).toHaveAttribute('data-stock-destination',/./);expect(await l.evaluate(a=>a.tagName)).toBe('BUTTON')}
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 if(browserName==='chromium'){await expect.poll(()=>page.locator('[data-lg-entered]:not([data-lg-fallback])').count(),{timeout:30000}).toBeGreaterThan(0);expect(await page.evaluate(()=>performance.getEntriesByName('liquid-glass:first-present').length)).toBeGreaterThan(0)}
 expect(errors).toEqual([]);expect(old).toEqual([]);expect(external).toEqual([]);
});
test('shared mobile touch controls retain actual native tap behavior',async({browser})=>{const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});const page=await context.newPage();try{await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');const appearance=page.getByRole('button',{name:'Appearance',exact:true}),navigation=page.getByRole('button',{name:'Navigation',exact:true});// Firefox can return a fractional device-transformed bounding rectangle just below
 // its exact 44 CSS-pixel computed dimensions (e.g. 43.9998779296875).
 for(const target of [appearance,navigation]){await expect(target).toHaveCSS('min-width','44px');await expect(target).toHaveCSS('height','44px');const b=await target.boundingBox();expect(b.width).toBeGreaterThanOrEqual(44-0.001);expect(b.height).toBeGreaterThanOrEqual(44-0.001)}await expect(appearance.locator('svg[data-stock-neutral-glyph]')).toHaveCSS('width','20px');await appearance.tap();const menu=page.getByRole('menu',{name:'Appearance',exact:true});expect(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches)).toBe(true);await expect(menu).toHaveCSS('width','156px');await expect(menu).toHaveCSS('font-size','15px');await expect(menu.getByRole('menuitemradio')).toHaveCount(3);for(const r of await menu.getByRole('menuitemradio').all()){await expect(r).toHaveCSS('min-height','36px');expect(await r.evaluate(e=>e.offsetHeight)).toBe(36);await expect(r.locator('svg[data-marketing-menu-glyph]')).toHaveCSS('width','16px')}await page.getByRole('menuitemradio',{name:'Dark',exact:true}).tap();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');await navigation.tap();const navPopup=page.getByRole('menu',{name:'Site navigation',exact:true});const apps=navPopup.getByRole('menuitem',{name:'Apps',exact:true});await expect(apps).toHaveCSS('min-height','36px');expect(await apps.evaluate(e=>e.offsetHeight)).toBe(36);await apps.tap();await expect.poll(()=>new URL(page.url()).hash).toBe('#work');const explore=page.getByRole('button',{name:'Explore iWatch',exact:true});await expect(explore).toHaveCSS('min-height','44px');const b=await explore.boundingBox();expect(b.height).toBeGreaterThanOrEqual(44-0.001);await explore.tap();await expect(page).toHaveURL(/\/iwatch\/$/);await expect(page.getByRole('button',{name:'App Store',exact:true})).toHaveAttribute('data-stock-destination',/^https:\/\/apps.apple.com/)}finally{await context.close()}});
test('wide touch devices retain native standalone menu and button roles',async({browser})=>{
 const context=await browser.newContext({viewport:{width:1024,height:820},hasTouch:true});const page=await context.newPage();try{for(const route of routes){await page.goto(route);await expect(page.locator('html')).toHaveAttribute('data-stock-glass','mounted');const appearance=page.getByRole('button',{name:'Appearance',exact:true}),action=page.locator('button[data-stock-action=header]');await expect(appearance).toHaveAttribute('data-lg-button','');await expect(appearance).toHaveCSS('width','44px');await expect(appearance).toHaveCSS('height','44px');await expect(appearance.locator('svg[data-stock-neutral-glyph]')).toHaveCSS('width','20px');await expect(action).toHaveCSS('min-height','44px');expect(await action.evaluate(e=>e.offsetHeight)).toBe(44);expect(await appearance.evaluate(e=>e.offsetHeight)).toBe(44);await expect(page.getByRole('button',{name:'Navigation',exact:true})).toHaveCount(0)}}finally{await context.close()}
});
test('appearance menu recovers when the header switches between standalone and grouped',async({page})=>{
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 const appearance=page.getByRole('button',{name:'Appearance',exact:true}),menu=page.getByRole('menu',{name:'Appearance',exact:true});
 await expect(appearance).toHaveAttribute('data-stock-menu-trigger','');await appearance.click();await expect(menu).toBeVisible();
 await page.setViewportSize({width:390,height:844});await expect(menu).toBeHidden();await expect(appearance).toHaveAttribute('data-lg-toolbar-item','');await expect(page.getByRole('button',{name:'Navigation',exact:true})).toBeVisible();
 await appearance.click();await menu.getByRole('menuitemradio',{name:'Dark',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.setViewportSize({width:1440,height:900});await expect(appearance).toHaveAttribute('data-stock-menu-trigger','');await expect(page.getByRole('button',{name:'Navigation',exact:true})).toHaveCount(0);
 await appearance.focus();await page.keyboard.press('Enter');await expect(menu.getByRole('menuitemradio',{name:'Dark',exact:true})).toHaveAttribute('aria-checked','true');await page.keyboard.press('Escape');await expect(appearance).toBeFocused();
});
test('marketing remains real links without JavaScript or the GlassKit bundle',async({browser})=>{
 const context=await browser.newContext({javaScriptEnabled:false});const page=await context.newPage();
 for(const route of routes){await page.goto(route);const link=page.locator('.nav-links .pill');await expect(link).toBeVisible();await expect(link).toHaveAttribute('href',/./);await expect(page.locator('main a.button').first()).toHaveAttribute('href',/./)}
 await context.close();
});
test('failed stock loader leaves original semantic static CTA and no duplicate buttons',async({page})=>{
 await page.route('**/glasskit/entry.js*',route=>route.abort());await page.goto('/');
 await expect(page.getByRole('link',{name:'Contact',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Contact',exact:true})).toHaveAttribute('href','#contact');
 await expect(page.getByRole('button',{name:'Contact',exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Explore iWatch',exact:true})).toHaveAttribute('href','/iwatch/');
});
test('worker/engine failure retains stock fallback and native menu actions',async({page})=>{
 await page.route('**/glasskit/scene-*.js',route=>route.abort());await page.goto('/');const t=page.getByRole('button',{name:'Appearance'});await expect(t).toBeVisible();await t.click();await page.getByRole('menuitemradio',{name:'Light'}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','light');await expect(page.locator('button[data-stock-action="header"]')).toHaveAttribute('data-stock-destination',new URL('#contact',page.url()).href);
});

test('stock controls retain native exposure, reduced motion and original renderer defaults',async({page,browserName})=>{
 await page.goto('/');await page.emulateMedia({reducedMotion:'reduce'});
 const trigger=page.getByRole('button',{name:'Appearance',exact:true});await expect(trigger).toBeVisible();await expect(trigger).toHaveAttribute('data-lg-button','');
 await trigger.focus();await page.keyboard.press('Enter');await expect(page.getByRole('menuitemradio',{name:'Auto'})).toBeVisible();await page.keyboard.press('Escape');await expect(trigger).toBeFocused();
 const links=page.locator('button[data-stock-action]');for(const link of await links.all())expect(await link.evaluate(el=>el.querySelector('button,a')===null)).toBe(true);
 await expect(page.locator('[data-lg-toolbar]')).toHaveCount(0);
 const noOverrides=await page.locator('[data-lg-toolbar], [data-lg-toolbar-item], button[data-stock-menu-trigger], button[data-stock-action]').evaluateAll(els=>els.every(e=>!e.classList.contains('button')&&!e.classList.contains('pill')&&!e.classList.contains('appearance-trigger')));expect(noOverrides).toBe(true);
 if(browserName==='chromium')await expect.poll(()=>page.locator('[data-lg-entered]:not([data-lg-fallback])').count(),{timeout:30000}).toBeGreaterThan(0);
 await page.emulateMedia({forcedColors:'active'});await expect(trigger).toBeVisible();await expect(page.getByRole('link',{name:'GitHub',exact:true})).toBeVisible();
});
test('stock floating marketing header has real scene and its primary action survives interruption',async({page,browserName})=>{
 test.setTimeout(60000);await page.setViewportSize({width:844,height:600});await page.goto('/renfo/');await page.evaluate(()=>scrollTo(0,700));
 await expect(page.locator('.nav')).toHaveClass(/nav-floating/);
 const shell=page.locator('.nav-inner'),action=page.locator('button[data-stock-action="header"]');await expect(shell).toBeInViewport();await expect(action).toBeInViewport();await expect(action).toHaveAttribute('data-stock-destination',/^https:\/\/apps.apple.com/);
 if(browserName==='chromium')await expect.poll(()=>page.locator('.nav-inner[data-lg-entered]:not([data-lg-fallback])').count(),{timeout:30000}).toBeGreaterThan(0);
 await page.setViewportSize({width:390,height:844});await expect(action).toBeInViewport();await action.focus();await expect(action).toBeFocused();
 if(browserName==='chromium')await expect.poll(()=>page.locator('.nav-inner[data-lg-entered]:not([data-lg-fallback]) canvas').evaluateAll(cs=>cs.some(c=>c.width>1&&c.height>1)),{timeout:30000}).toBe(true);
 await page.evaluate(()=>scrollTo(0,0));await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);await expect(action).toBeInViewport();
});

test('short landscape keeps existing nonfixed header and recovers on portrait rotation',async({page})=>{
 await page.setViewportSize({width:844,height:390});await page.goto('/renfo/');
 const shell=page.locator('.nav-inner'),action=page.locator('button[data-stock-action="header"]'),trigger=page.getByRole('button',{name:'Appearance'});
 await expect(action).toBeInViewport();await trigger.click();await page.getByRole('menuitemradio',{name:'Dark'}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.evaluate(()=>scrollTo(0,700));await expect(page.locator('.nav')).toHaveClass(/nav-floating/);await expect(shell).not.toBeInViewport();
 const actual=await shell.evaluate(el=>({bottom:el.getBoundingClientRect().bottom,height:innerHeight,position:getComputedStyle(el.closest('.nav')).position,scrollY}));console.log('Short landscape viewport',actual);expect(actual.position).toBe('relative');expect(actual.bottom).toBeLessThan(0);expect(actual.scrollY).toBeGreaterThan(0);
 await page.setViewportSize({width:390,height:844});await expect(action).toBeInViewport();await action.focus();await expect(action).toBeFocused();
 await trigger.click();await page.getByRole('menuitemradio',{name:'Light'}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await page.evaluate(()=>scrollTo(0,0));await expect(page.locator('.nav')).not.toHaveClass(/nav-floating/);await expect(action).toBeInViewport();
});

test('stock primary actions navigate on actual click with no external delivery',async({page})=>{
 await page.goto('/');const contact=page.getByRole('button',{name:'Contact',exact:true});
 await contact.click();await expect.poll(()=>new URL(page.url()).hash).toBe('#contact');
 await page.goto('/');await page.getByRole('button',{name:'Explore iWatch'}).click();await expect(page).toHaveURL(/\/iwatch\/$/);
 let requested;const safeExternal=/^https:\/\/(?:apps\.apple\.com|renfo\.app|homesteadcontrol\.com|reevemoney\.com|dishfork\.com)(?:\/|$)/;
 await page.route(safeExternal,route=>{requested=route.request().url();return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Fixture destination</title>'})});
 for(const [route,label,expected] of [
  ['/','Explore Renfo','https://renfo.app/'], ['/','Explore Homestead','https://homesteadcontrol.com/'],
  ['/','Visit Reeve Money','https://reevemoney.com/'], ['/','Visit DishFork','https://dishfork.com/'],
  ['/iwatch/','App Store','https://apps.apple.com/us/app/iwatch-movies-shows/id6751505472'],
  ['/homestead/','App Store','https://apps.apple.com/us/app/homestead-home-assistant/id6771905390'],
  ['/renfo/','App Store','https://apps.apple.com/us/app/renfo/id6502414968']
 ]){await page.goto(route);requested=undefined;const action=page.getByRole('button',{name:label,exact:true});await expect(action).toHaveAttribute('data-lg-button','');await expect(action).toHaveAttribute('data-stock-destination',expected);await action.click();await expect.poll(()=>requested).toBe(expected);await expect(page).toHaveTitle('Fixture destination')}
});
