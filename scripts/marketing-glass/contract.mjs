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
// Synthetic brand plates, using the original semantic accent families. The
// reverse optical tone keeps white labels on deep daytime colors and dark
// labels on pale nighttime colors, without modifying the upstream shader.
export const accentPalettes={
 light:{
  'primary-brand':['#427AAE','#203F6C','#345F91'],
  'primary-iwatch':['#237ED7','#0755A4','#0A74DC'],
  'primary-homestead':['#226DCC','#134799','#1560C8'],
  'primary-renfo':['#A3454F','#63232E','#8C2F39'],
  'primary-reeve':['#168D95','#07575E','#077D8A'],
  'primary-dishfork':['#B65D44','#82341F','#B6492E'],
  'primary-app-renfo':['#B84148','#781922','#AD2027'],
  'primary-app-homestead':['#4983D1','#214F90','#2E6BC2'],
  'primary-app-iwatch':['#4480D5','#164B9B','#2467CE'],
  'header-renfo':['#FFFDF8','#EEE6DA','#FCF8F0'],
  'header-homestead':['#F9FCFF','#E1EAF7','#F5F8FC'],
  'header-iwatch':['#FBFDFF','#E1E9F7','#F7F9FD']
 },
 dark:{
  'primary-brand':['#BCD6F2','#90B9E3','#ACC8EA'],
  'primary-iwatch':['#74C1F8','#3898DF','#4DB2FF'],
  'primary-homestead':['#B1E2F5','#7ABAD8','#9ED8F0'],
  'primary-renfo':['#F0D27E','#D1AF47','#E6C35C'],
  'primary-reeve':['#6AE7EA','#23BAC0','#2FE0E6'],
  'primary-dishfork':['#F09B79','#C45D40','#DE7A57'],
  'primary-app-renfo':['#F8DB8E','#D8B653','#F5D477'],
  'primary-app-homestead':['#B1E7F5','#7DC7DA','#9EDFEF'],
  'primary-app-iwatch':['#B3D8FF','#87B9F0','#9CCBFF'],
  'header-renfo':['#38191C','#210E10','#301719'],
  'header-homestead':['#243850','#102036','#1D2D44'],
  'header-iwatch':['#273A56','#101E32','#20314B']
 }
};
export const sourceColors=(theme,region)=>neutralPalettes[theme][region]||accentPalettes[theme][region];
export const opticalDark=(theme,region)=>region.startsWith('primary-')?theme==='light':theme==='dark';
export const studioShapes=[
 {shape:'circle',width:44,height:44,radius:22,region:'field',slice:null,cssSlice:null},
 {shape:'professional',width:128,height:44,radius:22,region:'card',slice:[32,44],cssSlice:[16,22]},
 ...['brand','iwatch','homestead','renfo','reeve','dishfork','app-renfo','app-homestead','app-iwatch'].map(name=>({shape:'primary-'+name,width:132,height:44,radius:22,region:'primary-'+name,slice:[32,44],cssSlice:[16,22]})),
 ...['renfo','homestead','iwatch'].map(name=>({shape:'header-'+name,width:240,height:56,radius:24,region:'header-'+name,slice:[40,48],cssSlice:[20,24]}))
];
export const padding=Object.freeze({top:27,right:27,bottom:34,left:27});
