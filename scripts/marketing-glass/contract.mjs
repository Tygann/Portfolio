// Joint Renfo/Studio synthetic material contract. The shader remains pinned,
// unchanged; each product supplies neutral colors and its native shape sizes.
export const upstream = Object.freeze({
 repo:'https://github.com/bilalgursen/liquid-glass',
 commit:'38ed8b9b2792e80cc6878230f395318a9c1d4d61',
 engineSha256:'beeeb83fdb04e202d2fefb368f3be6272c4118016dae7e0c04d51346022f10f2',
 faceSourceSha256:'041a906cc855bdc4af64aa8320c2a4b7730fbbf9e69ab93cfb554a581c71f3a5',
 material:'frosted',dpr:2
});
export const neutralPalettes={
 dark:{field:['#30353c','#191a1c','#2b2e32'],card:['#33363a','#1b1d20','#303235']},
 light:{field:['#e9eff7','#f8f7f4','#e3e3df'],card:['#ffffff','#e8e9eb','#f8f7f4']}
};
// Preserve semantic accent families, but tint the actual optical face over
// the same neutral synthetic source field as Studio. Dark primary tints are
// deep enough for the white labels used in both appearances. Using the current theme
// tone prevents the pale nighttime source plate from clipping its glass rim.
export const primaryTint={
 light:{
  'primary-brand':'#24446F','primary-iwatch':'#074C91','primary-homestead':'#104B9E','primary-renfo':'#74242E',
  'primary-reeve':'#06545D','primary-dishfork':'#7B3420',
  'primary-app-renfo':'#8A1825','primary-app-homestead':'#214F90','primary-app-iwatch':'#174A9E'
 },
 dark:{
  'primary-brand':'#2E7DCE','primary-iwatch':'#0783E0','primary-homestead':'#168196','primary-renfo':'#B0780B',
  'primary-reeve':'#00848A','primary-dishfork':'#C5562A',
  'primary-app-renfo':'#B0780B','primary-app-homestead':'#14819B','primary-app-iwatch':'#237CDC'
 }
};
export const headerPalettes={
 light:{
  'header-renfo':['#FFFDF8','#EEE6DA','#FCF8F0'],
  'header-homestead':['#F9FCFF','#E1EAF7','#F5F8FC'],
  'header-iwatch':['#FBFDFF','#E1E9F7','#F7F9FD']
 },
 dark:{
  'header-renfo':['#38191C','#210E10','#301719'],
  'header-homestead':['#243850','#102036','#1D2D44'],
  'header-iwatch':['#273A56','#101E32','#20314B']
 }
};
export const sourceColors=(theme,region)=>region==='circle'?(theme==='light'?['#C0CAD3','#C6CDD4','#B8C1CA']:neutralPalettes.dark.field):neutralPalettes[theme][region]||headerPalettes[theme][region]||(Object.hasOwn(primaryTint[theme],region)?neutralPalettes[theme].field:undefined);
// A translucent face must retain white-label contrast even over a pure white
// backdrop and engines that cannot apply backdrop brightness. Use the same
// semantic palette but deepen its pigment before the actual optical render.
// Unlike darkening the painted layer with CSS, this leaves shader sheen intact.
export const primaryTintFor=(theme,region)=>{
 const rgb=primaryTint[theme][region].slice(1).match(/../g).map(v=>parseInt(v,16)/255);
 const y=rgb.reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 return {color:rgb.map(v=>Math.max(0,Math.min(1,(y+(v-y)*1.35)*(theme==='dark'?.56:.42)))),alpha:theme==='dark'?.96:.94};
};
// Public CSS nine-slices can downsample a half-pixel specular rim at DPR1.
// Preserve actual shader sheen across the first 6px of the optical face in both appearances,
// not a second CSS border or shadow. Label-safe center values are unchanged.
export const publicPrimarySheen=.36;
// A separately owned light circle retains its rim even on a moving public backdrop.
export const lightCircleSheen=.46;
export const opticalDark=(theme,region)=>theme==='dark';
export const studioShapes=[
 {shape:'circle',width:44,height:44,radius:22,region:'circle',slice:null,cssSlice:null},
 {shape:'professional',width:128,height:44,radius:22,region:'card',slice:[32,44],cssSlice:[16,22]},
 ...['brand','iwatch','homestead','renfo','reeve','dishfork','app-renfo','app-homestead','app-iwatch'].map(name=>({shape:'primary-'+name,width:132,height:44,radius:22,region:'primary-'+name,slice:[32,44],cssSlice:[16,22]})),
 ...['renfo','homestead','iwatch'].map(name=>({shape:'header-'+name,width:240,height:56,radius:28,region:'header-'+name,slice:[52,56],cssSlice:[26,28]}))
];
export const padding=Object.freeze({top:27,right:27,bottom:34,left:27});
