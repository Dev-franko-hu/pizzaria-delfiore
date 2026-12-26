import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {PNG} from 'pngjs';
import jsQR from 'jsqr';
import {testCnpj} from './pix-fixture.mjs';
import {openHours} from './open-hours.mjs';

function fields(s){
 const result={};
 while(s.length){
  const tag=s.slice(0,2),size=Number(s.slice(2,4));
  assert.ok(size>0&&s.length>=4+size);
  result[tag]=s.slice(4,4+size);
  s=s.slice(4+size);
 }
 return result;
}

test('Pix e caixa em banco isolado, sem contato com bancos ou impressoras',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'delfiore-pix-')),password=randomUUID();
 const child=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,DATA_DIR:dir,PORT:'0',HOST:'127.0.0.1',ADMIN_PASSWORD:password,NODE_ENV:'development',POSTGRES_URL:'',SUPABASE_DB_URL:'',DATABASE_URL:''}});
 let cookie='',token='',db;
 t.after(async()=>{
  db?.close();
  if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
  rmSync(dir,{recursive:true,force:true});
 });
 const base='http://127.0.0.1:'+String((await once(child.stdout,'data'))[0]).match(/localhost:(\d+)/)[1]+'/api/';
 async function call(route,data,expected=200){
  const r=await fetch(base+route,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...(route.startsWith('admin/')?{cookie}:{}),...(route.startsWith('print/')?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  if(route==='admin/login')cookie=r.headers.get('set-cookie').split(';')[0];
  const j=route.includes('export/')?await r.text():await r.json();
  if(expected===null)return r.status;
  assert.equal(r.status,expected,route+' '+(j.error||''));return j;
 }
 await call('admin/login',{password});
 db=new DatabaseSync(join(dir,'eskala.sqlite'));
 const config={...await call('admin/settings'),...openHours(),acceptingOrders:true,delivery:false,pickup:true,address:'Loja Teste',phone:'5511999990000',privacy:'Teste',hours:'Teste',payments:['pix','cash','card-credit'],pixKey:testCnpj(),pixName:'Loja Fictícia',pixCity:'Cidade Teste (Bairro)',pixChecked:true,pixHolderCheck:'Loja Fictícia'};
 const admin=(b,expected)=>call('admin/printing',b,expected);
 const claim=async()=> (await call('print/claim',{})).job;
 const ack=j=>call('print/ack',{id:j.id,lease:j.lease,status:'sent'});
 const confirm={action:'payment',confirmed:true,statementChecked:true};
 const cancel={action:'status',status:'canceled'};
 const post=(id,b,status)=>call('admin/orders/'+id,b,status);
 const report=()=>call('admin/overview');
 const order=(qty=1,payment='pix')=>({requestId:randomUUID(),method:'Retirada',name:'Teste',phone:'11999990000',payment,cart:[{id:0,qty,size:'grande',flavors:[0],border:0}],expectedTotal:qty*5000});
 await t.test('Chave, titular e alteração dos dados exigem nova conferência',async()=>{
  for(const patch of [{pixKey:'123'},{pixKey:'00000000000000'},{pixHolderCheck:'Outra Pessoa'},{pixChecked:false,pixVerified:true},{pixCity:''}])
   await call('admin/settings',{...config,...patch},400);
  await call('admin/settings',config);
  await call('admin/settings',{...config,pixName:'Segundo titular',pixChecked:false},400);
  await call('admin/settings',{...config,pixCity:'Outra Cidade',pixChecked:false},400);
  const menu=await call('menu');assert.ok(menu.settings.payments.includes('pix'));assert.ok(!JSON.stringify(menu).includes(config.pixKey));
  const f=menu.catalog.savory[0];
  await call('admin/catalog',{kind:'flavor',type:'s',id:0,name:f[0],desc:f[1],large:50,small:f[3],img:f[4],archived:false});
  token=(await admin({action:'rotate'})).token;
  await admin({action:'test'});await ack(await claim());
  await admin({action:'automatic',enabled:true,confirmed:true});
 });
 let a,b;
 await t.test('Leitura independente do QR, valor do servidor, código individual, repetição',async()=>{
  const request={...order(2),paid:true,paymentConfirmed:true,pixKey:'invalida',total:1};
  await call('orders',{...request,expectedTotal:1},409);
  a=await call('orders',order(1),201);b=await call('orders',request,201);
  assert.equal(b.paid,false);assert.equal(b.statusLabel,'Aguardando pagamento');
  const png=PNG.sync.read(Buffer.from(b.pixQr.split(',')[1],'base64'));
  const decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height);
  assert.equal(decoded.data,b.pixCode);assert.notEqual(a.pixCode,b.pixCode);
  const code=fields(decoded.data);
  assert.equal(code['54'],'100.00');assert.equal(code['53'],'986');assert.equal(fields(code['62'])['05'],b.id);
  assert.equal(code['59'],'LOJA FICTICIA');assert.equal(code['60'],'CIDADE TESTE');
  assert.equal(fields(code['26'])['01'],testCnpj());
  let crc=65535;
  for(const byte of Buffer.from(b.pixCode.slice(0,-4)))for(let i=7;i>=0;i--){
   const top=((crc>>15)^(byte>>i))&1;crc=((crc*2)&65535)^(top?4129:0);
  }
  assert.equal(parseInt(code['63'],16),crc);
  assert.equal((await call('orders',request,201)).pixCode,b.pixCode);
  assert.equal((await call('track',{token:b.token})).pixCode,b.pixCode);
  assert.equal((await report()).ledger.length,0);
 });
 await t.test('Bloqueio no servidor de produção, envio manual, reenvio e fila antiga',async()=>{
  assert.equal(await claim(),null);
  for(const status of ['accepted','preparing','ready','out','completed'])await post(b.id,{action:'status',status},409);
  await post(b.id,{action:'payment',confirmed:true},400);
  await admin({action:'order',orderId:b.id,confirmed:true},409);
  const prefix='delfiore:print:v1:',id=Date.now()+'-00000000000000000000';
  const put=(k,v)=>db.prepare('INSERT OR REPLACE INTO config(key,value) VALUES(?,?)').run(prefix+k,JSON.stringify(v));
  const job={kind:'order',id,orderId:b.id,status:'needs_review',attempts:0};
  put('job:'+id,job);put('order:'+b.id,id);
  await admin({action:'retry',id,confirmed:true},409);
  put('job:'+id,{...job,status:'pending'});put('queue:'+id,'order');
  assert.equal(await claim(),null);
  await post(a.id,cancel);
  assert.equal((await report()).ledger.length,0);assert.equal((await call('track',{token:a.token})).pixCode,undefined);
 });
 await t.test('Confirmações simultâneas lançam uma venda e uma única comanda',async()=>{
  const results=await Promise.all([post(b.id,confirm,null),post(b.id,confirm,null)]);
  assert.deepEqual(results.sort(),[200,409]);
  const data=await report();assert.equal(data.ledger.length,1);assert.equal(data.stats.received,10000);
  const paid=await call('track',{token:b.token});assert.ok(paid.paid);assert.ok(!paid.pixCode&&!paid.pixQr&&!paid.pixKey);
  assert.equal(await claim(),null); // Pix confirmado, aguardando aceite.
  await post(b.id,{action:'status',status:'accepted'});
  await admin({action:'order',orderId:b.id,confirmed:true},409);
  const j=await claim();assert.equal(j.orderId,b.id);assert.match(j.text,/PAGAMENTO CONFIRMADO/);assert.ok(!j.text.includes(config.pixKey));
  await ack(j);assert.equal(await claim(),null);
  await admin({action:'order',orderId:b.id,confirmed:true},409);
  assert.equal(await claim(),null);
  await post(b.id,{action:'status',status:'preparing'});
 });
 await t.test('Dois cancelados, R$ 50 sem pagamento e R$ 100 devolvidos, caixa e vendas zerados',async()=>{
  await post(b.id,cancel,409);
  const refund={...cancel,refundConfirmed:true};
  assert.deepEqual((await Promise.all([post(b.id,refund,null),post(b.id,refund,null)])).sort(),[200,409]);
  const {orders,stats,ledger}=await report();
  assert.equal(orders.length,2);assert.equal(stats.valid_orders,0);
  for(const field of ['received','sales','income','expense','unpaid','balance','pending'])assert.equal(stats[field],0,field);
  assert.equal(stats.refunds,10000);assert.equal(ledger.length,2);
  assert.equal(orders.find(o=>o.id===a.id).refunded,0);
  assert.equal(orders.find(o=>o.id===b.id).refunded,10000);
  assert.equal(orders.find(o=>o.id===b.id).refundDue,0);
  const csv=await call('admin/export/finance');assert.match(csv,/"-100,00"|"'-100,00"/);assert.match(csv,/Venda líquida/);
  const notice=await claim();assert.equal(notice.kind,'cancel');await ack(notice);
 });
 await t.test('PDV não confirma Pix na criação e os demais meios mantêm impressão',async()=>{
  const pdv={...order(),origin:'Balcão',method:'Balcão',paymentConfirmed:true};
  const pix=await call('admin/pdv/orders',pdv,201);
  assert.equal(pix.awaitingPayment,true);assert.equal(await claim(),null);
  await post(pix.id,cancel);
  const cash=await call('admin/pdv/orders',{...pdv,payment:'cash',requestId:randomUUID()},201);
  const job=await claim();assert.equal(job.orderId,cash.id);await ack(job);
  await post(cash.id,{...cancel,refundConfirmed:true});
  assert.equal((await report()).stats.balance,0);
 });
 await t.test('Cancelar agora e confirmar a devolução depois, uma única vez',async()=>{
  const pending=await call('orders',order(),201);
  await post(pending.id,confirm);
  await post(pending.id,{...cancel,refundPending:true});
  const before=await report();
  assert.equal(before.stats.received,0);assert.equal(before.stats.balance,5000);
  assert.equal(before.stats.unpaid,0);assert.equal(before.stats.valid_orders,0);
  assert.equal(before.orders.find(o=>o.id===pending.id).refundDue,5000);
  await post(pending.id,confirm,409);
  const refund={action:'refund',amount:5000,refundConfirmed:true};
  await post(pending.id,{...refund,amount:4999},409);
  assert.deepEqual((await Promise.all([post(pending.id,refund,null),post(pending.id,refund,null)])).sort(),[200,409]);
  const after=await report();
  assert.equal(after.stats.balance,0);
  assert.equal(after.orders.find(o=>o.id===pending.id).refundDue,0);
  assert.equal(after.ledger.filter(l=>l.order_id===pending.id&&l.kind==='refund').length,1);
 });
 await t.test('Saneamento histórico, estorno pendente, duplicatas e datas distintas',async()=>{
  const past=await call('orders',order(),201);await post(past.id,cancel);
  const insert=(kind,date)=>db.prepare('INSERT INTO ledger(kind,amount,label,method,order_id,created) VALUES(?,?,?,?,?,?)').run(kind,5000,'Histórico de teste','pix',past.id,date);
  insert('sale','2022-05-01T20:00:00Z');insert('sale','2022-05-01T20:00:01Z');
  const data=await report();assert.equal(data.stats.received,0);assert.equal(data.stats.balance,5000);
  assert.equal(data.orders.find(o=>o.id===past.id).refundDue,5000);
  const fix={action:'refund',amount:5000,refundConfirmed:true};
  await post(past.id,{...fix,refundConfirmed:false},409);
  await post(past.id,fix);await post(past.id,fix,409);
  insert('refund','2022-05-02T20:00:00Z');
  const after=await report();assert.equal(after.stats.balance,0);
  assert.equal(after.ledger.filter(l=>l.order_id===past.id&&l.adjusted).length,2);
  const prior=await call('admin/overview?from=2022-05-01&to=2022-05-01');
  assert.equal(prior.stats.balance,5000);assert.equal(prior.stats.received,0);
 });
});
