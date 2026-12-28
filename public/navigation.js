// Mobile navigation uses ordinary links and a nonmodal disclosure.
(() => {
  const header = document.querySelector('.nav');
  const nav = header?.querySelector('.nav-links');
  if (!nav) return;
  const appPage = document.body.classList.contains('app-site');
  if (appPage) {
    // Observe the original header position while keeping its space in the layout.
    const marker = document.createElement('div');
    marker.setAttribute('aria-hidden', 'true');
    marker.style.cssText = 'height:1px;margin-bottom:-1px;pointer-events:none';
    header.before(marker);
    const observer = new IntersectionObserver(([entry]) => {
      header.classList.toggle('nav-floating', !entry.isIntersecting);
    }, { rootMargin: '56px 0px 0px 0px' });
    observer.observe(marker);
    // Keep keyboard-focused content clear of the persistent floating bar.
    document.addEventListener('focusin', event => {
      if (header.contains(event.target) || !event.target.closest('main') || event.target.matches('main')) return;
      const top = event.target.getBoundingClientRect().top;
      const clearance = header.getBoundingClientRect().bottom + 16;
      if (top < clearance) window.scrollBy({ top: top - clearance, behavior: 'instant' });
    });
  }
  if (appPage) {
    // App headers expose appearance and the primary action directly at every size.
    header.classList.add('nav-ready');
    return;
  }
  const links = [...nav.children].filter(element => element.tagName === 'A');
  if (!links.length) return;
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'navigation-toggle';
  trigger.setAttribute('aria-label', 'Navigation');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', 'mobile-navigation');
  trigger.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>';
  const panel = document.createElement('nav');
  panel.id = 'mobile-navigation';
  panel.className = 'navigation-panel';
  panel.setAttribute('aria-label', 'Site navigation');
  panel.hidden = true;
  links.forEach(link => {
    const copy = link.cloneNode(true);
    copy.removeAttribute('class');
    copy.removeAttribute('id');
    panel.append(copy);
  });
  function close(focus = false) {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (focus) trigger.focus();
  }
  trigger.addEventListener('click', () => {
    if (!panel.hidden) return close();
    document.dispatchEvent(new Event('site-navigation-open'));
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    panel.querySelector('a').focus();
  });
  panel.addEventListener('click', event => { if (event.target.closest('a')) setTimeout(() => close(), 0); });
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !panel.hidden) { event.preventDefault(); close(true); }
  });
  document.addEventListener('click', event => {
    if (!panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
  // Touch Safari can blur a focused link before delivering its click.
  // Dismiss keyboard focus departures after Tab, not during pointer focus changes.
  header.addEventListener('keydown', event => {
    if (event.key === 'Tab') setTimeout(() => {
      if (!panel.contains(document.activeElement) && document.activeElement !== trigger) close();
    }, 0);
  });
  document.addEventListener('site-appearance-open', () => close());
  const mobile = matchMedia('(max-width: 760px)');
  mobile.addEventListener('change', () => close());
  nav.append(trigger);
  header.append(panel);
  header.classList.add('nav-ready');
})();

// The portfolio greeting finishes independently of the pointer's hover state.
(() => {
  const memoji = document.querySelector('.theme-portfolio .hero .tile-me');
  if (!memoji) return;
  const image = memoji.querySelector('img');
  const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  memoji.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch' || !motion.matches || memoji.classList.contains('is-greeting')) return;
    memoji.classList.add('is-greeting');
  });
  const finish = event => {
    if (event.target === image && event.animationName === 'memoji-greeting') memoji.classList.remove('is-greeting');
  };
  memoji.addEventListener('animationend', finish);
  memoji.addEventListener('animationcancel', finish);
  motion.addEventListener('change', () => {
    if (!motion.matches) memoji.classList.remove('is-greeting');
  });
})();

// Fixed, locally baked optical faces. Fallback buttons stay usable when a
// theme asset fails, JS is disabled, or greater contrast is requested.
(() => {
  const root = document.documentElement;
  const body = document.body;
  const names = new Set(['circle']);
  const app = ['renfo', 'homestead', 'iwatch'].find(name => body.classList.contains('theme-' + name));
  if (app) {
    names.add('primary-app-' + app);
    if (body.classList.contains('app-site')) names.add('header-' + app);
  } else {
    names.add('primary-brand');
    for (const name of ['renfo', 'homestead', 'iwatch', 'reeve', 'dishfork'])
      if (document.querySelector('.accent-' + name + ' .button')) names.add('primary-' + name);
    if (document.querySelector('.professional-pill')) names.add('professional');
  }
  const queries = ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)', '(forced-colors: active)'];
  // Read the current preference, not a previously captured MediaQueryList.
  // A suspended page may resume before browser style/event caches catch up.
  const quiet = () => queries.some(q => matchMedia(q).matches);
  const syncQuiet = () => { const current = quiet(); root.toggleAttribute('data-site-glass-quiet', current); return current; };
  const scheme = () => root.dataset.theme === 'dark' ? 'dark' : 'light';
  const loading = new Map();
  let revision = 0;
  function preload(theme) {
    if (loading.has(theme)) return loading.get(theme);
    const promise = Promise.all([...names].map(name => {
      const img = new Image();
      // New primary shader faces use a versioned URL so an existing browser
      // cannot reuse the old inverse-tone material after an ordinary refresh.
      img.src = '/icons/glass/v1/' + theme + '-' + name + '.webp' + (name.startsWith('primary-')?'?v=5':name.startsWith('header-')||name==='circle'&&theme==='light'?'?v=2':'');
      return img.decode().then(() => img);
    })).catch(() => null);
    loading.set(theme, promise);
    return promise;
  }
  async function apply() {
    const rev = ++revision, theme = scheme();
    delete root.dataset.siteGlassReady;
    if (syncQuiet() || !CSS.supports('border-image-slice', 'fill 1')) return;
    if (await preload(theme) && rev === revision && scheme() === theme && !syncQuiet())
      root.dataset.siteGlassReady = theme;
  }
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  for (const query of queries) matchMedia(query).addEventListener('change', apply);
  // Reconcile on real resume/focus without polling or repainting unchanged glass.
  const resume = () => { if (quiet() !== root.hasAttribute('data-site-glass-quiet')) apply(); };
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  window.addEventListener('pageshow', apply);
  apply();
})();
