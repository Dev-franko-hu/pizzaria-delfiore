const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),money=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const labels={new:'Recebido',accepted:'Aceito',preparing:'Em preparo',ready:'Pronto',out:'Saiu para entrega',completed:'Concluído',canceled:'Cancelado'};
let timer,token='';
async function refresh(){
 clearTimeout(timer);
 try{const r=await fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})}),o=await r.json();if(!r.ok)throw Error(o.error);
 $('#result').innerHTML='<div class="trackStatus">'+esc(o.statusLabel)+' · '+esc(o.id)+'</div><p>'+esc(o.method)+' · '+esc(o.paymentLabel)+' · '+(o.paid?'Pagamento confirmado':'Pagamento não confirmado')+'</p>'+o.lines.map(i=>'<div class="cartRow"><b>'+i.qty+' × '+esc(i.name)+'</b><p>'+esc(i.detail)+' '+esc(i.note)+'</p><strong>'+money(i.total)+'</strong></div>').join('')+'<div class="row"><span>Entrega</span><span>'+money(o.fee)+'</span></div><div class="row"><span>Desconto</span><span>'+money(o.discount)+'</span></div><div class="row total"><b>Total</b><strong>'+money(o.total)+'</strong></div>'+(o.pixKey?'<div class="notice"><b>Pix manual · '+esc(o.pixName)+'</b><p>'+esc(o.pixKey)+'</p><p>Confira o titular antes de transferir. Aguarde a confirmação da loja.</p></div>':'')+(o.pickupAddress?'<p>Retirada: '+esc(o.pickupAddress)+'</p>':'')+'<h3>Histórico</h3><ul class="timeline">'+o.history.map(h=>'<li>'+esc(labels[h.status])+'<small>'+new Date(h.at).toLocaleString('pt-BR')+'</small></li>').join('')+'</ul><p class="muted">Atualização automática a cada 15 segundos.</p>';
 if(!['completed','canceled'].includes(o.status))timer=setTimeout(refresh,15000);
 }catch(e){$('#result').innerHTML='<p class="notice">'+esc(e.message||'Falha na conexão.')+'</p>'}
}
function load(v){token=v.trim().split('#').at(-1);if(!/^[a-f0-9]{64}$/.test(token)){$('#result').textContent='Código inválido. Cole o link completo.';return}location.hash=token;$('#token').value=token;refresh()}
$('#trackForm').addEventListener('submit',e=>{e.preventDefault();load($('#token').value)});
if(location.hash)load(location.hash.slice(1));
