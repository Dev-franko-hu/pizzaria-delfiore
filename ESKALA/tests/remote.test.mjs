import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import http from 'node:http';

// Real libSQL SDK over a simulated Hrana HTTP v2 transport backed by a temporary SQLite database.
// This validates remote connection configuration, session batons, typed values, and transaction behavior.
// It does not claim access to a real Turso account.
test('Vercel function + libSQL HTTP transport (fixture, no network)',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'eskala-cloud-')),file=path.join(dir,'cloud.sqlite');
 const baseDb=new DatabaseSync(file);baseDb.exec('PRAGMA journal_mode=WAL;');baseDb.close();
 const streams=new Map();let calls=0;
 const original=globalThis.fetch;
 const decode=v=>v.type==='null'?null:v.type==='integer'?Number(v.value):v.type==='blob'?Buffer.from(v.base64,'base64'):v.value;
 const encode=v=>v==null?{type:'null'}:typeof v==='number'?(Number.isInteger(v)?{type:'integer',value:String(v)}:{type:'float',value:v}):typeof v==='bigint'?{type:'integer',value:String(v)}:v instanceof Uint8Array?{type:'blob',base64:Buffer.from(v).toString('base64')}:{type:'text',value:String(v)};
 const err=e=>({message:e.message,code:e.code||'SQLITE_ERROR'});
 function exec(s,stmt){
   let sql=stmt.sql??s.sql.get(stmt.sql_id);
   // SQLite fixture simulates libSQL's read-only BEGIN spelling.
   if(/^BEGIN.*READONLY/i.test(sql))sql='BEGIN';
   const st=s.db.prepare(sql);st.setReturnArrays(true);const cols=st.columns().map(c=>({name:c.name,decltype:c.type??null})),args=(stmt.args||[]).map(decode);
   let rows=[],n=0,last=null;
   if(cols.length)rows=st.all(...args).map(r=>r.map(encode));
   else {const x=st.run(...args);n=Number(x.changes);last=String(x.lastInsertRowid)}
   return {cols,rows,affected_row_count:n,last_insert_rowid:last};
 }
 function condition(c,results,errors){if(!c)return true;if(c.type==='ok')return !!results[c.step];if(c.type==='error')return !!errors[c.step];if(c.type==='not')return !condition(c.cond,results,errors);if(c.type==='and')return c.conds.every(x=>condition(x,results,errors));if(c.type==='or')return c.conds.some(x=>condition(x,results,errors));return true}
 globalThis.fetch=async(input,options)=>{
   const request=input instanceof Request?input:new Request(input,options),u=new URL(request.url);
   if(u.hostname!=='eskala-fixture.test')return original(input,options);
   assert.equal(request.headers.get('authorization'),'Bearer fixture-not-a-real-token');
   calls++;
   if(u.pathname==='/v3-protobuf')return new Response('',{status:404});
   assert.equal(u.pathname,'/v2/pipeline');
   const data=await request.json();let baton=data.baton,s=baton?streams.get(baton):null;
   if(!s){assert.ok(baton==null);baton=randomUUID();s={db:new DatabaseSync(file),sql:new Map()};streams.set(baton,s)}
   let closed=false;const results=[];
   const ok=(type,extra={})=>({type:'ok',response:{type,...extra}});
   for(const r of data.requests){
    try{
     if(r.type==='execute'){results.push(ok('execute',{result:exec(s,r.stmt)}))}
     else if(r.type==='batch'){const step_results=[],step_errors=[];for(const step of r.batch.steps){if(!condition(step.condition,step_results,step_errors)){step_results.push(null);step_errors.push(null);continue}try{step_results.push(exec(s,step.stmt));step_errors.push(null)}catch(e){step_results.push(null);step_errors.push(err(e))}}results.push(ok('batch',{result:{step_results,step_errors}}))}
     else if(r.type==='store_sql'){s.sql.set(r.sql_id,r.sql);results.push(ok('store_sql'))}
     else if(r.type==='close_sql'){s.sql.delete(r.sql_id);results.push(ok('close_sql'))}
     else if(r.type==='close'){s.db.close();streams.delete(baton);closed=true;results.push(ok('close'))}
     else throw Error('Unsupported fixture operation '+r.type)
    }catch(e){results.push({type:'error',error:err(e)})}
   }
   return Response.json({baton:closed?null:baton,base_url:null,results})
 };
 const env={...process.env};let server,db;
 try{
   process.env.TURSO_DATABASE_URL='libsql://eskala-fixture.test';
   process.env.TURSO_AUTH_TOKEN='fixture-not-a-real-token';
   process.env.ADMIN_PASSWORD='Fixture-local-12345!';
   process.env.VERCEL='1';process.env.NODE_ENV='production';
   const {default:handler}=await import('../api/handler.js');
   db=await import('../server/database.mjs');
   server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));
   const origin='http://127.0.0.1:'+server.address().port;
   let cookie='';
   async function request(p,body,admin=false){const res=await original(origin+p,{method:body===undefined?'GET':'POST',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(admin?{Cookie:cookie}:{}), 'x-vercel-forwarded-for':'192.0.2.1'},...(body!==undefined?{body:JSON.stringify(body)}:{})});return res}
   const publicMenu=await request('/api/handler?__route=api/menu');assert.equal(publicMenu.status,200);const menu=await publicMenu.json();assert.equal(menu.settings.acceptingOrders,false);
   const login=await request('/api/handler?__route=api/admin/login',{password:process.env.ADMIN_PASSWORD});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/Secure/);cookie=login.headers.get('set-cookie').split(';')[0];
   const response=await request('/api/handler?__route=api/admin/settings',undefined,true);assert.equal(response.status,200);const settings=await response.json();
   const change=await request('/api/handler?__route=api/admin/settings',{...settings,acceptingOrders:true,delivery:false,pickup:true,address:'Rua Teste 1',phone:'5511999990000',hours:'18h-23h',privacy:'Teste isolado',payments:['cash']},true);assert.equal(change.status,200);
   const d={method:'Retirada',name:'Teste Remoto',phone:'11999990000',payment:'cash',coupon:'',cart:[{id:0,qty:1,size:'grande',flavors:[0],border:0,note:''}]};
   const q=await request('/api/handler?__route=api/quote',d);assert.equal(q.status,200);const quote=await q.json();
   const orderRes=await request('/api/handler?__route=api/orders',{...d,expectedTotal:quote.total,requestId:randomUUID()});assert.equal(orderRes.status,201,await orderRes.clone().text());const order=await orderRes.json();
   const track=await request('/api/handler?__route=api/track',{token:order.token});assert.equal(track.status,200);assert.equal((await track.json()).id,order.id);
   assert.equal((await db.get('SELECT COUNT(*) n FROM orders')).n,1);
   await assert.rejects(db.tx(async()=>{await db.write('temporary',{x:1});throw Error('rollback test')}),/rollback test/);
   assert.equal(await db.read('temporary'),null);
   const backup=await request('/api/handler?__route=api/admin/backup',undefined,true);assert.equal(backup.status,200);assert.equal(Buffer.from(await backup.arrayBuffer()).subarray(0,15).toString(),'SQLite format 3');
   assert.ok(calls>30);
 }finally{db?.closeDatabase();if(server)await new Promise(r=>server.close(r));for(const s of streams.values())try{s.db.close()}catch{};globalThis.fetch=original;for(const key of ['TURSO_DATABASE_URL','TURSO_AUTH_TOKEN','ADMIN_PASSWORD','VERCEL','NODE_ENV']){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key]}rmSync(dir,{recursive:true,force:true})}
});
