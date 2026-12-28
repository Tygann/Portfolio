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
