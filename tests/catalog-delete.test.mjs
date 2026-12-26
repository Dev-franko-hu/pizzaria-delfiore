import test from 'node:test';
import {openHours} from './open-hours.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';

test('Cardápio: ocultar, reexibir e excluir sem reutilizar ID nem alterar vendas',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'delfiore-exclusao-')),password='Teste-Exclusao-2026!';
 let proc,base,cookie;
 async function start(){
  proc=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,ADMIN_PASSWORD:password,NODE_ENV:'development',POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''},stdio:['ignore','pipe','pipe']});
  base=await new Promise((resolve,reject)=>{let err='';proc.stderr.on('data',x=>err+=x);proc.stdout.on('data',x=>{let m=x.toString().match(/localhost:(\d+)/);if(m)resolve('http://127.0.0.1:'+m[1])});proc.once('exit',()=>reject(Error(err)));setTimeout(()=>reject(Error('Timeout '+err)),5000).unref()});
 }
 async function stop(){if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}}
 async function call(route,body,admin=true,status=200,extra={}){
  const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{...(admin&&cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...extra},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));if(route.endsWith('/login'))cookie=r.headers.get('set-cookie').split(';')[0];return data;
 }
 const admin='/api/admin/',update=b=>call(admin+'catalog',b),del=(kind,id,type)=>({kind,id,type,action:'delete',confirmed:true}),show=(kind,id,archived,type)=>({kind,id,type,action:'visibility',archived});
 const item={kind:'item',id:null,name:'Bebida exclusiva teste',desc:'Conteúdo para apagar',cat:'Bebidas',price:12,img:'',options:[],archived:false};
 const flavor={kind:'flavor',id:null,type:'s',name:'Sabor exclusivo teste',desc:'Conteúdo para apagar',large:40,small:25,img:'',archived:false};
 const border={kind:'border',id:null,name:'Borda exclusiva teste',price:5,archived:false};
 let iid,fid,pid,bid,neighbor,order,body;
 try{
  await start();await call(admin+'login',{password},false);
  const s=await call(admin+'settings');
  await call(admin+'settings',{...s,...openHours(),acceptingOrders:true,pickup:true,address:'Rua teste 10',phone:'5511999999999',hours:'18h',privacy:'Teste',city:'Caieiras',zones:[{name:'Centro',fee:0}],payments:['cash'],minimum:0});
  await t.test('criação, ocultação e reexibição sem alterar conteúdo',async()=>{
   let c=await update(item);iid=c.items.at(-1).id;neighbor=structuredClone(c.items[iid-1]);
   c=await update(flavor);fid=c.savory.length-1;pid=c.items.find(p=>p.type==='s'&&p.flavor===fid).id;
   c=await update(border);bid=c.borders.length-1;
   for(const [kind,id,type] of [['item',iid],['flavor',fid,'s'],['border',bid]])await update(show(kind,id,true,type));
   c=(await call('/api/menu',undefined,false)).catalog;assert.equal(c.items[iid].archived,true);assert.equal(c.items[pid].archived,true);assert.equal(c.savory[fid][5],true);assert.equal(c.borders[bid][2],true);
   assert.equal(c.items[iid].name,item.name);assert.equal(c.savory[fid][0],flavor.name);
   for(const [kind,id,type] of [['item',iid],['flavor',fid,'s'],['border',bid]])await update(show(kind,id,false,type));
   c=await call(admin+'catalog');assert.equal(c.items[iid].archived,false);assert.equal(c.items[pid].archived,false);assert.equal(c.savory[fid][5],false);assert.equal(c.borders[bid][2],false);
  });
  await t.test('cria venda antes da exclusão e valida a proteção da operação',async()=>{
   body={origin:'Balcão',method:'Balcão',name:'',phone:'',payment:'cash',cart:[{id:iid,qty:1,choice:0},{id:pid,qty:1,size:'grande',flavors:[fid],border:bid}]};
   const q=await call(admin+'pdv/quote',body);order=await call(admin+'pdv/orders',{...body,expectedTotal:q.total,requestId:randomUUID(),paymentConfirmed:true},true,201);
   assert.equal(order.total,5700);
   await call(admin+'catalog',del('item',iid),false,401);
   await call(admin+'catalog',del('item',iid),true,403,{Origin:'https://outro-site.invalid'});
   await call(admin+'catalog',{...del('item',iid),confirmed:false},true,400);
   await call(admin+'catalog',del('border',0),true,400);
  });
  await t.test('exclui permanentemente conteúdo, bloqueia carrinhos antigos, preserva o histórico',async()=>{
   await update(del('item',iid));await update(del('flavor',fid,'s'));await update(del('border',bid));
   let c=await call(admin+'catalog');assert.deepEqual(c.items[iid-1],neighbor);assert.equal(c.items[iid].deleted,true);assert.equal(c.items[pid].deleted,true);assert.equal(c.savory[fid][6],true);assert.equal(c.borders[bid][3],true);
   assert.doesNotMatch(JSON.stringify(c),/exclusiv[oa] teste|Conteúdo para apagar/);
   const pub=(await call('/api/menu',undefined,false)).catalog;assert.doesNotMatch(JSON.stringify(pub),/exclusiv[oa] teste|Conteúdo para apagar/);
   for(const cart of [[body.cart[0]],[body.cart[1]],[{id:0,qty:1,size:'grande',flavors:[0,fid],border:0}],[{id:0,qty:1,size:'grande',flavors:[0],border:bid}]]){
    await call(admin+'pdv/quote',{...body,cart},true,409);
    await call('/api/quote',{...body,cart,method:'Retirada',name:'Cliente',phone:'11999999999'},false,409);
   }
   await call(admin+'catalog',{...item,id:iid},true,404);
   await call(admin+'catalog',{...flavor,id:fid},true,404);
   await call(admin+'catalog',{...border,id:bid},true,404);
   await call(admin+'catalog',show('item',iid,false),true,404);
   await call(admin+'catalog',del('flavor',fid,'s'),true,404);
   const history=await call(admin+'orders');assert.equal(history.length,1);assert.deepEqual(history[0].lines,order.lines);
   const overview=await call(admin+'overview');assert.equal(overview.stats.received,5700);assert.equal(overview.ledger.length,1);assert.ok(overview.audit.some(a=>a.action.includes('exclusão definitiva')));
   c=await update({...item,name:'Nova bebida'});assert.ok(c.items.at(-1).id>iid);
   c=await update({...flavor,name:'Novo sabor'});assert.ok(c.savory.length-1>fid);
   c=await update({...border,name:'Nova borda'});assert.ok(c.borders.length-1>bid);
  });
  await t.test('exclusões persistem após reinício, sem perda financeira',async()=>{
   await stop();await start();
   const c=await call(admin+'catalog');assert.equal(c.items[iid].deleted,true);assert.equal(c.savory[fid][6],true);assert.equal(c.borders[bid][3],true);
   const history=await call(admin+'orders');assert.deepEqual(history[0].lines,order.lines);
   assert.equal((await call(admin+'overview')).stats.received,5700);
  });
 }finally{await stop();rmSync(dir,{recursive:true,force:true})}
});

test('Painel: botões distintos, confirmação, cancelamento, linhas excluídas invisíveis',async()=>{
 const elements=new Map(),handlers={},requests=[];let accepted=false;
 const document={querySelector(s){if(!elements.has(s))elements.set(s,{innerHTML:'',textContent:'',className:'',classList:{toggle(){},add(){},remove(){}},querySelectorAll:()=>[],close(){},showModal(){},open:false});return elements.get(s)},querySelectorAll:()=>[],addEventListener(k,f){(handlers[k]??=[]).push(f)}};
 const ctx=vm.createContext({document,console,Intl,Date,clearTimeout,setTimeout,URLSearchParams,confirm:()=>accepted,window:{scrollTo(){}},catalog:JSON.parse(readFileSync('server/catalog.json','utf8')),requests});
 const ev=s=>vm.runInContext(s,ctx);
 ev(readFileSync('public/pdv.js','utf8'));
 ev(readFileSync('public/admin.js','utf8').replace("api('session').then(showShell).catch(showLogin);",""));
 ev("catalogState=catalog;catTab='savory';catQuery='';");
 let html=ev('catalogView()');assert.match(html,/data-action="edit-flavor"/);assert.match(html,/data-action="visibility-flavor"/);assert.match(html,/data-action="delete-flavor"/);assert.match(html,/Calabresa/);
 ev("catalogState.savory[0][5]=true;");assert.match(ev('catalogView()'),/Reexibir/);
 ev("catalogModal('flavor',0)");assert.match(document.querySelector('#modalContent').innerHTML,/Excluir definitivamente/);
 ev("mutate=async fn=>fn();api=async (path,body)=>requests.push({path,body});");
 await ev("catalogAvailability('delete','flavor',0)");assert.equal(requests.length,0);
 accepted=true;await ev("catalogAvailability('delete','flavor',0)");assert.equal(requests.length,1);assert.equal(requests[0].body.confirmed,true);
 await ev("catalogAvailability('visibility','flavor',0)");assert.equal(requests[1].body.archived,false);
 ev("catalogState.savory[0]=['','',0,0,'',true,true];catalogState.items[0]={id:0,name:'',desc:'',cat:'',price:0,img:'',options:[],archived:true,deleted:true};");
 assert.doesNotMatch(ev('catalogView()'),/data-action="delete-flavor" data-id="0"/);
 ev("catTab='items';");
 assert.doesNotMatch(ev('catalogView()'),/data-action="delete-item" data-id="0"/);
 ev("pdvSearch='Calabresa';");
 assert.doesNotMatch(ev('pdvProducts()'),/data-id="0"/);
});

test('Cliente: itens excluídos não voltam em favoritos, carrinho ou pedido repetido',()=>{
 const catalog=JSON.parse(readFileSync('server/catalog.json','utf8'));
 const context=vm.createContext({document:{querySelector:()=>({addEventListener(){}}),addEventListener(){}},localStorage:{getItem:()=>null,setItem(){}},catalog,console});
 const ev=s=>vm.runInContext(s,context);
 ev(readFileSync('public/app.js','utf8').split('\nloadCatalog().catch(')[0]);
 ev("({items,savory,sweet,borders}=catalog);");
 assert.equal(ev("availableLine({id:0,flavors:[0],border:0})"),true);
 ev("savory[1]=['','',0,0,'',true,true];borders[1]=['',0,true,true];items[0]={id:0,name:'',desc:'',cat:'',price:0,img:'',options:[],archived:true,deleted:true};");
 assert.equal(ev("available(items[0])"),false);
 assert.equal(ev("live().some(p=>p.id===0)"),false);
 assert.equal(ev("availableLine({id:0,flavors:[0],border:0})"),false);
 const other=ev("items.find(p=>p.type==='s'&&available(p)).id");
 assert.equal(ev("availableLine({id:"+other+",flavors:[0,1],border:0})"),false);
 assert.equal(ev("availableLine({id:"+other+",flavors:[0],border:1})"),false);
 assert.equal(ev("availableLine({id:"+other+",flavors:[0],border:0})"),true);
});
