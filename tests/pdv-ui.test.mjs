import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
test('PDV: lógica de interface, catálogo real, campos de entrega, orçamento e dados da requisição',async()=>{
 const elements=new Map(),listeners={};
 function node(){return {innerHTML:'',textContent:'',className:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],close(){},showModal(){},open:false}}
 const document={querySelector(s){if(!elements.has(s))elements.set(s,node());return elements.get(s)},querySelectorAll:()=>[],addEventListener(k,fn){(listeners[k]??=[]).push(fn)}};
 const ctx=vm.createContext({document,console,crypto:webcrypto,URLSearchParams,Intl,Date,clearTimeout,setTimeout,confirm:()=>true,window:{scrollTo(){}},catalog:JSON.parse(fs.readFileSync('server/catalog.json','utf8'))});
 const evalJS=s=>vm.runInContext(s,ctx);
 evalJS(fs.readFileSync('public/pdv.js','utf8'));
 evalJS(fs.readFileSync('public/admin.js','utf8').replace("api('session').then(showShell).catch(showLogin);",""));
 evalJS("view='pdv';catalogState=catalog;shop={payments:['cash','card-credit'],zones:[{name:'Centro',fee:600}],city:'Caieiras',pixKey:''};");
 let html=evalJS('pdvView()');assert.match(html,/Venda rápida/);assert.match(html,/Calabresa/);assert.match(html,/name="origin"/);assert.doesNotMatch(html,/name="street"/);
 evalJS("pdvSearch='Suco de laranja';");assert.match(evalJS('pdvProducts()'),/Suco de laranja/);assert.doesNotMatch(evalJS('pdvProducts()'),/Calabresa/);
 evalJS("pdvConfigure(catalog.items.find(x=>x.name==='Suco de laranja'));");assert.equal(evalJS('pdvCart.length'),1);assert.equal(evalJS('pdvCart[0].id'),113);
 evalJS("pdvDraft.origin='Telefone';pdvDraft.method='Entrega';pdvDraft.district='Centro';pdvDraft.street='Rua <Teste>';pdvDraft.number='100';pdvDraft.phone='11999990000';pdvDraft.name='Cliente teste';pdvDraft.payment='cash';pdvDraft.change='50';");
 html=evalJS('pdvView()');assert.match(html,/name="street"/);assert.match(html,/name="cep"/);assert.match(html,/name="reference"/);assert.match(html,/Rua &#60;Teste&#62;/);assert.match(html,/Centro/);assert.match(html,/Total estimado/);
 assert.equal(evalJS("Object.hasOwn(labels,'inventory')"),false);assert.doesNotMatch(fs.readFileSync('public/admin.html','utf8'),/data-view="inventory"/);
 evalJS("state={stats:{received:0,orders:0,pending:0,balance:0,sales:0,unpaid:0,expense:0},orders:[]};");const overviewHTML=evalJS('overview()');assert.doesNotMatch(overviewHTML,/Estoque|estoque/);assert.match(overviewHTML,/Origem dos pedidos/);
 const req=JSON.parse(evalJS('JSON.stringify(pdvRequest())'));assert.equal(req.cart[0].id,113);assert.equal(req.change,5000);assert.equal(req.street,'Rua <Teste>');assert.equal('unit'in req.cart[0],false);assert.equal('paymentConfirmed'in req,false);
 evalJS("pdvQuote={subtotal:1100,fee:600,discount:0,total:1700,lines:[{total:1100}]};");assert.match(evalJS('pdvConfirmation()'),/Registrar pedido/);assert.match(evalJS('pdvTotals()'),/Total confirmado/);
 evalJS("pdvDraft.paymentConfirmed=true;pdvInvalidate();");assert.equal(evalJS('pdvDraft.paymentConfirmed'),false);assert.match(evalJS('pdvConfirmation()'),/Validar e revisar total/);
 evalJS("pdvReset();");assert.equal(evalJS('pdvCart.length'),0);assert.equal(evalJS('pdvDraft.phone'),'');
});
