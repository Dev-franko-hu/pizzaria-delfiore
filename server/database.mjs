
import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomBytes,scryptSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {schema,pgSchema} from './schema.mjs';
import seed from './catalog.json' with {type:'json'};

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ctx=new AsyncLocalStorage();
const connection=process.env.POSTGRES_URL || process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
const remote=!!connection;
let client, initialized, tail=Promise.resolve();
function cfgError(msg){return Object.assign(new Error(msg),{status:503})}
async function db(){
  if(client)return client;
  if(remote){
    const {Pool,types}=await import('pg');
    types.setTypeParser(20,v=>{const n=Number(v);if(!Number.isSafeInteger(n))throw Error('Número fora do limite seguro');return n});
    const url=new URL(connection);
    if(!['postgres:','postgresql:'].includes(url.protocol))throw cfgError('URL PostgreSQL inválida.');
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl']) {
  url.searchParams.delete(key);
}

const ca = process.env.SUPABASE_CA_CERT;
if (!ca) throw cfgError('Configure SUPABASE_CA_CERT na Vercel.');

client ||= new Pool({
  connectionString: url.toString(),
  ssl: {
    rejectUnauthorized: true,
    ca: ca.replace(/\\n/g, '\n')
  },
  max: 2,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000
});
  }else{
    if(process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw cfgError('Configure POSTGRES_URL na Vercel.');
    const data=path.resolve(process.env.DATA_DIR||path.join(root,'data'));mkdirSync(data,{recursive:true,mode:0o700});
    client=new DatabaseSync(path.join(data,'eskala.sqlite'));
  }
  return client;
}
async function serial(fn){const old=tail;let release;tail=new Promise(r=>release=r);await old;try{return await fn()}finally{release()}}
export function postgresSQL(sql){
  let i=0;
  return sql.replace(/INSERT OR IGNORE INTO (.*)/i,'INSERT INTO $1 ON CONFLICT DO NOTHING')
    .replaceAll("json_extract(payload,'$.coupon')","(payload::jsonb->>'coupon')")
    .replaceAll("date(created,'-3 hours')","(created::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date")
    .replace(/\bwindow\b/g,'"window"')
    .replace('WHEN "window"=excluded."window" THEN n+1','WHEN rate_limits."window"=excluded."window" THEN rate_limits.n+1')
    .replace(/\?/g,()=>'$'+(++i));
}
async function query(c,sql,args){
  if(remote)return c.query(postgresSQL(sql),args);
  const st=c.prepare(sql);
  if(st.columns().length)return {rows:st.all(...args)};
  return {rows:[],...st.run(...args)};
}
async function execute(sql,args){
  const active=ctx.getStore();if(active)return query(active,sql,args);
  const c=await db();return remote?query(c,sql,args):serial(()=>query(c,sql,args));
}
export const get=async(sql,...p)=>(await execute(sql,p)).rows[0];
export const all=async(sql,...p)=>(await execute(sql,p)).rows;
export const run=async(sql,...p)=>execute(sql,p);
export async function runBatch(statements){
  if(!statements.length)return [];
  return tx(async()=>{const out=[];for(const [sql,...args] of statements)out.push(await execute(sql,args));return out});
}
export const read=async k=>{const r=await get('SELECT value FROM config WHERE key=?',k);return r?JSON.parse(r.value):null};
export const write=(k,v)=>run('INSERT INTO config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',k,JSON.stringify(v));
export const actor=new AsyncLocalStorage();
export const event=(action,detail='')=>run('INSERT INTO audit(action,detail,created) VALUES(?,?,?)',action,actor.getStore()?.username?'@'+actor.getStore().username+' · '+detail:detail,new Date().toISOString());

export async function tx(fn,mode='write'){
  if(ctx.getStore())return fn();
  const work=async()=>{
    const pool=await db(),c=remote?await pool.connect():pool;
    try{
      if(remote){await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(814726391)');}
      else c.exec('BEGIN IMMEDIATE');
      const val=await ctx.run(c,fn);
      if(remote)await c.query('COMMIT');else c.exec('COMMIT');return val;
    }catch(e){try{if(remote)await c.query('ROLLBACK');else c.exec('ROLLBACK')}catch{}throw e}
    finally{if(remote)c.release()}
  };
  return remote?work():serial(work);
}
const settingsSeed={name:'Pizzaria Eskala',acceptingOrders:false,delivery:true,pickup:true,address:'',phone:'',hours:'',deliveryEta:'60–90 min',pickupEta:'30 min',city:'',zones:[],minimum:0,pixKey:'',pixName:'',payments:['pix','card-credit','card-debit','cash'],privacy:'',timezone:'America/Sao_Paulo'};
// Private, one-time provisioning. Never ship credentials to the browser or overwrite later edits.
async function provisionTeam(){
 const encoded=process.env.DELFIORE_INITIAL_ACCESS;
 if(!encoded||await read('teamProvisioned'))return;
 const value=encoded.trim().replace(/^DELFIORE_INITIAL_ACCESS\s*=\s*/,'').replace(/\s/g,'');
 let parsed;
 try{parsed=JSON.parse(Buffer.from(value,'base64').toString('utf8'))}
 catch{throw cfgError('Confira o valor de DELFIORE_INITIAL_ACCESS.')}
 const {owner,attendant,login}=parsed||{};
 for(const item of [owner,attendant]){
  if(!/^[a-f0-9]{32}$/.test(item?.salt)||!/^[a-f0-9]{128}$/.test(item?.hash))throw cfgError('Credencial inicial inválida.');
 }
 if(typeof login!=='string'||!/^([a-zA-Z]+ ){1,4}[a-zA-Z]+$/.test(login)||login.length>40)throw cfgError('Login inicial inválido.');
 if(await get("SELECT username FROM staff WHERE username='atendente'"))throw cfgError('Atendente já existe. A conta foi preservada.');
 await write('password',{salt:owner.salt,hash:owner.hash});
 await write('ownerLogin',login);
 await run("INSERT INTO staff(username,credential,role,active) VALUES('atendente',?,'attendant',1)",JSON.stringify({salt:attendant.salt,hash:attendant.hash}));
 await run('DELETE FROM sessions');
 await write('teamProvisioned',true);
 await event('perfis iniciais configurados');
}
async function init(){
  // Each cold function checks the schema idempotently. Existing catalog, password and data are preserved.
  const c=await db();
  if(!remote)await serial(()=>c.exec('PRAGMA journal_mode=WAL'));
  // A warm deployment with this schema need only read a single marker.
  try{if(await read('schema_version')===2&&await read('password')&&(!process.env.DELFIORE_INITIAL_ACCESS||await read('teamProvisioned')))return}catch(e){if(e.code!=='42P01'&&!/no such table/i.test(String(e.message)))throw e}
  await tx(async()=>{
    await runBatch((remote?pgSchema:schema).split(';').map(s=>s.trim()).filter(Boolean).map(sql=>[sql]));
    await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','catalog',JSON.stringify(seed));
    await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','settings',JSON.stringify(settingsSeed));
    await provisionTeam();
    // Existing shared credentials may be known to the whole shift. Rotate once during upgrade.
    const ownerPassword=await read('teamProvisioned')?null:process.env.DELFIORE_OWNER_PASSWORD;
    if(!await read('password')||ownerPassword){
      const p=ownerPassword||process.env.ADMIN_PASSWORD;
      if(typeof p!=='string'||p.length<12||p.length>200||p.trim()!==p)throw cfgError('Defina a senha inicial com 12 a 200 caracteres, sem espaços nas extremidades.');
      const salt=randomBytes(16).toString('hex'),hash=scryptSync(p,salt,64).toString('hex');
      if(ownerPassword&&!await get("SELECT username FROM staff WHERE username='proprietaria'")){
        await write('password',{salt,hash});
      }else await run('INSERT OR IGNORE INTO config(key,value) VALUES(?,?)','password',JSON.stringify({salt,hash}));
    }
    await run("INSERT OR IGNORE INTO staff(username,role,active) VALUES('proprietaria','manager',1)");
    await write('schema_version',2);
  });
}
export function ensureInitialized(){
  if(!initialized)initialized=init().catch(e=>{initialized=undefined;throw e});
  return initialized;
}
export function closeDatabase(){if(remote)client?.end();else client?.close();client=undefined;initialized=undefined}
const tables=['staff','config','orders','inventory','movements','ledger','coupons','images','audit'];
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
      if(size>3_000_000)throw Object.assign(new Error('Backup excede o limite de download do painel. Use o backup/exportação do Supabase.'),{status:413});
      for(const t of tables){
        // Table/column names come from the fixed schema, not user input.
        const cols=target.prepare('PRAGMA table_info('+t+')').all().map(x=>x.name),insert=target.prepare('INSERT INTO '+t+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')');
        let offset=0;for(;;){
          const rows=await all('SELECT * FROM '+t+' ORDER BY '+cols[0]+' LIMIT ? OFFSET ?',t==='images'?1:200,offset);
          if(!rows.length)break;
          for(const r of rows)insert.run(...cols.map(k=>r[k] instanceof ArrayBuffer?new Uint8Array(r[k]):r[k]));
          offset+=rows.length;
        }
      }
    },'read');
    target.exec('COMMIT');target.close();target=undefined;
    const bytes=readFileSync(file);
    if(bytes.length>4_000_000)throw Object.assign(new Error('Backup excede o limite de download do painel. Use o backup/exportação do Supabase.'),{status:413});
    return bytes;
  }finally{try{target?.close()}catch{}rmSync(folder,{recursive:true,force:true})}
}
