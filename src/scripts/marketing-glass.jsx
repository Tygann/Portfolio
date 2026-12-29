import React,{useEffect,useLayoutEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {GlassScene,GlassButton,GlassToolbar,GlassToolbarButton,GlassMenu,GlassMenuTrigger,GlassMenuPopup,GlassMenuItem,useGlassScene,preloadGlassEngine} from '@tygann/glasskit/react';
import {glassControlThemes,glassControlGlyphSizes,glassControlTypography,glassControlLayouts} from '@tygann/glasskit/theme';
import {GlassAppearanceGlyph} from '@tygann/glasskit/appearance';
import {validatedAction,accessibleStockTint} from './marketing-action.mjs';

preloadGlassEngine();

const header=document.querySelector('.nav'),nav=header?.querySelector('.nav-links');
const appPage=document.body.classList.contains('app-site');
const mobile=matchMedia('(max-width:760px)');
const touchLayout=matchMedia('(max-width:760px), (pointer:coarse)');
// Width chooses header composition; actual input capability chooses grouped tools.
// Keep 44px targets on mixed/unknown input devices where touch may be available.
const fineGroupInput=matchMedia('(pointer:fine)'),coarseGroupInput=matchMedia('(any-pointer:coarse)');
const needsTouchGroup=()=>!fineGroupInput.matches||coarseGroupInput.matches;
const OPTIONS=[['auto','Auto'],['light','Light'],['dark','Dark']];
function NavigationGlyph({touch}){const size=touch?glassControlGlyphSizes.touchToolbar:glassControlGlyphSizes.compactToolbar;return <svg data-stock-neutral-glyph="" viewBox="0 0 24 24" width={size} height={size} style={{width:size,height:size}} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>}
function linkProps(el){const p={href:el.getAttribute('href')};for(const name of ['target','download','rel','title','aria-label','aria-current','hreflang','type']){if(el.hasAttribute(name))p[name]=el.getAttribute(name)}return p}
function childrenOf(el){return Array.from(el.childNodes,(node,i)=>{
 if(node.nodeType===3)return node.textContent;
 const tag=node.nodeName.toLowerCase();if(!['span','picture','source','img'].includes(tag))return node.textContent;
 const props={key:i};for(const name of ['class','src','srcset','alt','width','height','decoding','loading','media','aria-hidden','data-dark'])if(node.hasAttribute(name))props[name==='class'?'className':name==='srcset'?'srcSet':name]=node.getAttribute(name);
 return React.createElement(tag,props,...(tag==='img'||tag==='source'?[]:childrenOf(node)));
})}
const menuLinks=nav?[...nav.querySelectorAll(':scope > a')].map(a=>({label:a.textContent.trim(),props:linkProps(a)})):[];
const links=nav?[...document.querySelectorAll('main a.button, .nav-links > a.pill')].filter(a=>!a.closest('.not-found')&&!a.hasAttribute('download')&&validatedAction(a.getAttribute('href'),location.href,a.getAttribute('target')||'')):[];
const slots=links.map((anchor,index)=>{const host=document.createElement('span');host.dataset.stockSlot=anchor.closest('header')?'header':'content';anchor.before(host);const action=validatedAction(anchor.getAttribute('href'),location.href,anchor.getAttribute('target')||'');return {anchor,host,action,children:childrenOf(anchor),index}});
const controls=document.createElement('span');controls.dataset.stockToolbar='';
const headerSlot=slots.find(s=>s.host.dataset.stockSlot==='header');if(nav)nav.insertBefore(controls,headerSlot?.host||null);
// A neutral layout for adjacent independent glass controls, not a second glass
// surface. Keep the original anchors and native app-site header layout intact.
const headerActions=document.createElement('span');headerActions.dataset.stockHeaderActions='';
function mountHeaderActions(){if(!appPage&&nav&&headerSlot&&!headerActions.parentNode){Object.assign(headerActions.style,glassControlLayouts.headerActions);nav.insertBefore(headerActions,controls);headerActions.append(controls,headerSlot.host)}}
function unmountHeaderActions(){if(nav&&headerSlot&&headerActions.parentNode===nav){nav.insertBefore(controls,headerActions);nav.insertBefore(headerSlot.host,headerActions);headerActions.remove()}}
function restore(){unmountHeaderActions();document.documentElement.removeAttribute('data-stock-glass');header?.classList.remove('nav-ready');for(const s of slots){s.anchor.hidden=false;s.anchor.removeAttribute('data-stock-fallback')}}
function stockTint(slot){return accessibleStockTint(getComputedStyle(slot.anchor).getPropertyValue('--button').trim())}
function Action({slot,theme,touch}){
 const tint=stockTint(slot);
 function navigate(){const action=slot.action;if(action.target==='_blank')window.open(action.href,'_blank','noopener,noreferrer');else window.location.assign(action.href)}
 return <GlassButton type="button" tint={tint} appearance="dark" adaptive={true} style={slot.host.dataset.stockSlot==='content'?glassControlThemes.bodyButton:{...(touch?glassControlThemes.touchHeaderButton:glassControlThemes.headerButton),...glassControlTypography.controlLabel}} onClick={navigate} aria-label={slot.anchor.getAttribute('aria-label')||undefined} title={slot.anchor.getAttribute('title')||undefined} data-stock-action={slot.host.dataset.stockSlot} data-stock-destination={slot.action.href}><span data-stock-label>{slot.children}</span></GlassButton>
}
function HeaderMenus({mode,setMode,compact,theme,touch,groupTouch}){
 const [open,setOpen]=useState(null);
 const grouped=!appPage&&compact;
 // A responsive composition change replaces the menu anchor. Close the old
 // popup rather than leave it attached to a trigger that no longer exists.
 useEffect(()=>setOpen(null),[grouped,grouped&&groupTouch]);
 // The existing mobile Navigation panel clears the header; Appearance uses
 // the native over-trigger morph, so the theme trigger is not left detached.
 const triggerTheme=touch?glassControlThemes.touchAppearanceTrigger:glassControlThemes.appearanceTrigger;
 const groupTheme=groupTouch?glassControlThemes.touchIconToolbar:glassControlThemes.headerIconToolbar;
 const triggerHeight=parseFloat(groupTheme['--lg-toolbar-item-size']);
 const menuOffset=Math.ceil(header.clientHeight/2+triggerHeight/2+4);
 // Only the mobile portfolio has multiple controls. One standalone trigger uses
 // the same stock circular GlassMenuTrigger as the upstream menu example.
 const appearance=<GlassMenu open={open==='appearance'} onOpenChange={v=>setOpen(current=>v?'appearance':current==='appearance'?null:current)}>
  <GlassMenuTrigger aria-label="Appearance" {...(grouped?{render:<GlassToolbarButton/>}:{radius:'capsule',appearance:theme,style:triggerTheme,'data-stock-menu-trigger':''})}><GlassAppearanceGlyph mode={mode} context="trigger" data-stock-neutral-glyph=""/></GlassMenuTrigger>
  <GlassMenuPopup aria-label="Appearance" align="end" side="bottom" style={glassControlThemes.appearanceMenu}>{OPTIONS.map(([key,label])=><GlassMenuItem key={key} role="menuitemradio" checked={mode===key} icon={<GlassAppearanceGlyph mode={key} context="menu" data-marketing-menu-glyph=""/>} onSelect={()=>setMode(key)}>{label}</GlassMenuItem>)}</GlassMenuPopup>
 </GlassMenu>;
 if(!grouped)return appearance;
 return <GlassToolbar aria-label="Site controls" appearance={theme} style={groupTheme}>
 {appearance}
 <GlassMenu open={open==='navigation'} onOpenChange={v=>setOpen(current=>v?'navigation':current==='navigation'?null:current)}>
  <GlassMenuTrigger aria-label="Navigation" render={<GlassToolbarButton/>}><NavigationGlyph touch={groupTouch}/></GlassMenuTrigger>
  <GlassMenuPopup aria-label="Site navigation" align="end" side="bottom" offset={menuOffset} width={192}>{menuLinks.map(({label,props})=><GlassMenuItem key={props.href} render={<a {...props}/>}>{label}</GlassMenuItem>)}</GlassMenuPopup>
 </GlassMenu>
 </GlassToolbar>
}
// There is no stock branded Header component; the existing static shell uses the native,
// documented upstream scene API only when floating, while the actual controls use stock React APIs.
function FloatingHeader(){const scene=useGlassScene();useEffect(()=>{if(!scene||!appPage)return;const el=header.querySelector('.nav-inner');if(!el)return;let surface;function sync(){const floating=header.classList.contains('nav-floating');if(floating&&!surface){surface=scene.addSurface(el,{radius:'capsule',floating:true,material:'regular'});scene.invalidate();scene.requestFrame()}if(!floating&&surface){surface.remove();surface=null;scene.invalidate();scene.requestFrame()}}const observer=new MutationObserver(sync);observer.observe(header,{attributes:true,attributeFilter:['class']});sync();return()=>{observer.disconnect();surface?.remove()}},[scene]);return null}
function App(){
 const [mode,setMode]=useState(window.siteAppearance.mode),[theme,setTheme]=useState(document.documentElement.dataset.theme),[compact,setCompact]=useState(mobile.matches),[touch,setTouch]=useState(touchLayout.matches),[groupTouch,setGroupTouch]=useState(needsTouchGroup);
 useEffect(()=>{const observer=new MutationObserver(()=>{setTheme(document.documentElement.dataset.theme);setMode(window.siteAppearance.mode)});observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});const change=()=>{setCompact(mobile.matches);setTouch(touchLayout.matches);setGroupTouch(needsTouchGroup())};const media=[mobile,touchLayout,fineGroupInput,coarseGroupInput];for(const query of media)query.addEventListener('change',change);return()=>{observer.disconnect();for(const query of media)query.removeEventListener('change',change)}},[]);
 useLayoutEffect(()=>{header.classList.add('nav-ready');document.documentElement.dataset.stockGlass='mounted';for(const s of slots){s.anchor.dataset.stockFallback='';s.anchor.hidden=true}mountHeaderActions();return restore},[]);
 function choose(next){window.siteAppearance.set(next);try{localStorage.setItem('theme',next)}catch{}setMode(next)}
 return <GlassScene captureRoot={document.body} appearance={theme} telemetry={false}>
  <FloatingHeader/>
  {createPortal(<HeaderMenus mode={mode} setMode={choose} compact={compact} theme={theme} touch={touch} groupTouch={groupTouch}/>,controls)}
  {slots.map(s=>createPortal(<Action slot={s} theme={theme} touch={touch}/>,s.host,s.index))}
 </GlassScene>
}
class MountBoundary extends React.Component{constructor(p){super(p);this.state={failed:false}}static getDerivedStateFromError(){return{failed:true}}componentDidCatch(){restore()}render(){return this.state.failed?null:this.props.children}}
if(header&&nav&&window.siteAppearance){const root=document.createElement('div');root.id='site-glass-root';document.body.append(root);createRoot(root).render(<MountBoundary><App/></MountBoundary>)}
