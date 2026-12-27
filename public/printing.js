'use strict';
let printingState=null;
const printKinds={order:'Pedido',cancel:'Cancelamento',test:'Teste',reprint:'Reimpressão'};
const printStatuses={pending:['new','Na fila'],processing:['ready','Em envio'],sent:['active','Enviada ao dispositivo'],simulated:['ready','Simulada (teste)'],needs_review:['low','Conferir'],canceled:['inactive','Dispensada']};
function printingView(){
 const s=printingState,c=s.counts||{};
 const rows=s.jobs.map(j=>{
  const [style,label]=printStatuses[j.status]||['inactive',j.status];
  const actions=j.status==='needs_review'?btn('printing-retry','Reenviar',j.id,'small')+btn('printing-dismiss','Resolver sem reenviar',j.id,'small'):j.status==='pending'?btn('printing-dismiss','Dispensar',j.id,'small'):'—';
  return [date(j.created),esc(printKinds[j.kind]),esc(j.orderId||'—'),badge(style,label)+(j.error?'<p class="hint printError">'+esc(j.error)+'</p>':''),String(j.attempts),'<div class="actions">'+actions+'</div>'];
 });
 return heading('Comandas','Acompanhe a fila e configure a integração com a impressora da pizzaria.',btn('reload','Atualizar'))+
  '<div class="kpis">'+kpi('Conector',s.online?'Online':'Offline',s.lastSeen?'Última conexão: '+date(s.lastSeen):'Aguardando a primeira conexão')+kpi('Impressora',!s.online?'Sem conexão':({ready:'Disponível no Windows',unavailable:'Indisponível',preview:'Simulação'}[s.deviceState]||'Não verificada'),'Estado informado pelo conector')+kpi('Na fila',String(c.pending||0),'Aguardando envio')+kpi('Em envio',String(c.processing||0),'Aguardando confirmação')+kpi('Revisar',String(c.needs_review||0),'Confira antes de reenviar')+'</div>'+
  (manager?panel('Impressão automática','<div class="printSettings"><div>'+badge(s.automatic?'active':'inactive',s.automatic?'Ativada':'Desativada')+'<p class="hint">O PDV imprime na criação. Pedidos do site: <b>'+(s.trigger==='accepted'?'ao aceitar':'ao receber')+'</b>. Pix exige confirmação. Pausar não apaga a fila.</p></div><div class="actions">'+btn('printing-toggle',s.automatic?'Pausar automático':'Ativar automático',s.automatic?'off':'on',s.automatic?'':'primary')+'</div></div><hr><div class="printSettings"><div><b>Quando imprimir pedidos do site</b><p class="hint">O modo ao aceitar evita imprimir pedidos recusados. Afeta novas transições; não altera a fila existente.</p></div><div class="actions">'+btn('printing-trigger','Ao aceitar','accepted',s.trigger==='accepted'?'primary':'')+btn('printing-trigger','Ao receber','received',s.trigger==='received'?'primary':'')+'</div></div><hr><div class="printSettings"><div><b>Chave do conector</b><p class="hint">'+(s.configured?'Chave já gerada. '+(s.testedAt?'Teste enviado ao dispositivo: '+date(s.testedAt)+'.':'Ainda falta testar o dispositivo real.'):'Gere uma chave para conectar o programa local.')+'</p></div><div class="actions">'+btn('printing-key',s.configured?'Gerar nova chave':'Gerar chave','','')+(s.configured?btn('printing-test','Enviar comanda de teste','','primary'):'')+'</div></div><p class="notice">A confirmação do conector significa que o envio foi aceito pelo software de impressão ou pela conexão de rede, não que o papel saiu. Em caso de falha, confira a impressora antes de reenviar. A geração de uma nova chave pausa o modo automático.</p>'):'')+
  panel('Fila e histórico recente',table(['Data','Tipo','Pedido','Situação','Tentativas','Ações'],rows))+
  '<p class="hint">Use o botão de impressão manual no pedido se a comandeira estiver indisponível. Não é necessário habilitar esta integração para vender pelo site.</p>';
}
async function printingAction(action,id){
 if(action==='printing-key'){
  if(!confirm('Gerar uma nova chave? A chave anterior deixará de funcionar e a impressão automática será pausada.'))return;
  try{
   const r=await api('printing',{action:'rotate'});
   await load();
   openModal('Chave da comandeira','<p>Copie esta chave agora. Ela não será exibida novamente. Não envie ao GitHub nem compartilhe publicamente.</p><label>Chave secreta<textarea id="printingKey" rows="3" readonly>'+esc(r.token)+'</textarea></label><div class="formFooter">'+btn('printing-copy','Copiar chave','','primary')+'</div>');
  }catch(e){toast(e.message,true)}
  return;
 }
 if(action==='printing-copy'){
  const field=$('#printingKey');if(!field)return;
  try{await navigator.clipboard.writeText(field.value);toast('Chave copiada.')}catch{field.select();toast('Selecione e copie a chave.') }
  return;
 }
 if(action==='printing-toggle'){
  if(id==='on'&&!printingState?.testedAt){toast('Envie uma comanda de teste ao dispositivo real e confira o papel primeiro.',true);return}
  if(id==='on'&&!confirm('Ativar o envio automático de novos pedidos? Confirme que o conector e a impressora foram testados.'))return;
  return mutate(()=>api('printing',{action:'automatic',enabled:id==='on',confirmed:id==='on'}));
 }
 if(action==='printing-trigger')return mutate(()=>api('printing',{action:'trigger',trigger:id}));
 if(action==='printing-test')return mutate(()=>api('printing',{action:'test'}));
 if(action==='printing-retry'){
  if(!confirm('Você conferiu que a comanda não saiu? Reenviar pode imprimir outra via.'))return;
  return mutate(()=>api('printing',{action:'retry',id,confirmed:true}));
 }
 if(action==='printing-dismiss'){
  if(!confirm('Resolver esta comanda sem imprimir outra via? O pedido e o histórico não serão apagados.'))return;
  return mutate(()=>api('printing',{action:'dismiss',id,confirmed:true}));
 }
 if(action==='print-queue-order'){
  const order=state.orders.find(o=>o.id===id);
  if(order?.awaitingPayment)throw Error('Confirme o Pix antes de imprimir.');
  const previous=order?.payment==='pix'?(await api('printing')).jobs.find(j=>j.orderId===id&&j.status==='sent'):null;
  if(!confirm(previous?'A comanda deste pedido já foi enviada. Imprimir outra via?':'Enviar este pedido à fila da comandeira? Se ele já foi impresso, será uma reimpressão.'))return;
  return mutate(()=>api('printing',{action:'order',orderId:id,confirmed:true,previousJobId:previous?.id}));
 }
}
