import {createApp} from '../lib/app.js';
const app=createApp(process.env);
export default async function handler(req,res) {
  let body=req.body??{};
  try {
    if(typeof body==='string')body=JSON.parse(body||'{}');
    if(Buffer.byteLength(JSON.stringify(body))>512*1024) {res.statusCode=413;res.end(JSON.stringify({error:'Corpo da requisição muito grande'}));return;}
  } catch {res.statusCode=400;res.end(JSON.stringify({error:'JSON inválido'}));return;}
  const path=new URL(req.url,'https://local.invalid').pathname;
  const result=await app({path,method:req.method,headers:req.headers,body,ip:req.headers['x-vercel-forwarded-for']??req.headers['x-forwarded-for']??req.socket?.remoteAddress});
  res.statusCode=result.status;
  for(const [key,value] of Object.entries(result.headers))res.setHeader(key,value);
  res.end(JSON.stringify(result.body));
}
