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
export const studioShapes=[
 {shape:'pill',width:132,height:44,radius:22,region:'field',slice:[32,44],cssSlice:[16,22]},
 {shape:'circle',width:44,height:44,radius:22,region:'field',slice:null,cssSlice:null},
 {shape:'selector',width:96,height:40,radius:8,region:'card',slice:[20,24],cssSlice:[10,12]},
 {shape:'menu',width:200,height:112,radius:16,region:'field',slice:[40,40],cssSlice:[20,20]},
 {shape:'download',width:128,height:44,radius:22,region:'card',slice:[32,44],cssSlice:[16,22]}
];
export const padding=Object.freeze({top:27,right:27,bottom:34,left:27});
