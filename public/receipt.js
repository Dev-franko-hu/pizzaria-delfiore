// Coordinates and font sizes in points. Both the browser and the USB connector
// render these same lines. Only printable order fields enter the document.
globalThis.delfioreReceipt = function(o,store,kind='order',retry=false){
 const width=198, rows=[];
 const clean=s=>String(s??'').normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
 const price=v=>(Number(v||0)/100).toFixed(2).replace('.',',');
 const stamp=new Date(o.created).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',','');
 // Arial advance widths in thousandths of an em. Allow extra space for printer rounding.
 const advances=[278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
 function measure(text,size){
  let n=0;
  for(const ch of text.normalize('NFD').replace(/[\u0300-\u036f]/g,''))n+=advances[ch.codePointAt(0)-32]||1050;
  return n*size/1000;
 }
 function wrap(value,space,size){
  const lines=[];let line='';
  for(const word of clean(value).split(' ')){
   if(line&&measure(line+' '+word,size)>space-2){lines.push(line);line=''}
   if(line)line+=' ';
   for(const ch of word){
    if(line&&measure(line+ch,size)>space-2){lines.push(line);line=''}
    line+=ch;
   }
  }
  if(line)lines.push(line);
  return lines;
 }
 const cell=(text,x,size,right=false)=>({text:clean(text),x,size,right});
 const row=(height,...cells)=>rows.push({height,cells});
 const rule=()=>rows.push({height:7,cells:[],rule:true});
 function text(value,x=0,size=8.6){
  for(const part of wrap(value,width-x,size))row(size+2.5,cell(part,x,size));
 }
 function pair(label,value,size=8.6,rightSize=size,dots=false){
  const v=clean(value),left=clean(label),start=width-measure(v,rightSize);
  const end=measure(left,size);
  if(start<end+5){
   text(left,0,size);
   for(const part of wrap(v,width,rightSize))row(rightSize+2.5,cell(part,width,rightSize,true));
   return;
  }
  row(Math.max(size,rightSize)+3,cell(left,0,size),cell(v,width,rightSize,true));
  if(dots&&start-end>12)rows[rows.length-1].dots=[end+4,start-4];
 }
 pair(clean(store||'Pizzaria Delfiore').toUpperCase(),stamp,10.4,8.2);
 rule();
 if(kind==='test'){
  text('COMANDA DE TESTE',0,12);
  text('SEM PEDIDO REAL • NÃO PREPARAR');
  pair('| ESQUERDA','DIREITA |');
  text('Ação • Café • Balcão • ½ pizza');
  rule();pair('TOTAL DE TESTE','R$ 0,00',11);
 }else if(kind==='cancel'){
  text('PEDIDO CANCELADO',0,13);text('#'+o.id,0,12);
  text('NÃO PREPARAR / NÃO ENTREGAR',0,10);rule();
 }else{
  if(kind==='reprint')text('REIMPRESSÃO • SEGUNDA VIA',0,11);
  if(retry)text('REENVIO • CONFERIR DUPLICIDADE',0,10);
  const method=clean(o.method).toUpperCase();
  pair('PEDIDO #'+o.id,method+(o.table?(method==='MESA'?' ':' • MESA ')+o.table:''),11.5,10.8);
  pair('Cliente: '+(o.customer?.name||'Balcão'),o.origin||'Site');
  if(o.customer?.phone)text('Tel: '+o.customer.phone);
  if(o.address){
   const a=o.address;
   text([a.street,a.number].filter(Boolean).join(', '));
   text([a.district,a.city,a.cep].filter(Boolean).join(' • '));
   if(a.extra)text('Compl.: '+a.extra);
   if(a.reference)text('Ref.: '+a.reference);
  }
  rule();row(10,cell('QTD',0,8),cell('ITEM',21,8),cell('VALOR R$',width,8,true));rule();
  for(const [index,l] of o.lines.entries()){
   const [name,...details]=clean(l.name).split(' · ');
   const value=price(l.total);
   const title=wrap(name.toUpperCase(),width-27-measure(value,9.5),9.5);
   if(index)row(4);
   row(12,cell(l.qty,3,9.5),cell(title.shift()||'',21,9.5),cell(value,width,9.5,true));
   for(const line of title)row(12,cell(line,21,9.5));
   if(details.length){
    const flavors=details.join(' · ').split(' / ');
    for(const flavor of flavors)text((flavors.length>1?'1/'+flavors.length+' ':'')+flavor,21);
   }
   if(l.detail)text(l.detail,21);
   if(l.note)text('OBS: '+clean(l.note).toUpperCase(),21);
  }
  if(o.orderNote){rule();text('OBS GERAL: '+clean(o.orderNote).toUpperCase())}
  rule();
  if(o.fee||o.discount)pair('Subtotal',price(o.subtotal),8.6,8.6,true);
  if(o.fee||o.method==='Entrega')pair('Entrega',price(o.fee),8.6,8.6,true);
  if(o.discount)pair('Desconto','−'+price(o.discount),8.6,8.6,true);
  pair('Valor do pedido',price(o.total),8.6,8.6,true);
  const methods={cash:'Dinheiro',pix:'Pix manual','card-credit':'Cartão de crédito','card-debit':'Cartão de débito'};
  pair('Pagamento',o.paymentLabel||methods[o.payment]||o.payment,8.6,8.6,true);
  if(o.change){
   pair('Troco para',price(o.change),8.6,8.6,true);
   if(o.change>=o.total)pair('Devolver',price(o.change-o.total),8.6,8.6,true);
  }
  row(3);
  pair(o.paid?'TOTAL RECEBIDO':'TOTAL A RECEBER','R$ '+price(o.total),11.7,12.5);
  rule();
 }
 return {version:1,width,rows};
};
