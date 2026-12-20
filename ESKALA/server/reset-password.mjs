import {randomBytes,scryptSync} from 'node:crypto';
import {ensureInitialized,tx,write,run,event,closeDatabase} from './database.mjs';
try{
 await ensureInitialized();
 const password=randomBytes(18).toString('base64url')+'!Aa7',salt=randomBytes(16).toString('hex'),hash=scryptSync(password,salt,64).toString('hex');
 await tx(async()=>{await write('password',{salt,hash});await run('DELETE FROM sessions');await event('senha redefinida offline')});
 console.log('Senha redefinida. Todas as sessões foram encerradas.\nNova senha: '+password+'\nGuarde-a em um gerenciador de senhas.');
}catch(e){console.error('Falha na redefinição:',e.message);process.exitCode=1}finally{closeDatabase()}
