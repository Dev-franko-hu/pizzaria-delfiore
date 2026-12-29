'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const money=c=>(Number(c)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),real=c=>(Number(c)/100).toFixed(2),date=s=>new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),cents=v=>Math.round(Number(v)*100);
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const labels={management:'Gerência',pdv:'Venda rápida (PDV)',overview:'Visão geral',orders:'Pedidos',printing:'Comandas',catalog:'Cardápio',finance:'Financeiro',coupons:'Cupons',settings:'Configurações',security:'Segurança e backup'};
const status={new:'Recebido',accepted:'Aceito',preparing:'Em preparo',ready:'Pronto',out:'Saiu para entrega',completed:'Concluído',canceled:'Cancelado'};
const pay={pix:'Pix manual','card-credit':'Cartão de crédito','card-debit':'Cartão de débito',cash:'Dinheiro',alelo:'Alelo',ticket:'Ticket',voucher:'Voucher'};
const kinds={sale:'Venda recebida',income:'Entrada manual',expense:'Despesa',refund:'Estorno manual'};
let view='overview',period={from:localDay(),to:localDay()},state={},catalogState=null,couponState=null,shop=null,catTab='items',catQuery='',orderFilter='all',orderQuery='',renderVersion=0,session=false,toastTimer,refreshTimer;
const dlg=$('#modal');
function toast(msg,err=false){const t=$('#toast');t.textContent=msg;t.className='visible'+(err?' errorToast':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.className='',3500)}
async function api(url,data){let r,j;try{r=await fetch('/api/admin/'+url,{...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),...(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(20000)}:{})});j=await r.json()}catch{throw Object.assign(new Error('Não foi possível confirmar a operação. Verifique a conexão antes de tentar novamente.'),{status:r?.status})}if(r.status===401&&url!=='login')showLogin();if(!r.ok)throw Object.assign(new Error(j.error||'Falha na operação.'),{status:r.status});return j}
let manager=false,currentUser='';
const mayView=v=>manager||['orders','pdv','printing','catalog','coupons','settings'].includes(v);
function showLogin(){
 settingsTab='store';
 ++renderVersion;session=false;manager=false;currentUser='';
 state={};shop=catalogState=couponState=printingState=null;
 $('#content').replaceChildren();$('#modalContent').replaceChildren();$('#pending').textContent='';
 $('#toast').textContent='';$('#viewTitle').textContent='';$('#logout').textContent='Sair';pdvReset();clearInterval(refreshTimer);$('#shell').hidden=true;$('#login').hidden=false;dlg.close();$('#loginForm').reset()}
function showShell(identity){
 manager=identity.role==='manager';currentUser=identity.username;
 view=manager?'management':'orders';orderQuery='';orderFilter='all';period={from:localDay(),to:localDay()};
 $$('[data-view]').forEach(b=>b.hidden=!mayView(b.dataset.view));
 $('#logout').textContent='Sair · '+(identity.displayName||currentUser);
 session=true;
 $('#login').hidden=true;
 $('#shell').hidden=false;
 load();
 clearInterval(refreshTimer);
 let refreshing=false;
 refreshTimer=setInterval(async()=>{
  if(!session||refreshing||document.hidden)return;
  if(dlg.open){try{await api('session')}catch{}return}
  refreshing=true;
  const version=renderVersion,current=view;
  const stillCurrent=()=>session&&version===renderVersion&&current===view&&!dlg.open;
  try{
   if(current==='printing'){
    const result=await api('printing');
    if(stillCurrent()&&!$('#content').contains(document.activeElement)){printingState=result;render()}
    return;
   }
   if(current==='orders'){
    const [orders,counts]=await Promise.all([api(manager?'orders?'+query():'queue'),api('pending')]);
    if(!stillCurrent())return;
    $('#pending').textContent=counts.pending||'';
    state={...state,orders};
    const rows=$('#orderRows');
    if(rows&&!rows.contains(document.activeElement))renderOrderRows();
    return;
   }
   if(current==='management'){
    if(!$('#content').contains(document.activeElement))await load();
    else await api('session');
    return;
   }
   if(current==='overview'||current==='finance'){
    const result=await api('overview?'+query());
    if(stillCurrent()&&!$('#periodForm')?.contains(document.activeElement)){state=result;render()}
    return;
   }
   const counts=await api('pending');
   if(stillCurrent())$('#pending').textContent=counts.pending||'';
  }catch{}finally{refreshing=false}
 },20000);
}
const query=()=>new URLSearchParams(period).toString();
async function load(){
 const v=++renderVersion;$('#viewTitle').textContent=labels[view];$$('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 try{
   if(view==='management'){
     const [report,staff]=await Promise.all([api('management?'+query()),api('staff')]);
     if(v!==renderVersion)return;
     state={...report,staff};$('#pending').textContent=report.pending||'';
   }
   if(view==='orders'&&!manager){
     const orders=await api('queue');if(v!==renderVersion)return;
     state={orders};$('#pending').textContent=orders.length||'';
   }else if(view==='overview'||view==='orders'||view==='finance'||view==='security'){const a=await api('overview?'+query());if(v!==renderVersion)return;state=a;$('#pending').textContent=a.stats.pending||''}
   if(view==='catalog'||view==='pdv'){const c=await api('catalog');if(v!==renderVersion)return;catalogState=c}
   if(view==='printing'){const p=await api('printing');if(v!==renderVersion)return;printingState=p}
   if(view==='coupons'){const c=await api('coupons');if(v!==renderVersion)return;couponState=c}
   const config=await api('settings');if(v!==renderVersion)return;shop=config;statusTag();render();
 }catch(e){toast(e.message,true);if(session)$('#content').innerHTML='<section class="panel"><p class="error">'+esc(e.message)+'</p><button data-action="reload">Tentar novamente</button></section>'}
}
function statusTag(){const b=$('#storeStatus');b.textContent=(shop.effectiveOpen??shop.acceptingOrders)?'● Loja aberta':'● Loja fechada';b.classList.toggle('open',shop.effectiveOpen??shop.acceptingOrders)}
const btn=(a,label,id='',style='')=>'<button type="button" data-action="'+a+'" data-id="'+esc(id)+'" class="'+style+'">'+label+'</button>';
const field=(label,name,value='',type='text',extra='')=>'<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" type="'+type+'" '+extra+'></label>';
const area=(label,name,value='',extra='')=>'<label class="wide">'+label+'<textarea name="'+name+'" '+extra+'>'+esc(value)+'</textarea></label>';
const checkbox=(label,name,on)=>'<label class="check"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'>'+label+'</label>';
const select=(label,name,options,value)=>'<label>'+label+'<select name="'+name+'">'+options.map(o=>'<option value="'+esc(o[0])+'" '+(String(o[0])===String(value)?'selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select></label>';
const heading=(h,p,action='')=>'<div class="sectionTop"><div><h2>'+h+'</h2><p>'+p+'</p></div>'+action+'</div>';
const table=(heads,rows)=>rows.length?'<div class="tableWrap"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="empty">Nenhum registro encontrado.</p>';
const panel=(h,body)=>'<section class="panel"><h2>'+h+'</h2>'+body+'</section>';
const badge=(s,label=status[s]||s)=>'<span class="badge '+s+'">'+esc(label)+'</span>';
const orderState=o=>o.awaitingPayment?'waiting':o.status;
const stateBadge=o=>o.awaitingPayment?badge('waiting','Aguardando pagamento'):badge(o.status);
const paid=o=>o.status==='canceled'?(o.refundDue?badge('waiting','Conferir devolução'):o.refunded?badge('inactive','Estornado'):badge('inactive','Sem pagamento')):badge(o.paid?'paid':'new',o.paid?'Confirmado':'Pendente');
const orderHistory={...status,pixPaid:'Pix confirmado no extrato',refundPending:'Devolução pendente',refunded:'Devolução confirmada'};
const exportLink=(type,label)=>'<a class="export linkButton" href="/api/admin/export/'+type+'?'+esc(query())+'">'+label+'</a>';
const kpi=(label,value,sub,style='')=>'<div class="kpi '+style+'"><div class="label">'+label+'</div><strong>'+value+'</strong><small>'+sub+'</small></div>';
function periodUI(){return '<form class="filters panel" id="periodForm">'+field('De','from',period.from,'date','required')+field('Até','to',period.to,'date','required')+'<div class="actions"><button class="primary" type="submit">Aplicar</button>'+btn('today','Hoje')+btn('week','Esta semana')+btn('month','Este mês')+btn('year','Este ano')+'</div></form>'}
function orderSteps(o){return o.awaitingPayment?['canceled']:{new:['accepted','canceled'],accepted:['preparing','canceled'],preparing:['ready','canceled'],ready:o.method==='Entrega'?['out','canceled']:['completed','canceled'],out:['completed','canceled'],completed:[],canceled:[]}[o.status]||[];}
function orderTable(rows){
 const icons={ok:'M4 12l5 5L20 6',stop:'M6 6l12 12M18 6L6 18',pay:'M2 5h20v14H2zM2 10h20M6 15h3',print:'M6 9V3h12v6M6 17H2V9h20v8h-4M6 14h12v7H6z',info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v1',go:'M4 12h16m-7-7 7 7-7 7'};
 const icon=k=>'<svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>';
 if(!rows.length)return '<p class="hint">Nenhum pedido encontrado neste período.</p>';
 return '<div class="queueList">'+rows.map(o=>{
  const steps=orderSteps(o),active=steps.length>0;
  const labels={accepted:'Aceitar',preparing:'Iniciar preparo',ready:o.method==='Retirada'?'Pronto para retirada':'Marcar pronto',out:'Liberar entrega',completed:o.method==='Retirada'?'Concluir retirada':'Concluir pedido'};
  const quick=(action,label,key,style='',target='')=>btn(action,icon(key)+label,o.id+target,'small '+style);
  let actions='';
  for(const step of steps)if(step!=='canceled'&&(step!=='completed'||o.paid||!(o.total??o.chargeable)))
   actions+=quick('change-status',labels[step],step==='accepted'||step==='completed'?'ok':'go','primary','|'+step);
  if(active&&!o.paid&&(o.total??o.chargeable))actions+=quick('confirm-pay',o.awaitingPayment?'Confirmar Pix':'Confirmar recebimento','pay','queuePay');
  if(o.refundDue)actions+=quick('confirm-refund','Conferir devolução','pay');
  if(!o.awaitingPayment&&o.status!=='canceled'&&(o.payment!=='pix'||o.paid))actions+=quick('print-receipt','Comanda','print');
  actions+=quick('view-order','Detalhes','info');
  if(active&&manager)actions+=quick('change-status',o.status==='new'?'Recusar':'Cancelar','stop','queueStop','|canceled');
  return '<article class="queueItem" data-stage="'+esc(orderState(o))+'"><div><b>'+esc(o.customer.name)+'</b><small>#'+esc(o.id)+' · '+date(o.created)+'</small></div><div>'+stateBadge(o)+'<small>'+esc(o.method)+' · '+esc(o.origin||'Site')+'</small></div><div><b>'+(manager?money(o.total):'')+'</b> '+paid(o)+'<small>'+esc(o.paymentLabel||pay[o.payment])+'</small></div><div class="queueButtons">'+actions+'</div></article>';
 }).join('')+'</div>';
}
function overview(){const {stats:s,orders}=state;const counts=Object.keys(orderStates).map(k=>[k,orders.filter(o=>orderState(o)===k).length]);return heading('Operação da pizzaria','Acompanhe pedidos, recebimentos e alertas do período.',btn('navigate','Ver todos os pedidos','orders','primary'))+periodUI()+'<div class="kpis">'+kpi('Vendas líquidas',money(s.received),'Recebimentos de pedidos válidos','feature')+kpi('Pedidos válidos',s.valid_orders,'Exclui cancelados')+kpi('Pedidos em andamento',s.pending,'Até a conclusão ou cancelamento')+kpi('Saldo do período',money(s.balance),'Entradas menos saídas')+kpi('Valor dos pedidos ativos',money(s.sales),'Exclui cancelados')+kpi('A receber',money(s.unpaid),'Pedidos sem confirmação')+kpi('Saídas registradas',money(s.expense),'Despesas e estornos')+kpi('Cancelados',orders.filter(o=>o.status==='canceled').length,'Pedidos cancelados no período')+'</div><div class="grid2">'+panel('Situação dos pedidos',counts.map(([k,n])=>'<div class="barRow"><span>'+orderStates[k]+'</span><div class="bar"><div style="width:'+(orders.length?n/orders.length*100:0)+'%"></div></div><b>'+n+'</b></div>').join('')) +panel('Origem dos pedidos',['Site','Balcão','Telefone','WhatsApp','Mesa'].map(origin=>'<div class="lineItem"><b>'+esc(origin)+'</b><b>'+orders.filter(o=>(o.origin||'Site')===origin).length+'</b></div>').join(''))+'</div>'+panel('Últimos pedidos',orderTable(orders.slice(0,8)))}
const orderStates={waiting:'Aguardando pagamento',...status};
function ordersView(){const rows=state.orders.filter(o=>(orderFilter==='all'||orderState(o)===orderFilter)&&[o.id,o.customer.name,o.customer.phone,o.origin].join(' ').toLowerCase().includes(orderQuery.toLowerCase()));return heading('Pedidos recebidos','Acompanhe a fila da cozinha e confirme pagamentos.',manager?exportLink('orders','Exportar CSV'):'')+(manager?periodUI():'')+panel('Fila de pedidos','<div class="filters"><label class="grow">Buscar pedido, nome ou telefone<input id="orderQuery" value="'+esc(orderQuery)+'" type="search" placeholder="Buscar"></label>'+select('Status','orderFilter',[['all','Todos'],...Object.entries(orderStates)],orderFilter)+'</div><div id="orderRows">'+orderTable(rows)+'</div>')}
function renderOrderRows(){const rows=state.orders.filter(o=>(orderFilter==='all'||orderState(o)===orderFilter)&&[o.id,o.customer.name,o.customer.phone,o.origin].join(' ').toLowerCase().includes(orderQuery.toLowerCase()));$('#orderRows').innerHTML=orderTable(rows)}
function openModal(title,content){$('#modalTitle').textContent=title;$('#modalContent').innerHTML=content;if(!dlg.open)dlg.showModal()}
function orderModal(o){
 const next=orderSteps(o).filter(n=>manager||n!=='canceled');
 openModal('Pedido '+o.id,'<h2 class="printBrand">'+esc(shop?.name||'Pizzaria Delfiore')+'</h2><div class="inline">'+stateBadge(o)+paid(o)+'<small class="hint">'+date(o.created)+'</small></div><div class="grid2"><div><h3>Cliente</h3><p><b>'+esc(o.customer.name)+'</b><br>'+esc(o.customer.phone)+'</p>'+(o.customer.phone?'<a href="https://wa.me/'+esc(o.customer.phone.length<=11?'55'+o.customer.phone:o.customer.phone)+'" target="_blank" rel="noopener">Contato via WhatsApp ↗</a>':'')+'</div><div><h3>'+esc(o.method)+' · '+esc(o.origin||'Site')+(o.table?' · Mesa '+esc(o.table):'')+'</h3><p>'+esc(o.address?[o.address.street,o.address.number,o.address.district,o.address.city,o.address.extra,o.address.cep?'CEP '+o.address.cep:'',o.address.reference?'Ref. '+o.address.reference:''].filter(Boolean).join(' · '):o.method==='Retirada'?'Retirada no estabelecimento':'Atendimento no local')+'</p></div></div>'+(o.orderNote?'<p class="notice">Observação: '+esc(o.orderNote)+'</p>':'')+'<h3>Itens do pedido</h3>'+(o.ageConfirmed?'<p class="notice">Cliente declarou ter 18 anos ou mais. Confira a idade antes da entrega de produto restrito.</p>':'')+o.lines.map(l=>'<div class="lineItem"><div><b>'+l.qty+' × '+esc(l.name)+'</b><p>'+esc(l.detail)+(l.note?' · Obs. '+esc(l.note):'')+'</p></div><b>'+money(l.total)+'</b></div>').join('')+'<div class="totalLine"><span>Subtotal</span><b>'+money(o.subtotal)+'</b></div><div class="totalLine"><span>Entrega</span><b>'+money(o.fee)+'</b></div><div class="totalLine"><span>Desconto</span><b>'+money(o.discount)+'</b></div><div class="totalLine total"><span>Total</span><span>'+money(o.total)+'</span></div><p>Forma de pagamento: <b>'+esc(o.paymentLabel)+'</b>'+(o.change?' · Troco para '+money(o.change):'')+'</p><div class="actions">'+(!o.paid&&o.status!=='canceled'?btn('confirm-pay',o.awaitingPayment?'Conferir extrato e confirmar Pix':'Confirmar recebimento',o.id,'primary'):'')+(o.refundDue?btn('confirm-refund','Registrar devolução de '+money(o.refundDue),o.id,'danger'):'')+next.map(n=>btn('change-status',n==='canceled'?'Cancelar pedido':({accepted:'Aceitar pedido',preparing:'Iniciar preparo',ready:'Marcar pronto',out:'Saiu para entrega',completed:'Concluir pedido'}[n]),o.id+'|'+n,n==='canceled'?'danger':'primary')).join('')+'</div><hr><form id="noteForm" data-id="'+esc(o.id)+'">'+area('Nota interna (não aparece ao cliente)','note',o.notes,'maxlength="1000"')+'<div class="formFooter"><button>Salvar nota</button></div></form><h3>Histórico</h3><ul class="history">'+o.history.map(h=>'<li>'+esc(orderHistory[h.status])+' · '+date(h.at)+'</li>').join('')+'</ul><div class="formFooter">'+(!o.awaitingPayment&&o.status!=='canceled'?btn('print-receipt','Ver / imprimir comanda',o.id)+btn('print-queue-order','Enviar à comandeira',o.id):'')+'<a href="/acompanhar#'+esc(o.token)+'" target="_blank" rel="noopener">Acompanhamento ↗</a></div>');
}
const imageUrl=v=>v?(v.startsWith('media/')?'/'+v:'/assets/'+v+'.webp'):'';
const photo=v=>v?'<img class="productImg" src="'+esc(imageUrl(v))+'" alt="">':'<span class="badge">Sem foto</span>';
const catalogActions=(kind,id,hidden)=>'<div class="actions catalogActions">'+btn('edit-'+kind,'Editar',id,'small')+btn('visibility-'+kind,hidden?'Reexibir':'Ocultar',id,'small')+btn('delete-'+kind,'Excluir',id,'danger small')+'</div>';
function catalogView(){const c=catalogState;let rows=[],heads=[];
 if(catTab==='items'){heads=['Foto','Produto','Categoria','Preço base','Disponibilidade','Ações'];rows=c.items.filter(p=>!p.deleted&&(!p.type||p.flavor==null)).filter(p=>[p.name,p.cat].join(' ').toLowerCase().includes(catQuery.toLowerCase())).map(p=>[photo(p.img),'<b>'+esc(p.name)+'</b>',esc(p.cat),money(p.price*100),badge(p.archived?'inactive':'active',p.archived?'Oculto':'Ativo'),catalogActions('item',p.id,p.archived)])}
 else if(catTab==='borders'){heads=['Borda','Adicional','Disponibilidade','Ações'];rows=c.borders.map((b,i)=>({b,i})).filter(({b})=>!b[3]).map(({b,i})=>[esc(b[0]),money(b[1]*100),badge(b[2]?'inactive':'active',b[2]?'Oculta':'Ativa'),i?catalogActions('border',i,b[2]):'Padrão'])}
 else {heads=['Foto','Sabor','Grande',...(c.largeOnly?[]:['Broto']),'Disponibilidade','Ações'];rows=(catTab==='savory'?c.savory:c.sweet).map((f,i)=>({f,i})).filter(({f,i})=>!f[6]&&[f[0],c.items.find(p=>p.type===(catTab==='savory'?'s':'d')&&p.flavor===i)?.code].join(' ').toLowerCase().includes(catQuery.toLowerCase())).map(({f,i})=>[photo(f[4]),'<b>'+esc((c.items.find(p=>p.type===(catTab==='savory'?'s':'d')&&p.flavor===i)?.code?c.items.find(p=>p.type===(catTab==='savory'?'s':'d')&&p.flavor===i).code+' · ':'')+f[0])+'</b>',money(f[2]*100),...(c.largeOnly?[]:[money(f[3]*100)]),badge(f[5]?'inactive':'active',f[5]?'Oculto':'Ativo'),catalogActions('flavor',i,f[5])])}
 return heading('Cardápio digital','Produtos e preços atualizados no cardápio do cliente.',btn('new-catalog',catTab==='items'?'Novo produto':catTab==='borders'?'Nova borda':'Novo sabor','','primary'))+(!c.menuVersion?panel('Novo cardápio Delfiore','<p>Importe os 133 produtos das fotos: 78 pizzas, 51 esfihas e 4 combos. As bebidas e o cone de chocolate da atualização serão mantidos. Pedidos, caixa, clientes e configurações permanecem intactos.</p>'+btn('import-new-menu','Aplicar novo cardápio','','primary')):'')+'<div class="tabs">'+[['items','Produtos e tamanhos'],['savory','Pizzas salgadas'],['sweet','Pizzas doces'],['borders','Bordas']].map(([k,n])=>btn('catalog-tab',n,k,catTab===k?'active':'')).join('')+'</div>'+panel('Catálogo',catTab!=='borders'?'<form id="catalogSearch" class="filters"><label class="grow">Buscar<input type="search" name="query" value="'+esc(catQuery)+'" placeholder="Nome ou categoria"></label><button type="submit">Buscar</button></form>':'')+panel('Itens',table(heads,rows))
}
function imageForm(img){return '<div class="wide"><label>Imagem atual</label><div class="inline">'+(img?'<img class="previewImg" src="'+esc(imageUrl(img))+'" alt="Imagem atual">':'<span class="hint">Nenhuma imagem</span>')+'<input type="hidden" name="img" value="'+esc(img||'')+'"><label class="grow">Enviar imagem nova (PNG, JPG, WebP até 2,5 MB)<input type="file" name="imageFile" accept="image/png,image/jpeg,image/webp"></label></div>'+checkbox('Remover imagem','removeImg',false)+'</div>'}
const priceField=(name,value,label='Preço (R$)')=>field(label,name,value,'number','required min="0" max="1000000" step="0.01"');
async function catalogAvailability(action,kind,id){
 const c=catalogState,type=catTab==='savory'?'s':'d',p=kind==='item'?c.items[id]:kind==='border'?c.borders[id]:(type==='s'?c.savory:c.sweet)[id];
 if(!p||p.deleted||(kind==='flavor'&&p[6])||(kind==='border'&&p[3])){toast('Este item não está mais disponível.',true);return}
 const name=kind==='item'?p.name:p[0],hidden=kind==='item'?p.archived:kind==='flavor'?p[5]:p[2];
 if(action==='delete'&&!confirm('Excluir definitivamente "'+name+'"? Esta ação não pode ser desfeita pelo painel. Pedidos antigos e registros financeiros serão preservados.'))return;
 await mutate(()=>api('catalog',{kind,id,type,action,...(action==='delete'?{confirmed:true}:{archived:!hidden})}));
}
function catalogModal(kind,id=null){
 const c=catalogState, p=id===null?null:kind==='item'?c.items[id]:kind==='border'?c.borders[id]:(catTab==='savory'?c.savory:c.sweet)[id];
 let body='';
 if(kind==='item'){const i=p||{name:'',desc:'',price:0,cat:c.categories.find(x=>!x.startsWith('Pizzas')&&x!=='Destaques')||c.categories[0],options:[],img:'',archived:false};body=field('Nome','name',i.name,'text','required maxlength="100"')+select('Categoria','cat',c.categories.filter(x=>x!=='Destaques'||p?.type).map(x=>[x,x]),i.cat)+priceField('price',i.price)+checkbox('Ocultar do cardápio','archived',i.archived)+area('Descrição','desc',i.desc,'maxlength="400"')+(!i.type&&!i.fixed?area('Opções (uma por linha: nome | adicional em reais)','options',i.options.map(o=>o[0]+' | '+o[1]).join('\n'))+checkbox('Produto restrito a maiores de 18 anos','adultOnly',i.adultOnly):i.fixed?'<p class="hint wide">Combo com sabores fixos; edite somente sua composição e preço.</p>':'<p class="hint wide">O preço final da pizza é definido pelo sabor selecionado. Mini pizza usa o preço base deste produto.</p>')+imageForm(i.img)}
 else if(kind==='flavor'){const f=p||['','',0,0,'',false];body=field('Nome','name',f[0],'text','required maxlength="100"')+checkbox('Ocultar sabor','archived',f[5])+priceField('large',f[2],'Preço grande (R$)')+(c.largeOnly?'':priceField('small',f[3],'Preço broto (R$)'))+area('Descrição','desc',f[1],'maxlength="400"')+imageForm(f[4])}
 else {const b=p||['',0,false];body=field('Nome','name',b[0],'text','required maxlength="100"')+priceField('price',b[1],'Acréscimo (R$)')+checkbox('Ocultar borda','archived',b[2])}
 openModal((id===null?'Cadastrar':'Editar')+' '+({item:'produto',flavor:'sabor',border:'borda'}[kind]),'<form id="catalogForm" data-kind="'+kind+'" data-id="'+(id??'')+'"><div class="formGrid">'+body+'</div><div class="formFooter">'+(id!==null?btn('delete-'+kind,'Excluir definitivamente',id,'danger'):'')+'<button class="primary">Salvar alterações</button></div></form>')
}
function financeView(){
 const s=state.stats;
 const pending=state.orders.filter(o=>o.refundDue);
 const review=pending.length?panel('Devoluções para conferir',pending.map(o=>'<div class="lineItem"><b>'+esc(o.id)+'</b><span>'+money(o.refundDue)+'</span>'+btn('view-order','Conferir pedido',o.id)+'</div>').join('')+'<p class="hint">O caixa mantém o valor recebido até a confirmação da devolução. Esses pedidos não contam como vendas válidas.</p>'):'';
 return heading('Fluxo de caixa','Vendas líquidas excluem pedidos cancelados. O saldo considera a data de cada entrada e devolução.',
  '<div class="actions">'+exportLink('finance','Exportar CSV')+btn('new-ledger','Novo lançamento','','primary')+'</div>')+periodUI()+
  '<div class="kpis">'+kpi('Vendas líquidas',money(s.received),'Recebimentos de pedidos válidos','feature')+
  kpi('Saldo do caixa',money(s.balance),'Entradas menos despesas e devoluções')+
  kpi('A receber',money(s.unpaid),'Pedidos válidos sem pagamento')+
  kpi('Despesas',money(s.expense),'Saídas manuais')+'</div>'+review+
  panel('Movimentações financeiras','<div class="cashDetail"><span>Entradas manuais <b>'+money(s.manualIncome)+'</b></span><span>Devoluções registradas <b>'+money(s.refunds)+'</b></span></div>'+
  table(['Data','Tipo','Descrição','Forma','Pedido','Valor'],state.ledger.map(l=>[
   date(l.created),esc(kinds[l.kind]),esc(l.label)+(l.adjusted?'<p class="hint">Valor original de '+money(l.original_amount)+' ajustado para evitar duplicidade.</p>':''),esc(Object.hasOwn(pay,l.method)?pay[l.method]:l.method),esc(l.order_id||'—'),
   '<b class="'+(['sale','income'].includes(l.kind)?'positive':'negative')+'">'+(l.amount?(['sale','income'].includes(l.kind)?'+':'−'):'')+money(l.amount)+'</b>'
  ])))+'<p class="hint">Vendas estornadas permanecem no histórico para conferência. Registre a devolução somente depois de devolver o valor ao cliente.</p>';
}
function ledgerModal(){openModal('Novo lançamento','<form id="ledgerForm"><div class="formGrid">'+select('Tipo','kind',[['expense','Saída / despesa'],['income','Entrada manual']],'expense')+priceField('amount','','Valor (R$)')+field('Descrição','label','','text','required maxlength="200"')+select('Forma','method',[...new Set([...Object.values({...pay,...shop.paymentNames}),'Cartão','Transferência','Outro'])].map(n=>[n,n]),shop.paymentNames?.cash||'Dinheiro')+'</div><p class="hint">Não registre novamente uma venda recebida pelo painel de pedidos; ela já entra automaticamente no caixa.</p><div class="formFooter"><button class="primary">Registrar</button></div></form>')}
function couponsView(){return heading('Cupons promocionais','Crie descontos percentuais ou fixos, controle validade e limite de utilização.',btn('new-coupon','Novo cupom','','primary'))+panel('Cupons cadastrados',table(['Código','Desconto','Mínimo','Uso','Validade','Status',''],couponState.map(c=>['<b>'+esc(c.code)+'</b>',c.kind==='percent'?c.value+'%':money(c.value),money(c.minimum),c.uses+(c.max_uses?' / '+c.max_uses:' / sem limite'),esc(c.expires||'Sem data'),badge(c.active?'active':'inactive',c.active?'Ativo':'Inativo'),btn('edit-coupon','Editar',c.code,'small')])))}
function couponModal(code){const c=couponState.find(c=>c.code===code)||{code:'',kind:'percent',value:10,minimum:0,max_uses:0,expires:'',active:1};openModal('Cupom promocional','<form id="couponForm"><div class="formGrid">'+field('Código','code',c.code,'text','required maxlength="32" '+(code?'readonly':''))+select('Tipo','kind',[['percent','Percentual (%)'],['fixed','Valor fixo (R$)']],c.kind)+field('Desconto','value',c.kind==='fixed'?real(c.value):c.value,'number','required min="0.01" step="0.01"')+priceField('minimum',real(c.minimum),'Pedido mínimo (R$)')+field('Limite de usos (0 = ilimitado)','max_uses',c.max_uses,'number','required min="0" step="1"')+field('Válido até (opcional)','expires',c.expires,'date')+checkbox('Cupom ativo','active',c.active)+'</div><div class="formFooter"><button class="primary">Salvar cupom</button></div></form>')}
function zoneRow(z={name:'',fee:0}){return '<div class="zone"><input aria-label="Bairro" name="zoneName" placeholder="Bairro" value="'+esc(z.name)+'" required maxlength="100"><input aria-label="Taxa (R$)" name="zoneFee" type="number" placeholder="R$" value="'+real(z.fee)+'" min="0" max="1000" step="0.01" required>'+btn('remove-zone','×','','danger')+'</div>'}
function scheduleFields(s){return checkbox('Ativar abertura e fechamento automáticos','scheduleEnabled',s.scheduleEnabled)+'<div class="formGrid">'+['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'].map((day,i)=>{const d=s.schedule?.[i]||{enabled:false,open:'18:00',close:'23:00'};return '<div>'+checkbox(day,'day'+i,d.enabled)+field('Abertura','open'+i,d.open,'time','required')+field('Fechamento','close'+i,d.close,'time','required')+'</div>'}).join('')+'</div><p class="hint">Horário de Brasília. Sem programação ativa, o site não recebe pedidos. Mantenha Receber novos pedidos ativado para permitir a abertura automática. Desative para fechar emergencialmente.</p>'}
const paymentIcon=kind=>{
 const paths={
  pix:'M3 12 12 3l9 9-9 9Z M6 9h3l3 3 3-3h3M6 15h3l3-3 3 3h3',
  card:'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M2 10h20M6 15h3',
  cash:'M2 5h20v14H2zM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6 12h.1M18 12h.1',
  voucher:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4V5z M15 5v2m0 4v2m0 4v2',
  wallet:'M19 8V4L5 6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16V8H3m18 4h-5a2 2 0 0 0 0 4h5',
  pencil:'m15 5 4 4m-16 12 5-1L21 7a2.8 2.8 0 0 0-4-4L4 16Z',
  plus:'M12 5v14M5 12h14'
 };
 return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="'+paths[kind]+'"/></svg>';
};
function paymentRow(id,name,active){
 const icon=id==='pix'||id==='cash'?id:id.startsWith('card-')?'card':id.startsWith('custom-')?'wallet':'voucher';
 return '<div class="paymentRow" data-method="'+esc(id)+'">'+
   '<span class="methodIcon '+icon+'">'+paymentIcon(icon)+'</span>'+
   '<strong class="methodName">'+esc(name)+'</strong>'+
   '<button type="button" class="editMethod" data-action="edit-payment" data-id="'+esc(id)+'" aria-label="Editar '+esc(name)+'">'+paymentIcon('pencil')+'<span>Editar</span></button>'+
   '<label class="methodSwitch"><input type="checkbox" role="switch" aria-label="Aceitar '+esc(name)+'" '+(active?'checked':'')+'><span aria-hidden="true"></span></label></div>';
}
function paymentsPanel(s){
 const names={...pay,...s.paymentNames};
 const keys=[...new Set([...s.payments,...Object.keys(names)])];
 return '<div class="paymentLayout"><section class="panel methodPanel">'+
  '<div class="methodHeading"><div><h2>Formas de pagamento</h2><p id="methodCount" aria-live="polite">'+s.payments.length+' de '+keys.length+' ativas</p></div>'+
  btn('add-payment',paymentIcon('plus')+'Adicionar forma','','primary addMethod')+'</div>'+
  '<div id="paymentList">'+keys.map(k=>paymentRow(k,names[k],s.payments.includes(k))).join('')+'</div>'+
  '<p class="hint">As opções ativas aparecem no cardápio e no PDV. Salve as configurações para aplicar as alterações.</p></section>'+
  '<section class="panel pixConfig"><h2><span class="methodIcon pix">'+paymentIcon('pix')+'</span> Dados do Pix</h2>'+
  '<p class="hint">O QR Code é gerado pelo valor do pedido. O preparo e a impressão aguardam a confirmação do crédito no extrato.</p>'+
  (manager?field('Chave Pix (CNPJ)','pixKey',s.pixKey,'text','maxlength="150" inputmode="numeric" autocomplete="off"')+
  field('Titular da chave','pixName',s.pixName,'text','maxlength="120"')+
  field('Cidade do recebedor','pixCity',s.pixCity??s.city,'text','maxlength="100"')+
  '<p class="hint" id="pixReady" '+(s.pixVerified?'':'hidden')+'>Titular conferido pela equipe.</p>'+
  '<div class="pixReminder" id="pixVerify" '+(s.pixVerified?'hidden':'')+'><strong>Antes de ativar o Pix</strong>'+
  '<p>Consulte a chave no aplicativo do banco sem concluir a transferência. Confira o CNPJ e digite o nome exibido. Se houver divergência, mantenha o Pix desativado.</p>'+
  field('Nome exibido pelo banco','pixHolderCheck','','text','maxlength="120" autocomplete="off"')+
  checkbox('Conferi o titular e a chave no banco','pixChecked',false)+'</div>':'<p class="notice">Somente a Gerência pode alterar ou conferir o destinatário Pix.</p><p class="hint">'+(s.pixVerified?'Pix conferido.':'Pix ainda não conferido.')+'</p>')+'</section></div>';
}
document.addEventListener('input',e=>{
 if(!['pixName','pixKey','pixCity'].includes(e.target.name)||e.target.form?.id!=='settingsForm')return;
 $('#pixReady').hidden=true;
 $('#pixVerify').hidden=false;
 e.target.form.elements.pixChecked.checked=false;
 e.target.form.elements.pixHolderCheck.value='';
});
function paymentDraft(){
 const paymentNames={},payments=[];
 for(const row of $$('#paymentList .paymentRow')){
  const id=row.dataset.method;
  paymentNames[id]=row.querySelector('.methodName').textContent;
  if(row.querySelector('input').checked)payments.push(id);
 }
 return {paymentNames,payments};
}
function showPaymentCount(){
 const draft=paymentDraft();
 $('#paymentPending').hidden=false;
 $('#methodCount').textContent=draft.payments.length+' de '+Object.keys(draft.paymentNames).length+' ativas';
}
function paymentEditor(id=''){
 const {paymentNames,payments}=paymentDraft();
 const tip=id==='pix'?'A chave e o titular do Pix continuam os mesmos.':id==='cash'?'Esta opção continua oferecendo troco ao cliente.':'O pagamento será recebido presencialmente e confirmado pela equipe.';
 openModal(id?'Editar forma de pagamento':'Adicionar forma de pagamento',
  '<form id="paymentForm" data-id="'+esc(id)+'">'+
  field('Nome exibido no cardápio e no PDV','methodName',paymentNames[id]||'','text','required maxlength="50" autofocus placeholder="Ex. Vale-refeição"')+
  '<p class="error" id="methodError" role="alert"></p>'+
  checkbox('Ativar esta forma de pagamento','enabled',!id||payments.includes(id))+
  '<p class="hint">'+tip+' Os pedidos anteriores mantêm o nome original.</p>'+
  '<div class="formFooter">'+btn('cancel-payment','Cancelar')+'<button type="submit" class="primary">'+(id?'Aplicar alteração':'Adicionar')+'</button></div></form>');
 $('#paymentForm input').focus();
}
function applyPaymentEdit(form,data){
 const id=form.dataset.id;
 const name=data.methodName.trim().replace(/\s+/g,' ');
 const normalize=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const invalid=!/[\p{L}\p{N}]/u.test(name)||/[<>\u0000-\u001f\u007f-\u009f]/.test(name);
 const duplicate=Object.entries(paymentDraft().paymentNames).some(([k,label])=>k!==id&&normalize(label)===normalize(name));
 if(invalid||duplicate){
  $('#methodError').textContent=invalid?'Informe um nome válido.':'Já existe uma forma de pagamento com esse nome.';
  form.elements.methodName.focus();
  return;
 }
 const key=id||'custom-'+crypto.randomUUID();
 const html=paymentRow(key,name,form.elements.enabled.checked);
 if(id)$('#paymentList [data-method="'+id+'"]').outerHTML=html;
 else $('#paymentList').insertAdjacentHTML('beforeend',html);
 showPaymentCount();
 dlg.close();
 $('#paymentList [data-method="'+key+'"] .editMethod').focus();

}
document.addEventListener('change',e=>{
 if(e.target.matches('#paymentList input'))showPaymentCount();
});
let settingsTab='store';
function settingsView(){
 const s=shop;
 const sections=[
  ['store','Loja',panel('Atendimento', '<div class="formGrid">'+checkbox('Receber novos pedidos','acceptingOrders',s.acceptingOrders)+checkbox('Oferecer entrega','delivery',s.delivery)+checkbox('Oferecer retirada','pickup',s.pickup)+field('Nome da loja','name',s.name,'text','required maxlength="100"')+area('Horários de atendimento (texto exibido no site)','hours',s.hours,'maxlength="300"')+field('Prazo estimado de entrega','deliveryEta',s.deliveryEta,'text','required maxlength="50"')+field('Prazo estimado de retirada','pickupEta',s.pickupEta,'text','required maxlength="50"')+priceField('minimum',real(s.minimum),'Pedido mínimo (R$)')+'</div><p class="hint">Pedidos pelo site exigem horários automáticos ativados e configurados. O botão Receber novos pedidos permite ou bloqueia o atendimento.</p>')],
  ['address','Endereço',panel('Endereço da pizzaria','<div class="formGrid">'+field('Cidade de entrega','city',s.city,'text','maxlength="100"')+area('Endereço de retirada','address',s.address,'maxlength="250"')+'</div>')],
  ['contact','Contato',panel('Canais de contato',
   '<div class="formGrid">'+field('WhatsApp (55 + DDD + número)','phone',s.phone,'tel','maxlength="20"')+
   field('Telefone fixo com DDD','landline',(s.landline||'').replace(/^(\d{2})(\d{4})(\d{4})$/,'($1) $2-$3'),'tel','maxlength="24" placeholder="(11) 3333-4444"')+
   field('E-mail','email',s.email,'email','maxlength="254" placeholder="contato@exemplo.com.br"')+
   '</div><div class="contactVisibility">'+checkbox('Exibir e-mail e telefone fixo no cardápio','showContacts',s.showContacts)+
   '<p class="hint">Os dois campos são opcionais. O WhatsApp continua disponível para os clientes.</p></div>')],
  ['payments','Pagamentos',paymentsPanel(s)],
  ['hours','Horários',panel('Horários automáticos',scheduleFields(s))],
  ['zones','Entrega',panel('Regiões de entrega','<p class="hint">Cadastre os bairros efetivamente atendidos e respectivos valores. Somente bairros cadastrados poderão fazer pedidos de entrega.</p><div id="zones">'+s.zones.map(zoneRow).join('')+'</div>'+btn('add-zone','Adicionar bairro'))],
  ['privacy','Privacidade',panel('Privacidade',area('Aviso de privacidade publicado no cardápio','privacy',s.privacy,'maxlength="2000"')+'<p class="hint">Informe o responsável pelos dados, finalidade, contato para solicitações e política de retenção. Revise com o responsável legal da pizzaria.</p>')]
 ];
 const tabs=sections.map(([id,label])=>'<button type="button" role="tab" id="tab-'+id+'" data-action="settings-tab" data-id="'+id+'" aria-controls="section-'+id+'" aria-selected="'+(id===settingsTab)+'" tabindex="'+(id===settingsTab?0:-1)+'">'+label+'</button>').join('');
 const panels=sections.map(([id,,html])=>'<div role="tabpanel" aria-labelledby="tab-'+id+'" data-section="'+id+'" id="section-'+id+'"'+(id===settingsTab?'':' hidden')+'>'+html+'</div>').join('');
 return heading('Configuração da loja','Salve para aplicar as alterações de todas as abas.')+
   '<form id="settingsForm"><div class="settingsTabs" role="tablist" aria-label="Configurações da loja">'+tabs+'</div>'+panels+
   '<div class="formFooter"><span id="paymentPending" hidden role="status">Alterações pendentes</span><button type="submit" class="primary">Salvar configurações</button></div></form>';
}
function selectSettingsTab(id){
 settingsTab=id;
 $$('#settingsForm [role=tab]').forEach(tab=>{
   const active=tab.dataset.id===id;
   tab.setAttribute('aria-selected',String(active));
   tab.tabIndex=active?0:-1;
   $('#'+tab.getAttribute('aria-controls')).hidden=!active;
 });
}
document.addEventListener('keydown',e=>{
 const tab=e.target.closest('#settingsForm [role=tab]');
 if(!tab||!['Home','End','ArrowRight','ArrowLeft'].includes(e.key))return;
 e.preventDefault();
 const tabs=$$('#settingsForm [role=tab]');
 const i=e.key==='Home'?0:e.key==='End'?tabs.length-1:(tabs.indexOf(tab)+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
 selectSettingsTab(tabs[i].dataset.id);
 tabs[i].focus();
});
document.addEventListener('invalid',e=>{
 const section=e.target.closest('#settingsForm [role=tabpanel]');
 if(!section)return;
 const first=section.closest('form').querySelector('input:invalid,textarea:invalid,select:invalid');
 if(first===e.target)selectSettingsTab(section.dataset.section);
},true);
function securityView(){return heading('Segurança e backup','Proteja o acesso, baixe uma cópia de segurança e acompanhe alterações.')+'<div class="grid2">'+panel('Alterar senha administrativa','<form id="passwordForm">'+field('Senha atual','old','','password','required autocomplete="current-password" maxlength="200"')+field('Nova senha (mínimo 12 caracteres)','next','','password','required minlength="12" maxlength="200" autocomplete="new-password"')+field('Confirme a nova senha','confirm','','password','required minlength="12" maxlength="200" autocomplete="new-password"')+'<div class="formFooter"><button class="primary">Alterar senha</button></div></form>')+panel('Backup completo','<p>Baixe o banco SQLite com pedidos, cardápio, lançamentos, configurações, imagens e registros históricos.</p><p class="notice">Contém dados pessoais e credenciais protegidas por hash. Armazene em local criptografado e seguro. O download direto tem limite de 4 MB; para backups maiores, utilize os recursos de backup do Supabase. Não substitua um banco ativo.</p><a class="linkButton primary" href="/api/admin/backup">Baixar backup SQLite</a>')+'</div>'+panel('Atividades recentes',state.audit.length?state.audit.map(a=>'<div class="auditRow"><b>'+esc(a.action)+'</b> '+esc(a.detail)+'<small>'+date(a.created)+'</small></div>').join(''):'<p class="empty">Nenhuma atividade.</p>')}
function render(){const f={management:managementView,pdv:pdvView,overview,orders:ordersView,printing:()=>printingView(),catalog:catalogView,finance:financeView,coupons:couponsView,settings:settingsView,security:securityView}[view];$('#content').innerHTML=f();if(view==='pdv')pdvLock()}
function navigate(v){if(!labels[v]||!mayView(v))return;view=v;$('#sidebar').classList.remove('visible');load();window.scrollTo(0,0)}
async function mutate(fn,{close=true}={}){try{await fn();try{localStorage.setItem('delfiore-menu-updated',String(Date.now()))}catch{}if(close)dlg.close();toast('Alterações salvas.');await load()}catch(e){toast(e.message,true)}}
async function submit(e){
 const f=e.target;if(!f.id)return;e.preventDefault();const b=Object.fromEntries(new FormData(f)),is=k=>!!f.elements[k]?.checked;const submitBtn=f.querySelector('button[type=submit],button:not([type])');if(submitBtn)submitBtn.disabled=true;
 try{
 switch(f.id){
 case 'loginForm':{
   const identity=await api('login',{username:b.username,password:b.password});
   signalSessionChange();$('#loginError').textContent='';f.reset();showShell(identity);break;
 }
 case 'staffForm':
   await mutate(()=>api('staff',{...b,active:b.active==='1',edit:!!f.dataset.edit}));break;
 case 'periodForm':period={from:b.from,to:b.to};await load();break;
 case 'catalogSearch':catQuery=b.query;render();break;
 case 'catalogForm':{
  const kind=f.dataset.kind,id=f.dataset.id===''?null:Number(f.dataset.id);let req={kind,id,name:b.name,archived:is('archived')};
  if(kind!=='border'){let img=b.img||'';if(is('removeImg'))img='';const file=f.elements.imageFile?.files[0];if(file){if(file.size>2500000)throw Error('Imagem até 2,5 MB.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file)});img=(await api('image',{mime:file.type,data})).img}req={...req,img,desc:b.desc}}
  if(kind==='item'){req={...req,cat:b.cat,price:Number(b.price),adultOnly:is('adultOnly'),options:(b.options||'').split('\n').filter(s=>s.trim()).map(s=>{const [n,v='0']=s.split('|');return [n.trim(),Number(v.trim().replace(',','.'))]})}}
  if(kind==='flavor')req={...req,type:catTab==='savory'?'s':'d',large:Number(b.large),small:catalogState.largeOnly?0:Number(b.small)};
  if(kind==='border')req.price=Number(b.price);
  await mutate(()=>api('catalog',req));break}
 case 'ledgerForm':await mutate(()=>api('ledger',{kind:b.kind,amount:cents(b.amount),label:b.label,method:b.method}));break;
 case 'couponForm':await mutate(()=>api('coupons',{code:b.code,kind:b.kind,value:b.kind==='fixed'?cents(b.value):Number(b.value),minimum:cents(b.minimum),max_uses:Number(b.max_uses),active:is('active'),expires:b.expires}));break;
 case 'paymentForm':applyPaymentEdit(f,b);break;
 case 'settingsForm':{let zones=$$('#zones .zone').map(z=>({name:z.querySelector('[name=zoneName]').value,fee:cents(z.querySelector('[name=zoneFee]').value)}));await mutate(()=>api('settings',{...b,zones,pixChecked:is('pixChecked'),showContacts:is('showContacts'),scheduleEnabled:is('scheduleEnabled'),schedule:Array.from({length:7},(_,i)=>({enabled:is('day'+i),open:b['open'+i],close:b['close'+i]})),acceptingOrders:is('acceptingOrders'),delivery:is('delivery'),pickup:is('pickup'),minimum:cents(b.minimum),...paymentDraft()}));break}
 case 'noteForm':await mutate(()=>api('orders/'+f.dataset.id,{action:'note',note:b.note}));break;
 case 'passwordForm':if(b.next!==b.confirm)throw Error('As senhas não coincidem.');await mutate(()=>api('password',{old:b.old,next:b.next}));break;
 }
 }catch(err){if(f.id==='loginForm')$('#loginError').textContent=err.message;else toast(err.message,true)}finally{if(submitBtn)submitBtn.disabled=false}
}
document.addEventListener('submit',submit);document.addEventListener('input',e=>{if(e.target.id==='orderQuery'){orderQuery=e.target.value;renderOrderRows()}});document.addEventListener('change',e=>{if(e.target.name==='orderFilter'){orderFilter=e.target.value;renderOrderRows()}});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action],[data-view]');if(!b)return;const a=b.dataset.action,id=b.dataset.id;
 if(b.dataset.view){navigate(b.dataset.view);return}
 try{if(a?.startsWith('printing-')||a==='print-queue-order'){b.disabled=true;try{await printingAction(a,id)}finally{b.disabled=false}return}switch(a){
 case 'reload':await load();break;case 'navigate':navigate(id);break;case 'today':period={from:localDay(),to:localDay()};load();break;case 'month':period={from:localDay().slice(0,7)+'-01',to:localDay()};load();break;
 case 'week':{
   const d=new Date(localDay()+'T12:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
   period={from:d.toISOString().slice(0,10),to:localDay()};await load();break;
 }
 case 'year':period={from:localDay().slice(0,4)+'-01-01',to:localDay()};await load();break;
 case 'staff':staffModal(id);break;
 case 'view-order':orderModal(await individual(id));break;
 case 'confirm-pay':{
  const o=await individual(id);
  const question=o.awaitingPayment?'Confira no extrato a entrada de '+money(o.total)+' para o pedido '+id+'. O valor entrou na conta da pizzaria? Confirmar libera a produção e a impressão.':'Confirma o recebimento de '+money(o.total)+' para o pedido '+id+'?';
  if(confirm(question))await mutate(()=>api('orders/'+id,{action:'payment',confirmed:true,statementChecked:o.awaitingPayment===true}));
  break;
 }
 case 'confirm-refund':{
  const o=await individual(id);
  if(o?.refundDue&&confirm('A devolução de '+money(o.refundDue)+' do pedido '+id+' já foi feita e conferida no extrato? Esta ação só registra o estorno no caixa.'))
   await mutate(()=>api('orders/'+id,{action:'refund',refundConfirmed:true,amount:o.refundDue}));
  break;
 }
 case 'change-status':{
  const [orderId,target]=id.split('|'),o=state.orders.find(x=>x.id===orderId);
  if(target==='canceled'){
   if(o.paid&&o.total){
    openModal('Cancelar pedido '+orderId,
     '<p>Você recebeu <b>'+money(o.total)+'</b>. O pedido sairá das vendas válidas. O caixa só registrará a saída após a confirmação da devolução.</p>'+
     '<p class="hint">O sistema não transfere dinheiro. Se ainda não devolveu o valor, confirme depois em Fluxo de caixa.</p>'+
     '<div class="inline">'+btn('cancel-pending','Cancelar com devolução pendente',orderId)+
     btn('cancel-refunded','Já devolvi o valor · cancelar e registrar estorno',orderId,'danger')+'</div>');
    break;
   }
   if(!confirm((o.status==='new'?'Recusar':'Cancelar')+' o pedido #'+orderId+' de '+o.customer.name+'?'))break;
  }
  if(['completed','out'].includes(target)&&!confirm((target==='out'?'Liberar para entrega':'Concluir')+' o pedido #'+orderId+' de '+o.customer.name+'?'))break;
  await mutate(()=>api('orders/'+orderId,{action:'status',status:target}));break
 }
 case 'cancel-pending':
 case 'cancel-refunded':{
  const refundConfirmed=a==='cancel-refunded';
  await mutate(()=>api('orders/'+id,{action:'status',status:'canceled',refundConfirmed,refundPending:!refundConfirmed}));break
 }
 case 'print-receipt':{const o=await individual(id);if(o)pdvReceipt(o);break;}
 case 'print-order':{printTicket();break}
 case 'import-new-menu':if(confirm('Importar os 133 itens das fotos e manter as bebidas e o cone de chocolate da atualização? O sistema salva uma cópia privada do cardápio anterior. Pedidos, clientes e financeiro serão preservados. Carrinhos antigos ficarão inválidos.')){b.disabled=true;try{await mutate(()=>api('catalog',{action:'import-new-menu',confirmed:true}));}finally{b.disabled=false}}break;
 case 'catalog-tab':catTab=id;catQuery='';render();break;case 'new-catalog':catalogModal(catTab==='items'?'item':catTab==='borders'?'border':'flavor');break;
 case 'edit-item':catalogModal('item',Number(id));break;case 'edit-flavor':catalogModal('flavor',Number(id));break;case 'edit-border':catalogModal('border',Number(id));break;
 case 'visibility-item':case 'visibility-flavor':case 'visibility-border':
 case 'delete-item':case 'delete-flavor':case 'delete-border':{const [action,kind]=a.split('-');b.disabled=true;try{await catalogAvailability(action,kind,Number(id))}finally{b.disabled=false}break;}

 case 'new-ledger':ledgerModal();break;case 'new-coupon':couponModal();break;case 'edit-coupon':couponModal(id);break;
 case 'add-payment':paymentEditor();break;
 case 'edit-payment':paymentEditor(id);break;
 case 'cancel-payment':dlg.close();break;
 case 'shortcut':settingsTab=id;navigate('settings');break;case 'settings-tab':selectSettingsTab(id);break;
 case 'add-zone':$('#zones').insertAdjacentHTML('beforeend',zoneRow());break;case 'remove-zone':b.closest('.zone').remove();break;
 }}catch(err){toast(err.message,true)}
});
$('#modalClose').onclick=()=>dlg.close();$('#logout').onclick=async()=>{try{await api('logout',{});signalSessionChange();showLogin()}catch(e){toast(e.message,true)}};$('#menuToggle').onclick=()=>$('#sidebar').classList.toggle('visible');$('#reload').onclick=()=>load();
function signalSessionChange(){
 try{localStorage.setItem('delfiore-session',String(Date.now()))}catch{}
}
if(typeof window!=='undefined')window.addEventListener?.('storage',event=>{
 if(event.key==='delfiore-session')showLogin();
});
api('session').then(showShell).catch(showLogin);

async function individual(id){
 if(manager)return state.orders.find(o=>o.id===id);
 return api('orders/'+id,{action:'detail'});
}
function managementView(){
 const {sums:s,staff,audit,methods,canceled}=state;
 return heading('Gerência','Resultados do período e acesso da equipe.',btn('navigate','Fluxo de caixa','finance','primary'))+
 '<div class="actions">'+btn('shortcut','Endereço','address')+btn('shortcut','Pagamentos','payments')+btn('shortcut','Contato','contact')+btn('shortcut','Horários','hours')+btn('shortcut','Entrega','zones')+'</div>'+
 periodUI()+'<div class="kpis">'+
 kpi('Faturamento',money(s.received),'Vendas pagas sem cancelamentos','feature')+
 kpi('Entradas',money(s.gross+s.manualIncome),'Recebimentos e entradas manuais')+
 kpi('Saídas',money(s.expense+s.refunds),'Inclui '+money(s.refunds)+' em estornos')+
 kpi('Saldo do período',money(s.balance),canceled+' pedidos cancelados no período')+'</div>'+
 '<div class="grid2">'+panel('Vendas por forma de pagamento',table(['Forma','Recebido'],methods.map(([method,total])=>[esc(method),money(total)])))+
 panel('Equipe',btn('staff','Adicionar funcionário','','primary')+table(['Usuário','Perfil','Acesso'],staff.map(u=>[
 esc(u.displayName||u.username),u.role==='manager'?'Gerência':'Atendimento',
 (u.active?'Ativo':'Bloqueado')+(u.username===currentUser||u.username==='proprietaria'?'':btn('staff','Editar',u.username,'small'))
 ])))+'</div>'+
 panel('Últimas 100 operações do período',table(['Data e hora','Usuário','Operação','Detalhes'],audit.map(a=>{
  const parts=/^@([^·]+) · (.*)$/s.exec(a.detail);
  return [date(a.created),esc(parts?.[1]||'Sistema / anterior'),esc(a.action),esc(parts?parts[2]:a.detail)];
 })));
}
function staffModal(id){
 const u=state.staff.find(x=>x.username===id);
 openModal(u?'Editar acesso':'Novo funcionário','<form id="staffForm" data-edit="'+esc(id)+'"><div class="formGrid">'+
 field('Usuário','username',id,'text','required minlength="3" maxlength="40" autocomplete="off" '+(u?'readonly':''))+
 select('Perfil','role',[['attendant','Atendente'],['manager','Gerência · acesso completo']],u?.role||'attendant')+
 select('Acesso','active',[['1','Ativo'],['0','Bloqueado']],u?.active??1)+
 field(u?'Nova senha (opcional)':'Senha inicial','password','','password','autocomplete="new-password" minlength="12" maxlength="200" '+(u?'':'required'))+
 '</div><p class="hint">Use pelo menos 12 caracteres. Salvar encerra as sessões deste funcionário.</p><div class="formFooter"><button class="primary">Salvar acesso</button></div></form>');
}
