import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatedAction,accessibleStockTint} from '../src/scripts/marketing-action.mjs';
const base='https://tylerkeegan.com/';
test('published CTA destinations preserve same/new tab navigation and public mail action',()=>{
 for(const url of ['#contact','/iwatch/','https://renfo.app/','https://homesteadcontrol.com/','https://reevemoney.com','https://dishfork.com','https://apps.apple.com/us/app/renfo/id6502414968','mailto:Tyler@Keegan.me'])assert.equal(validatedAction(url,base)?.href,new URL(url,base).href);
 assert.equal(validatedAction('https://renfo.app/',base,'_blank').target,'_blank');
 assert.equal(validatedAction('/iwatch/','http://127.0.0.1:8766/').href,'http://127.0.0.1:8766/iwatch/');
});
test('unsafe destinations and unsupported targets do not become button navigation',()=>{
 for(const raw of ['','javascript:alert(1)','data:text/html,x','https://evil.example/install','https://apps.apple.com.evil.example/','https://apps.apple.com@evil.example/','https://user:secret@apps.apple.com/','http://apps.apple.com/','https://apps.apple.com:444/','//evil.example/','mailto:other@example.invalid','mailto:Tyler@Keegan.me?body=unexpected','https://renfo.app\\evil','  https://renfo.app/'])assert.equal(validatedAction(raw,base),null,raw);
 assert.equal(validatedAction('/iwatch/',base,'untrusted-frame'),null);
});

test('semantic tint retains dark accents and deepens only brighter brand hues',()=>{
 assert.equal(accessibleStockTint('#123456'),'#123456');
 const luma=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 for(const color of ['#345F91','#0A74DC','#1560C8','#077D8A','#B6492E','#80631A','#2467CE']){const result=accessibleStockTint(color);assert(luma(result)<=.08);assert(result.startsWith('#'))}
});
