import QRCode from 'qrcode';

const reject=message=>{throw Object.assign(new Error(message),{status:400})};
const compact=s=>s.trim().replace(/\s+/g,' ');
const plain=s=>compact(s).normalize('NFD').replace(/\p{M}/gu,'').toUpperCase();
const merchant=(s,max)=>compact(plain(s).replace(/[^A-Z0-9 .-]/g,' ')).slice(0,max).trim();
function validCnpj(key){
 if(!/^\d{14}$/.test(key)||/^(\d)\1+$/.test(key))return false;
 for(const size of [12,13]){
  let sum=0;
  for(let i=0;i<size;i++)sum+=Number(key[i])*((size-1-i)%8+2);
  const remainder=sum%11;
  if(Number(key[size])!==(remainder<2?0:11-remainder))return false;
 }
 return true;
}
export const pixBlocked=row=>row.payment==='pix'&&!row.paid;
export const pixReady=s=>!!s.pixVerifiedAt&&validCnpj(s.pixKey)&&!!s.pixName&&!!s.pixCity;
export function configurePix(previous,next,body){
 const city=body.pixCity??previous.pixCity??next.city;
 if(typeof city!=='string'||city.length>100)reject('Informe a cidade do recebedor.');
 next.pixCity=compact(city);
 next.pixName=compact(next.pixName);
 if(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(next.pixKey))next.pixKey=next.pixKey.replace(/\D/g,'');
 const unchanged=pixReady(previous)&&['pixKey','pixName','pixCity'].every(k=>next[k]===previous[k]);
 next.pixVerifiedAt=unchanged?previous.pixVerifiedAt:null;
 if(!next.payments.includes('pix'))return;
 if(!validCnpj(next.pixKey))reject('Confira o CNPJ da chave Pix ou desative o Pix.');
 if(!/[A-Z]{2}/.test(merchant(next.pixName,25))||!/[A-Z]{2}/.test(merchant(next.pixCity,15)))reject('Preencha o titular e a cidade do Pix.');
 if(unchanged)return;
 if(body.pixChecked!==true||typeof body.pixHolderCheck!=='string'||plain(body.pixHolderCheck)!==plain(next.pixName))
  reject('Confira o titular no aplicativo do banco e digite o nome exibido antes de ativar o Pix.');
 next.pixVerifiedAt=new Date().toISOString();
}

// BR Code estático: todos os campos são ASCII. O CRC cobre também o literal 6304.
const field=(tag,value)=>tag+String(value.length).padStart(2,'0')+value;
function crc16(text){
 let crc=0xffff;
 for(const c of Buffer.from(text,'ascii')){
  crc^=c<<8;
  for(let bit=0;bit<8;bit++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
 }
 return crc.toString(16).toUpperCase().padStart(4,'0');
}
export function pixCode(s,id,total){
 if(!pixReady(s)||!Number.isSafeInteger(total)||total<=0||!/^[A-Za-z0-9]{1,25}$/.test(id))reject('Dados inválidos para gerar o Pix.');
 const amount=Math.floor(total/100)+'.'+String(total%100).padStart(2,'0');
 const raw='000201'+field('26',field('00','br.gov.bcb.pix')+field('01',s.pixKey))+
  '520400005303986'+field('54',amount)+'5802BR'+field('59',merchant(s.pixName,25))+
  field('60',merchant(s.pixCity.replace(/\s*\([^)]*\)\s*$/,''),15))+field('62',field('05',id))+'6304';
 return raw+crc16(raw);
}
export async function withPixImage(order){
 if(order.awaitingPayment&&order.pixCode)
  order.pixQr=await QRCode.toDataURL(order.pixCode,{errorCorrectionLevel:'M',margin:4,scale:6});
 return order;
}
