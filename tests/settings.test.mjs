import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import vm from 'node:vm';
import {openHours} from './open-hours.mjs';

const methods=['pix','card-credit','card-debit','cash','alelo','ticket','voucher'];
test('Contato opcional, pagamentos na loja e no PDV',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'delfiore-settings-')),password=randomUUID();
 const child=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:'0',NODE_ENV:'development',DATA_DIR:folder,ADMIN_PASSWORD:password,POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''}});
 t.after(async()=>{
  if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
  rmSync(folder,{recursive:true,force:true});
 });
 const base='http://127.0.0.1:'+String((await once(child.stdout,'data'))[0]).match(/localhost:(\d+)/)[1];
 let cookie='';
 async function call(route,data,status=200){
  const r=await fetch(base+'/api/'+route,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',cookie:route.startsWith('admin/')?cookie:''},body:JSON.stringify(data)});
  if(route==='admin/login')cookie=r.headers.get('set-cookie').split(';')[0];
  const j=await r.json();assert.equal(r.status,status,route+' '+(j.error||''));return j;
 }
 await call('admin/login',{password});
 const initial=await call('admin/settings');
 const config={...initial,...openHours(),acceptingOrders:true,delivery:false,pickup:true,address:'Rua de Teste 1',phone:'5511999990000',hours:'18h',privacy:'Teste',pixKey:'teste@example.invalid',pixName:'Teste',payments:methods,landline:'+55 (11) 3333-4444',email:'teste@example.com',showContacts:false};
 await t.test('Cadastro, validação, privacidade e preservação de WhatsApp',async()=>{
  for(const delta of [{email:'sem-arroba'},{landline:'inválido'},{payments:['cash','cash']},{payments:['constructor']},{payments:['xyz']}])await call('admin/settings',{...config,...delta},400);
  await call('admin/settings',config);
  const privateSettings=await call('admin/settings');
  assert.equal(privateSettings.landline,'1133334444');assert.equal(privateSettings.email,config.email);
  const hidden=(await call('menu')).settings;
  assert.equal(hidden.phone,config.phone);
  for(const k of ['landline','email','pixKey'])assert.ok(!(k in hidden));
  await call('admin/settings',{...config,showContacts:true});
  const visible=(await call('menu')).settings;
  assert.equal(visible.email,config.email);assert.equal(visible.landline,'1133334444');assert.deepEqual(visible.payments,methods);
 });
 const cart=[{id:0,qty:1,size:'grande',flavors:[0],border:0}];
 for(const payment of methods)await t.test(payment+' no site e no PDV',async()=>{
  const body={cart,method:'Retirada',name:'Cliente Teste',phone:'11999990000',payment};
  const q=await call('quote',body);
  const pdv=await call('admin/pdv/quote',{cart,origin:'Balcão',method:'Balcão',payment});
  assert.equal(pdv.total,q.total);assert.equal(pdv.payment,payment);
  const order=await call('orders',{...body,expectedTotal:q.total,requestId:randomUUID()},201);
  assert.equal(order.paid,false);assert.equal(order.payment,payment);assert.ok(order.paymentLabel);
  if(['alelo','ticket','voucher'].includes(payment))assert.equal(order.paymentLabel.toLowerCase(),payment);
 });
 await call('admin/settings',{...config,payments:['cash'],email:'',landline:''});
 await call('quote',{cart,method:'Retirada',name:'Cliente Teste',phone:'11999990000',payment:'voucher'},400);
 assert.equal((await call('admin/settings')).landline,'');
});

test('Informações no cardápio mostram o horário local e somente os contatos publicados',()=>{
 const dialog={open:false,showModal(){this.open=true},addEventListener(){}};
 const ctx=vm.createContext({document:{querySelector:()=>dialog,addEventListener(){}},console,methods});
 vm.runInContext(readFileSync('public/app.js','utf8').split('\nloadCatalog().catch(')[0],ctx);
 vm.runInContext("store={name:'Pizzaria Delfiore',address:'Rua A & B',scheduleEnabled:true,schedule:Array.from({length:7},(_,i)=>({enabled:i!==1,open:'18:00',close:'00:00'})),serverTime:'2026-12-22T01:00:00Z'};payKeys=methods;showStoreInfo()",ctx);
 assert.match(dialog.innerHTML,/Hoje · Fechado/);
 assert.doesNotMatch(dialog.innerHTML,/mailto:|tel:|wa.me\//);
 assert.match(dialog.innerHTML,/Rua%20A%20%26%20B/);
 vm.runInContext("store.email='loja@example.com';store.landline='1133334444';store.serverTime='2026-12-22T22:00:00Z';showStoreInfo()",ctx);
 for(const label of ['Hoje · 18:00 às 00:00','tel:+551133334444','mailto:loja@example.com','Alelo','Ticket','Voucher','Cartão de débito','Cartão de crédito'])assert.ok(dialog.innerHTML.includes(label),label);
});

test('Seletor de endereço mantém o número separado e acompanha entrega e retirada',()=>{
 const nodes=new Map();
 const querySelector=s=>{
  if(!nodes.has(s))nodes.set(s,{addEventListener(){},classList:{toggle(k,on){this[k]=on}}});
  return nodes.get(s);
 };
 const ctx=vm.createContext({document:{querySelector,addEventListener(){}}});
 vm.runInContext(readFileSync('public/app.js','utf8').split('\nloadCatalog().catch(')[0],ctx);
 const update=(address,store={delivery:true,pickup:true,address:'Praça Central, 10'})=>{
  ctx.saved=address;ctx.shop=store;
  vm.runInContext('address=saved;store=shop;updateAddressButton()',ctx);
  return ['#addressLabel','#addressText','#addressNumber'].map(k=>querySelector(k).textContent);
 };
 assert.deepEqual(update({method:'Entrega'}),['Entrega ou retirada','Definir endereço','']);
 const delivery={method:'Entrega',street:'Avenida muito longa para telas pequenas',number:'1234'};
 assert.deepEqual(update(delivery),['Entregar em',delivery.street,', 1234']);
 assert.deepEqual(update({method:'Retirada'}),['Retirada na loja','Praça Central, 10','']);
 assert.equal(querySelector('.toolbar .address').classList.isPickup,true);
 assert.deepEqual(update(delivery,{delivery:false,pickup:true,name:'Delfiore'}),['Retirada na loja','Delfiore','']);
 assert.deepEqual(update({method:'Retirada'},{delivery:true,pickup:false}),['Entrega','Definir endereço','']);
 assert.equal(querySelector('.toolbar .address').classList.isPickup,false);
});
