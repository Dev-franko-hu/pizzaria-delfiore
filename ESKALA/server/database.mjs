import {createClient} from '@libsql/client';
import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomBytes,scryptSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {schema} from './schema.mjs';
import seed from './catalog.json' with {type:'json'};

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ctx=new AsyncLocalStorage();
const remote=!!process.env.TURSO_DATABASE_URL;
let client, initialized, tail=Promise.resolve();
function cfgError(msg){return Object.assign(new Error(msg),{status:503})}
function db(){
  if(client)return client;
  if(remote){
    const raw=process.env.TURSO_DATABASE_URL,token=process.env.TURSO_AUTH_TOKEN;
    if(!token)throw cfgError('Banco ainda não configurado. Defina TURSO_AUTH_TOKEN no ambiente.');
    // HTTP is stateless outside each transaction and works in serverless Functions.
    const url=raw.replace(/^libsql:\/\//,'https://');
    let parsed;try{parsed=new URL(url)}catch{throw cfgError('TURSO_DATABASE_URL inválida.')}
    if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw cfgError('Configure uma URL libsql:// ou HTTPS válida.');
    client=createClient({url:parsed.toString(),authToken:token,intMode:'number'});
  }else{
    if(process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw cfgError('Banco ainda não conectado. Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN na Vercel.');
    const data=path.resolve(process.env.DATA_DIR||path.join(root,'data'));mkdirSync(data,{recursive:true,mode:0o700});
    client=createClient({url:pathToFileURL(path.join(data,'eskala.sqlite')).toString(),intMode:'number'});
  }
  return client;
}
// Local dev serializes operations so SQLite's synchronous lock cannot block an open transaction.
async function serial(fn){const old=tail;let release;tail=new Promise(r=>release=r);await old;try{return await fn()}finally{release()}}
async function execute(sql,args){
  const active=ctx.getStore();
  if(active)return active.execute({sql,args});
  return remote?db().execute({sql,args}):serial(()=>db().execute({sql,args}));
}
export const get=async(sql,...p)=>(await execute(sql,p)).rows[0];
export const all=async(sql,...p)=>(await execute(sql,p)).rows;
export const run=async(sql,...p)=>execute(sql,p);
export async function runBatch(statements){
  if(!statements.length)return [];
  const normalized=statements.map(([sql,...args])=>({sql,args}));
  const active=ctx.getStore();
  if(active)return active.batch(normalized);
  return remote?db().batch(normalized,'write'):serial(()=>db().batch(normalized,'write'));
}
export const read=async k=>{const r=await get('SELECT value FROM config WHERE key=?',k);return r?JSON.parse(r.value):null};
export const write=(k,v)=>run('INSERT INTO config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',k,JSON.stringify(v));
export const event=(action,detail='')=>run('INSERT INTO audit(action,detail,created) VALUES(?,?,?)',action,detail,new Date().toISOString());

export async function tx(fn,mode='write'){
  if(ctx.getStore())return fn();
  const work=async()=>{
    let t;
    // Retry only opening a transaction: never replay an ambiguous committed write.
    for(let i=0;;i++){
      try{t=await db().transaction(mode);await t.execute('SELECT 1');break}
      catch(e){try{t?.close()}catch{}if(i>=3||!String(e.code||e.message).includes('BUSY'))throw e;await new Promise(r=>setTimeout(r,100*(i+1)))}
    }
    try{
      const val=await ctx.run(t,fn);
      await t.commit();return val;
    }catch(e){try{if(!t.closed)await t.rollback()}catch{}throw e}
    finally{t.close()}
  };
  return remote?work():serial(work);
}
const settingsSeed={name:'Pizzaria Eskala',acceptingOrders:false,delivery:true,pickup:true,address:'',phone:'',hours:'',deliveryEta:'60–90 min',pickupEta:'30 min',city:'',zones:[],minimum:0,pixKey:'',pixName:'',payments:['pix','card-credit','card-debit','cash'],privacy:'',timezone:'America/Sao_Paulo'};
async function init(){
  // Each cold function checks the schema idempotently. Existing catalog, password and data are preserved.
  const c=db();
  if(!remote)await serial(()=>c.execute('PRAGMA journal_mode=WAL'));
  // A warm deployment with this schema need only read a single marker.
  try{if(await read('schema_version')===1&&await read('password'))return}catch(e){if(!/no such table/i.test(String(e.message)))throw e}
  await tx(async()=>{
    await runBatch(schema.split(';').map(s=>s.trim()).filter(Boolean).map(sql=>[sql]));
    await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','catalog',JSON.stringify(seed));
    await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','settings',JSON.stringify(settingsSeed));
    if(!await read('password')){
      const p=process.env.ADMIN_PASSWORD;
      if(typeof p!=='string'||p.length<12||p.length>200||p.trim()!==p)throw cfgError('Defina ADMIN_PASSWORD com 12 a 200 caracteres, sem espaços nas extremidades.');
      const salt=randomBytes(16).toString('hex'),hash=scryptSync(p,salt,64).toString('hex');
      await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','password',JSON.stringify({salt,hash}));
    }
    await write('schema_version',1);
  });
}
export function ensureInitialized(){
  if(!initialized)initialized=init().catch(e=>{initialized=undefined;throw e});
  return initialized;
}
export function closeDatabase(){client?.close();client=undefined;initialized=undefined}
const tables=['config','orders','inventory','movements','ledger','coupons','images','audit'];
export async function backupDatabase(){
  // Snapshot database in a read transaction, reconstruct in temporary disk, then delete.
  // Never return active sessions or rate-limiter metadata in backups.
  const folder=mkdtempSync(path.join(tmpdir(),'eskala-backup-')),file=path.join(folder,'eskala.sqlite');
  let target;
  try{
    target=new DatabaseSync(file);
    target.exec(schema);target.exec('BEGIN');
    await tx(async()=>{
      const size=(await get('SELECT COALESCE(SUM(length(content)),0) bytes FROM images')).bytes;
      if(size>3_000_000)throw Object.assign(new Error('Backup excede o limite de download do painel. Use o backup/exportação do Turso.'),{status:413});
      for(const t of tables){
        // Table/column names come from the fixed schema, not user input.
        const cols=target.prepare('PRAGMA table_info('+t+')').all().map(x=>x.name),insert=target.prepare('INSERT INTO '+t+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')');
        let offset=0;for(;;){
          const rows=await all('SELECT * FROM '+t+' ORDER BY rowid LIMIT ? OFFSET ?',t==='images'?1:200,offset);
          if(!rows.length)break;
          for(const r of rows)insert.run(...cols.map(k=>r[k] instanceof ArrayBuffer?new Uint8Array(r[k]):r[k]));
          offset+=rows.length;
        }
      }
    },'read');
    target.exec('COMMIT');target.close();target=undefined;
    const bytes=readFileSync(file);
    if(bytes.length>4_000_000)throw Object.assign(new Error('Backup excede o limite de download do painel. Use o backup/exportação do Turso.'),{status:413});
    return bytes;
  }finally{try{target?.close()}catch{}rmSync(folder,{recursive:true,force:true})}
}
