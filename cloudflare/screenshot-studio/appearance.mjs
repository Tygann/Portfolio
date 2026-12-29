// Adapted from Portfolio's existing appearance-init.js and theme-toggle.js.
// This static script stores one cosmetic preference only; no network or auth.
export const appearanceScript = `(() => {
  const system = matchMedia('(prefers-color-scheme: dark)');
  let mode = 'auto';
  try { mode = localStorage.getItem('theme') || 'auto'; } catch {}
  if (!['auto','light','dark'].includes(mode)) mode = 'auto';
  const svg = body => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+body+'</svg>';
  const options = [
    { mode:'auto', label:'Auto', icon:svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>') },
    { mode:'light', label:'Light', icon:svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>') },
    { mode:'dark', label:'Dark', icon:svg('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>') },
  ];
  let trigger, buttons=[];
  function apply() {
    document.documentElement.dataset.theme = mode === 'auto' ? (system.matches?'dark':'light') : mode;
    if(trigger){trigger.innerHTML=options.find(option=>option.mode===mode).icon;buttons.forEach((button,i)=>button.setAttribute('aria-checked',options[i].mode===mode));}
  }
  window.studioAppearance={get mode(){return mode},setMode(next){if(!['auto','light','dark'].includes(next))return;mode=next;try{localStorage.setItem('theme', mode)}catch{}apply()}};
  apply();
  system.addEventListener('change',()=>{if(mode==='auto')apply()});
  document.addEventListener('DOMContentLoaded',()=>{
    const host=document.querySelector('.appearance-host');if(!host||document.getElementById('studioScene'))return;
    const picker=document.createElement('div');picker.className='appearance';
    trigger=document.createElement('button');trigger.type='button';trigger.className='appearance-trigger';trigger.setAttribute('aria-label','Appearance');trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls','appearance-menu');trigger.title='Appearance';
    const menu=document.createElement('div');menu.id='appearance-menu';menu.className='appearance-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Appearance');menu.hidden=true;
    function close(focus=false){menu.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus({preventScroll:true})}
    function open(index=options.findIndex(option=>option.mode===mode)){document.dispatchEvent(new Event('site-appearance-open'));menu.hidden=false;trigger.setAttribute('aria-expanded','true');buttons[index].focus({preventScroll:true})}
    buttons=options.map(option=>{const button=document.createElement('button');button.type='button';button.setAttribute('role','menuitemradio');button.tabIndex=-1;button.innerHTML='<span class="appearance-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4 10-10"/></svg></span>'+option.icon+'<span>'+option.label+'</span>';button.addEventListener('click',()=>{mode=option.mode;try {localStorage.setItem('theme', mode)} catch {}apply();close(true)});menu.append(button);return button});
    trigger.addEventListener('click',()=>menu.hidden?open():close());
    trigger.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();open(event.key==='ArrowDown'?0:buttons.length-1)}});
    menu.addEventListener('keydown',event=>{const index=buttons.indexOf(document.activeElement);if(event.key==='Escape'){event.preventDefault();close(true)}if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next].focus({preventScroll:true})}});
    document.addEventListener('click',event=>{if(!picker.contains(event.target))close()});document.addEventListener('site-navigation-open',()=>close());picker.addEventListener('keydown',event=>{if(event.key==='Tab')setTimeout(()=>{if(!picker.contains(document.activeElement))close()},0)});
    picker.append(trigger,menu);host.append(picker);apply();
  },{once:true});
})();`;
export const appearanceHash = 'sha256-J/QZEK18OWk9/L8L7IdSoOA8QU+XSHOeW7r85A1F7uA=';
export const appearanceStyles = `
.appearance-host{flex:none}.appearance{position:relative;flex-shrink:0}.appearance-trigger{display:flex;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--text);cursor:pointer;transition:background-color 160ms ease,color 160ms ease,filter 160ms ease,transform 160ms ease}.appearance .appearance-trigger:hover:not(:disabled){background:transparent;color:var(--text)}.appearance-trigger:active{transform:scale(.97);filter:brightness(.94)}.appearance-trigger svg{width:18px;height:18px;stroke-width:1.75}.appearance-menu{position:absolute;top:calc(100% + 10px);right:0;z-index:20;min-width:140px;padding:6px;border-radius:var(--radius-menu,16px);border:1px solid var(--hairline);background:var(--bg);box-shadow:0 12px 32px rgba(0,0,0,.18);background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:saturate(150%) blur(24px);-webkit-backdrop-filter:saturate(150%) blur(24px)}.appearance-menu[hidden]{display:none}.appearance-menu button{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;min-height:44px;padding:10px;border:0;border-radius:var(--radius-control,8px);font:inherit;font-size:.875rem;background:transparent;color:var(--text);cursor:pointer;text-align:left}.appearance-menu button:active,.appearance-menu button:focus-visible{background:var(--card)}.appearance-menu button:hover:not(:disabled){background:transparent}.appearance-check{width:14px;flex-shrink:0;text-align:center;visibility:hidden}.appearance-check svg{display:block;width:14px;height:14px}.appearance-menu button[aria-checked=true] .appearance-check{visibility:visible}.appearance-trigger:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
@media(hover:hover) and (pointer:fine){.appearance .appearance-trigger:hover:not(:disabled){color:var(--text-2);background:transparent}.appearance-menu button:hover:not(:disabled){background:var(--card)}}
@media(prefers-reduced-motion:reduce){.appearance-trigger{transition:none}.appearance-trigger:active{transform:none}}
@media(prefers-reduced-transparency:reduce){.appearance-menu{background:var(--bg);backdrop-filter:none;-webkit-backdrop-filter:none}}
`;
