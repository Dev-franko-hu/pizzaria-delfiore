import {existsSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
if(existsSync('.env')){console.log('O arquivo .env já existe. Ele não foi alterado.');process.exit(0)}
const password=randomBytes(18).toString('base64url')+'!Aa7';
writeFileSync('.env',`ADMIN_PASSWORD=${password}\nDATA_DIR=./data\nPORT=3000\nHOST=127.0.0.1\nNODE_ENV=development\n`,{mode:0o600,flag:'wx'});
console.log('Configuração local criada. Guarde esta senha em um gerenciador de senhas.\nSenha administrativa inicial: '+password+'\nExecute npm start e acesse http://localhost:3000/admin\nNunca envie o arquivo .env ao GitHub ou a terceiros.');
