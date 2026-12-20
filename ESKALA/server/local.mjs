import {startLocal} from './index.mjs';
startLocal().catch(e=>{console.error('Inicialização:',e.message);process.exitCode=1});
