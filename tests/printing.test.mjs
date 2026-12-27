import test from 'node:test';
import {openHours} from './open-hours.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {validateConfig,runOnce,escposBytes,wrapText} from '../comandeira/bridge.mjs';
import vm from 'node:vm';

test('Comandas: fila persistente, autenticação isolada, teste, impressão simulada e conferência',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'delfiore-print-')),password='Teste-Comandas-2026!';
 let proc,base,cookie,token,tcp,network,received=[],order,siteOrder,originalClaim;
 async function start(){
  proc=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:folder,ADMIN_PASSWORD:password,NODE_ENV:'development',PUBLIC_URL:'https://pizzaria-eskala.vercel.app',POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''},stdio:['ignore','pipe','pipe']});
  base=await new Promise((resolve,reject)=>{let err='';proc.stderr.on('data',x=>err+=x);proc.stdout.on('data',x=>{const m=x.toString().match(/localhost:(\d+)/);if(m)resolve('http://127.0.0.1:'+m[1])});proc.once('exit',()=>reject(Error(err)));setTimeout(()=>reject(Error('Timeout '+err)),5000).unref()});
 }
 async function stop(){if(proc&&proc.exitCode===null){const d=new Promise(r=>proc.once('exit',r));proc.kill();await d}}
 async function call(route,body,opts={}){
  const {admin=false,auth=false,status=200,headers={}}=opts;
  const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{...(admin&&cookie?{Cookie:cookie}:{}),...(auth?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));if(route.endsWith('/login')&&r.ok)cookie=r.headers.get('set-cookie').split(';')[0];return j;
 }
 const adm=b=>call('/api/admin/printing',b,{admin:true});
 const claim=(body={})=>call('/api/print/claim',body,{auth:true});
 const ack=(j,status='sent',extra={})=>call('/api/print/ack',{id:j.id,lease:j.lease,status,...extra},{auth:true});
 const pdvBody={origin:'Balcão',method:'Balcão',name:'',phone:'',payment:'cash',cart:[{id:0,qty:1,size:'grande',flavors:[0,1],border:1,note:'Sem cebola\x1b'}],paymentConfirmed:true};
 async function pdvOrder(){const q=await call('/api/admin/pdv/quote',pdvBody,{admin:true});return await call('/api/admin/pdv/orders',{...pdvBody,expectedTotal:q.total,requestId:randomUUID()},{admin:true,status:201})}
 try{
  await start();await call('/api/admin/login',{password},{headers:{Origin:base}});
  await t.test('segurança, sem chave e modo automático desativado',async()=>{
   const p=await adm();assert.equal(p.automatic,false);assert.equal(p.configured,false);
   await call('/api/admin/printing',undefined,{status:401});await call('/api/print/claim',{}, {status:401});await call('/api/print/ack',{}, {status:401});
   await call('/api/admin/printing',{action:'automatic',enabled:true,confirmed:true},{admin:true,status:400});
   const early=await pdvOrder();assert.equal(early.paid,true);assert.equal((await adm()).jobs.length,0);
   const generated=await adm({action:'rotate'});token=generated.token;assert.match(token,/^[0-9a-f]{64}$/);
   assert.equal((await adm()).configured,true);assert.equal((await adm()).automatic,false);assert.doesNotMatch(JSON.stringify(await adm()),new RegExp(token));
   await call('/api/admin/session',undefined,{auth:true,status:401});
   await call('/api/admin/printing',{action:'automatic',enabled:true,confirmed:true},{admin:true,status:409});
  });
  await t.test('conector preview aceita apenas teste e registra simulação, sem habilitar impressão',async()=>{
   const testJob=await adm({action:'test'});
   const preview=validateConfig({site:base,token,mode:'preview',previewDirectory:folder,columns:32});
   const r=await runOnce(preview);assert.equal(r.id,testJob.id);assert.equal(r.status,'simulated');
   const file=readdirSync(folder).find(x=>x.endsWith('.txt'));assert.ok(file);
   assert.match(readFileSync(path.join(folder,file),'utf8'),/SEM PEDIDO\s+REAL/);
   const p=await adm();assert.equal(p.testedAt,null);assert.equal(p.jobs.find(j=>j.id===r.id).status,'simulated');assert.equal(p.online,true);
  });
  await t.test('conector de rede em servidor TCP simulado e habilitação após conferir teste',async()=>{
   tcp=net.createServer(socket=>{const data=[];socket.on('data',x=>data.push(x));socket.on('end',()=>{received.push(Buffer.concat(data));socket.end()})});
   await new Promise(r=>tcp.listen(0,'127.0.0.1',r));
   network=validateConfig({site:base,token,mode:'network',printerHost:'127.0.0.1',printerPort:tcp.address().port,columns:48,cut:true});
   const j=await adm({action:'test'});const r=await runOnce(network);assert.equal(r.id,j.id);assert.equal(r.status,'sent');
   for(let i=0;received.length<1&&i<20;i++)await new Promise(r=>setTimeout(r,10));
   assert.match(received[0].toString('ascii'),/COMANDA DE TESTE/);assert.deepEqual([...received[0].subarray(0,2)],[27,64]);
   const p=await adm();assert.ok(p.testedAt);assert.equal(p.jobs.find(x=>x.id===j.id).status,'sent');
   await call('/api/admin/printing',{action:'automatic',enabled:true},{admin:true,status:409});
   await adm({action:'automatic',enabled:true,confirmed:true});assert.equal((await adm()).automatic,true);
   assert.equal((await adm()).trigger,'accepted');
   await adm({action:'trigger',trigger:'received'});
  });
  await t.test('PDV e site: criação idempotente, fila automática, dados do pedido preservados',async()=>{
   order=await pdvOrder();
   const s=await call('/api/admin/settings',undefined,{admin:true});
   await call('/api/admin/settings',{...s,...openHours(),acceptingOrders:true,address:'Rua Teste 99',phone:'5511999990000',hours:'18h',privacy:'Teste',city:'Caieiras',zones:[{name:'Centro',fee:500}],payments:['cash'],minimum:0},{admin:true});
   const site={cart:[{id:0,qty:1,size:'grande',flavors:[0],border:0}],method:'Entrega',name:'Cliente Teste',phone:'11990000000',street:'Rua Ficticia',number:'10',district:'Centro',payment:'cash',change:10000};
   const q=await call('/api/quote',site,{headers:{Origin:base}});const b={...site,requestId:randomUUID(),expectedTotal:q.total};
   const both=await Promise.all([call('/api/orders',b,{status:201,headers:{Origin:base}}),call('/api/orders',b,{status:201,headers:{Origin:base}})]);
   assert.equal(both[0].id,both[1].id);siteOrder=both[0];
   const p=await adm();assert.equal(p.counts.pending,2);assert.equal(p.jobs.filter(j=>j.orderId===siteOrder.id).length,1);
   // Preview mode must never claim or consume real orders.
   const preview=validateConfig({site:base,token,mode:'preview',previewDirectory:folder});
   assert.equal((await runOnce(preview)).status,'idle');
   assert.equal((await adm()).counts.pending,2);
   // No plaintext token in the stored settings.
   const db=new DatabaseSync(path.join(folder,'eskala.sqlite'));
   const cfg=db.prepare('SELECT value FROM config WHERE key=?').get('delfiore:print:v1:settings').value;assert.ok(!cfg.includes(token));db.close();
  });
  await t.test('claims exclusivos, confirmação repetida e textos sem segredos',async()=>{
   const results=await Promise.all([claim(),claim()]);const j=results.find(r=>r.job).job;
   assert.equal(results.filter(r=>r.job).length,1);assert.equal(j.orderId,order.id);
   assert.equal(j.layout.version,1);assert.equal(j.layout.width,198);assert.match(JSON.stringify(j.layout),/SEM CEBOLA/);assert.ok(!JSON.stringify(j.layout).includes(token));
   assert.match(j.text,/Sem cebola/);assert.doesNotMatch(j.text,/\x1b|token|pixKey/);assert.match(j.text,/TOTAL:/);assert.match(j.text,/PAGAMENTO CONFIRMADO/);
   await call('/api/print/ack',{id:j.id,lease:'wrong',status:'sent'},{auth:true,status:409});
   await call('/api/admin/printing',{action:'rotate'},{admin:true,status:409});await ack(j);await ack(j);
   originalClaim=await claim();assert.equal(originalClaim.job.orderId,siteOrder.id);assert.match(originalClaim.job.text,/Rua Ficticia/);
   assert.doesNotMatch(originalClaim.job.text,new RegExp(siteOrder.token));assert.match(originalClaim.job.text,/A RECEBER/);
  });
  await t.test('falha de conexão/reinício: estado incerto não é reimpresso automaticamente',async()=>{
   await stop();
   const db=new DatabaseSync(path.join(folder,'eskala.sqlite'));
   const key='delfiore:print:v1:job:'+originalClaim.job.id,r=JSON.parse(db.prepare('SELECT value FROM config WHERE key=?').get(key).value);r.leaseUntil=Date.now()-1;db.prepare('UPDATE config SET value=? WHERE key=?').run(JSON.stringify(r),key);db.close();
   await start();assert.equal((await claim()).job,null);
   const p=await adm();assert.equal(p.counts.needs_review,1);assert.equal(p.jobs.find(x=>x.id===originalClaim.job.id).status,'needs_review');
   await call('/api/admin/printing',{action:'retry',id:originalClaim.job.id,confirmed:false},{admin:true,status:400});
   await adm({action:'retry',id:originalClaim.job.id,confirmed:true});const retry=(await claim()).job;assert.equal(retry.id,originalClaim.job.id);assert.notEqual(retry.lease,originalClaim.job.lease);
   await call('/api/print/ack',{id:retry.id,lease:originalClaim.job.lease,status:'sent'},{auth:true,status:409});await ack(retry);
   assert.equal((await adm()).jobs.find(x=>x.id===retry.id).attempts,2);
  });
  await t.test('cancelamentos, pausa, envio manual e rotação de chave',async()=>{
   const pending=await pdvOrder();await call('/api/admin/orders/'+pending.id,{action:'status',status:'canceled',refundConfirmed:true},{admin:true});
   const cancel=(await claim()).job;assert.equal(cancel.kind,'cancel');assert.equal(cancel.orderId,pending.id);assert.match(cancel.text,/NAO PREPARAR/);await ack(cancel);
   assert.equal((await adm()).jobs.find(j=>j.orderId===pending.id&&j.kind==='order').status,'canceled');
   await adm({action:'automatic',enabled:false});const manual=await pdvOrder();assert.equal((await adm()).counts.pending,0);
   const j=await adm({action:'order',orderId:manual.id,confirmed:true});
   await call('/api/admin/printing',{action:'order',orderId:manual.id,confirmed:true},{admin:true,status:409});
   await ack((await claim()).job,'needs_review',{error:'Falha no dispositivo'});
   await adm({action:'dismiss',id:j.id,confirmed:true});
   const repeat=await adm({action:'order',orderId:manual.id,confirmed:true});assert.equal(repeat.kind,'reprint');
   await adm({action:'dismiss',id:repeat.id,confirmed:true});
   const old=token;token=(await adm({action:'rotate'})).token;assert.notEqual(old,token);assert.equal((await adm()).testedAt,null);
   await call('/api/print/claim',{}, {headers:{Authorization:'Bearer '+old},status:401});
  });
  await t.test('USB indisponível preserva a fila; ao aceitar imprime uma vez',async()=>{
   await adm({action:'trigger',trigger:'accepted'});
   const testJob=await adm({action:'test'});
   assert.equal((await claim({deviceState:'unavailable'})).job,null);
   assert.equal((await adm()).deviceState,'unavailable');
   assert.equal((await adm()).counts.pending,1);
   const j=(await claim({deviceState:'ready'})).job;assert.equal(j.id,testJob.id);await ack(j);
   await adm({action:'automatic',enabled:true,confirmed:true});
   const site={cart:[{id:0,qty:1,size:'grande',flavors:[0],border:0}],method:'Entrega',name:'Cliente Teste',phone:'11990000000',street:'Rua Ficticia',number:'10',district:'Centro',payment:'cash'};
   const q=await call('/api/quote',site,{headers:{Origin:base}});
   const o=await call('/api/orders',{...site,requestId:randomUUID(),expectedTotal:q.total},{status:201,headers:{Origin:base}});
   assert.equal((await adm()).jobs.filter(j=>j.orderId===o.id).length,0);
   await call('/api/admin/orders/'+o.id,{action:'status',status:'accepted'},{admin:true});
   assert.equal((await adm()).jobs.filter(j=>j.orderId===o.id).length,1);
   await call('/api/admin/orders/'+o.id,{action:'status',status:'accepted'},{admin:true,status:409});
   assert.equal((await claim({deviceState:'ready'})).job.orderId,o.id);
  });
  await t.test('validações de API e aliases: entradas inválidas não geram erros 500',async()=>{
   await call('/api/quote',{cart:[null]}, {status:400});
   await call('/api/admin/overview?from=2026-02-30',undefined,{admin:true,status:400});
   const s=await call('/api/admin/settings',undefined,{admin:true});
   await call('/api/admin/settings',{...s,zones:[null]}, {admin:true,status:400});
   await call('/api/admin/catalog',{kind:'item',id:null,name:'Teste',desc:'',cat:'Bebidas',price:1,img:'',options:[null],archived:false},{admin:true,status:400});
   await call('/api/admin/login',{password},{headers:{Origin:'https://externo.invalid'},status:403});
  });
 }finally{await stop();if(tcp)await new Promise(r=>tcp.close(r));rmSync(folder,{recursive:true,force:true})}
});

test('Conector: formato de bobina, caracteres de controle e nenhuma impressão real no modo preview',()=>{
 assert.ok(wrapText('a'.repeat(100),32).split('\n').every(x=>x.length<=32));
 const bytes=escposBytes('Ação café\nPedido\x1b\x00',32,true);assert.match(bytes.toString('ascii'),/Acao cafe/);
 assert.deepEqual([...bytes.subarray(0,2)],[27,64]);assert.deepEqual([...bytes.subarray(-3)],[29,86,0]);assert.equal([...bytes].filter(n=>n===27).length,1);
 assert.throws(()=>validateConfig({site:'http://example.com',token:'a'.repeat(64),mode:'preview'}));
 assert.throws(()=>validateConfig({site:'https://example.com',token:'a'.repeat(64),mode:'network',printerHost:'',printerPort:9100}));
});

test('Painel Comandas: status, ações, segredo e pedido manual',()=>{
 const elements=new Map(),document={querySelector(sel){if(!elements.has(sel))elements.set(sel,{innerHTML:'',textContent:'',className:'',classList:{add(){},remove(){},toggle(){}},close(){},showModal(){},querySelectorAll:()=>[]});return elements.get(sel)},querySelectorAll:()=>[],addEventListener(){}};
 const c=vm.createContext({document,console,Intl,Date,URLSearchParams,clearTimeout,setTimeout,navigator:{},window:{},confirm:()=>true});
 const ev=s=>vm.runInContext(s,c);ev(readFileSync('public/pdv.js','utf8'));ev(readFileSync('public/printing.js','utf8'));ev(readFileSync('public/admin.js','utf8').replace("api('session').then(showShell).catch(showLogin);",""));
 ev("printingState={configured:true,automatic:true,testedAt:'2026-12-22T00:00:00.000Z',online:true,lastSeen:'2026-12-22T00:00:00.000Z',counts:{pending:1,processing:0,needs_review:1},jobs:[{id:'X',orderId:'E123',created:'2026-12-22T00:00:00.000Z',kind:'order',status:'needs_review',error:'<erro>',attempts:2}]}");
 assert.doesNotMatch(ev('printingView()'),/Pausar automático/);ev('manager=true');const html=ev('printingView()');assert.match(html,/Pausar automático/);assert.match(html,/Reenviar/);assert.match(html,/Resolver sem reenviar/);assert.match(html,/&#60;erro&#62;/);assert.doesNotMatch(html,/<erro>/);assert.match(readFileSync('public/admin.html','utf8'),/data-view="printing"/);
});
