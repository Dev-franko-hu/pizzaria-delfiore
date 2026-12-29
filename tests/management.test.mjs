import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,scryptSync} from 'node:crypto';
import {testCnpj} from './pix-fixture.mjs';
const folder=mkdtempSync(path.join(tmpdir(),'eskala-pdv-'));let proc,base,cookie='';
const pass='Teste-PDV-senha-2026!';
const origin={origin:'Balcão',method:'Balcão',name:'',phone:'',payment:'cash',cart:[{id:0,qty:1,size:'grande',flavors:[0,1],border:1,note:'Sem cebola'}],change:10000,coupon:''};
async function call(url,b,auth=true){const r=await fetch(base+url,{method:b===undefined?'GET':'POST',headers:{...(auth?{cookie}:{}),...(b===undefined?{}:{'Content-Type':'application/json'})},...(b===undefined?{}:{body:JSON.stringify(b)})});return {status:r.status,body:await r.json(),headers:r.headers}}
async function post(url,b,status=200,auth=true){const r=await call(url,b,auth);assert.equal(r.status,status,JSON.stringify(r.body));return r.body}
const admin='/api/admin/',pdv=admin+'pdv/';
test('Gerência e atendimento com sessões individuais e revogação imediata',async t=>{
 try{
 const legacy=new DatabaseSync(path.join(folder,'eskala.sqlite'));
 legacy.exec("CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO config VALUES('schema_version','1');CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,detail TEXT NOT NULL,created TEXT NOT NULL);INSERT INTO audit(action,detail,created) VALUES('anterior','preservado','2025-01-01T12:00:00Z')");
 const old='Senha-compartilhada-2025';
 legacy.prepare("INSERT INTO config VALUES('password',?)").run(JSON.stringify({salt:'legado',hash:scryptSync(old,'legado',64).toString('hex')}));
 legacy.close();
 proc=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:folder,ADMIN_PASSWORD:old,DELFIORE_OWNER_PASSWORD:pass,NODE_ENV:'development',POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''},stdio:['ignore','pipe','pipe']});
 base=await new Promise((resolve,reject)=>{proc.stdout.on('data',b=>{const m=b.toString().match(/localhost:(\d+)/);if(m)resolve('http://127.0.0.1:'+m[1])});proc.on('exit',()=>reject(Error('Servidor encerrou')));setTimeout(()=>reject(Error('Timeout')),5000).unref()});
 await post(admin+'login',{password:old},401,false);
 const login=await call(admin+'login',{username:"proprietaria",password:pass});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
 assert.ok((await post(admin+'management')).audit.some(a=>a.detail==='preservado'));
 const owner=cookie,account={username:'ana',password:'Teste-atendimento-2026',role:'attendant',active:true};
 await post(admin+'staff',account);
 const employee=await call(admin+'login',account);
 assert.equal(employee.body.role,'attendant');
 cookie=employee.headers.get('set-cookie').split(';')[0];
 const staffCookie=cookie;
 await t.test('bloqueia leitura e escrita diretas',async()=>{
  for(const route of ['staff','management','overview','orders','inventory','export/finance','export/orders','backup'])
   await post(admin+route,undefined,403);
  for(const route of ['staff','ledger','password'])
   await post(admin+route,{...account,role:'manager'},403);
  await post(admin+'printing',{action:'rotate'},403);
  await post(admin+'printing');
  await post(admin+'pdv/config');
  await post(admin+'pdv/menu');
 });
 await t.test('atendente altera loja, pagamentos, contatos, cardápio e cupons',async()=>{
  const settings=await post(admin+'settings');
  await post(admin+'settings',{...settings,address:'Rua Teste, 45',email:'balcao@example.com',payments:['cash']});
  const changed=await post(admin+'settings');
  assert.equal(changed.address,'Rua Teste, 45');
  assert.equal(changed.email,'balcao@example.com');
  assert.deepEqual(changed.payments,['cash']);
  await post(admin+'catalog',{kind:'border',id:null,name:'Teste',price:5,archived:false});
  assert.equal((await post(admin+'catalog')).borders.at(-1)[0],'Teste');
  await post(admin+'coupons',{code:'TESTE7',kind:'percent',value:7,minimum:0,max_uses:10,active:true});
  assert.equal((await post(admin+'coupons'))[0].code,'TESTE7');
 });
 await t.test('destinatário Pix e conferência exclusivos da Gerência',async()=>{
  cookie=owner;
  const initial=await post(admin+'settings');
  const saved=await post(admin+'settings',{...initial,payments:['cash','pix'],pixKey:testCnpj(),pixName:'Loja Fictícia',pixCity:'Cidade Teste',pixChecked:true,pixHolderCheck:'Loja Fictícia'});
  assert.ok(saved.pixVerifiedAt);
  cookie=staffCookie;
  const snapshot=await post(admin+'settings');
  assert.equal(snapshot.pixVerified,true);
  for(const patch of [{pixKey:'123',role:'manager'},{pixName:'Outro titular'},{pixCity:'Outra cidade'},{pixChecked:true,pixHolderCheck:'Loja Fictícia'},{pixVerifiedAt:'2030-01-01'},{pixVerified:false}]){
   await post(admin+'settings',{...snapshot,...patch},403);
  }
  const {pixKey,pixName,pixCity,pixVerifiedAt,pixVerified,...ordinary}=snapshot;
  const changed=await post(admin+'settings',{...ordinary,email:'atendimento@example.com',payments:['cash'],pixChecked:false});
  assert.equal(changed.email,'atendimento@example.com');
  for(const k of ['pixKey','pixName','pixCity','pixVerifiedAt'])assert.equal(changed[k],saved[k]);
  const reenabled=await post(admin+'settings',{...ordinary,email:changed.email,payments:['cash','pix'],pixChecked:false});
  assert.equal(reenabled.pixVerifiedAt,saved.pixVerifiedAt);
  assert.ok((await post('/api/menu',undefined,200,false)).settings.payments.includes('pix'));
  assert.ok((await post(admin+'pdv/config')).payments.includes('pix'));
 });
 const q=await post(pdv+'quote',origin);
 const order=await post(pdv+'orders',{...origin,expectedTotal:q.total,requestId:randomUUID(),paymentConfirmed:false},201);
 const route=admin+'orders/'+order.id;
 await t.test('fila sem valores, detalhes, pagamento e restrição de estorno',async()=>{
  const queue=await post(admin+'queue');
  assert.equal(queue[0].id,order.id);
  for(const key of ['total','subtotal','lines','token','fee','discount'])assert.ok(!(key in queue[0]));
  assert.equal((await post(route,{action:'detail'})).total,q.total);
  await post(route,{action:'status',status:'canceled'},403);
  await post(route,{action:'payment',confirmed:true});
  await post(route,{action:'status',status:'canceled',refundConfirmed:true},403);
  await post(route,{action:'refund'},403);
  if(order.status==='new')await post(route,{action:'status',status:'accepted'});
  await post(route,{action:'status',status:'preparing'});
 });
 cookie=owner;
 await t.test('gerência confere valores, auditoria, cancela e estorna',async()=>{
  const report=await post(admin+'management');
  assert.equal(report.sums.received,q.total);
  assert.equal(report.methods[0][1],q.total);
  assert.ok(report.audit.some(a=>a.action==='pedido payment'&&a.detail.includes('@ana')&&Date.parse(a.created)));
  assert.ok((await post(admin+'staff')).every(u=>!u.credential));
  await post(route,{action:'status',status:'canceled',refundConfirmed:true});
  const after=await post(admin+'management');
  assert.equal(after.sums.received,0);
  assert.equal(after.sums.balance,0);
  assert.equal(after.canceled,1);
 });
 cookie=staffCookie;
 await post(route,{action:'detail'},404);
 assert.deepEqual(await post(admin+'queue'),[]);
 cookie=owner;
 await post(admin+'staff',{...account,edit:true,active:false,password:''});
 cookie=staffCookie;
 await post(admin+'session',undefined,401);
 await post(admin+'login',account,401);
 }finally{if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}rmSync(folder,{recursive:true,force:true})}
});

import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('telas por perfil e troca de usuário no mesmo computador',async()=>{
 const nodes=new Map();
 const nav=['management','orders','finance','printing','pdv','catalog','coupons','settings','security'].map(view=>({dataset:{view},classList:{toggle(){}}}));
 const document={
  querySelectorAll:()=>nav,addEventListener(){},
  querySelector(s){
   if(!nodes.has(s))nodes.set(s,{classList:{toggle(){}},reset(){},showModal(){},close(){},replaceChildren(){this.innerHTML=''}});
   return nodes.get(s);
  }
 };
 const ctx=vm.createContext({document,window:{},setInterval(){},clearInterval(){},setTimeout(){},clearTimeout(){},URLSearchParams,console});
 const ev=s=>vm.runInContext(s,ctx);
 for(const file of ['pdv','printing','admin'])ev(readFileSync('public/'+file+'.js','utf8').replace("api('session').then(showShell).catch(showLogin);",''));
 ev(`api=async url=>{
  if(url.startsWith('management?'))return {sums:{received:12300,manualIncome:0,gross:12300,expense:0,refunds:0,balance:12300},methods:[['Dinheiro',12300]],audit:[],canceled:0};
  if(url==='staff')return [{username:'ana',active:1,role:'attendant'}];
  if(url==='queue')return [{customer:{name:'Cliente',phone:''},created:new Date().toISOString(),id:'E0000000001',status:'new',chargeable:true,payment:'cash'}];
  if(['settings','pdv/config'].includes(url))return {};
  throw Error(url);
 }`);
 ev("showShell({username:'proprietaria',role:'manager'})");
 await ev('load()');
 const content=document.querySelector('#content');
 assert.match(content.innerHTML,/Faturamento/);
 assert.match(content.innerHTML,/Adicionar funcionário/);
 const formExpr="paymentsPanel({payments:['pix','cash'],paymentNames:{},pixVerified:true,pixKey:'00000000999999',pixName:'Loja Teste',pixCity:'Cidade Teste'})";
 assert.match(ev(formExpr),/name="pixKey"/);
 assert.match(ev(formExpr),/name="pixChecked"/);
 ev("staffModal('ana')");
 assert.match(document.querySelector('#modalContent').innerHTML,/Bloqueado/);
 ev("showLogin();showShell({username:'ana',role:'attendant'})");
 await ev('load()');
 assert.deepEqual(nav.filter(b=>!b.hidden).map(b=>b.dataset.view),['orders','printing','pdv','catalog','coupons','settings']);
 assert.match(content.innerHTML,/Aceitar/);
 assert.match(content.innerHTML,/Confirmar recebimento/);
 assert.doesNotMatch(content.innerHTML,/Recusar|Cancelar|Faturamento|Exportar|R\$|123,00|NaN/);
 assert.equal(document.querySelector('#modalContent').innerHTML,'');
 const attendantPayments=ev(formExpr);
 assert.match(attendantPayments,/Somente a Gerência/);
 assert.doesNotMatch(attendantPayments,/name="pix(Key|Name|City|Checked|HolderCheck)"/);
 assert.match(attendantPayments,/Aceitar Pix/);
});
