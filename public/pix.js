'use strict';
function pixIcon(path){
 return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>';
}
function pixPanel(o){
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const amount=(o.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const ref='<div class="pixBill"><span>Pedido <b>#'+safe(o.id)+'</b></span><strong>'+amount+'</strong></div>';
 if(o.paid)return '<section role="status" class="pixDone">'+pixIcon('M5 12l5 5L20 6')+'<strong>Pagamento confirmado</strong>'+ref+'</section>';
 const key=String(o.pixKey||'').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');
 const waiting='<div class="pixWaiting" role="status">'+pixIcon('M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2')+'Aguardando pagamento</div>';
 if(!o.pixCode||!o.pixQr)return waiting+ref+'<p>Consulte a pizzaria antes de pagar este pedido anterior à atualização.</p>';
 return '<section class="pixPanel" aria-label="Pagamento Pix">'+waiting+ref+
  '<div class="pixGrid"><img width="216" height="216" src="'+safe(o.pixQr)+'" alt="QR Code Pix do pedido '+safe(o.id)+'">'+
  '<div class="pixGuide"><b>Como pagar</b><ol><li>No app do banco, abra <b>Pix</b>.</li><li>Escaneie o QR Code ou use <b>Pix Copia e Cola</b>.</li><li>Confira o valor e o titular antes de confirmar.</li></ol></div></div>'+
  '<button type="button" class="primary full" aria-live="polite" data-copy-pix>'+pixIcon('M9 9h12v12H9zM15 5V3H3v12h2')+'Copiar código Pix</button>'+
  '<details><summary>Ver código Pix Copia e Cola</summary><textarea readonly aria-label="Pix Copia e Cola" rows="3">'+safe(o.pixCode)+'</textarea></details>'+
  '<div class="pixHolder">'+pixIcon('M12 2l9 4v6q-1 6-9 10-8-4-9-10V6zM8 12l3 3 5-6')+'<div><b>'+safe(o.pixName)+'</b><br>Chave Pix · CNPJ '+safe(key)+'</div></div>'+
  '<p class="pixHelp">Já pagou? Aguarde a conferência da pizzaria. Esta tela será atualizada automaticamente.</p></section>';
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-copy-pix]');
 if(!button)return;
 const panel=button.closest('.pixPanel'),text=panel.querySelector('textarea');
 try{await navigator.clipboard.writeText(text.value);button.textContent='Código Pix copiado'}
 catch{panel.querySelector('details').open=true;text.focus();text.select();button.textContent='Selecione e copie o código abaixo'}
});
