/* Local print connector — Node.js 24, no external packages.
   preview only claims test jobs. Windows / network printing must be explicitly configured. */
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import net from 'node:net';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url)),sleep=ms=>new Promise(r=>setTimeout(r,ms));
export function validateConfig(c){
 const u=new URL(c.site);
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('Informe a URL HTTPS do site, sem caminho ou parâmetros.');
 if(typeof c.token!=='string'||!/^[0-9a-f]{64}$/.test(c.token))throw Error('A chave precisa ser gerada no painel Comandas.');
 if(!['preview','windows','network'].includes(c.mode))throw Error('Modo inválido: escolha preview, windows ou network.');
 if(c.mode==='windows'&&(process.platform!=='win32'||typeof c.printerName!=='string'||!c.printerName.trim()))throw Error('O modo windows requer Windows e o nome exato da impressora instalada.');
 if(c.mode==='network'&&(typeof c.printerHost!=='string'||!c.printerHost.trim()||!Number.isInteger(c.printerPort)||c.printerPort<1||c.printerPort>65535))throw Error('Informe o IP/nome e a porta da impressora de rede.');
 const columns=c.columns??48;if(![32,42,48].includes(columns))throw Error('Use 32, 42 ou 48 colunas.');
 return {...c,site:u.origin,columns,pollSeconds:Math.max(3,Math.min(30,Number(c.pollSeconds)||5)),previewDirectory:path.resolve(c.previewDirectory||path.join(here,'testes'))};
}
export function wrapText(text,width){
 const lines=[];
 for(const raw of String(text).split(/\r?\n/)){
  let line=raw.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trimEnd();
  while(line.length>width){let n=line.lastIndexOf(' ',width);if(n<=0)n=width;lines.push(line.slice(0,n));line=line.slice(n).trimStart()}lines.push(line);
 }
 return lines.join('\n');
}
export function escposBytes(text,columns,cut=false){
 // Neutral ASCII avoids unknown ESC/POS code-page problems; no user-controlled escape commands.
 const ascii=text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e\n]/g,'?').replace(/\r/g,'');
 const payload=Buffer.from(wrapText(ascii,columns)+'\n\n\n','ascii');
 return Buffer.concat([Buffer.from([0x1b,0x40]),payload,...(cut?[Buffer.from([0x1d,0x56,0x00])]:[])]);
}
async function networkPrint(c,text){
 const bytes=escposBytes(text,c.columns,c.cut===true);
 await new Promise((resolve,reject)=>{
  let finished=false;
  const sock=net.createConnection({host:c.printerHost,port:c.printerPort});
  const settle=e=>{if(finished)return;finished=true;sock.destroy();e?reject(e):resolve()};
  sock.setTimeout(10000,()=>settle(Error('Tempo de conexão excedido.')));
  sock.once('error',settle);sock.once('connect',()=>sock.end(bytes,()=>settle()));
 });
}
async function windowsPrint(c,text,layout){
 const folder=await mkdtemp(path.join(tmpdir(),'delfiore-print-')),file=path.join(folder,layout?.version===1?'comanda.json':'comanda.txt');
 try{
  await writeFile(file,'\ufeff'+(layout?.version===1?JSON.stringify(layout):wrapText(text,c.columns)),'utf8');
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(here,'print-windows.ps1'),'-PrinterName',c.printerName,'-ReceiptPath',file,'-Columns',String(c.columns)],{timeout:55000,windowsHide:true});
 }finally{await rm(folder,{recursive:true,force:true})}
}
export async function sendToDevice(c,j){
 if(!j||typeof j.text!=='string'||typeof j.id!=='string'||!/^\d{13}-[0-9a-f]{20}$/.test(j.id)||j.text.length>100000)throw Error('Comanda recebida inválida.');
 if(c.mode==='preview'){
  if(j.kind!=='test')throw Error('O modo preview nunca imprime pedidos reais.');
  await mkdir(c.previewDirectory,{recursive:true});
  await writeFile(path.join(c.previewDirectory,j.id+'.txt'),wrapText(j.text,c.columns),'utf8');return 'simulated';
 }
 if(c.mode==='windows')await windowsPrint(c,j.text,j.layout);
 else if(c.mode==='network')await networkPrint(c,j.text);
 else throw Error('Modo desconhecido.');
 return 'sent';
}
async function api(c,route,body){
 const r=await fetch(c.site+'/api/print/'+route,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+c.token},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 let json;try{json=await r.json()}catch{throw Error('Resposta inválida do servidor.')}
 if(!r.ok)throw Object.assign(Error(json.error||'Falha na API.'),{status:r.status});return json;
}
export async function runOnce(c,{wait=sleep}={}){
 const response=await api(c,'claim',{testOnly:c.mode==='preview'});
 if(!response.job)return {status:'idle'};
 const j=response.job;let status,error;
 try{status=await sendToDevice(c,j)}catch(e){status='needs_review';error='Falha no conector: '+(e.code||e.message||'Verifique o dispositivo').replace(/[\r\n]/g,' ').slice(0,140)}
 // Retry only the acknowledgement, never the physical print operation.
 const acknowledgement={id:j.id,lease:j.lease,status,error};
 for(let i=0;i<4;i++){
  try{await api(c,'ack',acknowledgement);return {id:j.id,status}}
  catch(e){if(e.status===401||e.status===409||i===3)throw Error('Comanda '+j.id+' sem confirmação. Confira a fila e o dispositivo antes de reenviar.');await wait(1200*(i+1))}
 }
}
async function main(){
 const file=process.argv[2]||path.join(here,'config.local.json'),c=validateConfig(JSON.parse(await readFile(file,'utf8')));
 console.log('Delfiore — conector local '+c.mode+'. Pressione Ctrl+C para encerrar.');
 if(c.mode==='preview')console.log('SIMULAÇÃO: apenas testes serão recebidos. Nenhum pedido real será impresso.');
 let stopped=false;process.on('SIGINT',()=>{stopped=true});process.on('SIGTERM',()=>{stopped=true});
 while(!stopped){
  try{const result=await runOnce(c);if(result.status!=='idle')console.log(new Date().toISOString(),result.id,result.status)}
  catch(e){console.error('Conector: '+e.message);if(e.status===401)break}
  if(!stopped)await sleep(c.pollSeconds*1000);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1});
