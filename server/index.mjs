import {actor} from './database.mjs';
import http from 'node:http';
import {ordersInPeriod,orderMoney,recordRefund,cashReport,settle} from './finance.mjs';
import {configurePix,pixBlocked,pixReady,pixCode,withPixImage} from './pix.mjs';
import * as database from './database.mjs';
import assetNames from './assets.json' with {type:'json'};
import {importNewMenu,isCustomFlavor,validCustomIngredients,menuExtras} from './menu-import.mjs';
import {enqueueOrderPrint,enqueueCancellation,printingAdmin,printingAdminAction,claimPrint,acknowledgePrint} from './printing.mjs';
import {randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash} from 'node:crypto';
import {readFileSync, existsSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web=path.join(root,'public'), data=path.resolve(process.env.DATA_DIR||path.join(root,'data'));
const production=process.env.NODE_ENV==='production', port=Number(process.env.PORT||3000);
const now=()=>new Date().toISOString();
const {get,all,run,runBatch,tx,read,write,event,ensureInitialized,closeDatabase,backupDatabase} = database;
const hash=s=>createHash('sha256').update(s).digest('hex');
const passHash=(p,salt=randomBytes(16).toString('hex'))=>({salt,hash:scryptSync(p,salt,64).toString('hex')});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const check=(ok,msg,status=400)=>{if(!ok)fail(msg,status)};
const str=(v,label,max=200,min=0)=>{check(typeof v==='string',label+' inválido.');const s=v.trim();check(s.length<=max&&s.length>=min,label+' inválido.');return s};
const int=(v,label,min=0,max=100000000)=>{check(Number.isSafeInteger(v)&&v>=min&&v<=max,label+' inválido.');return v};
const cents=(v,label='Valor')=>{check(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000000&&Math.abs(v*100-Math.round(v*100))<0.00001,label+' inválido.');return Math.round(v*100)};
const flag=(v)=>{check(typeof v==='boolean','Informe verdadeiro ou falso.');return v};
const arr=(v,max)=>{check(Array.isArray(v)&&v.length<=max,'Lista inválida.');return v};
const norm=(s)=>s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const methodLabels={'pix':'Pix manual','card-credit':'Cartão de crédito na entrega/retirada','card-debit':'Cartão de débito na entrega/retirada','cash':'Dinheiro',alelo:'Alelo',ticket:'Ticket',voucher:'Voucher'};
const defaultPaymentNames={...methodLabels,'card-credit':'Cartão de crédito','card-debit':'Cartão de débito'};
function paymentNames(s){return {...defaultPaymentNames,...s.paymentNames}}
function validatePaymentNames(value){
  check(value&&typeof value==='object'&&!Array.isArray(value),'Lista de pagamentos inválida.');
  const names={...defaultPaymentNames};
  for(const [key,raw] of Object.entries(value)){
    check(Object.hasOwn(defaultPaymentNames,key)||/^custom-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key),'Código de pagamento inválido.');
    const name=str(raw,'Nome da forma de pagamento',50,1);
    check(!/[\u0000-\u001f\u007f-\u009f<>]/.test(name)&&/[\p{L}\p{N}]/u.test(name),'Informe um nome válido para a forma de pagamento.');
    names[key]=name.replace(/\s+/g,' ');
  }
  const unique=new Set(Object.values(names).map(norm));
  check(unique.size===Object.keys(names).length,'Já existe uma forma de pagamento com esse nome.');
  return names;
}
const statusLabels={new:'Recebido',accepted:'Aceito',preparing:'Em preparo',ready:'Pronto',out:'Saiu para entrega',completed:'Concluído',canceled:'Cancelado'};
const sizeLabels={grande:'Pizza grande',broto:'Pizza broto',mini:'Mini pizza',calzone:'Calzone'};
const catalog=()=>read('catalog'), settings=()=>read('settings');
// Weekly schedule in Sao Paulo local time; intervals can cross midnight.
function scheduledOpen(s, now=new Date()){
 if(!s.scheduleEnabled||!Array.isArray(s.schedule)||s.schedule.length!==7)return false;
 if(!s.acceptingOrders)return false;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday), minute=Number(parts.hour)*60+Number(parts.minute);
 const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
 const valid=d=>d?.enabled===true&&typeof d.open==='string'&&typeof d.close==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(d.open)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(d.close)&&d.open!==d.close;
 const today=s.schedule?.[day],prev=s.schedule?.[(day+6)%7];
 if(valid(today)){const a=mins(today.open),b=mins(today.close);if(a<b?minute>=a&&minute<b:minute>=a)return true}
 if(valid(prev)){const a=mins(prev.open),b=mins(prev.close);if(a>b&&minute<b)return true}
 return false;
}

const BRAND_NAME='Pizzaria Delfiore';
let brandReady;
async function initBrand(){
  if(await read('brand_delfiore_v1'))return;
  await tx(async()=>{
    if(await read('brand_delfiore_v1'))return;
    const s=await settings(),c=await catalog();
    if(!s||!c)throw Error('Configurações ou cardápio ausentes.');
    if(s.name!==BRAND_NAME){s.name=BRAND_NAME;await write('settings',s)}
    let changed=false;
    for(const list of [c.savory,c.sweet])for(const f of list){if(['Especial Eskala','Especial Adelfiori'].includes(f[0])){f[0]='Especial Delfiore';changed=true}}
    for(const p of c.items){if(['Especial Eskala','Especial Adelfiori'].includes(p.name)){p.name='Especial Delfiore';changed=true}}
    if(changed)await write('catalog',c);
    // Supersede the earlier rebrand if an old deployment is still reachable.
    if(!await read('brand_adelfiori_v1'))await write('brand_adelfiori_v1',true);
    await write('brand_delfiore_v1',true);
    await event('identidade atualizada',BRAND_NAME);
  });
}
function ensureBrand(){
  if(!brandReady)brandReady=initBrand().catch(e=>{brandReady=undefined;throw e});
  return brandReady;
}

let officialHoursReady;
async function applyOfficialHours(){
 const key='delfiore_official_hours_20261224_v1';
 if(await read(key))return;
 await tx(async()=>{
  if(await read(key))return;
  const s=await settings();
  s.scheduleEnabled=true;
  s.schedule=Array.from({length:7},(_,i)=>({enabled:i!==1,open:'18:00',close:'00:00'}));
  s.hours=['Segunda-feira: Fechado','Terça-feira: 18h às 00h','Quarta-feira: 18h às 00h','Quinta-feira: 18h às 00h','Sexta-feira: 18h às 00h','Sábado: 18h às 00h','Domingo: 18h às 00h'].join('\n');
  await write('settings',s);await write(key,true);await event('horários oficiais atualizados');
 });
}
function ensureOfficialHours(){if(!officialHoursReady)officialHoursReady=applyOfficialHours().catch(e=>{officialHoursReady=undefined;throw e});return officialHoursReady;}

let extrasReady;
async function applyMenuExtras(){
 const key='delfiore_bebidas_sobremesa_v1';
 if(await read(key))return;
 await tx(async()=>{
  if(await read(key))return;
  const c=await catalog();
  if(!c||!Array.isArray(c.items)||!Array.isArray(c.categories))throw Error('Cardápio inválido.');
  for(const [cat,name,price,desc] of menuExtras){
   if(!c.categories.includes(cat))c.categories.push(cat);
   if(c.items.some(p=>!p.deleted&&p.cat===cat&&p.name===name))continue;
   c.items.push({id:c.items.length,cat,name,price,desc,img:'',options:[],archived:false});
  }
  await write('catalog',c);await write(key,true);await event('bebidas e sobremesa adicionadas');
 });
}
function ensureMenuExtras(){if(!extrasReady)extrasReady=applyMenuExtras().catch(e=>{extrasReady=undefined;throw e});return extrasReady;}

async function publicCatalog(){
  const c=await catalog();for(const p of c.items)if(p.type&&p.flavor==null&&p.size!=='mini'){const prices=(p.type==='s'?c.savory:c.sweet).filter(f=>!f[5]).map(f=>f[p.size==='broto'?3:2]);if(prices.length)p.price=Math.min(...prices)}return {...c,stock:[]};
}
async function publicSettings(){
  const s=await settings(),names=paymentNames(s),payments=s.payments.filter(p=>p!=='pix'||pixReady(s));
  return {name:s.name,acceptingOrders:scheduledOpen(s),scheduleEnabled:!!s.scheduleEnabled,orderingEnabled:!!s.acceptingOrders,schedule:s.schedule||[],serverTime:new Date().toISOString(),delivery:s.delivery,pickup:s.pickup,address:s.address,phone:s.phone,...(s.showContacts?{email:s.email,landline:s.landline}:{}),hours:s.hours,deliveryEta:s.deliveryEta,pickupEta:s.pickupEta,city:s.city,zones:s.zones,minimum:s.minimum,payments,paymentNames:Object.fromEntries(payments.map(k=>[k,names[k]])),privacy:s.privacy};
}
async function orderQuote(body,staff=false){
  const c=await catalog(),s=await settings();
  check(staff||scheduledOpen(s),'A pizzaria está fechada para novos pedidos.',409);
  check(body&&typeof body==='object','Pedido inválido.');
  const source=arr(body.cart,50);check(source.length>0,'Sacola vazia.');
  let subtotal=0;
  const lines=source.map(i=>{
    check(i&&typeof i==='object'&&!Array.isArray(i),'Item inválido.');
    const id=int(i.id,'Produto',0,c.items.length-1);const p=c.items[id];
    check(p&&p.id===id&&!p.archived&&!p.deleted,'Produto indisponível.',409);if(p.adultOnly)check(body.ageConfirmed===true,'Confirme que você tem 18 anos ou mais para pedir este produto.');
    const qty=int(i.qty,'Quantidade',1,99), note=str(i.note??'','Observação',240);
    let name=p.name, detail='', unit=cents(p.price), flavorNames=[], shape;
    if(p.type){
      const size=i.size;check(!c.largeOnly||size==='grande','O cardápio oferece apenas pizzas grandes (8 fatias).');check(sizeLabels[size]&&(p.size==='mini'||p.size==='calzone'?size===p.size:['grande','broto'].includes(size)),'Tamanho inválido.');
      const f=p.type==='s'?c.savory:c.sweet;check(p.flavor==null||(f[p.flavor]&&!f[p.flavor][5]&&!f[p.flavor][6]),'Sabor indisponível.',409);const max=['grande','broto'].includes(size)?2:1, fs=arr(i.flavors,max);check(fs.length>=1&&new Set(fs).size===fs.length,'Escolha sabores diferentes.');
      const prices=fs.map(j=>{int(j,'Sabor',0,f.length-1);check(!f[j][5]&&!f[j][6],'Sabor indisponível.',409);if(size==='mini')check([0,19,6,4,37,2,46,14,33,54].includes(j),'Sabor não disponível para mini pizza.');return size==='mini'?cents(p.price):cents(f[j][size==='broto'?3:2])});
      if(fs.some(j=>isCustomFlavor(f[j])))check(validCustomIngredients(note),'Informe 5 ingredientes diferentes, separados por vírgula, sem camarão, filé mignon, contrafilé ou mussarela de búfala.');
      const bi=int(i.border??0,'Borda',0,c.borders.length-1);check(!c.borders[bi][2]&&!c.borders[bi][3],'Borda indisponível.',409);check(bi===0||(max===2&&!(p.type==='d'&&size==='grande')),'Borda não disponível para este tamanho.');
      unit=Math.max(...prices)+cents(c.borders[bi][1]);flavorNames=fs.map(j=>f[j][0]);name=sizeLabels[size]+' · '+flavorNames.join(' / ');detail=c.borders[bi][0];
      shape={size,flavors:fs,border:bi};
    }else{
      if(p.fixed)check(!note,'Os sabores dos combos não podem ser alterados.');
      const opts=p.options||[], choice=int(i.choice??0,'Opção',0,Math.max(0,opts.length-1));
      const extra=i.extra??0;const allowed=p.name==='Pastel salgado'?[0,5]:p.name==='Suco de polpa'?[0,1]:[0];check(allowed.includes(extra),'Adicional inválido.');
      unit+=cents(opts[choice]?.[1]||0)+cents(extra);detail=[opts[choice]?.[0],extra===5?'Catupiry original':extra===1?'Com leite':''].filter(Boolean).join(' · ');if(p.fixed)detail=p.desc+' · Sabores fixos';shape={choice,extra};
    }
    subtotal+=unit*qty;check(subtotal<=10000000,'Valor do pedido acima do limite.');
    return {id,qty,name,detail,note,unit,total:unit*qty,...shape};
  });
  check((staff&&body.method!=='Entrega')||subtotal>=s.minimum,'Pedido mínimo de '+(s.minimum/100).toFixed(2).replace('.',',')+' reais.');
  const method=body.method;check((staff?['Entrega','Retirada','Balcão','Mesa']:['Entrega','Retirada']).includes(method),'Escolha o tipo de atendimento.');
  const origin=staff?body.origin:'Site';
  check(!staff||['Balcão','Telefone','WhatsApp','Mesa'].includes(origin),'Origem inválida.');
  const anonymous=staff&&['Balcão','Mesa'].includes(origin)&&method!=='Entrega';
  const customer={name:str(body.name??'','Nome',100,anonymous?0:2)||'Consumidor de balcão',phone:str(body.phone??'','Telefone',25).replace(/\D/g,'')};
  check((anonymous&&!customer.phone)||(customer.phone.length>=10&&customer.phone.length<=13),'Informe o telefone com DDD.');
  let address=null,fee=0;
  if(method==='Entrega'){
    check(s.delivery,'Entrega indisponível.',409);const district=str(body.district,'Bairro',100,1);
    const zone=s.zones.find(z=>norm(z.name)===norm(district));check(zone,'Bairro não atendido. Escolha uma região disponível.');
    address={street:str(body.street,'Rua',150,2),number:str(body.number,'Número',30,1),district:zone.name,city:s.city,extra:str(body.extra??'','Complemento',150)};fee=zone.fee;
    if(staff){const cep=str(body.cep??'','CEP',9).replace(/\D/g,'');check(!cep||cep.length===8,'CEP inválido.');address.cep=cep;address.reference=str(body.reference??'','Referência',150);}
  }else if(!staff)check(s.pickup,'Retirada indisponível.',409);
  const table=staff&&method==='Mesa'?str(body.table??'','Mesa',30,1):'';
  const orderNote=staff?str(body.orderNote??'','Observação geral',500):'';
  const payment=body.payment, names=paymentNames(s);
  check(s.payments.includes(payment)&&Object.hasOwn(names,payment)&&(payment!=='pix'||pixReady(s)),'Forma de pagamento indisponível.');
  const paymentLabel=names[payment];
  check(body.expectedPaymentName===undefined||body.expectedPaymentName===paymentLabel,'A forma de pagamento mudou. Atualize e escolha novamente.',409);
  const code=str(body.coupon??'','Cupom',32).toUpperCase();let discount=0;
  if(code){
    const cp=await get('SELECT * FROM coupons WHERE code=?',code);
    check(cp&&cp.active&&(!cp.expires||cp.expires>=now().slice(0,10))&&subtotal>=cp.minimum,'Cupom inválido, expirado ou abaixo do valor mínimo.');
    const count=(await get("SELECT COUNT(*) n FROM orders WHERE status<>'canceled' AND json_extract(payload,'$.coupon')=?",code)).n;
    check(cp.max_uses===0||count<cp.max_uses,'Cupom esgotado.');
    discount=Math.min(subtotal,cp.kind==='percent'?Math.round(subtotal*cp.value/100):cp.value);
  }
  const total=subtotal+fee-discount;
  check(payment!=='pix'||total>0,'Pedido sem saldo a pagar. Escolha outra forma de pagamento.');
  const change=payment==='cash'&&body.change!==''&&body.change!=null?int(body.change,'Troco',0,10000000):0;
  check(!change||change>=total,'Valor para troco menor que o total.');
  return {lines,subtotal,fee,discount,total,method,customer,address,payment,paymentLabel,change,coupon:code,origin,table,orderNote};
}
function orderOut(row,admin=false){
  const p=JSON.parse(row.payload);
  const clean={id:row.id,status:row.status,statusLabel:statusLabels[row.status],payment:row.payment,paymentLabel:p.paymentLabel||methodLabels[row.payment],paid:!!row.paid,created:row.created,updated:row.updated,lines:p.lines,subtotal:p.subtotal,fee:p.fee,discount:p.discount,total:row.total,method:p.method,coupon:p.coupon,history:p.history||[]};
  clean.awaitingPayment=pixBlocked(row)&&row.status!=='canceled';
  if(clean.awaitingPayment)clean.statusLabel='Aguardando pagamento';
  if(row.status==='canceled'){
    Object.assign(clean,settle(row,row));
    clean.paid=false;
  }
  if(admin)return {...clean,origin:p.origin||'Site',table:p.table||'',orderNote:p.orderNote||'',customer:p.customer,address:p.address,change:p.change,notes:p.notes||'',ageConfirmed:!!p.ageConfirmed,reserved:p.reserved||{},token:row.token};
  if(clean.awaitingPayment&&p.pixCode){clean.pixCode=p.pixCode;clean.pixName=p.pixName;clean.pixKey=p.pixKey}
  if(p.method==='Retirada')clean.pickupAddress=p.pickupAddress;
  return clean;
}
async function makeOrder(body,staff=false){
  const requestId=str(body.requestId,'Identificador',100,16);
  const requestHash=hash((staff?'pdv:':'')+JSON.stringify({...body,requestId:undefined}));
  return tx(async()=>{
    const existing=await get('SELECT * FROM orders WHERE request_id=?',requestId);
    if(existing){check(existing.request_hash===requestHash,'Identificador já utilizado com outro pedido.',409);return {...orderOut(existing,staff),token:existing.token,reused:true}}
    const q=await orderQuote(body,staff);check(int(body.expectedTotal,'Total informado',0,10000000)===q.total,'Preço alterado. Revise o pedido novamente.',409);
    const id='E'+randomBytes(5).toString('hex').toUpperCase(), token=randomBytes(32).toString('hex'), timestamp=now(),reserved={};
    const paid=staff&&q.payment!=='pix'&&body.paymentConfirmed===true?1:0;
    const s=await settings(),p={...q,reserved,history:[{status:'new',at:timestamp}],notes:'',pickupAddress:s.address};
    if(q.payment==='pix')Object.assign(p,{pixCode:pixCode(s,id,q.total),pixName:s.pixName,pixKey:s.pixKey});
    p.ageConfirmed=body.ageConfirmed===true;
    check(staff||scheduledOpen(s),'A pizzaria está fechada para novos pedidos. Seu pedido não foi registrado.',409);
    await run('INSERT INTO orders(id,token,request_id,request_hash,status,payment,paid,total,created,updated,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,token,requestId,requestHash,'new',q.payment,paid,q.total,timestamp,timestamp,JSON.stringify(p));
    if(!pixBlocked({payment:q.payment,paid}))await enqueueOrderPrint(id);
    if(paid&&q.total)await run('INSERT INTO ledger(kind,amount,label,method,order_id,created) VALUES(?,?,?,?,?,?)','sale',q.total,'Recebimento PDV '+id,q.paymentLabel,id,timestamp);
    await event(staff?'pedido PDV criado':'pedido criado',id);return {...orderOut(await get('SELECT * FROM orders WHERE id=?',id),staff),token};
  });
}
async function alterOrder(id,body,manager){
  return tx(async()=>{
    const row=await get('SELECT * FROM orders WHERE id=?',id);check(row,'Pedido não encontrado.',404);
    const p=JSON.parse(row.payload),timestamp=now();let status=row.status,paid=row.paid;
    if(!manager){
      check(!['completed','canceled'].includes(status)&&['status','payment','note'].includes(body.action),'Operação restrita.',403);
      check(body.status!=='canceled','Somente a Gerência pode recusar ou cancelar pedidos.',403);
    }
    if(body.action==='status'){
      const target=body.status, next={new:['accepted','canceled'],accepted:['preparing','canceled'],preparing:['ready','canceled'],ready:p.method==='Entrega'?['out','canceled']:['completed','canceled'],out:['completed','canceled'],completed:[],canceled:[]};
      check(!pixBlocked(row)||target==='canceled','Confirme o Pix antes de liberar o pedido.',409);
      check(next[status]?.includes(target),'Mudança de status não permitida.',409);
      if(target==='completed')check(paid||row.total===0,'Confirme o recebimento antes de concluir o pedido.',409);
      if(target==='canceled'){
        const money=await orderMoney(row);
        const due=Math.min(row.total,money.collected)-money.refunded;
        if(paid&&row.total)check(money.collected>0,'Confira o lançamento do recebimento antes de cancelar.',409);
        if(due>0){
          check(body.refundConfirmed===true||body.refundPending===true,'Indique se a devolução está pendente ou já foi realizada.',409);
          if(body.refundConfirmed===true)await recordRefund(row,p,due,timestamp);
          else p.history.push({status:'refundPending',at:timestamp,amount:due});
        }
        paid=0;
        // Only orders from before stock retirement can have legacy reservations.
        await runBatch(Object.entries(p.reserved||{}).flatMap(([sku,qty])=>[['UPDATE inventory SET qty=qty+? WHERE sku=?',qty,sku],['INSERT INTO movements(sku,delta,reason,created,order_id) VALUES(?,?,?,?,?)',sku,qty,'Cancelamento: devolução ao estoque',timestamp,id]]));
      }
      status=target;p.history.push({status,at:timestamp});
    }else if(body.action==='refund'){
      check(status==='canceled'&&body.refundConfirmed===true,'Confirme a devolução de um pedido cancelado.',409);
      const {refundDue}=await orderMoney(row);
      check(refundDue>0&&body.amount===refundDue,'Não há estorno pendente nesse valor. Atualize os pedidos.',409);
      await recordRefund(row,p,refundDue,timestamp);paid=0;
    }else if(body.action==='payment'){
      check(status!=='canceled'&&!paid,'Pedido já pago ou cancelado.',409);check(body.confirmed===true,'Confirme que recebeu o valor de verdade.');
      check(!(await orderMoney(row)).collected,'Já existe um recebimento para este pedido.',409);
      if(row.payment==='pix'){
        check(body.statementChecked===true,'Confira o crédito do Pix no extrato bancário.');
        p.history.push({status:'pixPaid',at:timestamp});
      }
      if(row.total)await run('INSERT INTO ledger(kind,amount,label,method,order_id,created) VALUES(?,?,?,?,?,?)','sale',row.total,'Recebimento '+id,p.paymentLabel||row.payment,id,timestamp);paid=1;
    }else if(body.action==='note'){p.notes=str(body.note??'','Nota',1000)}
    else fail('Ação inválida.');
    await run('UPDATE orders SET status=?,paid=?,updated=?,payload=? WHERE id=?',status,paid,timestamp,JSON.stringify(p),id);
    if(body.action==='payment'&&row.payment==='pix')await enqueueOrderPrint(id);
    if(body.action==='status'&&status==='accepted')await enqueueOrderPrint(id,'accepted');
    if(body.action==='status'&&status==='canceled')await enqueueCancellation(id);
    await event('pedido '+body.action,id+' · '+status);
    const updated=await get('SELECT * FROM orders WHERE id=?',id);
    if(updated.status==='canceled'){
      const money=await orderMoney(updated);updated.collected=money.collected;updated.returned=money.refunded;
    }
    return orderOut(updated,true);
  })
}
async function updateSettings(b,manager){
 return tx(async()=>{
  const s=await settings();const n={...s,name:str(b.name,'Nome da loja',100,1),acceptingOrders:flag(b.acceptingOrders),delivery:flag(b.delivery),pickup:flag(b.pickup),address:str(b.address,'Endereço',250),phone:str(b.phone,'WhatsApp',20).replace(/\D/g,''),hours:str(b.hours,'Horário',300),deliveryEta:str(b.deliveryEta,'Prazo entrega',50,1),pickupEta:str(b.pickupEta,'Prazo retirada',50,1),city:str(b.city,'Cidade',100),minimum:int(b.minimum,'Pedido mínimo'),pixKey:manager?str(b.pixKey,'Chave Pix',150):s.pixKey,pixName:manager?str(b.pixName,'Titular Pix',120):s.pixName,privacy:str(b.privacy??'','Aviso de privacidade',2000)};
  n.email=str(b.email===undefined?s.email??'':b.email,'E-mail',254);
  check(!n.email||/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(n.email),'Informe um e-mail válido na aba Contato.');
  const fixed=str(b.landline===undefined?s.landline??'':b.landline,'Telefone fixo',24);
  const digits=fixed.replace(/\D/g,'');
  check(!fixed||(/^\+?[\d ().-]+$/.test(fixed)&&/^(?:55)?[1-9]\d{9}$/.test(digits)),'Informe o DDD e os 8 dígitos do telefone fixo na aba Contato.');
  n.landline=digits.slice(-10);
  n.showContacts=b.showContacts===undefined?!!s.showContacts:flag(b.showContacts);
  check(!n.phone||/^55\d{10,11}$/.test(n.phone),'WhatsApp deve estar no formato 55 + DDD + número.');
  n.zones=arr(b.zones,200).map(z=>{check(z&&typeof z==='object'&&!Array.isArray(z),'Bairro inválido.');return {name:str(z.name,'Bairro',100,1),fee:int(z.fee,'Taxa de entrega',0,100000)}});check(new Set(n.zones.map(z=>norm(z.name))).size===n.zones.length,'Bairro duplicado.');
  n.paymentNames=validatePaymentNames(b.paymentNames===undefined?paymentNames(s):b.paymentNames);
  n.payments=arr(b.payments,Object.keys(n.paymentNames).length);
  check(new Set(n.payments).size===n.payments.length&&n.payments.every(p=>typeof p==='string'&&Object.hasOwn(n.paymentNames,p)),'Forma de pagamento inválida.');
  if(b.scheduleEnabled!==undefined){n.scheduleEnabled=flag(b.scheduleEnabled);check(Array.isArray(b.schedule)&&b.schedule.length===7,'Informe os sete dias da semana.');n.schedule=b.schedule.map(d=>{check(d&&typeof d==='object','Dia inválido.');const enabled=flag(d.enabled),open=d.open,close=d.close;check(typeof open==='string'&&typeof close==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(open)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(close)&&(!enabled||open!==close),'Horário inválido.');return {enabled,open,close}});if(n.scheduleEnabled)check(n.schedule.some(d=>d.enabled),'Ative pelo menos um dia.');}
  if(manager)configurePix(s,n,b);
  else{
   // The authenticated role, never the submitted form, controls recipient edits.
   const protectedFields=['pixKey','pixName','pixCity','pixVerifiedAt'];
   check(protectedFields.every(k=>!Object.hasOwn(b,k)||b[k]===s[k])&&
      b.pixChecked!==true&&!b.pixHolderCheck&&(!Object.hasOwn(b,'pixVerified')||b.pixVerified===pixReady(s)),
      'Somente a Gerência pode alterar ou conferir os dados do Pix.',403);
   // Preserve the persisted recipient and verification even if payment is disabled.
   check(!n.payments.includes('pix')||pixReady(s),'Solicite à Gerência a conferência do Pix antes de ativá-lo.');
  }
  if(n.acceptingOrders){check(n.address&&n.phone&&n.hours&&n.privacy,'Preencha endereço, WhatsApp, horário e aviso de privacidade para abrir a loja.');check(n.delivery||n.pickup,'Ative entrega ou retirada.');if(n.delivery)check(n.city&&n.zones.length,'Cadastre a cidade e os bairros de entrega.');check(n.payments.length&&(!n.payments.includes('pix')||(n.pixKey&&n.pixName)),'Configure chave e titular Pix ou desative Pix.')}
  await write('settings',n);await event('configurações alteradas', ['address','phone','email','landline','pixKey','pixName','pixCity','pixVerifiedAt','payments','paymentNames','zones','schedule'].filter(k=>JSON.stringify(s[k])!==JSON.stringify(n[k])).join(', '));return n;
 })
}
async function imageValue(v){
  if(!v)return '';
  check(typeof v==='string','Imagem inválida.');
  if(/^media\/[a-f0-9]{32}$/.test(v))check(await get('SELECT id FROM images WHERE id=?',v.slice(6)),'Imagem não encontrada.');
  else check(/^[a-z0-9_-]+$/.test(v)&&assetNames.includes(v),'Imagem não encontrada.');
  return v;
}
function options(v){return arr(v,80).map(o=>{check(Array.isArray(o)&&o.length===2,'Opção inválida.');return [str(o[0],'Opção',100,1),cents(o[1],'Acréscimo')/100]})}
// Preserve array indexes: existing carts, flavor references and old orders use these IDs.
// Deletion removes the editable content, keeping only a non-reusable empty slot.
const deletedItem=id=>({id,name:'',desc:'',cat:'',price:0,img:'',options:[],archived:true,deleted:true});
const deletedFlavor=()=>['','',0,0,'',true,true];
const deletedBorder=()=>['',0,true,true];
function catalogEntry(c,b){
  if(b.kind==='item'){
    const id=int(b.id,'Produto',0,c.items.length-1),p=c.items[id];
    check(p&&!p.deleted,'Produto já excluído ou não encontrado.',404);
    return {id,kind:'item',entry:p,name:p.name};
  }
  if(b.kind==='flavor'){
    check(['s','d'].includes(b.type),'Tipo inválido.');
    const list=b.type==='s'?c.savory:c.sweet,id=int(b.id,'Sabor',0,list.length-1),entry=list[id];
    check(entry&&!entry[6],'Sabor já excluído ou não encontrado.',404);
    return {id,kind:'flavor',type:b.type,list,entry,name:entry[0]};
  }
  if(b.kind==='border'){
    const id=int(b.id,'Borda',1,c.borders.length-1),entry=c.borders[id];
    check(entry&&!entry[3],'Borda já excluída ou não encontrada.',404);
    return {id,kind:'border',entry,name:entry[0]};
  }
  fail('Tipo inválido.');
}
async function changeCatalogAvailability(c,b){
  let target=catalogEntry(c,b);
  // A pizza flavor may have several product cards; change all of them together.
  if(target.kind==='item'&&target.entry.type&&target.entry.flavor!=null)
    target=catalogEntry(c,{kind:'flavor',type:target.entry.type,id:target.entry.flavor});
  const deleting=b.action==='delete';
  if(deleting)check(b.confirmed===true,'Confirme a exclusão definitiva.');
  const hidden=deleting?true:flag(b.archived);
  const {kind,id,type,list,entry,name}=target;
  if(kind==='item'){
    if(deleting)c.items[id]=deletedItem(id);else entry.archived=hidden;
  }else if(kind==='flavor'){
    if(deleting)list[id]=deletedFlavor();else entry[5]=hidden;
    for(const p of c.items)if(!p.deleted&&p.type===type&&p.flavor===id){
      if(deleting)c.items[p.id]=deletedItem(p.id);else p.archived=hidden;
    }
  }else{
    if(deleting)c.borders[id]=deletedBorder();else entry[2]=hidden;
  }
  await write('catalog',c);
  await event(deleting?'cardápio: exclusão definitiva':hidden?'cardápio: item ocultado':'cardápio: item reexibido',kind+' · '+name);
  return c;
}
async function editCatalog(b){
  return tx(async()=>{
    const c=await catalog();
    if(b.action==='delete'||b.action==='visibility')return changeCatalogAvailability(c,b);
    check(b.action===undefined||b.action==='save','Ação inválida.');
    if(b.id!==null)catalogEntry(c,b);
    if(b.kind==='item'){
      let p;const id=b.id===null?c.items.length:int(b.id,'Produto',0,c.items.length-1);
      p=c.items[id]||{id,options:[]};
      check(c.categories.includes(b.cat)||b.cat==='Sabores','Categoria inválida.');
      const next={...p,id,name:str(b.name,'Produto',100,1),desc:str(b.desc,'Descrição',400),price:cents(b.price,'Preço')/100,img:await imageValue(b.img),cat:b.cat,archived:flag(b.archived)};
      if(!p.type){next.options=p.fixed?[]:options(b.options||[]);next.adultOnly=b.adultOnly===true;}
      c.items[id]=next;
      if(p.type&&p.flavor!=null){const f=(p.type==='s'?c.savory:c.sweet)[p.flavor]; f[0]=next.name;f[1]=next.desc;f[p.size==='broto'?3:2]=next.price;f[4]=next.img;}
    }else if(b.kind==='flavor'){
      check(['s','d'].includes(b.type),'Tipo inválido.');
      const list=b.type==='s'?c.savory:c.sweet,idx=b.id===null?list.length:int(b.id,'Sabor',0,list.length-1);
      const meta=list[idx]?.[7];
      const f=[str(b.name,'Sabor',100,1),str(b.desc,'Descrição',400),cents(b.large,'Preço grande')/100,c.largeOnly?0:cents(b.small,'Preço broto')/100,await imageValue(b.img),flag(b.archived)];
      if(meta){f[6]=false;f[7]=meta;}
      list[idx]=f;
      const matches=c.items.filter(p=>p.type===b.type&&p.flavor===idx);
      if(!matches.length)c.items.push({id:c.items.length,name:f[0],desc:f[1],price:f[2],img:f[4],type:b.type,size:'grande',flavor:idx,cat:c.largeOnly?(b.type==='s'?'Pizzas':'Pizzas doces'):'Sabores',options:[],archived:f[5]});
      else for(const p of matches){p.name=f[0];p.desc=f[1];p.price=p.size==='broto'?f[3]:f[2];p.img=f[4];p.archived=f[5]}
    }else if(b.kind==='border'){
      const i=b.id===null?c.borders.length:int(b.id,'Borda',1,c.borders.length-1);c.borders[i]=[str(b.name,'Borda',100,1),cents(b.price,'Preço')/100,flag(b.archived)];
    }else fail('Tipo inválido.');
    await write('catalog',c);await event('cardápio alterado',b.kind);return c;
  });
}
async function couponSave(b){
 return tx(async()=>{
  const code=str(b.code,'Código',32,2).toUpperCase();check(/^[A-Z0-9_-]+$/.test(code),'Use letras, números, hífen ou sublinhado.');
  check(['percent','fixed'].includes(b.kind),'Tipo de cupom inválido.');const value=int(b.value,'Desconto',1,b.kind==='percent'?100:10000000),minimum=int(b.minimum,'Valor mínimo'),maxUses=int(b.max_uses,'Limite',0,1000000),active=flag(b.active),expires=str(b.expires||'','Validade',10);
  check(!expires||/^\d{4}-\d{2}-\d{2}$/.test(expires)&&!Number.isNaN(Date.parse(expires))&&new Date(expires).toISOString().slice(0,10)===expires,'Data inválida.');
  await run('INSERT INTO coupons(code,value,kind,minimum,max_uses,active,expires) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET value=excluded.value,kind=excluded.kind,minimum=excluded.minimum,max_uses=excluded.max_uses,active=excluded.active,expires=excluded.expires',code,value,b.kind,minimum,maxUses,+active,expires);
  await event('cupom alterado',code);
 })
}
const validDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function dateRange(u){let from=u.searchParams.get('from')||'2000-01-01',to=u.searchParams.get('to')||'2099-12-31';check(validDay(from)&&validDay(to)&&from<=to,'Período inválido.');return [from,to]}
const localDateSQL="date(created,'-3 hours')";
async function overview(u){return tx(async()=>{
  const [from,to]=dateRange(u);
  const orders=(await ordersInPeriod(from,to)).map(o=>orderOut(o,true));
  const {ledger,sums}=await cashReport(from,to);
  const stats=await get("SELECT COUNT(*) orders,COUNT(CASE WHEN status<>'canceled' THEN 1 END) valid_orders,COALESCE(SUM(CASE WHEN status<>'canceled' THEN total ELSE 0 END),0) sales,COALESCE(SUM(CASE WHEN status NOT IN ('completed','canceled') THEN 1 ELSE 0 END),0) pending,COALESCE(SUM(CASE WHEN paid=0 AND status<>'canceled' THEN total ELSE 0 END),0) unpaid FROM orders WHERE "+localDateSQL+" BETWEEN ? AND ?",from,to);

  const audit=await all('SELECT * FROM audit ORDER BY id DESC LIMIT 100');
  return {orders,ledger,stats:{...stats,...sums,lowStock:0},stock:[],audit,from,to};
 });
}
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.ttf':'font/ttf','.json':'application/json'};
const json=(res,status,value)=>{let payload=JSON.stringify(value);if(Buffer.byteLength(payload)>4000000){status=413;payload=JSON.stringify({error:'Resultado muito grande. Consulte um período menor.'})}res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(payload)};
function staticFile(res,file){
  const full=path.resolve(web,file);check(full.startsWith(web+path.sep)&&existsSync(full)&&statSync(full).isFile(),'Não encontrado.',404);
  res.writeHead(200,{'Content-Type':mime[path.extname(full)]||'application/octet-stream','Cache-Control':full.includes(path.sep+'assets'+path.sep)?'public, max-age=86400':'no-cache'});res.end(readFileSync(full));
}
const sessionCookie=(token,clear=false)=>'eskala_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(clear?0:43200)+(production?'; Secure':'');
const cookie=req=>(req.headers.cookie||'').match(/(?:^|;\s*)eskala_session=([0-9a-f]{64})(?:;|$)/)?.[1];
const operational=new Set([
 'GET catalog','POST catalog','POST image','GET coupons','POST coupons','GET settings','POST settings',
 'GET session','POST logout','GET queue','GET pending','GET printing','POST printing',
 'POST pdv/customer','POST pdv/orders','POST pdv/quote','GET pdv/config','GET pdv/menu'
]);
async function requireAdmin(req,path,method){
 const token=cookie(req),route=path.slice('/api/admin/'.length);
 const allowed=operational.has(method+' '+route)||(method==='POST'&&/^orders\/E[A-F0-9]{10}$/.test(route));
 const user=token&&await get(`SELECT u.username,u.role,
 CASE WHEN u.role='manager' OR ?=1 THEN 1 ELSE 0 END AS authorized
 FROM sessions s JOIN staff_sessions link ON link.hash=s.hash
 JOIN staff u ON u.username=link.username
 WHERE s.hash=? AND s.expires>? AND u.active=1`,allowed?1:0,hash(token),Date.now());
 check(user,'Entre no painel para continuar.',401);
 check(user.authorized,'Acesso exclusivo da Gerência.',403);
 actor.getStore().username=await displayName(user.username);
 return {token,username:user.username,role:user.role};
}
async function displayName(username){
 if(username==='proprietaria')return await read('ownerLogin')||username;
 return username==='atendente'?'Atendente':username;
}
function usernameOf(value){
 const name=str(value,'Usuário',40,3).toLowerCase();
 check(/^[a-z0-9._-]+$/.test(name),'Use letras sem acentos, números, ponto, hífen ou sublinhado.');
 return name;
}
async function saveStaff(b,self){
 const name=usernameOf(b.username);
 check(name!==self&&name!=='proprietaria'&&name!==(await displayName('proprietaria')).toLowerCase(),'Conta protegida.',403);
 check(['attendant','manager'].includes(b.role)&&typeof b.active==='boolean','Perfil inválido.');
 return tx(async()=>{
  const existing=await get('SELECT credential FROM staff WHERE username=?',name);
  check(Boolean(existing)===(b.edit===true),'Cadastro alterado ou usuário já existente.',409);
  const credential=b.password?JSON.stringify(passHash(str(b.password,'Senha',200,12))):existing?.credential;
  check(credential,'Informe uma senha com pelo menos 12 caracteres.');
  await run(`INSERT INTO staff(username,credential,role,active) VALUES(?,?,?,?)
   ON CONFLICT(username) DO UPDATE SET credential=excluded.credential,role=excluded.role,active=excluded.active`,
   name,credential,b.role,Number(b.active));
  await run('DELETE FROM sessions WHERE hash IN (SELECT hash FROM staff_sessions WHERE username=?)',name);
  await event(existing?'conta atualizada':'conta criada',name+' · '+b.role+' · '+(b.active?'ativo':'bloqueado')+(b.password?' · senha definida':''));
  return {ok:true};
 });
}

function clientKey(req){return process.env.VERCEL==='1'?(req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||'unknown'):(req.socket?.remoteAddress||'local')}
async function limit(k,max,window){
 const t=Date.now(),bucket=Math.floor(t/window),key=hash(k);
 const r=await get('INSERT INTO rate_limits(key,window,n,expires) VALUES(?,?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN window=excluded.window THEN n+1 ELSE 1 END,window=excluded.window,expires=excluded.expires RETURNING n',key,bucket,(bucket+1)*window);
 if(Math.random()<0.02)await run('DELETE FROM rate_limits WHERE expires<?',t);
 check(r.n<=max,'Muitas tentativas. Aguarde alguns minutos.',429);
}
function checkOrigin(req){const origin=req.headers.origin;check(req.headers['sec-fetch-site']!=='cross-site','Origem não autorizada.',403);if(origin){let o;try{o=new URL(origin)}catch{fail('Origem inválida.',403)}check(['http:','https:'].includes(o.protocol)&&o.host===req.headers.host,'Origem não autorizada.',403)}}
async function body(req,max=100000){
 check(req.headers['content-type']?.startsWith('application/json'),'Envie JSON.',415);
 let raw;
 if(req.body!==undefined){raw=Buffer.isBuffer(req.body)?req.body:Buffer.from(typeof req.body==='string'?req.body:JSON.stringify(req.body));check(raw.length<=max,'Solicitação muito grande.',413)}
 else {let size=0,chunks=[];for await(const c of req){size+=c.length;check(size<=max,'Solicitação muito grande.',413);chunks.push(c)}raw=Buffer.concat(chunks)}
 try{const b=JSON.parse(raw.toString());check(b&&typeof b==='object'&&!Array.isArray(b),'JSON inválido.');return b}catch{fail('JSON inválido.')}
}
function csvCell(v){if(typeof v==='number'&&Number.isFinite(v))return '"'+v.toFixed(2).replace('.',',')+'"';let s=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function csv(res,name,header,rows){const payload='\ufeff'+[header,...rows].map(r=>r.map(csvCell).join(';')).join('\r\n');if(Buffer.byteLength(payload)>4000000)return json(res,413,{error:'CSV muito grande. Escolha um período menor.'});res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store'});res.end(payload)}
export function handler(req,res){return actor.run({},()=>serve(req,res))}
async function serve(req,res){
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try{
    const u=new URL(req.url,'http://localhost');let p=u.pathname;const m=req.method;
    // Vercel rewrite may pass either the original pathname or a mapped route.
    if(p==='/api/handler'){
      const route=u.searchParams.get('__route')||(typeof req.query?.__route==='string'?req.query.__route:'');
      if(route==='health')p='/health';else if(route.startsWith('media/'))p='/'+route;else if(route.startsWith('api/'))p='/'+route;
    }
    if(m!=='GET'&&m!=='HEAD')checkOrigin(req);
    if(p.startsWith('/api/')||p==='/health'||p.startsWith('/media/')){
      for(const [stage,initialize] of [['database',ensureInitialized],['brand',ensureBrand],['hours',ensureOfficialHours],['menu',ensureMenuExtras]]){
        try{await initialize()}catch(error){
          if(p!=='/health')throw error;
          const code=/^[A-Z0-9_]{3,40}$/.test(error.code||'')?error.code:'INIT';
          return json(res,503,{ok:false,stage,code,error:error.status===503?error.message:'Falha de inicialização.'});
        }
      }
    }
    if(p==='/health'&&m==='GET'){await get('SELECT 1');return json(res,200,{ok:true})}
    if(p==='/api/menu'&&m==='GET')return json(res,200,{catalog:await publicCatalog(),settings:await publicSettings()});
    if(p==='/api/quote'&&m==='POST'){await limit('quote:'+clientKey(req),300,60000);const q=await orderQuote(await body(req));delete q.customer;delete q.address;return json(res,200,q)}
    if(p==='/api/orders'&&m==='POST'){await limit('orders:'+clientKey(req),120,60000);return json(res,201,await withPixImage(await makeOrder(await body(req))))}
    if(p==='/api/track'&&m==='POST'){await limit('track:'+clientKey(req),300,60000);const t=(await body(req)).token||'';check(typeof t==='string'&&/^[a-f0-9]{64}$/.test(t),'Pedido não encontrado.',404);const o=await get('SELECT * FROM orders WHERE token=?',t);check(o,'Pedido não encontrado.',404);return json(res,200,await withPixImage(orderOut(o)))}
    // Dedicated printer credentials cannot authenticate to administrative routes.
    if(p==='/api/print/claim'&&m==='POST'){await limit('print:'+clientKey(req),180,60000);return json(res,200,await claimPrint(req.headers.authorization,await body(req)))}
    if(p==='/api/print/ack'&&m==='POST'){await limit('print:'+clientKey(req),180,60000);return json(res,200,await acknowledgePrint(req.headers.authorization,await body(req)))}
    if(p==='/api/admin/login'&&m==='POST'){
      await limit('login:'+clientKey(req),10,15*60*1000);const b=await body(req);const input=str(b.password,'Senha',200,1);
      const requested=str(b.username??'proprietaria','Usuário',40,1).toLowerCase();
      const ownerLogin=await read('ownerLogin')||'proprietaria';
      const username=requested===ownerLogin.toLowerCase()?'proprietaria':requested;
      check(username!=='proprietaria'||requested===ownerLogin.toLowerCase(),'Usuário ou senha incorretos.',401);
      const token=randomBytes(32).toString('hex');
      const role=await tx(async()=>{
        const account=await get('SELECT * FROM staff WHERE username=?',username);
        const saved=account?.credential?JSON.parse(account.credential):await read('password');
        check(timingSafeEqual(Buffer.from(passHash(input,saved.salt).hash,'hex'),Buffer.from(saved.hash,'hex'))&&account?.active,'Usuário ou senha incorretos.',401);
        actor.getStore().username=await displayName(username);
        await run('DELETE FROM sessions WHERE expires<=?',Date.now());
        await run('INSERT INTO sessions(hash,expires) VALUES(?,?)',hash(token),Date.now()+43200000);
        await run('INSERT INTO staff_sessions(hash,username) VALUES(?,?)',hash(token),username);
        await event('login');
        return account.role;
      });
      res.setHeader('Set-Cookie',sessionCookie(token));return json(res,200,{ok:true,username,role,displayName:actor.getStore().username});
    }
    if(p.startsWith('/api/admin/')){
      const {token,username,role}=await requireAdmin(req,p,m);
      const manager=role==='manager';
      if(m==='GET'&&(p.includes('/export/')||p.endsWith('/backup')))await event('download solicitado',p.slice(11));
      if(p==='/api/admin/session'&&m==='GET')return json(res,200,{ok:true,username,role,displayName:actor.getStore().username});
      if(p==='/api/admin/management'&&m==='GET'){
        const [from,to]=dateRange(u);
        const report=await tx(async()=>{
          const {ledger,sums}=await cashReport(from,to);
          const methods=new Map();
          for(const l of ledger)if(l.netSale)methods.set(l.method,(methods.get(l.method)||0)+l.netSale);
          const {canceled}=await get("SELECT COUNT(*) canceled FROM orders WHERE status='canceled' AND "+localDateSQL+" BETWEEN ? AND ?",from,to);
          const {pending}=await get("SELECT COUNT(*) pending FROM orders WHERE status NOT IN ('completed','canceled')");
          const audit=await all('SELECT * FROM audit WHERE '+localDateSQL+' BETWEEN ? AND ? ORDER BY id DESC LIMIT 100',from,to);
          return {sums,methods:[...methods],audit,canceled,pending};
        });
        return json(res,200,report);
      }
      if(p==='/api/admin/staff'&&m==='GET'){
        const users=await all('SELECT username,role,active FROM staff ORDER BY username');
        for(const user of users)user.displayName=await displayName(user.username);
        return json(res,200,users);
      }
      if(p==='/api/admin/staff'&&m==='POST')return json(res,200,await saveStaff(await body(req),username));
      if(p==='/api/admin/pdv/config'&&m==='GET')return json(res,200,{...await publicSettings(),pixKey:(await settings()).pixKey});
      if(p==='/api/admin/pdv/menu'&&m==='GET')return json(res,200,await publicCatalog());
      if(p==='/api/admin/queue'&&m==='GET'){
        const rows=await all("SELECT id,status,payment,paid,created,total,payload FROM orders WHERE status NOT IN ('completed','canceled') ORDER BY created DESC");
        return json(res,200,rows.map(r=>{
          const o=orderOut(r,true);
          return {chargeable:o.total>0,id:o.id,status:o.status,payment:o.payment,paid:o.paid,created:o.created,customer:o.customer,origin:o.origin,method:o.method,awaitingPayment:o.awaitingPayment,paymentLabel:o.paymentLabel};
        }));
      }
      if(/^\/api\/admin\/orders\/E[A-F0-9]{10}$/.test(p)&&m==='POST'){
        const id=p.split('/').at(-1),b=await body(req);
        if(b.action==='detail'){
          const row=await get("SELECT * FROM orders WHERE id=? AND status NOT IN ('completed','canceled')",id);
          check(row,'Pedido fora da fila.',404);
          await event('consulta de pedido',id);
          return json(res,200,orderOut(row,true));
        }
        return json(res,200,await alterOrder(id,b,manager));
      }
      if(p==='/api/admin/pdv/quote'&&m==='POST'){const q=await orderQuote(await body(req),true);return json(res,200,q)}
      if(p==='/api/admin/pdv/orders'&&m==='POST')return json(res,201,await makeOrder(await body(req),true));
      if(p==='/api/admin/pdv/customer'&&m==='POST'){
        const b=await body(req), phone=str(b.phone,'Telefone',25,8).replace(/\D/g,'');
        check(phone.length>=10&&phone.length<=13,'Informe o telefone com DDD.');
        const rows=await all('SELECT payload FROM orders WHERE payload LIKE ? ORDER BY created DESC LIMIT 50','%"phone":"'+phone+'"%');
        const matches=rows.map(r=>JSON.parse(r.payload)).filter(r=>r.customer?.phone===phone);
        const name=matches[0]?.customer.name||'', addresses=[];
        for(const p of matches)if(p.address&&!addresses.some(a=>JSON.stringify(a)===JSON.stringify(p.address)))addresses.push(p.address);
        await event('consulta de cliente','final '+phone.slice(-4));
        return json(res,200,{name,phone,addresses:addresses.slice(0,10)});
      }
      if(p==='/api/admin/logout'&&m==='POST'){await run('DELETE FROM sessions WHERE hash=?',hash(token));await event('logout');res.setHeader('Set-Cookie',sessionCookie('',true));return json(res,200,{ok:true})}
      if(p==='/api/admin/password'&&m==='POST'){const b=await body(req);const old=str(b.old,'Senha atual',200,1),next=str(b.next,'Nova senha',200,12),saved=username==='proprietaria'?await read('password'):JSON.parse((await get('SELECT credential FROM staff WHERE username=?',username)).credential);check(timingSafeEqual(Buffer.from(passHash(old,saved.salt).hash,'hex'),Buffer.from(saved.hash,'hex')),'Senha atual incorreta.',403);await tx(async()=>{if(username==='proprietaria')await write('password',passHash(next));else await run('UPDATE staff SET credential=? WHERE username=?',JSON.stringify(passHash(next)),username);
        await run('DELETE FROM sessions WHERE hash<>? AND hash IN (SELECT hash FROM staff_sessions WHERE username=?)',hash(token),username);await event('senha alterada')});return json(res,200,{ok:true})}
      if(p==='/api/admin/overview'&&m==='GET')return json(res,200,await overview(u));
      if(p==='/api/admin/pending'&&m==='GET'){
        const {pending}=await get("SELECT COUNT(*) AS pending FROM orders WHERE status NOT IN ('completed','canceled')");
        return json(res,200,{pending});
      }
      if(p==='/api/admin/orders'&&m==='GET'){const [from,to]=dateRange(u);return json(res,200,(await ordersInPeriod(from,to)).map(o=>orderOut(o,true)))}
      if(p==='/api/admin/settings'&&m==='GET'){const s=await settings();return json(res,200,{...s,payments:s.payments.filter(k=>k!=='pix'||pixReady(s)),pixVerified:pixReady(s),paymentNames:paymentNames(s),effectiveOpen:scheduledOpen(s)});}
      if(p==='/api/admin/settings'&&m==='POST')return json(res,200,await updateSettings(await body(req),manager));
      if(p==='/api/admin/printing'&&m==='GET'){
        const printer=await printingAdmin();
        if(!manager){
          const active=new Set((await all("SELECT id FROM orders WHERE status NOT IN ('completed','canceled')")).map(r=>r.id));
          printer.jobs=printer.jobs.filter(j=>active.has(j.orderId)||['pending','processing','needs_review'].includes(j.status));
        }
        return json(res,200,printer);
      }
      if(p==='/api/admin/printing'&&m==='POST'){
        const b=await body(req);
        check(manager||['order','retry','dismiss'].includes(b.action),'Configuração restrita.',403);
        if(!manager&&b.action==='order')check(typeof b.orderId==='string'&&await get("SELECT id FROM orders WHERE id=? AND status NOT IN ('completed','canceled')",b.orderId),'Pedido fora da fila.',403);
        return json(res,200,await printingAdminAction(b));
      }
      if(p==='/api/admin/catalog'&&m==='GET')return json(res,200,await catalog());
      if(p==='/api/admin/catalog'&&m==='POST'){const b=await body(req);return json(res,200,b.action==='import-new-menu'?await importNewMenu(b.confirmed):await editCatalog(b));}
      if(p==='/api/admin/inventory'&&m==='GET')return json(res,200,{inventory:await all('SELECT * FROM inventory ORDER BY label'),defs:[],movements:await all('SELECT m.*,i.label FROM movements m JOIN inventory i ON i.sku=m.sku ORDER BY m.id DESC LIMIT 500')});
      if(p==='/api/admin/inventory'&&m==='POST')fail('Controle de estoque desativado.',410);
      if(p==='/api/admin/coupons'&&m==='GET')return json(res,200,await all("SELECT c.*,(SELECT COUNT(*) FROM orders WHERE status<>'canceled' AND json_extract(payload,'$.coupon')=c.code) uses FROM coupons c ORDER BY c.code"));
      if(p==='/api/admin/coupons'&&m==='POST'){await couponSave(await body(req));return json(res,200,{ok:true})}
      if(p==='/api/admin/ledger'&&m==='POST'){const b=await body(req);check(['income','expense'].includes(b.kind),'Tipo inválido.');const amount=int(b.amount,'Valor',1,100000000),label=str(b.label,'Descrição',200,1),method=str(b.method,'Forma',80,1);await tx(async()=>{await run('INSERT INTO ledger(kind,amount,label,method,created) VALUES(?,?,?,?,?)',b.kind,amount,label,method,now());await event('lançamento financeiro',label)});return json(res,200,{ok:true})}
      if(p==='/api/admin/image'&&m==='POST'){
        const b=await body(req,4000000),type=b.mime;check(['image/png','image/jpeg','image/webp'].includes(type)&&typeof b.data==='string','Formato de imagem inválido.');
        const buffer=Buffer.from(b.data,'base64');check(buffer.length>12&&buffer.length<=2500000,'Imagem até 2,5 MB.');
        const signature=type==='image/png'?buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):type==='image/jpeg'?buffer.subarray(0,3).equals(Buffer.from('ffd8ff','hex')):buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP';check(signature,'Conteúdo não corresponde ao formato.');
        const id=randomBytes(16).toString('hex');await run('INSERT INTO images(id,mime,content) VALUES(?,?,?)',id,type,buffer);await event('imagem cadastrada');return json(res,201,{img:'media/'+id});
      }
      if(p==='/api/admin/export/orders'&&m==='GET'){const rows=(await overview(u)).orders;return csv(res,'pedidos-delfiore.csv',['Pedido','Data','Status','Cliente','Telefone','Tipo','Origem','Total R$','Pago','Pagamento','Itens'],rows.map(o=>[o.id,o.created,o.statusLabel,o.customer.name,o.customer.phone,o.method,o.origin,(o.total/100).toFixed(2).replace('.',','),o.status==='canceled'?(o.refundDue?'Conferir devolução':o.refunded?'Estornado':'Sem pagamento'):o.paid?'Sim':'Não',o.paymentLabel,o.lines.map(i=>i.qty+'× '+i.name).join(' | ')]))}
      if(p==='/api/admin/export/finance'&&m==='GET'){
        const {ledger}=await overview(u),brl=c=>Number(c)/100;
        return csv(res,'financeiro-delfiore.csv',['Data','Tipo','Descrição','Forma','Movimento R$','Pedido','Venda líquida R$','Valor original R$','Conferência'],ledger.map(l=>[
          l.created,l.kind,l.label,l.method,brl(['refund','expense'].includes(l.kind)?-l.amount:l.amount),l.order_id,brl(l.netSale),brl(l.original_amount),
          l.adjusted?'Ajustado para evitar duplicidade':l.order_status==='canceled'?'Pedido cancelado':''
        ]))
      }
      if(p==='/api/admin/export/stock'&&m==='GET'){const rows=await all('SELECT * FROM inventory ORDER BY label');return csv(res,'estoque-delfiore.csv',['Código','Item','Saldo','Unidade','Mínimo'],rows.map(l=>[l.sku,l.label,l.qty,l.unit,l.min]))}
      if(p==='/api/admin/backup'&&m==='GET'){
        const bytes=await backupDatabase();
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="delfiore-backup-'+now().slice(0,10)+'.sqlite"','Cache-Control':'no-store'});return res.end(bytes);
      }
      fail('Rota não encontrada.',404);
    }
    if(m!=='GET')fail('Rota não encontrada.',404);
    if(/^\/media\/[a-f0-9]{32}$/.test(p)){const r=await get('SELECT mime,content FROM images WHERE id=?',p.slice(7));check(r,'Imagem não encontrada.',404);res.writeHead(200,{'Content-Type':r.mime,'Cache-Control':'public, max-age=86400'});return res.end(Buffer.from(r.content))}
    if(p==='/')return staticFile(res,'index.html');
    if(p==='/admin'||p==='/admin/')return staticFile(res,'admin.html');
    if(p==='/acompanhar'||p==='/acompanhar/')return staticFile(res,'track.html');
    if(/^\/(?:assets\/[A-Za-z0-9_.-]+|[a-z-]+\.(?:js|css|html))$/.test(p))return staticFile(res,p.slice(1));
    fail('Página não encontrada.',404);
  }catch(e){if(!e.status)console.error('Erro interno:',e.message);if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Erro interno. Tente novamente.'});else res.end()}
}
export async function startLocal(){
 await ensureInitialized();
 await ensureBrand();
 const server=http.createServer(handler);
 server.listen(port,process.env.HOST||'0.0.0.0',()=>console.log('Delfiore em http://localhost:'+server.address().port));
 function shutdown(){server.close(()=>{closeDatabase();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()}
 process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
 return server;
}
