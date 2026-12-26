'use strict';
// A imagem e o texto chegam juntos na resposta privada do pedido.
function pixPanel(o){
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const amount=(o.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 if(!o.pixCode||!o.pixQr)return '<p class="pixWaiting">Aguardando pagamento</p><p>Consulte a pizzaria antes de pagar este pedido anterior à atualização.</p>';
 return '<section class="pixPanel" aria-label="Pagamento Pix">'+
  '<div class="pixWaiting">Aguardando pagamento</div>'+
  '<strong class="pixAmount">'+amount+'</strong>'+
  '<img width="230" height="230" src="'+safe(o.pixQr)+'" alt="QR Code Pix do pedido '+safe(o.id)+'">'+
  '<p>Confira o valor e o titular no banco</p><strong>'+safe(o.pixName)+'</strong>'+
  '<p class="pixRef">Pedido '+safe(o.id)+'</p>'+
  '<button type="button" class="primary full" data-copy-pix>Copiar código Pix</button>'+
  '<details><summary>Ver código Pix Copia e Cola</summary><textarea readonly aria-label="Pix Copia e Cola" rows="4">'+safe(o.pixCode)+'</textarea></details>'+
  '<p class="pixHelp">Já pagou? Não pague de novo. A pizzaria vai conferir o extrato e liberar o preparo.</p></section>';
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-copy-pix]');
 if(!button)return;
 const panel=button.closest('.pixPanel'),text=panel.querySelector('textarea');
 try{await navigator.clipboard.writeText(text.value);button.textContent='Código Pix copiado'}
 catch{panel.querySelector('details').open=true;text.focus();text.select();button.textContent='Selecione e copie o código abaixo'}
});
