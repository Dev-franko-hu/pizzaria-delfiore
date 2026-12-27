import "../public/receipt.js";
/* Durable single-worker print queue using the existing private config table.
   No database migration and no dependency on the Supabase SSL settings.
   Delivery is leased; uncertainty never triggers automatic duplicate printing. */
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {get,all,run,read,write,tx,event} from './database.mjs';
import {pixBlocked} from './pix.mjs';
const prefix='delfiore:print:v1:', settingsKey=prefix+'settings', activeKey=prefix+'active';
const jobKey=id=>prefix+'job:'+id,queueKey=id=>prefix+'queue:'+id,orderKey=id=>prefix+'order:'+id;
const hash=s=>createHash('sha256').update(s).digest('hex');
const now=()=>new Date().toISOString();
const leaseMs=120000;
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
function check(v,message,status=400){if(!v)fail(message,status)}
const validId=id=>typeof id==='string'&&/^\d{13}-[0-9a-f]{20}$/.test(id);
const clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim();
const short=(v,n=180)=>clean(v).slice(0,n);
const money=n=>(Number(n||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=v=>new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
async function config(){return (await read(settingsKey))||{automatic:false,tokenHash:null,lastSeen:null}}
async function erase(k){await run('DELETE FROM config WHERE key=?',k)}
function publicJob(j){const {lease,...safe}=j;return safe}
const triggerOf=c=>c.trigger||(c.tokenHash?'received':'accepted');
function publicConfig(c){return {trigger:triggerOf(c),deviceState:c.deviceState||null,automatic:!!c.automatic,configured:!!c.tokenHash,lastSeen:c.lastSeen,testedAt:c.testedAt||null,online:!!c.lastSeen&&Date.now()-Date.parse(c.lastSeen)<45000}}
async function job(id){check(validId(id),'Comanda inválida.');const j=await read(jobKey(id));check(j,'Comanda não encontrada.',404);return j}
async function newJob(kind,orderId=null){
 const id=String(Date.now()).padStart(13,'0')+'-'+randomBytes(10).toString('hex'),created=now();
 const j={id,kind,orderId,status:'pending',attempts:0,created,updated:created,lease:null,leaseUntil:null,error:''};
 await write(jobKey(id),j);await write(queueKey(id),kind);
 return j;
}
async function expireActive(){
 const id=await read(activeKey);if(!id)return;
 const j=await job(id);
 if(j.status==='processing'&&j.leaseUntil>Date.now())return;
 if(j.status==='processing'){
  j.status='needs_review';j.updated=now();j.error='Sem confirmação do conector. Confira a impressora antes de reenviar.';await write(jobKey(id),j);
  await event('comanda sem confirmação',id);
 }
 await erase(activeKey);
}
async function authenticate(authorization){
 const c=await config(),token=typeof authorization==='string'?authorization.match(/^Bearer ([0-9a-f]{64})$/)?.[1]:null;
 check(token&&typeof c.tokenHash==='string'&&/^[0-9a-f]{64}$/.test(c.tokenHash)&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(c.tokenHash,'hex')),'Chave da comandeira inválida.',401);
 return c;
}
export async function enqueueOrderPrint(id,reason='received'){
 // Called inside the creation or payment transaction, after the order write.
 const row=await get('SELECT payment,paid,status,payload FROM orders WHERE id=?',id);
 if(!row||row.status==='canceled'||pixBlocked(row))return;
 const c=await config();if(!c.automatic||!c.tokenHash||await read(orderKey(id)))return;
 const isSite=(JSON.parse(row.payload).origin||'Site')==='Site';
 if(isSite&&triggerOf(c)==='accepted'&&row.status==='new')return;
 if(reason==='accepted'&&(!isSite||triggerOf(c)!=='accepted'))return;
 const j=await newJob('order',id);await write(orderKey(id),j.id);
}
export async function enqueueCancellation(id){
 const first=await read(orderKey(id));if(!first)return;
 const j=await job(first);
 if(j.status==='pending'){j.status='canceled';j.updated=now();await erase(queueKey(first));await write(jobKey(first),j)}
 const row=await get('SELECT payment,paid FROM orders WHERE id=?',id);
 if(row&&pixBlocked(row)&&j.status==='canceled'&&!j.attempts)return;
 // A cancellation notice is explicit, including when a previous copy could have been printed.
 await newJob('cancel',id);
}
export async function printingAdmin(){
 return tx(async()=>{
  await expireActive();const c=await config();
  const rows=await all('SELECT value FROM config WHERE key LIKE ? ORDER BY key DESC LIMIT 80',prefix+'job:%');
  const counts={pending:0,processing:0,needs_review:0};
  counts.pending=(await get('SELECT COUNT(*) n FROM config WHERE key LIKE ?',prefix+'queue:%')).n;
  counts.processing=(await read(activeKey))?1:0;
  // Unresolved jobs have a separate small index, even if older than the recent list.
  // Scan the job metadata for state; no customer data is stored here.
  const review=await all('SELECT value FROM config WHERE key LIKE ? AND value LIKE ? ORDER BY key DESC LIMIT 80',prefix+'job:%','%"status":"needs_review"%');
  counts.needs_review=(await get('SELECT COUNT(*) n FROM config WHERE key LIKE ? AND value LIKE ?',prefix+'job:%','%"status":"needs_review"%')).n;
  const pending=await all('SELECT value FROM config WHERE key LIKE ? AND value LIKE ? ORDER BY key ASC LIMIT 80',prefix+'job:%','%"status":"pending"%');
  const jobs=[...new Map([...review,...pending,...rows].map(r=>{const j=JSON.parse(r.value);return [j.id,publicJob(j)]})).values()];
  return {...publicConfig(c),counts,jobs};
 });
}
export async function printingAdminAction(b){
 return tx(async()=>{
  await expireActive();const c=await config();
  if(b.action==='rotate'){
   check(!(await read(activeKey)),'Aguarde a comanda em processamento antes de trocar a chave.',409);
   const token=randomBytes(32).toString('hex');c.trigger=triggerOf(c);c.deviceState=null;await write(settingsKey,{...c,automatic:false,tokenHash:hash(token),lastSeen:null,testedAt:null});await event('chave da comandeira gerada');
   return {...publicConfig({...c,automatic:false,tokenHash:hash(token),lastSeen:null,testedAt:null}),token};
  }
  if(b.action==='trigger'){
   check(['received','accepted'].includes(b.trigger),'Escolha quando imprimir.');
   await write(settingsKey,{...c,trigger:b.trigger});await event('gatilho da comandeira alterado');return {ok:true};
  }
  if(b.action==='automatic'){
   check(typeof b.enabled==='boolean','Informe se a impressão automática deve ser ativada.');
   check(!b.enabled||c.tokenHash,'Gere a chave da comandeira primeiro.');
   check(!b.enabled||(c.testedAt&&b.confirmed===true),'Faça um teste no dispositivo real e confira a impressão antes de ativar.',409);
   await write(settingsKey,{...c,automatic:b.enabled});await event(b.enabled?'impressão automática ativada':'impressão automática pausada');return {ok:true};
  }
  check(c.tokenHash,'Gere a chave da comandeira primeiro.',409);
  if(b.action==='test'){
   const j=await newJob('test');await event('comanda de teste criada',j.id);return publicJob(j);
  }
  if(b.action==='order'){
   check(b.confirmed===true,'Confirme o envio manual da comanda.');
   check(c.testedAt,'Teste o dispositivo antes de enviar pedidos reais.',409);
   check(typeof b.orderId==='string'&&/^E[A-F0-9]{10}$/.test(b.orderId),'Pedido inválido.');
   const row=await get('SELECT id,status,payment,paid FROM orders WHERE id=?',b.orderId);
   check(!row||!pixBlocked(row),'Confirme o Pix antes de enviar a comanda.',409);
   check(row,'Pedido não encontrado.',404);check(row.status!=='canceled','Pedido cancelado não pode ser reenviado.',409);
   const first=await read(orderKey(row.id));
   if(first){
    const old=await job(first);
    check(!['pending','processing','needs_review'].includes(old.status),'Já existe uma comanda pendente ou aguardando conferência.',409);
    if(row.payment==='pix'&&old.status==='sent')check(b.previousJobId===first,'Esta comanda Pix já foi impressa. Confira a última via antes de reimprimir.',409);
   }
   const j=await newJob(first?'reprint':'order',row.id);await write(orderKey(row.id),j.id);
   await event(first?'reimpressão manual solicitada':'comanda manual solicitada',row.id);return publicJob(j);
  }
  if(b.action==='retry'||b.action==='dismiss'){
   check(b.confirmed===true,'Confirme a resolução da comanda.');
   const j=await job(b.id);check(j.status==='needs_review'||(b.action==='dismiss'&&j.status==='pending'),'Esta comanda não está disponível para essa operação.',409);
   if(b.action==='retry'){
    if(j.orderId&&j.kind!=='cancel'){
     const row=await get('SELECT status,payment,paid FROM orders WHERE id=?',j.orderId);
     check(row&&row.status!=='canceled','Pedido cancelado.',409);
     check(!pixBlocked(row),'Confirme o Pix antes de reenviar a comanda.',409);
    }
    j.status='pending';j.lease=null;j.leaseUntil=null;j.error='';await write(queueKey(j.id),j.kind);
   }else{j.status='canceled';j.error='Resolvida manualmente pela equipe.';await erase(queueKey(j.id))}
   j.updated=now();await write(jobKey(j.id),j);await event('comanda: '+b.action,j.id);return publicJob(j);
  }
  fail('Ação inválida.');
 });
}
export function receiptText(j,row,storeName='Pizzaria Delfiore'){
 const header=[clean(storeName),'COMANDA '+(j.kind==='test'?'DE TESTE':j.kind==='cancel'?'DE CANCELAMENTO':j.kind==='reprint'?'REIMPRESSAO':'DE PEDIDO'),'--------------------------------'];
 if(j.kind==='test')return [...header,'TESTE DE CONEXAO - SEM PEDIDO REAL',date(j.created),'Se voce leu esta comanda, o conector recebeu o teste.','--------------------------------',''].join('\n');
 if(j.kind==='cancel')return [...header,'PEDIDO CANCELADO: '+row.id,'NAO PREPARAR / NAO ENTREGAR',date(j.created),'--------------------------------',''].join('\n');
 check(!pixBlocked(row),'Confirme o Pix antes de imprimir.',409);
 const p=JSON.parse(row.payload),out=[...header,...(j.attempts>1?['REENVIO - CONFERIR DUPLICIDADE']:[]),'Pedido: '+row.id,date(row.created),'Origem: '+clean(p.origin||'Site'),'Atendimento: '+clean(p.method)];
 if(p.table)out.push('Mesa: '+clean(p.table));
 if(p.customer?.name)out.push('Cliente: '+clean(p.customer.name));
 if(p.customer?.phone)out.push('Telefone: '+clean(p.customer.phone));
 if(p.address){const a=p.address;out.push('Endereco: '+[a.street,a.number,a.district,a.city].map(clean).filter(Boolean).join(', '));if(a.extra)out.push('Compl.: '+clean(a.extra));if(a.cep)out.push('CEP: '+clean(a.cep));if(a.reference)out.push('Ref.: '+clean(a.reference))}
 out.push('--------------------------------','ITENS');
 for(const l of p.lines){out.push(l.qty+' x '+clean(l.name)+'  '+money(l.total));if(l.detail)out.push('  '+clean(l.detail));if(l.note)out.push('  OBS: '+clean(l.note))}
 if(p.orderNote)out.push('OBS GERAL: '+clean(p.orderNote));
 const pay={cash:'Dinheiro',pix:'Pix manual','card-credit':'Cartao credito','card-debit':'Cartao debito',alelo:'Alelo',ticket:'Ticket',voucher:'Voucher'};
 out.push('--------------------------------','Subtotal: '+money(p.subtotal),'Entrega: '+money(p.fee),'Desconto: '+money(p.discount),'TOTAL: '+money(row.total),'Pagamento: '+(clean(p.paymentLabel)||pay[row.payment]||clean(row.payment)),row.paid?'PAGAMENTO CONFIRMADO':'A RECEBER');
 if(p.change)out.push('Troco para: '+money(p.change));
 out.push('--------------------------------','');return out.join('\n');
}
export async function claimPrint(authorization,b){
 return tx(async()=>{
  const c=await authenticate(authorization);
  check(b.deviceState===undefined||['ready','unavailable','preview'].includes(b.deviceState),'Estado do dispositivo inválido.');
  const deviceState=b.deviceState||null;
  if(!c.lastSeen||Date.now()-Date.parse(c.lastSeen)>15000||c.deviceState!==deviceState){c.lastSeen=now();c.deviceState=deviceState;await write(settingsKey,c)}
  await expireActive();if(await read(activeKey))return {job:null,busy:true};
  check(b.testOnly===undefined||typeof b.testOnly==='boolean','Modo de teste inválido.');
  if(deviceState==='unavailable')return {job:null,deviceUnavailable:true};
  const tests=b.testOnly===true||deviceState==='preview';
  const entries=tests?await all('SELECT key FROM config WHERE key LIKE ? AND value=? ORDER BY key LIMIT 30',prefix+'queue:%',JSON.stringify('test')):await all('SELECT key FROM config WHERE key LIKE ? ORDER BY key LIMIT 30',prefix+'queue:%');
  for(const {key} of entries){
   const id=key.slice((prefix+'queue:').length),j=await job(id);
   if(j.status!=='pending'){await erase(key);continue}
   const row=j.orderId?await get('SELECT * FROM orders WHERE id=?',j.orderId):null;
   // Discard old queued Pix jobs from deployments that printed before payment.
   if(row&&pixBlocked(row)&&j.kind!=='cancel'){
    j.status='canceled';j.updated=now();j.error='Pix sem confirmação.';
    await write(jobKey(id),j);await erase(key);
    if(await read(orderKey(row.id))===id)await erase(orderKey(row.id));
    continue;
   }
   if(j.orderId&&(!row||(row.status==='canceled'&&j.kind!=='cancel'))){j.status='canceled';j.updated=now();j.error='Pedido cancelado ou indisponível.';await write(jobKey(id),j);await erase(key);continue}
   const store=await read('settings');
   j.status='processing';j.attempts++;j.lease=randomBytes(32).toString('hex');j.leaseUntil=Date.now()+leaseMs;j.updated=now();j.error='';
   await write(jobKey(id),j);await erase(key);await write(activeKey,id);
   const text=receiptText(j,row,store?.name);
   const order=row&&j.kind!=='cancel'
    ? {...JSON.parse(row.payload),id:row.id,created:row.created,paid:!!row.paid,total:row.total,payment:row.payment}
    : {id:row?.id,created:j.created};
   const layout=globalThis.delfioreReceipt(order,store?.name,j.kind,j.attempts>1);
   return {job:{id:j.id,kind:j.kind,orderId:j.orderId,lease:j.lease,leaseUntil:j.leaseUntil,text,layout}};
  }
  return {job:null};
 });
}
export async function acknowledgePrint(authorization,b){
 return tx(async()=>{
  const c=await authenticate(authorization);const j=await job(b.id);
  check(typeof b.lease==='string'&&b.lease===j.lease,'Confirmação de outra tentativa.',409);
  check(['sent','needs_review','simulated'].includes(b.status),'Status inválido.');
  check(b.status!=='simulated'||j.kind==='test','Simulação permitida somente para comanda de teste.');
  // Allow idempotent retries of a confirmation whose response was lost.
  if(j.status===b.status&&j.status!=='processing')return {ok:true};
  check(j.status==='processing'&&(await read(activeKey))===j.id,'Comanda não está em processamento. Confira a fila.',409);
  j.status=b.status;j.updated=now();j.error=b.status==='needs_review'?short(b.error||'Falha no envio. Confira antes de reenviar.'):'';
  await write(jobKey(j.id),j);await erase(activeKey);if(j.kind==='test'&&b.status==='sent'){c.testedAt=now();await write(settingsKey,c)}await event('comanda: '+b.status,j.id);return {ok:true};
 });
}
