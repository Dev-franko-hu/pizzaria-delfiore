const $=s=>document.querySelector(s), money=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}), esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'), norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem('eskala-v2-'+k))??d}catch{return d}},save=(k,v)=>{try{localStorage.setItem('eskala-v2-'+k,JSON.stringify(v))}catch{}};
let cart=read('cart',[]),fav=read('fav',[]),profile=read('profile',{}),address=read('address',{method:'Entrega'}),orders=read('orders',[]),draft,editing=-1,checkoutData=null;
let largeOnly=false;
let items=[],savory=[],sweet=[],borders=[],cats=[],store={},payKeys=[],pendingRequest=null,quote=null,pendingFingerprint=null,sendingOrder=false;
const tablet=$('#dialog'), key=c=>'cat-'+cats.indexOf(c), list=p=>p.type==='s'?savory:sweet;
const payLabels={pix:'Pix manual','card-credit':'Cartão de crédito','card-debit':'Cartão de débito',cash:'Dinheiro',alelo:'Alelo',ticket:'Ticket',voucher:'Voucher'};
const paymentName=k=>store.paymentNames?.[k]||payLabels[k]||k;
const infoPaths={
 clock:'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 card:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2 M2 9h20 M6 15h4',
 pickup:'M4 7h16l1 14H3L4 7Z M8 10V6a4 4 0 0 1 8 0v4',
 truck:'M2 17V5h12v12H8 M14 9h4l4 5v3h-2 M14 17h2 M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 phone:'M5 3h4l2 5-3 2a15 15 0 0 0 6 6l2-3 5 2v4q0 3-4 2A19 19 0 0 1 3 7q-1-4 2-4Z',
 chat:'M21 11.5A9 9 0 0 1 8 20l-5 1 1-5A9 9 0 1 1 21 11.5Z M8 12h.01 M12 12h.01 M16 12h.01',
 mail:'M3 5h18v14H3z M3 6l9 7 9-7',
 down:'M6 9l6 6 6-6',arrow:'M6 18 18 6M7 6h11v11',close:'M6 6l12 12M18 6 6 18'
};
const infoIcon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="'+infoPaths[k]+'"/></svg>';
function contactLinks(){
 const links=[];
 if(store.phone)links.push('<a class="waLink" href="https://wa.me/'+esc(store.phone)+'" target="_blank" rel="noopener noreferrer">'+infoIcon('chat')+'WhatsApp</a>');
 if(store.landline)links.push('<a href="tel:+55'+esc(store.landline)+'" aria-label="Ligar para o telefone fixo '+esc(store.landline)+'">'+infoIcon('phone')+esc(store.landline.replace(/^(\d{2})(\d{4})(\d{4})$/,'($1) $2-$3'))+'</a>');
 if(store.email)links.push('<a href="mailto:'+encodeURIComponent(store.email).replace('%40','@')+'">'+infoIcon('mail')+'<span>'+esc(store.email)+'</span></a>');
 return links.length?'<div class="contactLinks">'+links.join('')+'</div>':'';
}
const storeDay=()=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short'}).format(new Date(store.serverTime||Date.now())));
function openingHours(){
 const day=storeDay(),days=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
 const scheduled=store.scheduleEnabled&&store.schedule?.length===7;
 const times=i=>store.schedule[i]?.enabled?esc(store.schedule[i].open)+' às '+esc(store.schedule[i].close):'Fechado';
 const today=scheduled?'<span>Hoje · '+times(day)+'</span>':'';
 const list=scheduled?[1,2,3,4,5,6,0].map(i=>'<div'+(i===day?' class="currentDay"':'')+'><span>'+days[i]+'</span><span>'+times(i)+'</span></div>').join(''):'';
 const note=store.hours&&(!scheduled||!/^Segunda-feira: [^\n]+(\n[^\n]+){6}$/.test(store.hours))?'<p>'+esc(store.hours)+'</p>':'';
 return '<details class="weekHours"'+(!scheduled?' open':'')+'><summary>'+infoIcon('clock')+'<b>Horários</b>'+today+infoIcon('down')+'</summary><div>'+ (list+note||'Ainda não informado')+'</div></details>';
}
function showStoreInfo(){
 const eta=(icon,label,enabled,time)=>'<div>'+infoIcon(icon)+'<div><span>'+label+'</span><strong>'+esc(enabled?time||'Consulte a loja':'Indisponível')+'</strong></div></div>';
 const address=store.address?.trim();
 const location=address?'<section class="place"><h3>'+infoIcon('pin')+'Endereço</h3><p>'+esc(address)+'</p><a href="https://www.google.com/maps/search/?api=1&amp;query='+esc(encodeURIComponent(address))+'" target="_blank" rel="noopener noreferrer">Ver no mapa '+infoIcon('arrow')+'</a></section>':'';
 const payments=payKeys.length?'<section><h3>'+infoIcon('card')+'Formas de pagamento</h3><ul>'+payKeys.map(k=>'<li>'+esc(paymentName(k))+'</li>').join('')+'</ul></section>':'';
 const status=store.acceptingOrders?'<span class="shopStatus taking">Aberta para pedidos</span>':'<span class="shopStatus">Pedidos fechados</span>';
 tablet.innerHTML='<div class="shopHeader"><img src="/assets/delfiore-logo-integrada.webp" alt=""><div><h2 id="dialogTitle">'+esc(store.name)+'</h2>'+status+'</div><button type="button" class="round" data-action="close" aria-label="Fechar informações" autofocus>'+infoIcon('close')+'</button></div>'+
 '<div class="dialogBody shopInfo"><div class="serviceTimes">'+eta('truck','Entrega',store.delivery,store.deliveryEta)+eta('pickup','Retirada',store.pickup,store.pickupEta)+'</div>'+
 openingHours()+location+payments+contactLinks()+'</div><div class="dialogFoot">'+primary('close','Ver cardápio')+'</div>';
 if(!tablet.open)tablet.showModal();
}
const numbered=p=>p?.code?String(p.code)+' · '+p.name:p?.name||'';
const flavorLabel=(t,i)=>numbered(items.find(p=>p.type===t&&p.flavor===i))||(t==='s'?savory:sweet)[i]?.[0]||'';
const picture=p=>p.img?(p.img.startsWith('media/')?'/'+p.img:'assets/'+p.img+'.webp'):'';
const available=p=>p&&!p.deleted&&!p.archived&&(!p.type||(p.flavor==null?list(p).some((f,i)=>!f[5]&&(p.size!=='mini'||[0,19,6,4,37,2,46,14,33,54].includes(i))):!!list(p)[p.flavor]&&!list(p)[p.flavor][5]));
const availableLine=i=>available(items[i.id])&&(!items[i.id].type||(!largeOnly||i.size==='grande')&&Array.isArray(i.flavors)&&i.flavors.length>0&&i.flavors.every(f=>list(items[i.id])[f]&&!list(items[i.id])[f][5])&&!!borders[i.border]&&!borders[i.border][2]);
const live=()=>items.filter(available);
const api=async(url,data)=>{let r,j;try{r=await fetch(url,{cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),...(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(20000)}:{})});j=await r.json()}catch{throw Object.assign(new Error('Falha de conexão. Tente novamente.'),{status:r?.status})}if(!r.ok)throw Object.assign(new Error(j.error||'Não foi possível concluir.'),{status:r.status});return j};
const getId=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
async function preparedRequest(body){
 const normalized=canonical(body);
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(normalized)))),n=>n.toString(16).padStart(2,'0')).join('');
 const saved=read('pending-order',null),recent=saved&&/^[0-9a-f]{48}$/.test(saved.requestId||'')&&Date.now()-saved.at<86400000;
 if(recent&&saved.fingerprint!==fingerprint&&!confirm('Existe um envio anterior sem confirmação neste navegador. Verifique com a pizzaria se ele foi recebido antes de iniciar outro pedido. Continuar com um pedido diferente?'))return null;
 pendingFingerprint=fingerprint;
 return {...normalized,requestId:recent&&saved.fingerprint===fingerprint?saved.requestId:getId()};
}
function forgetPending(){save('pending-order',null);pendingFingerprint=null}

async function loadCatalog(){const res=await api('/api/menu');({items,savory,sweet,borders,categories:cats}=res.catalog);largeOnly=!!res.catalog.largeOnly;store=res.settings;document.title=(store.name||'Pizzaria Delfiore')+' · Cardápio digital';const footerName=document.querySelector('footer p');if(footerName)footerName.textContent=(store.name||'Pizzaria Delfiore')+' · Cardápio digital';payKeys=store.payments;cart=cart.filter(availableLine);fav=fav.filter(i=>items[i]&&!items[i].deleted);save('fav',fav);$('#storeNotice').hidden=store.acceptingOrders;const day=storeDay();const today=store.schedule?.[day];$('#storeNotice').textContent='No momento estamos com os pedidos fechados. '+(store.orderingEnabled&&store.scheduleEnabled&&today?.enabled?'Horário de hoje: '+today.open+' às '+today.close+'. ':'')+'Você pode consultar o cardápio.';$('#deliveryInfo').textContent=store.delivery?'Entrega · '+store.deliveryEta:'Entrega indisponível';$('#pickupInfo').textContent=store.pickup?'Retirada · '+store.pickupEta:'Retirada indisponível';draw()}

function price(i){const p=items[i.id];return p.type?(i.size==='mini'?p.price:Math.max(p.flavor===null?p.price:0,...i.flavors.map(f=>list(p)[f][i.size==='broto'?3:2])))+(borders[i.border]?.[1]||0):p.price+(p.options?.[i.choice]?.[1]||0)+(i.extra||0)}
// For personalized pizzas rely on flavor prices, independent of the selected template's starting price.
function unit(i){const p=items[i.id];if(!p.type)return price(i);const f=i.flavors.map(f=>list(p)[f][i.size==='broto'?3:2]);return (i.size==='mini'?p.price:f.length?Math.max(...f):i.size==='broto'?30:58)+(borders[i.border]?.[1]||0)}
function total(){return cart.reduce((s,i)=>s+unit(i)*i.qty,0)}
function name(i){const p=items[i.id];return p.type?({grande:'Pizza grande',broto:'Pizza broto',mini:'Mini pizza',calzone:'Calzone'}[i.size])+' · '+i.flavors.map(f=>list(p)[f][0]).join(' / '):p.name}
function description(i){const p=items[i.id];return [p.type?borders[i.border]?.[0]:p.fixed?p.desc:p.options?.[i.choice]?.[0],i.extraLabel,i.note?'Obs. '+i.note:''].filter(Boolean).join(' · ')}
const button=(a,label,id='',cls='')=>'<button type="button" '+(a==='like'?'aria-label="'+(fav.includes(Number(id))?'Remover dos favoritos':'Adicionar aos favoritos')+'" aria-pressed="'+fav.includes(Number(id))+'" ':'')+'class="'+cls+'" data-action="'+a+'" '+(id!==''?'data-id="'+id+'"':'')+'>'+label+'</button>';
function card(p,featured=false){return '<article class="card '+(featured?'feature':'')+'">'+button('product','<div class="details"><h3>'+esc(numbered(p))+'</h3><p>'+esc(p.desc||(p.type&&largeOnly?'Consulte os ingredientes com a pizzaria.':''))+'</p><div class="priceRow"><div>'+((p.type&&p.flavor===null)||p.options?.some(o=>o[1])?'<small>A partir de </small>':'')+'<strong>'+money(p.price)+'</strong></div><span class="plus">+</span></div></div>',p.id,'product')+button('like',fav.includes(p.id)?'♥':'♡',p.id,'like')+'</article>'}
let activeCategory='';
function updateAddressButton(){
 const pickup=store.pickup!==false&&(address.method==='Retirada'||store.delivery===false);
 const street=[address.street,address.number].filter(Boolean).join(', ');
 const label=pickup?'Retirada na loja':street?'Entregar em':store.pickup===false?'Entrega':'Entrega ou retirada';
 const value=pickup?(store.address||store.name||'Pizzaria Delfiore'):(street||'Definir endereço');
 const button=$('.toolbar .address'), caption=$('#addressLabel');
 if(caption)caption.textContent=label;
 const number=$('#addressNumber');
 const split=number&&!pickup&&address.street&&address.number;
 $('#addressText').textContent=split?address.street:value;
 if(number)number.textContent=split?', '+address.number:'';
 button.classList.toggle('isPickup',pickup);
 button.title=label+' · '+value;
}
function draw(){
 const q=norm($('#query').value.trim());
 const sectionProducts=c=>{const ps=live().filter(p=>p.cat===c);if(largeOnly&&c==='Pizzas'){const groups=[...new Set(ps.map(p=>p.group||'Outros sabores'))];return groups.map(g=>'<h3 class="menuGroup">'+esc(g)+'</h3><div class="grid">'+ps.filter(p=>(p.group||'Outros sabores')===g).map(p=>card(p)).join('')+'</div>').join('')}return '<div class="'+(c==='Destaques'?'carousel':'grid')+'">'+ps.map(p=>card(p,c==='Destaques')).join('')+'</div>'};
 const tabs=$('#tabs');const tabMarkup=cats.map(c=>button('category',esc(c),esc(c),'categoryTab')).join('');if(tabs.dataset.markup!==tabMarkup){tabs.innerHTML=tabMarkup;tabs.dataset.markup=tabMarkup}if(!cats.includes(activeCategory))activeCategory=cats[0]||'';tabs.querySelectorAll('button').forEach(b=>{const active=b.dataset.id===activeCategory;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});
 $('#menu').innerHTML=q?'<h2>Resultados</h2><div class="grid">'+live().filter(p=>norm([p.name,p.desc,p.cat,p.group,p.code,Number(p.code)||'',...(p.options||[]).map(o=>o[0])].join(' ')).includes(q)).map(p=>card(p)).join('')+'</div>':cats.map(c=>'<section id="'+key(c)+'" class="section"><div class="heading"><h2><span class="accent">'+(c==='Destaques'?'✦':'')+'</span>'+c+'</h2>'+(c==='Destaques'?'<div>'+button('prev','‹','','round')+button('next','›','','round')+'</div>':c==='Pizzas'?button('flavors','Ver todos os sabores','','link'):'')+'</div>'+sectionProducts(c)+'</section>').join('');
 if(q&&!$('#menu .card'))$('#menu').innerHTML+='<p class="empty">Nenhum item encontrado.</p>';
 $('#count').textContent=cart.reduce((n,i)=>n+i.qty,0);updateAddressButton();save('cart',cart);
}
function open(title,body,foot='',back=''){tablet.innerHTML='<div class="dialogHead">'+(back?button(back,'‹','','round'):'')+'<h2 id="dialogTitle">'+esc(title)+'</h2>'+button('close','×','','round')+'</div><div class="dialogBody">'+body+'</div>'+(foot?'<div class="dialogFoot">'+foot+'</div>':'');if(!tablet.open)tablet.showModal()}
const primary=(a,l)=>button(a,l,'','primary full');
const radios=(field,arr,selected)=>'<div class="options">'+arr.map(([label,extra,archived],i)=>archived?'':'<label><input type="radio" name="'+field+'" value="'+i+'" '+(selected===i?'checked':'')+'><span>'+esc(label)+'</span>'+(extra?'<small>+ '+money(extra)+'</small>':'')+'</label>').join('')+'</div>';
function choose(id,index=-1){editing=index;let p=items[id];if(!available(p)){toast('Item indisponível.');return}draft=index>=0?structuredClone(cart[index]):{id,qty:1,size:p.size,flavors:p.flavor==null?[]:[p.flavor],border:0,choice:0,note:'',extra:0,extraLabel:''};product()}
function product(keep=false){
 const p=items[draft.id],scroll=keep?tablet.querySelector('.dialogBody').scrollTop:0;let content='<div class="intro">'+'<p>'+esc(p.desc)+'</p>'+button('like',fav.includes(p.id)?'♥':'♡',p.id,'round')+'</div>';
 if(p.type){const max=['grande','broto'].includes(draft.size)?2:1;let fs=list(p);
 if(largeOnly)content+='<p class="notice">Pizza grande · 8 fatias</p>';else if(max===2)content+='<h3>Tamanho</h3><div class="segments">'+['grande','broto'].map(s=>button('size',s==='grande'?'Grande · 8 fatias':'Broto · 4 fatias',s,'segment '+(draft.size===s?'active':''))).join('')+'</div>';
 content+='<h3>Escolha até '+max+' '+(max===2?'sabores':'sabor')+'</h3>'+(max===2?'<p class="muted">Na pizza meio a meio, vale o preço do sabor mais caro.</p>':'');
 content+=draft.flavors.map((f,i)=>'<div class="flavorRow">'+button('pick', (draft.flavors.length===2?'½ ':'')+esc(flavorLabel(p.type,f))+' · '+money(draft.size==='mini'?items[draft.id].price:fs[f][draft.size==='broto'?3:2]),i,'flavor')+(draft.flavors.length>1?button('drop','×',i,'round'):'')+'</div>').join('');
 if(draft.flavors.length<max)content+=button('pick',draft.flavors.length?'＋ Adicionar segundo sabor':'＋ Escolher sabor',draft.flavors.length,'secondary full');
 if(max===2&&borders.some((b,i)=>i>0&&!b[2])&&!(p.type==='d'&&draft.size==='grande'))content+='<h3>Borda</h3>'+radios('border',borders,draft.border);
 }else {if(p.options.length)content+='<h3>Escolha a opção</h3>'+radios('choice',p.options,draft.choice);
 if(p.cat==='Pastéis'&&p.name==='Pastel salgado')content+='<h3>Requeijão</h3>'+radios('extra',[['Tradicional',0],['Trocar por Catupiry original',5]],draft.extra?1:0);
 if(p.name==='Suco de polpa')content+='<h3>Base</h3>'+radios('milk',[['Com água',0],['Com leite',1]],draft.extra?1:0)}
 const custom=p.type&&draft.flavors.some(i=>list(p)[i]?.[7]?.custom);
 if(p.fixed){draft.note='';content+='<p class="notice">Não fazemos alterações de sabores.</p>'}
 else content+='<h3>'+(custom?'Escolha 5 ingredientes':'Observações')+'</h3>'+(custom?'<p class="muted">Separe os 5 ingredientes por vírgulas. Não inclua camarão, filé mignon, contrafilé ou mussarela de búfala.</p>':'')+'<textarea id="note" placeholder="'+(custom?'Ingrediente 1, ingrediente 2, ingrediente 3, ingrediente 4, ingrediente 5':'Ex. Sem cebola')+'" maxlength="240">'+esc(draft.note)+'</textarea>';
 open(numbered(p),content,'<div class="counter">'+button('decrease','−','draft','round')+'<b id="qty">'+draft.qty+'</b>'+button('increase','+','draft','round')+'</div><div id="addButton" style="flex:1"></div>',editing>=0?'bag':'');updateDraft();tablet.querySelector('.dialogBody').scrollTop=scroll;
}
function updateDraft(){$('#qty').textContent=draft.qty;$('#addButton').innerHTML=items[draft.id].type&&!draft.flavors.length?primary('pick','Escolher sabor'):primary('add',(editing>=0?'Salvar':'Adicionar')+' · '+money(unit(draft)*draft.qty))}
function flavors(slot=0,all=false){open(all?'Todos os sabores':slot?'Segundo sabor':'Escolher sabor','<input id="flavorQuery" type="search" placeholder="Buscar sabor ou ingrediente" aria-label="Buscar sabor"><div id="flavorList"></div>','',all?'':'back-product');
 const render=()=>{$('#flavorList').innerHTML=(all?['s','d']:[items[draft.id].type]).map(t=>{let fs=t==='s'?savory:sweet;return (all?'<h3>'+(t==='s'?'Salgadas':'Doces')+'</h3>':'')+fs.map((f,i)=>{if(f[5])return '';if(!all&&(draft.flavors[1-slot]===i||draft.size==='mini'&&![0,19,6,4,37,2,46,14,33,54].includes(i)))return '';if(!norm([flavorLabel(t,i),...f.slice(0,2)].join(' ')).includes(norm($('#flavorQuery').value)))return '';let id=all?items.find(p=>p.type===t&&p.flavor===i)?.id:slot+'-'+i;if(id===undefined)return '';return button(all?'product':'select','<span><b>'+esc(flavorLabel(t,i))+'</b><small>'+esc(f[1])+'</small></span><strong>'+money(!all&&draft.size==='mini'?items[draft.id].price:f[!all&&draft.size==='broto'?3:2])+'</strong>',id,'flavor')}).join('')}).join('')};$('#flavorQuery').oninput=render;render()
}
function bag(){open('Minha sacola',cart.length?cart.map((i,n)=>'<div class="cartRow"><div class="row"><b>'+esc(name(i))+'</b><strong>'+money(unit(i)*i.qty)+'</strong></div><p>'+esc(description(i))+'</p><div class="row"><div>'+button('edit','Editar',n,'link')+' '+button('remove','Remover',n,'link subtle')+'</div><div class="counter">'+button('decrease','−',n,'round')+i.qty+button('increase','+',n,'round')+'</div></div></div>').join('')+'<div class="row total"><b>Subtotal (sem frete)</b><b>'+money(total())+'</b></div>': '<p class="empty">Sua sacola está vazia. Escolha algo delicioso!</p>',cart.length?primary('checkout','Continuar pedido'):primary('close','Ver cardápio'))}
function field(label,n,v='',optional=false,type='text'){return '<label class="field">'+label+'<input type="'+type+'" name="'+n+'" value="'+esc(v)+'" '+(optional?'':'required')+' maxlength="100"></label>'}
function addressFields(d){const methods=[...(store.delivery?['Entrega']:[]),...(store.pickup?['Retirada']:[])];const selected=methods.includes(d.method)?d.method:methods[0];return '<h3>Como deseja receber?</h3><div class="segments">'+methods.map(m=>'<label class="segment"><input type="radio" name="method" value="'+m+'" '+(selected===m?'checked':'')+'>'+m+'</label>').join('')+'</div><fieldset id="deliveryFields">'+field('Rua ou avenida','street',d.street)+field('Número','number',d.number)+'<label class="field">Bairro<select name="district" required><option value="">Selecione seu bairro</option>'+store.zones.map(z=>'<option value="'+esc(z.name)+'" '+(d.district===z.name?'selected':'')+'>'+esc(z.name)+' · '+money(z.fee/100)+'</option>').join('')+'</select></label><p class="muted">Cidade: '+esc(store.city||'A definir')+'</p>'+field('Complemento (opcional)','extra',d.extra,true)+'</fieldset><p id="pickupNote" class="notice">Retirada: '+esc(store.address||'Endereço não configurado')+'</p>'}
function methodChange(){const m=$('input[name=method]:checked')?.value;$('#deliveryFields').hidden=$('#deliveryFields').disabled=m!=='Entrega';$('#pickupNote').hidden=m!=='Retirada'}
function person(d){return field('Nome','name',d.name)+field('Celular com DDD','phone',d.phone,false,'tel')}
function addr(pickup=false){open('Entrega ou retirada','<form id="addressForm">'+addressFields({...address,method:pickup?'Retirada':address.method})+'</form>','<button class="primary full" type="submit" form="addressForm">Salvar preferência</button>');methodChange()}
function showProfile(){open('Meu perfil','<form id="profileForm">'+person(profile)+'<p class="muted">As preferências ficam neste navegador. Não é necessário criar uma conta para pedir.</p></form>','<button class="primary full" type="submit" form="profileForm">Salvar perfil</button>')}
function checkout(){if(!store.acceptingOrders){toast('A pizzaria está fechada para pedidos.');return}if(!cart.length)return;let d=checkoutData||{...address,...profile};open('Finalizar pedido','<form id="checkoutForm">'+addressFields(d)+'<h3>Seus dados</h3>'+person(d)+'<h3>Forma de pagamento</h3><div class="options">'+payKeys.map((k,i)=>'<label><input type="radio" name="payment" value="'+esc(k)+'" '+((payKeys.includes(d.payment)?d.payment:payKeys[0])===k?'checked':'')+' required><span>'+esc(paymentName(k))+'</span></label>').join('')+'</div><div id="cashChange">'+field('Troco para quanto? (opcional, em R$)','change',d.change,true,'number')+'</div>'+field('Cupom (opcional)','coupon',d.coupon,true)+(cart.some(i=>items[i.id].adultOnly)?'<label class="field ageCheck"><input type="checkbox" name="ageConfirmed" required '+(d.ageConfirmed?'checked':'')+'> Declaro ter 18 anos ou mais. A pizzaria poderá verificar a idade na entrega/retirada.</label>':'')+'<p class="muted">A pizzaria confirma o pagamento. Cartões e vales são pagos na entrega ou retirada. Não informe dados do cartão no site.</p><p class="muted">Seus dados serão enviados à pizzaria para preparar e entregar o pedido. '+button('privacy','Aviso de privacidade','','link')+'</p><div class="row total"><b>Subtotal</b><strong>'+money(total())+'</strong></div></form>','<button class="primary full" type="submit" form="checkoutForm">Revisar pedido</button>','bag');methodChange();paymentChange();let el=$('input[name=change]');el.min='0';el.step='0.01'}
function paymentChange(){if($('#cashChange')){$('#cashChange').hidden=$('input[name=payment]:checked')?.value!=='cash';$('input[name=change]').disabled=$('#cashChange').hidden}}
function requestBody(d){return {...d,expectedPaymentName:paymentName(d.payment),change:d.change?Math.round(Number(d.change)*100):0,cart:cart.map(i=>({...i})),coupon:d.coupon||'',ageConfirmed:d.ageConfirmed===true||d.ageConfirmed==='on'}}
async function review(d){const submit=$('button[form=checkoutForm]');if(submit)submit.disabled=true;try{quote=await api('/api/quote',requestBody(d));pendingRequest=await preparedRequest({...requestBody(d),expectedTotal:quote.total});if(!pendingRequest)return;open('Revisar pedido',quote.lines.map(i=>'<div class="cartRow"><div class="row"><b>'+i.qty+' × '+esc(i.name)+'</b><strong>'+money(i.total/100)+'</strong></div><p>'+esc(i.detail)+' '+esc(i.note)+'</p></div>').join('')+'<p>'+esc(d.method==='Entrega'?d.street+', '+d.number+' · '+d.district:store.address)+'</p><p>'+esc(quote.paymentLabel||paymentName(d.payment))+'</p><div class="row"><span>Subtotal</span>'+money(quote.subtotal/100)+'</div><div class="row"><span>Entrega</span>'+money(quote.fee/100)+'</div><div class="row"><span>Desconto</span>'+money(quote.discount/100)+'</div><div class="row total"><b>Total</b><strong>'+money(quote.total/100)+'</strong></div><p class="muted">Ao confirmar, o pedido será recebido pela pizzaria. Aguarde a aceitação.</p>',primary('send-order','Confirmar pedido · '+money(quote.total/100)),'checkout')}catch(e){
 if(e.status===409||e.message==='Forma de pagamento indisponível.'){
  try{await loadCatalog();if(store.acceptingOrders&&cart.length)checkout();else bag()}catch{}
 }
 toast(e.message);
}finally{if(submit)submit.disabled=false}}
async function sendOrder(b){
 if(!pendingRequest||b.disabled||sendingOrder)return;
 sendingOrder=true;b.disabled=true;b.textContent='Enviando…';
 const request=pendingRequest;
 save('pending-order',{fingerprint:pendingFingerprint,requestId:request.requestId,at:Date.now()});
 try{
  const o=await api('/api/orders',request);
  if(!orders.some(x=>x.id===o.id))orders.unshift({id:o.id,token:o.token,date:o.created,total:o.total,cart:structuredClone(request.cart)});
  save('orders',orders);forgetPending();cart=[];pendingRequest=null;checkoutData=null;draw();confirmation(o)
 }catch(e){
  if([400,409,422].includes(e.status)){forgetPending();pendingRequest=null;toast(e.message);try{await loadCatalog();bag()}catch{b.textContent='Revisar pedido';b.dataset.action='checkout';b.disabled=false}}
  else{toast('Não foi possível confirmar o pedido. Tente novamente com os mesmos dados para evitar duplicidade.');b.disabled=false;b.textContent='Tentar enviar novamente'}
 }finally{sendingOrder=false}
}

function confirmation(o){const link='/acompanhar#'+o.token;let body='<div class="successMark">✓</div><h3>Pedido '+esc(o.id)+' recebido!</h3><p>Aguarde a confirmação da pizzaria. Total: <b>'+money(o.total/100)+'</b>.</p><p>Guarde o código de acompanhamento.</p>';
if(o.awaitingPayment)body='<div id="pendingPix">'+pixPanel(o)+'</div>';
if(store.phone)body+='<p><a class="secondary full external" href="https://wa.me/'+esc(store.phone)+'?text='+encodeURIComponent('Olá! Gostaria de falar sobre o pedido '+o.id)+'" target="_blank" rel="noopener noreferrer">Falar com a pizzaria no WhatsApp</a></p>';
open(o.awaitingPayment?'Pagamento via Pix':'Pedido registrado',body,'<a class="'+(o.awaitingPayment?'secondary':'primary')+' full external" href="'+link+'">Acompanhar pedido</a>');
 if(o.awaitingPayment){
  const panel=$('#pendingPix');
  async function checkReceipt(){
   if(!tablet.open||!panel.isConnected)return;
   try{
    const updated=await api('/api/track',{token:o.token});
    if(!updated.awaitingPayment){
     panel.innerHTML=updated.paid?pixPanel(updated)+'<p>Pedido liberado para a pizzaria.</p>':'<h3>Pedido cancelado</h3><p>Não faça a transferência.</p>';
     return;
    }
   }catch{panel.innerHTML='<p class="notice">Não foi possível verificar o pagamento. Consulte o acompanhamento antes de pagar.</p>';setTimeout(checkReceipt,15000);return}
   setTimeout(checkReceipt,15000);
  }
  setTimeout(checkReceipt,15000);
 }
}
function showOrders(){open('Meus pedidos',orders.length?'<p class="muted">Pedidos registrados neste navegador. O acompanhamento mostra a situação atual.</p>'+orders.map((o,n)=>'<div class="cartRow"><div class="row"><b>'+esc(o.id)+'</b><strong>'+money(o.total/100)+'</strong></div><p>'+new Date(o.date).toLocaleString('pt-BR')+'</p><a href="/acompanhar#'+esc(o.token)+'" class="external secondary">Acompanhar</a> '+button('repeat','Pedir novamente',n,'link')+' '+button('delete-order','Ocultar',n,'link subtle')+'</div>').join(''):'<p class="empty">Nenhum pedido neste navegador.</p>',primary('close','Ver cardápio'))}
function privacy(){open('Privacidade','<p class="privacyText">'+esc(store.privacy||'O aviso de privacidade será informado pela pizzaria antes da abertura.')+'</p><p>Para pedidos, a loja recebe nome, telefone, endereço e dados do pedido. Favoritos, sacola, perfil salvo e links de pedidos ficam neste navegador.</p>'+primary('clear-local','Limpar preferências neste dispositivo'),checkoutData?'':primary('close','Fechar'),checkoutData?'checkout':'')}
function favorites(){const visible=fav.filter(id=>available(items[id]));open('Favoritos',visible.length?visible.map(id=>card(items[id])).join(''):'<p class="empty">Toque no coração para salvar seus sabores favoritos.</p>',primary('close','Ver cardápio'))}
let timer;function toast(text){const t=$('#toast');t.textContent=text;t.classList.add('visible');clearTimeout(timer);timer=setTimeout(()=>t.classList.remove('visible'),4000)}
tablet.addEventListener('cancel',e=>{if(sendingOrder)e.preventDefault()});
tablet.addEventListener('input',e=>{if(e.target.id==='note')draft.note=e.target.value});
tablet.addEventListener('change',e=>{let t=e.target;if(t.name==='method')methodChange();if(t.name==='payment')paymentChange();if(['border','choice'].includes(t.name)){draft[t.name]=Number(t.value);updateDraft()}if(['extra','milk'].includes(t.name)){draft.extra=Number(t.value)*(t.name==='extra'?5:1);draft.extraLabel=draft.extra?(t.name==='extra'?'Catupiry original':'Com leite'):'';updateDraft()}});
tablet.addEventListener('submit',e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));if(e.target.id==='profileForm'){profile=d;save('profile',d);tablet.close();toast('Perfil salvo')}if(e.target.id==='addressForm'){address=d;if(checkoutData)Object.assign(checkoutData,d);save('address',d);tablet.close();draw()}if(e.target.id==='checkoutForm'){checkoutData=d;review(d)}});
document.addEventListener('click',e=>{if(sendingOrder)return;const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action,id=b.dataset.id,n=Number(id);switch(a){
case 'top':tablet.close();$('#query').value='';draw();window.scrollTo({top:0,behavior:'smooth'});break;
case 'category':if(tablet.open)tablet.close();activeCategory=id;$('#query').value='';draw();document.getElementById(key(id))?.scrollIntoView({behavior:'smooth',block:'start'});break;
case 'more':open('Categorias',cats.map(c=>button('category',c,c,'rowLink')).join(''));break;
case 'prev':case 'next':$('.carousel').scrollBy({left:a==='prev'?-300:300,behavior:'smooth'});break;
case 'info':showStoreInfo();break;
case 'privacy':if($('#checkoutForm'))checkoutData=Object.fromEntries(new FormData($('#checkoutForm')));privacy();break;case 'clear-local':if(confirm('Limpar sacola, favoritos, perfil e links de pedidos neste navegador?')){for(const k of ['cart','fav','profile','address','orders','pending-order'])localStorage.removeItem('eskala-v2-'+k);location.reload()}break;
case 'close':tablet.close();break;case 'address':addr();break;case 'pickup':addr(true);break;case 'profile':showProfile();break;case 'orders':showOrders();break;case 'favorites':favorites();break;
case 'like':fav=fav.includes(n)?fav.filter(i=>i!==n):[...fav,n];save('fav',fav);b.textContent=fav.includes(n)?'♥':'♡';b.setAttribute('aria-label',fav.includes(n)?'Remover dos favoritos':'Adicionar aos favoritos');b.setAttribute('aria-pressed',String(fav.includes(n)));document.querySelectorAll('.like[data-id="'+n+'"]').forEach(x=>{x.textContent=b.textContent;x.setAttribute('aria-label',b.getAttribute('aria-label'));x.setAttribute('aria-pressed',b.getAttribute('aria-pressed'))});break;
case 'product':choose(n);break;case 'size':draft.size=id;if(id==='grande'&&items[draft.id].type==='d')draft.border=0;product(true);break;case 'flavors':flavors(0,true);break;case 'pick':flavors(Number.isFinite(n)?n:0);break;case 'back-product':product();break;case 'select':{let [slot,f]=id.split('-').map(Number);draft.flavors[slot]=f;product();break}case 'drop':draft.flavors.splice(n,1);product(true);break;
case 'add':{const p=items[draft.id];if(p.type&&draft.flavors.some(i=>list(p)[i]?.[7]?.custom)){const selected=draft.note.split(',').map(x=>norm(x.trim())).filter(Boolean);if(selected.length!==5||new Set(selected).size!==5||selected.some(x=>/camarao|file\s*mignon|contra[\s-]*file|bufala/.test(x))){toast('Informe 5 ingredientes diferentes permitidos, separados por vírgula.');break}}}if(editing>=0){cart[editing]=draft;draw();bag()}else{cart.push(draft);tablet.close();draw();toast('Item adicionado à sacola')}break;
case 'bag':bag();break;case 'edit':choose(cart[n].id,n);break;case 'remove':cart.splice(n,1);draw();bag();break;
case 'increase':case 'decrease':{let i=id==='draft'?draft:cart[n];i.qty=Math.min(99,i.qty+(a==='increase'?1:-1));if(id==='draft'){i.qty=Math.max(1,i.qty);updateDraft()}else{if(i.qty<1)cart.splice(n,1);draw();bag()}break}
case 'checkout':checkout();break;case 'copy':navigator.clipboard.writeText($('#message').textContent).then(()=>toast('Resumo copiado')).catch(()=>toast('Selecione o texto para copiar'));break;
case 'send-order':sendOrder(b);break;
case 'repeat':{const prior=structuredClone(orders[n].cart),valid=prior.filter(availableLine);cart.push(...valid);draw();bag();if(valid.length!==prior.length)toast('Alguns itens não estão mais disponíveis no cardápio.');break;}case 'delete-order':orders.splice(n,1);save('orders',orders);showOrders();break;
}});
$('#query').addEventListener('input',()=>{draw();if($('#query').value)$('#menu').scrollIntoView({behavior:'instant'})});
loadCatalog().catch(e=>{$('#menu').innerHTML='<p class="notice">Não foi possível carregar o cardápio. Atualize a página.</p>';console.error(e)});

let catalogRefreshing=false;
async function refreshCatalog(){if(catalogRefreshing||document.hidden||tablet.open||sendingOrder)return;catalogRefreshing=true;try{await loadCatalog()}catch(e){console.warn('Atualização do cardápio indisponível',e)}finally{catalogRefreshing=false}}
setInterval(refreshCatalog,5000);
window.addEventListener('focus',refreshCatalog);
document.addEventListener('visibilitychange',refreshCatalog);
window.addEventListener('storage',e=>{if(e.key==='delfiore-menu-updated')refreshCatalog()});
