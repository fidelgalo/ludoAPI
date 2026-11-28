import {hashPassword} from '../lib/security.js';
import {stdin,stdout} from 'node:process';
stdout.write('Digite a senha (entrada oculta): ');
if(!stdin.isTTY)throw new Error('Use um terminal interativo para gerar o hash sem registrar a senha');
stdin.setRawMode(true);stdin.setEncoding('utf8');stdin.resume();
let password='';
stdin.on('data',chunk=>{
  for(const char of chunk) {
    if(char==='\u0003'){stdin.setRawMode(false);process.exit(1);}
    if(char==='\r'||char==='\n'){
      stdin.setRawMode(false);stdin.pause();
      if(password.length<12){stdout.write('\nUse pelo menos 12 caracteres.\n');process.exitCode=1;return;}
      stdout.write('\n'+hashPassword(password)+'\n');return;
    }
    if(char==='\u007f'||char==='\b')password=password.slice(0,-1);else password+=char;
  }
});
