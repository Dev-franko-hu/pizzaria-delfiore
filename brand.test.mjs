import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
for(const previous of ['Eskala','Adelfiori'])test('Rebranding Delfiore desde '+previous+': atualização única preservando dados e senha existentes',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'delfiore-brand-')),password='Teste-Identidade-2026!';
 const env={...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:folder,ADMIN_PASSWORD:password,NODE_ENV:'development',POSTGRES_URL:'',DATABASE_URL:'',SUPABASE_DB_URL:''};
 let proc,base;
 async function start(){
  proc=spawn(process.execPath,['server/local.mjs'],{env,stdio:['ignore','pipe','pipe']});
  let stderr='';proc.stderr.on('data',b=>stderr+=b.toString());base=await new Promise((resolve,reject)=>{proc.stdout.on('data',b=>{const m=b.toString().match(/localhost:(\d+)/);if(m)resolve('http://127.0.0.1:'+m[1])});proc.once('exit',()=>reject(Error('Servidor encerrou: '+stderr)));setTimeout(()=>reject(Error('Timeout '+stderr)),5000).unref()});
 }
 async function stop(){if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}}
 try{
  // Simulate a pre-update, already populated database.
  const seed=spawnSync(process.execPath,['--input-type=module','-e',"import {ensureInitialized,closeDatabase} from './server/database.mjs'; await ensureInitialized();closeDatabase();"],{env,encoding:'utf8'});assert.equal(seed.status,0,seed.stderr);
  const f=path.join(folder,'eskala.sqlite'),db=new DatabaseSync(f);
  const read=k=>JSON.parse(db.prepare('SELECT value FROM config WHERE key=?').get(k).value);
  const write=(k,v)=>db.prepare('UPDATE config SET value=? WHERE key=?').run(JSON.stringify(v),k);
  const old=read('settings'),catalog=read('catalog'),pw=read('password');
  old.name='Pizzaria '+previous;old.address='Rua existente 100';old.city='Caieiras';old.zones=[{name:'Centro',fee:550}];old.minimum=1234;write('settings',old);
  const special=catalog.savory.find(x=>x[0]==='Especial Eskala');special[2]=123.45;if(previous==='Adelfiori'){special[0]='Especial Adelfiori';for(const p of catalog.items)if(p.name==='Especial Eskala')p.name='Especial Adelfiori';db.prepare('INSERT INTO config(key,value) VALUES(?,?)').run('brand_adelfiori_v1','true')}write('catalog',catalog);
  db.prepare('INSERT INTO inventory VALUES(?,?,?,?,?)').run('manual:teste','Farinha',25,1,'kg');
  db.prepare('INSERT INTO coupons VALUES(?,?,?,?,?,?,?)').run('ESKALA10',10,'percent',0,0,1,'');
  db.prepare('INSERT INTO ledger(kind,amount,label,method,created) VALUES(?,?,?,?,?)').run('income',999,'Entrada anterior','cash',new Date().toISOString());
  const stamp=new Date().toISOString(),payload={customer:{name:'Cliente anterior',phone:'11999990000'},lines:[{id:0,name:'Pizza Especial Eskala',qty:1,unit:1500,total:1500}],subtotal:1500,fee:0,discount:0,total:1500,method:'Retirada',address:null,payment:'cash',history:[],coupon:'',notes:'',change:0};
  db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('E1234567890','a'.repeat(64),'req-before-rename','hash','new','cash',0,1500,stamp,stamp,JSON.stringify(payload));db.close();
  await start();
  const menu=await (await fetch(base+'/api/menu')).json();assert.equal(menu.settings.name,'Pizzaria Delfiore');assert.equal(menu.settings.address,old.address);assert.deepEqual(menu.settings.zones,old.zones);assert.equal(menu.settings.minimum,1234);assert.equal(menu.catalog.savory.find(x=>x[0]==='Especial Delfiore')[2],123.45);
  const login=await fetch(base+'/api/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
  const settings=await (await fetch(base+'/api/admin/settings',{headers:{cookie}})).json();
  assert.equal(settings.name,'Pizzaria Delfiore');assert.equal(settings.address,old.address);
  const csv=await fetch(base+'/api/admin/export/orders',{headers:{cookie}});assert.equal(csv.status,200);assert.match(csv.headers.get('content-disposition'),/pedidos-delfiore\.csv/);
  for(const route of ['/','/admin','/acompanhar']){const html=await (await fetch(base+route)).text();assert.match(html,/Delfiore/);assert.match(html,/assets\/delfiore-logo-integrada\.webp/);assert.match(html,/brand\.css/);assert.doesNotMatch(html,/Eskala|Adelfiori/i)}
  const logo=await fetch(base+'/assets/delfiore-logo-integrada.webp');assert.equal(logo.status,200);assert.equal(logo.headers.get('content-type'),'image/webp');assert.deepEqual(Buffer.from(await logo.arrayBuffer()),readFileSync('public/assets/delfiore-logo-integrada.webp'));assert.equal((await fetch(base+'/brand.css')).status,200);
  await stop();
  const verify=new DatabaseSync(f),get=k=>JSON.parse(verify.prepare('SELECT value FROM config WHERE key=?').get(k).value);
  assert.deepEqual(get('password'),pw);assert.equal(get('brand_delfiore_v1'),true);assert.equal(get('brand_adelfiori_v1'),true);
  assert.equal(verify.prepare('SELECT qty FROM inventory WHERE sku=?').get('manual:teste').qty,25);assert.equal(verify.prepare('SELECT COUNT(*) n FROM orders').get().n,1);assert.equal(verify.prepare('SELECT amount FROM ledger').get().amount,999);assert.equal(verify.prepare('SELECT code FROM coupons').get().code,'ESKALA10');
  const s=get('settings');s.name='Pizzaria Delfiore Teste';verify.prepare('UPDATE config SET value=? WHERE key=?').run(JSON.stringify(s),'settings');verify.close();
  await start();const second=await (await fetch(base+'/api/menu')).json();assert.equal(second.settings.name,'Pizzaria Delfiore Teste');
 }finally{await stop();rmSync(folder,{recursive:true,force:true})}
});
