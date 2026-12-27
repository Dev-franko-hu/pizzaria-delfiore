import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import '../public/receipt.js';

const sample={id:'E0123456789',created:'2026-12-27T21:28:00Z',origin:'Balcão',method:'Retirada',customer:{name:'Felipe'},lines:[
 {qty:1,name:'Pizza grande · Dois Irmãos / Mineira',note:'Sem alho e sem cebola',total:5700},
 {qty:1,name:'Pizza grande · Calabresa / Portuguesa',note:'Acrescentar queijo',total:5700},
 {qty:1,name:'Coca-Cola 2 L',total:1800}
],subtotal:13200,total:13200,payment:'cash',change:15000,token:'$privado',notes:'$privado'};
const build=globalThis.delfioreReceipt;
const content=layout=>layout.rows.flatMap(r=>r.cells.map(c=>c.text)).join('\n');
test('Comanda 80 mm: itens, metades, datas, total, troco e dados privados',()=>{
 const layout=build(sample),s=content(layout);
 assert.equal(layout.width,198);
 assert.match(s,/27\/12\/26 18:28/);
 assert.match(s,/1\/2 Dois Irmãos\n1\/2 Mineira\nOBS: SEM ALHO E SEM CEBOLA/);
 assert.match(s,/Devolver\n18,00\nTOTAL A RECEBER\nR\$ 132,00/);
 assert.doesNotMatch(s,/privado/);
 assert.ok(layout.rows.every(r=>r.height>0&&r.cells.every(c=>c.x>=0&&c.x<=198)));
 assert.ok(layout.rows.reduce((a,r)=>a+r.height,0)<310);
});
test('Comanda 80 mm: reimpressão, cancelamento, teste e observações longas',()=>{
 const s=content(build({...sample,paid:true,orderNote:'W'.repeat(400)},'Delfiore','reprint',true));
 assert.match(s,/REIMPRESSÃO/);assert.match(s,/REENVIO/);assert.match(s,/TOTAL RECEBIDO/);
 assert.equal(s.match(/W/g).length,400);
 const cancel=content(build(sample,'Delfiore','cancel'));
 assert.match(cancel,/NÃO PREPARAR/);assert.doesNotMatch(cancel,/Felipe|PIZZA GRANDE/);
 assert.match(content(build(sample,'Delfiore','test')),/SEM PEDIDO REAL/);
});
test('Comanda manual usa o mesmo layout, Arial normal e documento independente de altura variável',()=>{
 let markup='',style={},printed=0,removed=0;
 const copy={getBoundingClientRect:()=>({height:340})};
 const doc={createElement:()=>style,head:{appendChild(){}},body:{appendChild(node){assert.equal(node,copy)}}};
 const frame={style:{},contentWindow:{document:doc,focus(){},print(){printed++}},remove(){removed++}};
 const document={addEventListener(){},createElement:()=>frame,body:{appendChild(){}},querySelector:()=>({cloneNode:()=>copy})};
 const ctx=vm.createContext({document,shop:{name:'Delfiore'},sample,btn:()=>'',esc:v=>String(v).replaceAll('<','&lt;'),openModal:(title,m)=>markup=m,setTimeout(){}});
 for(const file of ['receipt','pdv'])vm.runInContext(readFileSync('public/'+file+'.js','utf8'),ctx);
 vm.runInContext('pdvReceipt(sample);printTicket()',ctx);
 assert.equal(printed,1);assert.equal(removed,0);
 assert.match(style.textContent,/size:80mm 97mm/);
 assert.match(markup,/font-family:Arial,sans-serif;font-weight:400/);
 assert.doesNotMatch(markup,/font-weight:bold|<b>/);
 assert.equal(markup.split('<svg ').length-1,build(sample,'Delfiore').rows.length);
 assert.match(vm.runInContext("ticketMarkup(delfioreReceipt({...sample,orderNote:'<script>'}))",ctx),/&lt;SCRIPT/);
});
