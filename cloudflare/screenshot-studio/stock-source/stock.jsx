import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal,flushSync} from 'react-dom';
import {GlassScene,GlassButton,GlassMenu,GlassMenuTrigger,GlassMenuPopup,GlassMenuItem,GlassMenuHeading,GlassMenuSeparator,GlassSegmented,GlassSegmentedItem,useGlassScene,preloadGlassEngine} from '@tygann/glasskit/react';
import {applyGlassControlTheme} from '@tygann/glasskit/theme';

// One actual upstream scene and one React root, all island portals share its context.
// The existing app's DOM and native form/business functions remain authoritative.
let root,sceneRoot,themeObserver,activeScene,batchDepth=0,dirty=false;
const slots=new Map();
function SceneStatus(){const scene=useGlassScene();useEffect(()=>{if(!scene)return;activeScene=scene;return()=>{if(activeScene===scene)activeScene=null}},[scene]);return null}
function Host(){const [theme,setTheme]=useState(()=>document.documentElement.dataset.theme==='dark'?'dark':'light');useEffect(()=>{themeObserver=new MutationObserver(()=>setTheme(document.documentElement.dataset.theme==='dark'?'dark':'light'));themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});return()=>themeObserver.disconnect()},[]);return <GlassScene captureRoot={sceneRoot} appearance={theme} telemetry={false}><SceneStatus/>{[...slots].map(([slot,element])=>createPortal(element,slot,slot.dataset.stockKey))}</GlassScene>}
let seq=0;
function draw(){if(batchDepth){dirty=true;return}if(root)flushSync(()=>root.render(<Host/>))}
export function stockBatch(fn){batchDepth++;try{return fn()}finally{batchDepth--;if(!batchDepth&&dirty){dirty=false;draw()}}}
export function initStock(captureRoot){if(root)return;if(!captureRoot)throw Error('Studio glass scene root missing');sceneRoot=captureRoot;applyGlassControlTheme(sceneRoot);const mount=document.createElement('div');mount.id='studioStockRoot';document.body.append(mount);preloadGlassEngine();root=createRoot(mount);draw()}
function mount(slot,element){if(!slot.dataset.stockKey)slot.dataset.stockKey=String(++seq);slots.set(slot,element);draw();return slot}
export function disposeStock(slot){slots.delete(slot);draw()}
export function pruneStock(){let removed=false;for(const slot of slots.keys())if(!slot.isConnected){slots.delete(slot);removed=true}if(removed)draw()}
export function destroyStock(){if(!root)return;root.unmount();root=null;dirty=false;batchDepth=0;slots.clear();document.getElementById('studioStockRoot')?.remove();activeScene=null;}
export function stockStatus(){return {initialized:!!activeScene,error:activeScene?.error?String(activeScene.error.message||activeScene.error):null}}
const svgProps={class:'className','stroke-width':'strokeWidth','stroke-linecap':'strokeLinecap','stroke-linejoin':'strokeLinejoin','fill-rule':'fillRule','clip-rule':'clipRule','tabindex':'tabIndex'};
export function iconNode(node){if(node==null)return null;if(typeof node==='string')return node;if(node.nodeType===3)return node.textContent;if(node.nodeType!==1)return null;const props={};for(const a of node.attributes){if(a.name==='style'||a.name.startsWith('on'))continue;props[svgProps[a.name]||a.name]=a.value}const tag=node.tagName.toLowerCase()==='svg'?'svg':node.localName;return React.createElement(tag,props,...Array.from(node.childNodes,iconNode))}
function buttonAttrs(node){const props={};for(const a of node.attributes){if(['id','type','title','disabled','hidden','name','value','tabindex'].includes(a.name)||a.name.startsWith('aria-')||a.name.startsWith('data-'))props[a.name==='tabindex'?'tabIndex':a.name]=['disabled','hidden'].includes(a.name)?true:a.value}return props}
// Actual stock button is the only interactive element. Convert static markup
// before controller code binds its native listeners or caches node references.
export function replaceStockButton(node,extra={}){if(!node?.parentNode)throw Error('Button must be mounted before stock replacement');const slot=document.createElement('span');slot.className='studio-stock-slot';node.replaceWith(slot);const primary=Boolean(extra.tint),contents=Array.from(node.childNodes,iconNode);mount(slot,<GlassButton {...buttonAttrs(node)} {...extra} {...(primary?{appearance:'dark',adaptive:false,'data-studio-primary':''}:{})}>{primary?<span className="studio-primary-label">{contents}</span>:contents}</GlassButton>);const button=slot.querySelector('button');if(!button)throw Error('Stock button did not mount');return button}
export function makeStockButton(label,props={}){const slot=document.createElement('span');slot.className='studio-stock-slot';mount(slot,<GlassButton {...props}>{label}</GlassButton>);return {slot,button:slot.querySelector('button')}}
function menuElement({label,trigger,items,tint,triggerId,popupId,open,onOpenChange,disabled=false,align='end',width}){const rows=items.map((item,i)=>item.heading?<GlassMenuHeading key={'h'+i}>{item.heading}</GlassMenuHeading>:item.separator?<GlassMenuSeparator key={'s'+i}/>:<GlassMenuItem key={item.key||i} role={item.role} checked={item.checked} disabled={item.disabled} aria-label={item.ariaLabel} aria-describedby={item.describedBy} icon={iconNode(item.icon)} render={item.href?<a href={item.href} download={item.download} title={item.title}/>:undefined} onSelect={item.onSelect}>{item.label}</GlassMenuItem>);return <GlassMenu key={triggerId||popupId} open={open} onOpenChange={onOpenChange}><GlassMenuTrigger data-studio-control={triggerId||popupId} aria-label={label} title={label} tint={tint} disabled={disabled} {...(tint?{appearance:'dark',adaptive:false,'data-studio-primary':''}:{})}>{tint?<span className="studio-primary-label">{trigger??label}</span>:(trigger??label)}</GlassMenuTrigger><GlassMenuPopup data-studio-menu={popupId} aria-label={label} align={align} width={width}>{rows}</GlassMenuPopup></GlassMenu>}
export function stockMenu(slot,spec){mount(slot,menuElement(spec));return slot.querySelector('button')}
export function stockSegmented(slot,{label,value,items,onValueChange}){mount(slot,<GlassSegmented kind="radio" aria-label={label} value={value} onValueChange={onValueChange}>{items.map(i=><GlassSegmentedItem key={i.value} value={i.value} aria-label={i.label}>{iconNode(i.icon)}{i.text??i.label}</GlassSegmentedItem>)}</GlassSegmented>)}
export function stockIcons(nodes){return nodes.map((n,i)=><React.Fragment key={i}>{iconNode(n)}</React.Fragment>)}
