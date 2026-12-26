import test from 'node:test';
import {openHours} from './open-hours.mjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import original from '../server/catalog.json' with {type:'json'};
import source from '../server/menu-delfiore-2026-12.json' with {type:'json'};
import {replaceMenu,validCustomIngredients} from '../server/menu-import.mjs';

test('133 itens, códigos únicos por família, categorias, preços e combos',()=>{
 const next=replaceMenu(original),active=next.items.filter(p=>!p.deleted);
 assert.equal(active.length,133);
 assert.equal(next.savory.filter(f=>!f[6]).length,72);
 assert.equal(next.sweet.filter(f=>!f[6]).length,6);
 assert.equal(active.filter(p=>p.cat==='Esfihas salgadas').length,36);
 assert.equal(active.filter(p=>p.cat==='Esfihas doces').length,15);
 assert.equal(active.filter(p=>p.fixed).length,4);
 assert.equal(new Set(source.map(x=>(x.kind==='item'?x.cat:'pizza')+':'+x.code)).size,133);
 assert.deepEqual(active.filter(p=>p.fixed).map(p=>p.price),[43,65,85,150]);
 assert.equal(active.find(p=>p.type==='d'&&p.code==='79').price,72.5);
 assert.equal(active.find(p=>p.cat==='Esfihas salgadas'&&p.code==='01').price,4.5);
 assert.equal(active.find(p=>p.cat==='Esfihas salgadas'&&p.code==='30').price,8);
 assert.equal(active.find(p=>p.type==='s'&&p.code==='29').desc,'');
 for(const row of source){
  const p=active.find(p=>p.cat===row.cat&&p.code===row.code);
  assert.ok(p);assert.equal(p.price,row.price);assert.equal(p.desc,row.desc);
  if(p.type){const f=(p.type==='s'?next.savory:next.sweet)[p.flavor];assert.equal(f[2],p.price);assert.equal(f[3],0);assert.equal(f[0],p.name)}
  else assert.deepEqual(p.options,[]);
 }
 assert.ok(next.items.slice(0,original.items.length).every(p=>p.deleted&&p.archived));
 assert.ok(next.borders.slice(1).every(b=>b[3]));
 assert.ok(validCustomIngredients('milho, queijo, cebola, tomate, ervilha'));
 assert.ok(!validCustomIngredients('milho, queijo, cebola, tomate, camarão'));
 assert.ok(!validCustomIngredients('milho, queijo, cebola, tomate, contra-filé'));
});

test('Importação autenticada, transacional, sem repetir nem perder venda anterior; novo catálogo precificado pelas APIs',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'delfiore-menu-')),password='Teste-Cardapio-2026!';
 let proc,base,cookie;
 const start=async()=>{proc=spawn(process.execPath,['server/local.mjs'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:dir,ADMIN_PASSWORD:password,NODE_ENV:'development',POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''},stdio:['ignore','pipe','pipe']});base=await new Promise((resolve,reject)=>{let err='';proc.stderr.on('data',x=>err+=x);proc.stdout.on('data',x=>{const m=x.toString().match(/localhost:(\d+)/);if(m)resolve('http://127.0.0.1:'+m[1])});proc.once('exit',()=>reject(Error(err)));setTimeout(()=>reject(Error('Timeout '+err)),5000).unref()})};
 async function call(route,body,admin=true,expected=200){const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{...(admin&&cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const j=await r.json();assert.equal(r.status,expected,route+' '+JSON.stringify(j).slice(0,300));if(route.endsWith('/login'))cookie=r.headers.get('set-cookie').split(';')[0];return j}
 const a='/api/admin/',qbase={origin:'Balcão',method:'Balcão',name:'',phone:'',payment:'cash'};
 const pizza=(p,other)=>({id:p.id,qty:1,size:'grande',flavors:[p.flavor,...(other?[other.flavor]:[])],border:0});
 try{
  await start();await call(a+'login',{password},false);
  const s=await call(a+'settings');await call(a+'settings',{...s,...openHours(),acceptingOrders:true,pickup:true,payments:['cash'],minimum:0,address:'Rua teste 10',phone:'5511999999999',hours:'18h',privacy:'Teste',city:'Caieiras',zones:[{name:'Centro',fee:0}]});const storedSettings=await call(a+'settings');
  const old=(await call('/api/menu',undefined,false)).catalog, oldLine=pizza(old.items[0]);
  const quote=await call(a+'pdv/quote',{...qbase,cart:[oldLine]});
  const sale=await call(a+'pdv/orders',{...qbase,cart:[oldLine],expectedTotal:quote.total,requestId:randomUUID(),paymentConfirmed:true},true,201);
  await call(a+'catalog',{action:'import-new-menu',confirmed:true},false,401);
  await call(a+'catalog',{action:'import-new-menu',confirmed:false},true,400);
  const c=await call(a+'catalog',{action:'import-new-menu',confirmed:true});const active=c.items.filter(p=>!p.deleted);
  assert.equal(active.length,143);assert.ok(active.every(p=>p.id>=old.items.length));
  assert.equal(active.filter(p=>p.cat.startsWith('Bebidas - ')).length,9);
  assert.equal(active.filter(p=>p.name==='Cone de Chocolate').length,1);
  assert.deepEqual((await call(a+'orders'))[0].lines,sale.lines);
  assert.equal((await call(a+'overview')).stats.received,sale.total);
  assert.deepEqual(await call(a+'settings'),storedSettings);
  const db=new DatabaseSync(path.join(dir,'eskala.sqlite'),{readOnly:true});
  const saved=db.prepare("SELECT value FROM config WHERE key LIKE 'catalog_backup_delfiore%'").get();
  assert.ok(saved);assert.equal(JSON.parse(saved.value).items[0].name,old.items[0].name);db.close();
  await call(a+'catalog',{action:'import-new-menu',confirmed:true},true,409);
  await call(a+'pdv/quote',{...qbase,cart:[oldLine]},true,409);
  const find=(cat,code)=>active.find(x=>x.cat===cat&&x.code===code);
  const cal=find('Pizzas','12'),cam=find('Pizzas','54'),custom=find('Pizzas','70'),sweet=find('Pizzas doces','79'),esfiha=find('Esfihas salgadas','01'),combo=find('Combos de esfihas','C3');
  const online={method:'Retirada',name:'Cliente teste',phone:'11999999999',payment:'cash'};
  async function verify(cart,price){for(const [route,body,admin] of [[a+'pdv/quote',qbase,true],['/api/quote',online,false]]){const r=await call(route,{...body,cart},admin);assert.equal(r.total,price);if(cart[0].id===combo.id)assert.match(r.lines[0].detail,/10 carne, 10 queijo, 10 frango com catupiry/)}}
  await verify([pizza(cal)],5000);await verify([pizza(cal,cam)],8300);await verify([pizza(sweet)],7250);
  await verify([{id:esfiha.id,qty:3,choice:0}],1350);await verify([{id:combo.id,qty:1,choice:0}],8500);
  await verify([{...pizza(custom),note:'milho, queijo, cebola, tomate, ervilha'}],6700);
  await call('/api/quote',{...online,cart:[{...pizza(cal),size:'broto'}]},false,400);
  await call('/api/quote',{...online,cart:[pizza(custom)]},false,400);
  await call('/api/quote',{...online,cart:[{...pizza(custom),note:'milho, queijo, cebola, tomate, camarão'}]},false,400);
  await call('/api/quote',{...online,cart:[{id:combo.id,qty:1,note:'Trocar carne por queijo'}]},false,400);
  const c2=await call(a+'catalog',{kind:'flavor',type:'s',id:cal.flavor,name:cal.name,desc:cal.desc,large:51,small:0,img:cal.img,archived:false});
  assert.equal(c2.items[cal.id].price,51);
  assert.equal(c2.savory[cal.flavor][7].group,'Calabresa');
  // Restart check: catalog and prior records persisted.
  const stopped=new Promise(r=>proc.once('exit',r));proc.kill();await stopped;await start();
  const pub=(await call('/api/menu',undefined,false)).catalog;
  assert.equal(pub.items[cal.id].price,51);assert.equal(pub.items.filter(p=>!p.deleted).length,143);
  assert.deepEqual((await call(a+'orders'))[0].lines,sale.lines);
 }finally{if(proc&&proc.exitCode===null){const stopped=new Promise(r=>proc.once('exit',r));proc.kill();await stopped}rmSync(dir,{recursive:true,force:true})}
});

test('Interfaces mostram cardápio novo, produtos, categorias, 8 fatias e importação única',async()=>{
 const {default:vm}=await import('node:vm');
 const c=replaceMenu(original),els=new Map();
 const node=()=>({dataset:{},innerHTML:'',textContent:'',value:'',classList:{add(){},remove(){},toggle(){}},querySelectorAll:()=>[],querySelector(){return node()},close(){},showModal(){},open:false,addEventListener(){}});
 const document={querySelector(s){if(!els.has(s))els.set(s,node());return els.get(s)},querySelectorAll:()=>[],addEventListener(){}};
 const ctx=vm.createContext({document,console,Intl,Date,clearTimeout,setTimeout,URLSearchParams,confirm:()=>true,window:{scrollTo(){}},catalog:c,original,localStorage:{getItem:()=>null,setItem(){}}});
 const ev=s=>vm.runInContext(s,ctx);
 ev(readFileSync('public/app.js','utf8').split('\nloadCatalog().catch(')[0]);
 ev("({items,savory,sweet,borders,categories:cats}=catalog);largeOnly=true;draw();");
 const html=document.querySelector('#menu').innerHTML;
 assert.equal((html.match(/<article class="card/g)||[]).length,133);
 for(const h of ['Queijo','Calabresa','Peixes','Premium','Esfihas salgadas','Esfihas doces','Combos de esfihas'])assert.ok(html.includes(h));
 assert.doesNotMatch(html,/Mini pizza|Suco de laranja/);
 ev("choose(items.find(p=>p.cat==='Pizzas'&&p.code==='12').id)");
 assert.match(document.querySelector('#dialog').innerHTML,/8 fatias/);assert.doesNotMatch(document.querySelector('#dialog').innerHTML,/Broto · 4 fatias/);
 ev("choose(items.find(p=>p.fixed).id)");assert.match(document.querySelector('#dialog').innerHTML,/Não fazemos alterações de sabores/);assert.doesNotMatch(document.querySelector('#dialog').innerHTML,/id="note"/);
 // New isolated admin context because these scripts define some of the same globals.
 const admin=vm.createContext({document,console,Intl,Date,clearTimeout,setTimeout,URLSearchParams,confirm:()=>true,window:{scrollTo(){}},catalog:c,original});
 const ad=s=>vm.runInContext(s,admin);
 ad(readFileSync('public/pdv.js','utf8'));ad(readFileSync('public/admin.js','utf8').replace("api('session').then(showShell).catch(showLogin);",""));
 ad("catalogState=original;catTab='items';");assert.match(ad('catalogView()'),/Aplicar novo cardápio/);
 ad("catalogState=catalog;catTab='savory';");assert.doesNotMatch(ad('catalogView()'),/Aplicar novo cardápio|<th>Broto<\/th>/);
 ad("pdvSearch='Combo 4';");assert.match(ad('pdvProducts()'),/Combo 4/);
});
