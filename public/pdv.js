'use strict';
// Loaded before admin.js; functions share the existing authenticated API and UI helpers.
const pdvOrigins=['Balcão','Telefone','WhatsApp','Mesa'];
const pdvMethods=['Balcão','Retirada','Entrega','Mesa'];
const pdvFresh=()=>({origin:'Balcão',method:'Balcão',name:'',phone:'',cep:'',street:'',number:'',district:'',extra:'',reference:'',table:'',orderNote:'',coupon:'',payment:'',change:'',ageConfirmed:false,paymentConfirmed:false});
let pdvDraft=pdvFresh(),pdvCart=[],pdvCategory='Todos',pdvSearch='',pdvQuote=null,pdvPending=null,pdvBusy=false,pdvAddresses=[],pdvResult=null,pdvFingerprint=null;
function pdvReset(){pdvDraft=pdvFresh();pdvCart=[];pdvCategory='Todos';pdvSearch='';pdvQuote=null;pdvPending=null;pdvBusy=false;pdvAddresses=[];pdvResult=null;pdvFingerprint=null}
const pdvNorm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function pdvButton(action,title,id='',style=''){return '<button type="button" class="'+style+'" data-pdv="'+action+'" data-id="'+esc(id)+'">'+title+'</button>'}
function pdvInvalidate(){pdvQuote=null;pdvDraft.paymentConfirmed=false}
function pdvAvailable(p){
 if(!p||p.archived||p.deleted)return false;
 if(!p.type)return true;
 const flavors=p.type==='s'?catalogState.savory:catalogState.sweet;
 return p.flavor!=null?!!flavors[p.flavor]&&!flavors[p.flavor][5]:flavors.some((f,i)=>!f[5]&&(p.size!=='mini'||[0,19,6,4,37,2,46,14,33,54].includes(i)));
}
function pdvProducts(){
 const q=pdvNorm(pdvSearch),items=catalogState.items.filter(p=>pdvAvailable(p)&&(pdvCategory==='Todos'||(p.cat===pdvCategory||(p.type&&pdvCategory==='Pizzas')))&&pdvNorm([p.name,p.desc,p.group,p.code,Number(p.code)||'',p.type?'Pizza '+p.size:p.cat].join(' ')).includes(q));
 return items.slice(0,150).map(p=>{
 const f=p.type&&p.flavor!=null?(p.type==='s'?catalogState.savory:catalogState.sweet)[p.flavor]:null;if(f?.[5])return '';
 const price=p.type&&p.flavor==null&&p.size!=='mini'?'Montar pizza':money(cents(p.price));
 return '<button type="button" data-pdv="add" data-id="'+p.id+'" class="pdvProduct">'+'<span><b>'+esc((p.code?p.code+' · ':'')+p.name)+'</b><small>'+esc(p.type?'Pizza '+p.size:p.cat)+'</small></span><strong>'+price+'</strong></button>'
 }).join('')||'<p class="empty">Nenhum produto encontrado.</p>';
}
function pdvCartRows(){return pdvCart.length?pdvCart.map((l,i)=>'<div class="pdvLine"><div><b>'+esc(l.title)+'</b><small>'+esc(l.detail)+(l.note?' · '+esc(l.note):'')+'</small><strong>'+money(pdvQuote?.lines?.[i]?.total??l.unit*l.qty)+'</strong></div><div class="pdvQty">'+pdvButton('minus','−',i,'small')+'<span>'+l.qty+'</span>'+pdvButton('plus','＋',i,'small')+(catalogState.items[l.id]?.fixed?'':pdvButton('note','Obs.',i,'small'))+pdvButton('remove','×',i,'danger small')+'</div></div>').join(''):'<p class="empty">Selecione um produto para começar.</p>'}
function pdvTotals(){
 const subtotal=pdvCart.reduce((a,l)=>a+l.unit*l.qty,0),fee=pdvDraft.method==='Entrega'?(shop.zones.find(z=>z.name===pdvDraft.district)?.fee||0):0;
 const q=pdvQuote||{subtotal,fee,discount:0,total:subtotal+fee};
 const change=pdvDraft.payment==='cash'&&pdvDraft.change!==''?Math.max(0,cents(pdvDraft.change)-q.total):0;
 return '<div class="totalLine"><span>Subtotal</span><b>'+money(q.subtotal)+'</b></div><div class="totalLine"><span>Entrega</span><b>'+money(q.fee)+'</b></div>'+(q.discount?'<div class="totalLine"><span>Desconto</span><b>− '+money(q.discount)+'</b></div>':'')+'<div class="totalLine total"><span>'+(pdvQuote?'Total confirmado':'Total estimado')+'</span><b>'+money(q.total)+'</b></div>'+(pdvDraft.payment==='cash'&&pdvDraft.change!==''?'<div class="totalLine"><span>Troco estimado</span><b>'+money(change)+'</b></div>':'');
}
function pdvDetails(){
 const d=pdvDraft;return '<div class="formGrid">'+select('Origem','origin',pdvOrigins.map(x=>[x,x]),d.origin)+select('Atendimento','method',pdvMethods.map(x=>[x,x]),d.method)+field('Nome do cliente','name',d.name,'text','maxlength="100" autocomplete="off"')+'<label>Telefone / WhatsApp <div class="pdvLookup"><input name="phone" value="'+esc(d.phone)+'" type="tel" maxlength="25" autocomplete="off" placeholder="DDD + número">'+pdvButton('lookup','Buscar')+'</div></label>'+
 (d.method==='Entrega'?'<div class="wide pdvAddress"><h3>Endereço de entrega</h3>'+(pdvAddresses.length?'<label>Endereços anteriores<select name="savedAddress"><option value="">Selecionar endereço</option>'+pdvAddresses.map((a,i)=>'<option value="'+i+'">'+esc([a.street,a.number,a.district,a.extra].filter(Boolean).join(' · '))+'</option>').join('')+'</select></label>':'')+'<div class="formGrid">'+field('CEP (opcional)','cep',d.cep,'text','maxlength="9" inputmode="numeric"')+select('Bairro e taxa','district',[['','Selecionar bairro'],...shop.zones.map(z=>[z.name,z.name+' · '+money(z.fee)])],d.district)+field('Rua','street',d.street,'text','maxlength="150"')+field('Número','number',d.number,'text','maxlength="30"')+field('Complemento','extra',d.extra,'text','maxlength="150"')+field('Ponto de referência','reference',d.reference,'text','maxlength="150"')+'<p class="hint wide">Cidade: '+esc(shop.city||'Configure a cidade e bairros em Configurações')+'</p></div></div>':d.method==='Mesa'?field('Número da mesa','table',d.table,'text','maxlength="30"'):'')+
 area('Observação geral','orderNote',d.orderNote,'maxlength="500" rows="2"')+'</div>';
}
function pdvView(){
 if(!pdvDraft.payment||!shop.payments.includes(pdvDraft.payment))pdvDraft.payment=shop.payments.find(x=>x!=='pix'||shop.pixKey)||'';
 return heading('Venda rápida','Registre vendas de balcão, telefone, WhatsApp e mesas, mesmo com o site fechado.',pdvButton('clear','Novo pedido','','quiet'))+
 (pdvResult?'<div class="notice success">Pedido <b>'+esc(pdvResult.id)+'</b> registrado. '+(pdvResult.awaitingPayment?'<span class="badge waiting">Aguardando pagamento</span>':pdvButton('receipt','Ver / imprimir comanda'))+' '+pdvButton('orders','Abrir pedidos')+'</div>':'')+
 (pdvPending?'<div class="notice">Existe um envio pendente. Não crie outro pedido antes de confirmar o resultado. '+pdvButton('retry','Consultar / tentar novamente','','primary')+'</div>':'')+
 '<div class="pdvLayout"><section class="panel"><h2>Produtos</h2><input type="search" id="pdvSearch" placeholder="Buscar pizza, bebida, esfiha..." value="'+esc(pdvSearch)+'" aria-label="Buscar produtos"><div class="pdvCategories">'+['Todos','Pizzas',...catalogState.categories.filter(x=>!['Destaques','Pizzas'].includes(x))].map(x=>pdvButton('category',esc(x),x,pdvCategory===x?'primary small':'small')).join('')+'</div><div class="pdvProducts" id="pdvProducts">'+pdvProducts()+'</div></section><section class="panel pdvBasket"><h2>Pedido atual <span class="badge">'+pdvCart.reduce((a,l)=>a+l.qty,0)+' itens</span></h2><div id="pdvCart">'+pdvCartRows()+'</div><hr><h2>Cliente e atendimento</h2><div id="pdvDetails">'+pdvDetails()+'</div><hr><h2>Pagamento</h2><div class="formGrid">'+select('Forma','payment',[['','Selecione'],...shop.payments.filter(x=>x!=='pix'||shop.pixKey).map(x=>[x,shop.paymentNames?.[x]||pay[x]])],pdvDraft.payment)+field('Cupom (opcional)','coupon',pdvDraft.coupon,'text','maxlength="32"')+(pdvDraft.payment==='cash'?field('Valor entregue / troco (R$)','change',pdvDraft.change,'number','min="0" step="0.01" max="100000"'):'')+(pdvCart.some(l=>l.adultOnly)?checkbox('Confirmei que o cliente tem 18 anos ou mais','ageConfirmed',pdvDraft.ageConfirmed):'')+'</div><div id="pdvTotals">'+pdvTotals()+'</div><div id="pdvConfirm">'+pdvConfirmation()+'</div><p class="hint">O pagamento é registrado apenas quando confirmado pela equipe. Não faz cobrança automática.</p></section></div>';
}
function pdvConfirmation(){
 return pdvQuote?'<div class="notice success">Preço validado pelo servidor. Revise os dados antes de registrar.</div>'+(pdvDraft.payment==='pix'?'<p class="badge waiting">A confirmação do Pix será feita em Pedidos.</p>':checkbox('Pagamento efetivamente recebido','paymentConfirmed',pdvDraft.paymentConfirmed))+pdvButton('finish','Registrar pedido','','primary pdvFull'):pdvButton('review','Validar e revisar total','','primary pdvFull');
}
function pdvUpdateTotals(){if($('#pdvTotals'))$('#pdvTotals').innerHTML=pdvTotals();if($('#pdvConfirm'))$('#pdvConfirm').innerHTML=pdvConfirmation()}
function pdvRefresh(){if(view==='pdv'){render();pdvLock()}}
function pdvLock(){if(view!=='pdv')return;$('#content').querySelectorAll('button,input,select,textarea').forEach(el=>{el.disabled=(pdvBusy||!!pdvPending)&&!(el.dataset.pdv==='retry'&&!pdvBusy)})}
function pdvAdd(line){if(pdvCart.length>=50){toast('Limite de 50 linhas por pedido.',true);return;}pdvResult=null;pdvCart.push(line);pdvInvalidate();dlg.close();pdvRefresh()}
function pdvConfigure(p){
 if(!pdvAvailable(p)){toast('Produto ou sabor indisponível.',true);return}
 const c=catalogState, f=p.type==='s'?c.savory:c.sweet, opts=p.options||[], pizza=!!p.type;
 if(!pizza&&!opts.length&&!['Pastel salgado','Suco de polpa'].includes(p.name)&&!p.adultOnly){
  const existing=pdvCart.find(x=>x.id===p.id&&x.choice===0&&!x.note&&x.extra===0&&x.qty<99);
  if(existing){existing.qty++;pdvInvalidate();pdvRefresh()}else pdvAdd({id:p.id,qty:1,choice:0,extra:0,note:'',title:p.name,detail:p.fixed?p.desc+' · Sabores fixos':'',unit:cents(p.price)});
  return;
 }
 const size=p.size||'grande',flavors=pizza?f.map((x,i)=>[i,x]).filter(([i,x])=>!x[5]&&(size!=='mini'||[0,19,6,4,37,2,46,14,33,54].includes(i))):[];
 const fopts=flavors.map(([i,x])=>[i,x[0]]);
 if(pizza&&!fopts.length){toast('Nenhum sabor disponível.',true);return}
 const body=pizza?
 select('Tamanho','size',c.largeOnly?[['grande','Grande · 8 fatias']]:['mini','calzone'].includes(size)?[[size,size]]:[['grande','Grande'],['broto','Broto']],size)+select('Primeiro sabor','flavor1',fopts,p.flavor??fopts[0][0])+select('Segundo sabor (opcional)','flavor2',[['','Inteira'],...fopts],'')+select('Borda','border',c.borders.map((x,i)=>[i,x]).filter(([i,x])=>!x[2]).map(([i,x])=>[i,x[0]+' · '+money(cents(x[1]))]),0):
 (opts.length?select('Opção','choice',opts.map((o,i)=>[i,o[0]+' · '+money(cents(o[1]))]),0):'')+(p.name==='Pastel salgado'?select('Adicional','extra',[[0,'Sem adicional'],[5,'Catupiry original + R$ 5']],0):p.name==='Suco de polpa'?select('Adicional','extra',[[0,'Sem adicional'],[1,'Com leite + R$ 1']],0):'');
 openModal('Adicionar '+p.name,'<form id="pdvItem" data-id="'+p.id+'"><div class="formGrid">'+body+field('Quantidade','qty',1,'number','required min="1" max="99" step="1"')+area('Observação (pizza À Moda do Cliente: 5 ingredientes separados por vírgula)','note','','maxlength="240" rows="2"')+'</div><div class="formFooter"><button type="submit" class="primary">Adicionar ao pedido</button></div></form>');
 if(pizza){const form=$('#pdvItem');const sync=()=>{const s=form.elements.size.value,half=['grande','broto'].includes(s),border=half&&!(p.type==='d'&&s==='grande');form.elements.flavor2.disabled=!half;if(!half)form.elements.flavor2.value='';form.elements.border.disabled=!border;if(!border)form.elements.border.value='0'};form.elements.size.addEventListener('change',sync);sync()}
}
function pdvRequest(){const {paymentConfirmed,...d}=pdvDraft;return {...d,expectedPaymentName:shop?.paymentNames?.[d.payment],change:d.change===''?0:cents(d.change),cart:pdvCart.map(({title,detail,unit,adultOnly,...l})=>l)}}
function ticketMarkup(layout){
 const lines=layout.rows.map(r=>{
  const y=r.height/2;
  const path=r.rule?'<path d="M0 '+y+' H198" stroke="black" stroke-width=".65" stroke-dasharray="3 1.7"/>':
    r.dots?'<path d="M'+r.dots[0]+' '+(r.height-3)+' H'+r.dots[1]+'" stroke="black" stroke-width=".6" stroke-dasharray=".7 2"/>':'';
  const cells=r.cells.map(c=>'<text x="'+c.x+'" y="'+(y+c.size*.35)+'" font-size="'+c.size+'" text-anchor="'+(c.right?'end':'start')+'">'+esc(c.text)+'</text>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 198 '+r.height+'" style="display:block;width:100%;height:auto;break-inside:avoid;font-family:Arial,sans-serif;font-weight:400;color:black;fill:black">'+path+cells+'</svg>';
 });
 return '<div class="pdvReceipt" style="width:198pt;max-width:100%;margin:auto;background:white">'+lines.join('')+'</div>';
}
function pdvReceipt(o){
 if(o.awaitingPayment||o.status==='canceled'||(o.payment==='pix'&&!o.paid)){toast('Comanda bloqueada para este pedido.',true);return}
 const layout=globalThis.delfioreReceipt(o,shop?.name);
 openModal('Comanda '+o.id,ticketMarkup(layout)+'<div class="formFooter">'+btn('print-order','Imprimir comanda',o.id,'primary')+btn('print-queue-order','Enviar à comandeira',o.id)+'</div>');
}
// Print only the ticket, never the modal backdrop, dashboard or scrollable viewport.
function printTicket(){
 const ticket=document.querySelector('#modalContent .pdvReceipt');
 if(!ticket)throw Error('Abra a comanda antes de imprimir.');
 const frame=document.createElement('iframe');
 frame.title='Impressão Delfiore';
 frame.style.cssText='position:fixed;left:-200vw;top:0;width:80mm;height:1px;border:0';
 document.body.appendChild(frame);
 try{
  const w=frame.contentWindow,d=w.document,copy=ticket.cloneNode(true);
  const style=d.createElement('style');
  style.textContent='html,body{margin:0;padding:0;min-height:0}body{width:80mm}';
  d.head.appendChild(style);d.body.appendChild(copy);
  const height=copy.getBoundingClientRect().height*25.4/96;
  if(!height)throw Error('Não foi possível medir a comanda.');
  // 3 mm feed on each end. Extremely long orders flow between equal-length sheets.
  const pages=Math.max(1,Math.ceil(height/850));
  const mm=Math.ceil(height/pages)+(pages>1?14:7);
  style.textContent+='@page{size:80mm '+mm+'mm;margin:3mm 0} @media print{body{width:auto}svg{page-break-inside:avoid}}';
  w.onafterprint=()=>setTimeout(()=>frame.remove(),100);
  w.focus();w.print();
  setTimeout(()=>frame.remove(),300000);
 }catch(e){frame.remove();throw e}
}
const pdvCanonical=v=>Array.isArray(v)?v.map(pdvCanonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,pdvCanonical(v[k])])):v;
const pdvPendingKey='delfiore-pdv-pending';
function pdvStored(){try{return JSON.parse(sessionStorage.getItem(pdvPendingKey))}catch{return null}}
function pdvStore(v){try{v?sessionStorage.setItem(pdvPendingKey,JSON.stringify(v)):sessionStorage.removeItem(pdvPendingKey)}catch{}}
async function pdvPrepareRequest(b){
 const normalized=pdvCanonical(b);
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized)))),n=>n.toString(16).padStart(2,'0')).join('');
 const saved=pdvStored(),recent=saved&&typeof saved.requestId==='string'&&Date.now()-saved.at<86400000;
 if(recent&&saved.fingerprint!==fingerprint&&!confirm('Existe uma venda anterior sem confirmação. Consulte a aba Pedidos antes de registrar outra venda. Continuar com uma venda diferente?'))return null;
 pdvFingerprint=fingerprint;return {...normalized,requestId:recent&&saved.fingerprint===fingerprint?saved.requestId:crypto.randomUUID()};
}
async function pdvSend(){
 if(!pdvPending||pdvBusy)return;pdvBusy=true;pdvLock();pdvStore({fingerprint:pdvFingerprint,requestId:pdvPending.requestId,at:Date.now()});
 try{const o=await api('pdv/orders',pdvPending);pdvStore(null);pdvReset();pdvResult=o;pdvRefresh();toast('Pedido registrado: '+o.id);if(view==='pdv'){
  if(o.awaitingPayment)openModal('Pedido '+o.id,'<span class="badge waiting">Aguardando pagamento</span><p>Mostre o QR Code ao cliente. Após conferir o crédito no extrato, confirme o recebimento em Pedidos.</p><a class="linkButton primary" href="/acompanhar#'+esc(o.token)+'" target="_blank" rel="noopener">Abrir QR Code Pix</a>');
  else pdvReceipt(o);
 }}
 catch(e){if([400,409,422].includes(e.status)){pdvStore(null);pdvPending=null;pdvInvalidate()}toast(e.message,true)}
 finally{pdvBusy=false;pdvRefresh()}
}
document.addEventListener('input',e=>{
 if(typeof view==='undefined'||view!=='pdv'||pdvBusy||pdvPending)return;
 const el=e.target;if(el.id==='pdvSearch'){pdvSearch=el.value;$('#pdvProducts').innerHTML=pdvProducts();return}
 if(!el.closest('.pdvBasket')||!(el.name in pdvDraft)||el.tagName==='SELECT'||el.type==='checkbox')return;
 pdvDraft[el.name]=el.value;if(el.name==='phone'){pdvAddresses=[];const saved=$('[name=savedAddress]');if(saved)saved.closest('label').remove();}pdvInvalidate();pdvUpdateTotals();
});
document.addEventListener('change',e=>{
 if(typeof view==='undefined'||view!=='pdv'||pdvBusy||pdvPending)return;
 const el=e.target;if(!el.closest('.pdvBasket'))return;
 if(el.name==='savedAddress'){const a=pdvAddresses[Number(el.value)];if(el.value!==''&&a){for(const k of ['street','number','district','extra','cep','reference'])pdvDraft[k]=a[k]||'';pdvInvalidate();pdvRefresh()}return}
 if(!(el.name in pdvDraft)||(el.tagName!=='SELECT'&&el.type!=='checkbox'))return;
 if(el.name==='paymentConfirmed'){pdvDraft.paymentConfirmed=el.checked;return}
 pdvDraft[el.name]=el.type==='checkbox'?el.checked:el.value;
 if(el.name==='origin'){if(['Telefone','WhatsApp'].includes(el.value))pdvDraft.method='Entrega';else pdvDraft.method=el.value==='Mesa'?'Mesa':'Balcão'}
 if(el.name==='payment')pdvDraft.change='';
 pdvInvalidate();pdvRefresh();
});
document.addEventListener('submit',e=>{
 if(e.target.id==='pdvLineNote'){e.preventDefault();const i=Number(e.target.dataset.id);pdvCart[i].note=e.target.elements.note.value;pdvInvalidate();dlg.close();pdvRefresh();return}
 if(e.target.id!=='pdvItem')return;e.preventDefault();if(pdvBusy||pdvPending)return;
 try{const p=catalogState.items[Number(e.target.dataset.id)],b=Object.fromEntries(new FormData(e.target));let unit=cents(p.price),detail='',title=p.name,line={id:p.id,qty:Number(b.qty),note:b.note||'',adultOnly:!!p.adultOnly};
 if(p.type){const f=p.type==='s'?catalogState.savory:catalogState.sweet,fs=[Number(b.flavor1),...(b.flavor2!==undefined&&b.flavor2!==''?[Number(b.flavor2)]:[])];if(new Set(fs).size!==fs.length)throw Error('Escolha dois sabores diferentes.');
 const size=b.size,border=Number(b.border||0);unit=(size==='mini'?cents(p.price):Math.max(...fs.map(i=>cents(f[i][size==='broto'?3:2]))))+cents(catalogState.borders[border][1]);title='Pizza '+size+' · '+fs.map(i=>f[i][0]).join(' / ');detail=catalogState.borders[border][0];Object.assign(line,{size,flavors:fs,border})}
 else{const choice=Number(b.choice||0),extra=Number(b.extra||0);unit+=cents(p.options?.[choice]?.[1]||0)+cents(extra);detail=[p.options?.[choice]?.[0],extra===5?'Catupiry original':extra===1?'Com leite':''].filter(Boolean).join(' · ');Object.assign(line,{choice,extra})}
 pdvAdd({...line,title,detail,unit})}catch(err){toast(err.message,true)}
});
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-pdv]');if(!el||view!=='pdv'||pdvBusy)return;const a=el.dataset.pdv,id=el.dataset.id;
 if(pdvPending&&a!=='retry')return;
 try{switch(a){
 case 'category':pdvCategory=id;pdvRefresh();break;
 case 'add':pdvConfigure(catalogState.items[Number(id)]);break;
 case 'plus':case 'minus':case 'remove':{const i=Number(id),l=pdvCart[i];if(a==='remove'||(a==='minus'&&l.qty===1))pdvCart.splice(i,1);else l.qty=Math.max(1,Math.min(99,l.qty+(a==='plus'?1:-1)));pdvInvalidate();pdvRefresh();break}
 case 'note':{const i=Number(id);openModal('Observação do item','<form id="pdvLineNote" data-id="'+i+'">'+area('Observação','note',pdvCart[i].note,'maxlength="240"')+'<div class="formFooter"><button type="submit" class="primary">Salvar</button></div></form>');break}
 case 'lookup':{pdvBusy=true;pdvLock();try{const r=await api('pdv/customer',{phone:pdvDraft.phone});if(r.name)pdvDraft.name=r.name;pdvAddresses=r.addresses;pdvInvalidate();toast(r.name?'Cliente localizado. Selecione o endereço, se necessário.':'Sem pedidos anteriores. Cadastre os dados.')}finally{pdvBusy=false;pdvRefresh()}break}
 case 'clear':if(!pdvCart.length||confirm('Limpar o pedido em edição?')){pdvReset();pdvRefresh()}break;
 case 'review':{if(!pdvCart.length)throw Error('Adicione itens ao pedido.');pdvBusy=true;pdvLock();try{pdvQuote=await api('pdv/quote',pdvRequest());pdvDraft.paymentConfirmed=false}finally{pdvBusy=false;pdvRefresh()}break}
 case 'finish':if(!pdvQuote)return;pdvBusy=true;pdvLock();try{pdvPending=await pdvPrepareRequest({...pdvRequest(),expectedTotal:pdvQuote.total,paymentConfirmed:pdvDraft.paymentConfirmed})}finally{pdvBusy=false;pdvLock()}if(pdvPending)await pdvSend();break;
 case 'retry':await pdvSend();break;
 case 'receipt':if(pdvResult)pdvReceipt(pdvResult);break;
 case 'orders':navigate('orders');break;
 }}catch(err){toast(err.message,true)}
});
