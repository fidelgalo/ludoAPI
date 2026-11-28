// Somente desenvolvimento e QA; não é necessário executar isto para usar a aplicação hospedada.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import handler from '../api/index.js';
const files={'/':'index.html','/app.js':'app.js','/plain.css':'plain.css'};
http.createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/')){
    let body='';for await(const chunk of req){body+=chunk;if(body.length>512*1024){res.statusCode=413;res.end();return;}}
    req.body=body;return handler(req,res);
  }
  const file=files[path];if(!file){res.statusCode=404;res.end('Não encontrado');return;}
  res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css':'text/html; charset=utf-8');
  res.end(await readFile(new URL('../public/'+file,import.meta.url)));
}).listen(8766,'127.0.0.1',()=>console.log('Preview de QA: http://127.0.0.1:8766'));
