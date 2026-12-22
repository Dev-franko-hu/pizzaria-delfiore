import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import catalog from '../server/catalog.json' with {type:'json'};

const storage=()=>{const db=new Map();return {getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k),db}};
function documentStub(){
 const nodes=new Map();
 return {querySelector(k){if(!nodes.has(k))nodes.set(k,{innerHTML:'',textContent:'',value:'',addEventListener(){},classList:{add(){},remove(){}}});return nodes.get(k)},addEventListener(){}};
}

test('Checkout: mesma compra reutiliza o identificador após recarregar; nenhum dado pessoal extra é salvo',async()=>{
 const localStorage=storage();let allowed=false;
 const create=()=>{const c=vm.createContext({document:documentStub(),localStorage,crypto:webcrypto,TextEncoder,Uint8Array,confirm:()=>allowed,console,Date,clearTimeout,setTimeout});vm.runInContext(readFileSync('public/app.js','utf8').split('\nloadCatalog().catch(')[0],c);return c};
 let ctx=create();const run=s=>vm.runInContext(s,ctx);
 const a=await run("preparedRequest({name:'Cliente Ficticio',cart:[{id:0,qty:1}],method:'Retirada',expectedTotal:5800})");
 run("save('pending-order',{fingerprint:pendingFingerprint,requestId:'"+a.requestId+"',at:Date.now()})");
 assert.doesNotMatch(localStorage.getItem('eskala-v2-pending-order'),/Cliente Ficticio|Retirada/);
 ctx=create();
 const again=await run("preparedRequest({expectedTotal:5800,method:'Retirada',cart:[{qty:1,id:0}],name:'Cliente Ficticio'})");
 assert.equal(again.requestId,a.requestId);assert.equal(JSON.stringify(again),JSON.stringify(a));
 assert.equal(await run("preparedRequest({name:'Outra venda',expectedTotal:1000})"),null);
 allowed=true;const changed=await run("preparedRequest({name:'Outra venda',expectedTotal:1000})");assert.notEqual(changed.requestId,a.requestId);
});

test('PDV: marcador de recuperação sem dados de clientes e proteção de nova venda',async()=>{
 const sessionStorage=storage();let allowed=false;
 const create=()=>{const c=vm.createContext({document:documentStub(),sessionStorage,crypto:webcrypto,TextEncoder,Uint8Array,confirm:()=>allowed,console,Date,clearTimeout,setTimeout});vm.runInContext(readFileSync('public/pdv.js','utf8'),c);return c};
 let c=create();const ev=s=>vm.runInContext(s,c);
 const first=await ev("pdvPrepareRequest({name:'Cliente ficticio',paymentConfirmed:true,expectedTotal:1000,cart:[{id:3,qty:1}]})");
 ev("pdvStore({fingerprint:pdvFingerprint,requestId:'"+first.requestId+"',at:Date.now()})");
 assert.doesNotMatch(sessionStorage.getItem('delfiore-pdv-pending'),/Cliente ficticio|paymentConfirmed/);
 c=create();const again=await ev("pdvPrepareRequest({cart:[{qty:1,id:3}],expectedTotal:1000,name:'Cliente ficticio',paymentConfirmed:true})");assert.equal(again.requestId,first.requestId);
 assert.equal(await ev("pdvPrepareRequest({cart:[{id:7}],expectedTotal:2000})"),null);
 allowed=true;assert.notEqual((await ev("pdvPrepareRequest({cart:[{id:7}],expectedTotal:2000})")).requestId,first.requestId);
});

test('Acompanhamento: falha transitória agenda nova consulta e código inválido cancela a anterior',async()=>{
 const document=documentStub();let timer=0,calls=0;
 const c=vm.createContext({document,location:{hash:''},console,Date,setTimeout:()=>++timer,clearTimeout:()=>{},fetch:async()=>{calls++;throw Error('offline')}});
 const ev=s=>vm.runInContext(s,c);ev(readFileSync('public/track.js','utf8'));
 ev("token='a'.repeat(64)");await ev('refresh()');assert.match(document.querySelector('#result').innerHTML,/Tentaremos novamente/);assert.equal(calls,1);assert.equal(timer,1);
 ev("load('invalido')");assert.match(document.querySelector('#result').textContent,/Código inválido/);await ev('refresh()');assert.equal(calls,1);
});

test('Ativos do catálogo, logo, scripts e folhas de estilo presentes; IDs estáveis',()=>{
 assert.ok(catalog.items.every((p,i)=>p.id===i));
 for(const p of catalog.items)if(p.img)assert.ok(existsSync('public/assets/'+p.img+'.webp'),p.img);
 for(const f of [...catalog.savory,...catalog.sweet])if(f[4])assert.ok(existsSync('public/assets/'+f[4]+'.webp'),f[4]);
 for(const html of ['index','admin','track']){
  const source=readFileSync('public/'+html+'.html','utf8');
  for(const m of source.matchAll(/(?:src|href)="(\/?(?:assets\/[^"]+|[a-z-]+\.(?:css|js)))"/g))assert.ok(existsSync('public/'+m[1].replace(/^\//,'')),m[1]);
 }
});
