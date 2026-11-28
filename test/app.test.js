import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../lib/app.js';
import {initialState,setLocal,setRemote,effective,conflicts} from '../lib/store.js';
import {hashPassword,signSession,readSession} from '../lib/security.js';
import {operations,validateParams,validateBody} from '../lib/contract.js';
import {startSync,stepSync} from '../lib/sync.js';
import {localQuery} from '../lib/local.js';
import {Ludopedia} from '../lib/ludopedia.js';

class MemoryStore {
  constructor(state=initialState()){this.state=state;this.attempts=0;}
  async load(){return {revision:0,state:structuredClone(this.state)};}
  async change(fn){const draft=structuredClone(this.state);const result=await fn(draft);this.state=draft;return structuredClone(result);}
  async allowLogin(){return ++this.attempts<=20;}
}
const env={APP_ORIGIN:'https://test.invalid',ADMIN_NICK:'dono',ADMIN_PASSWORD_HASH:hashPassword('admin-password-123'),GUEST_PASSWORD_HASH:hashPassword('guest-password-123'),SESSION_SECRET:'x'.repeat(64),SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'service-secret',LUDOPEDIA_ACCESS_TOKEN:'ludo-secret'};
function headers(role='admin') {const token=signSession({role,nick:role==='admin'?'dono':'visitante'},env.SESSION_SECRET);return {origin:env.APP_ORIGIN,cookie:`ludo_session=${token}`,'x-csrf-token':readSession(token,env.SESSION_SECRET).csrf};}
const result=data=>({ok:true,status:200,data,rawText:JSON.stringify(data)});
function fixture(){const state=initialState();state.me={id_usuario:42,usuario:'dono'};setRemote(state,'colecao',1,{id_jogo:1,fl_tem:1,comentario:'remoto',vl_nota:7,tags:[]});return {state,store:new MemoryStore(state)};}
const mutation=(data,target='database')=>({operation:'saveColecao',data,params:{},target,requestId:randomUUID()});

test('contrato mantém as 24 operações e exclui loja e pedidos',()=>{
  assert.equal(operations.length,24);assert.ok(operations.every(o=>!/(produtos|pedidos)/.test(o.path)));
  assert.throws(()=>validateParams(operations.find(o=>o.key==='jogos'),{id_mecanica:1}),/não documentado/);
  assert.throws(()=>validateParams(operations.find(o=>o.key==='partidas'),{dt_ini:'2026-02-30'}),/Data inválida/);
  assert.throws(()=>validateParams(operations.find(o=>o.key==='jogos'),{rows:'201'}),/Número inválido/);
});
test('senha, assinatura, expiração e sessão adulterada',()=>{
  const token=signSession({role:'admin',nick:'dono'},env.SESSION_SECRET);
  assert.equal(readSession(token,env.SESSION_SECRET).role,'admin');
  assert.equal(readSession(token+'x',env.SESSION_SECRET),null);
  assert.equal(readSession(token,'outro-segredo'),null);
  assert.equal(readSession('bad',env.SESSION_SECRET),null);
});
test('convidado não pode escrever em nenhum destino, mesmo chamando API diretamente',async()=>{
  const {store}=fixture();let called=false;
  const app=createApp(env,{store,ludo:{request:async()=>{called=true;}}});
  for(const target of ['database','ludopedia','both']) {
    const response=await app({path:'/api/mutate',method:'POST',headers:headers('guest'),body:mutation({id_jogo:1,comentario:'invasão'},target)});
    assert.equal(response.status,403);
  }
  assert.equal(called,false);assert.equal(store.state.records.colecao[1].remote.comentario,'remoto');
});
test('CSRF e origens diferentes são bloqueados antes de alterar dados',async()=>{
  const {store}=fixture();const app=createApp(env,{store,ludo:{}});
  for(const h of [{...headers(),origin:'https://evil.invalid'},{...headers(),'x-csrf-token':'bad'}])assert.equal((await app({path:'/api/mutate',method:'POST',headers:h,body:mutation({id_jogo:1})})).status,403);
});
test('login administrador e convidado; convidado não pode usar o nick reservado',async()=>{
  const {store}=fixture();const app=createApp(env,{store,ludo:{}});
  for(const body of [{role:'admin',nick:'dono',password:'admin-password-123'},{role:'guest',nick:'amigo',password:'guest-password-123'}]) {
    const response=await app({path:'/api/login',method:'POST',headers:{origin:env.APP_ORIGIN},body});
    assert.equal(response.status,200);assert.match(response.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);
    assert.equal(response.body.sync.status,'running');assert.ok(!JSON.stringify(response.body).includes('secret'));
  }
  assert.equal((await app({path:'/api/login',method:'POST',headers:{origin:env.APP_ORIGIN},body:{role:'guest',nick:'dono',password:'guest-password-123'}})).status,401);
});
test('alteração local não chama Ludopedia e preserva divergência após atualizar cópia remota',async()=>{
  const {store}=fixture();let calls=0;const app=createApp(env,{store,ludo:{request:async()=>{calls++;}}});
  const response=await app({path:'/api/mutate',method:'POST',headers:headers(),body:mutation({id_jogo:1,comentario:'local'})});
  assert.equal(response.body.ok,true);assert.equal(calls,0);
  setRemote(store.state,'colecao',1,{id_jogo:1,fl_tem:1,comentario:'nova versão remota'});
  assert.equal(effective(store.state.records.colecao[1]).comentario,'local');assert.deepEqual(conflicts(store.state.records.colecao[1]),['comentario']);
});
test('somente Ludopedia usa estado remoto atual, sem vazar overrides locais',async()=>{
  const {store}=fixture();setLocal(store.state,'colecao',1,{comentario_privado:'só no meu banco'});
  const calls=[];
  const ludo={request:async(operation,params,body)=>{calls.push({operation,params,body});return result(operation.key==='item'?{id_jogo:1,fl_tem:1,comentario:'estado atual',comentario_privado:'original'}:{id_jogo:1,...body});}};
  const app=createApp(env,{store,ludo});const before=structuredClone(store.state.records);
  const response=await app({path:'/api/mutate',method:'POST',headers:headers(),body:mutation({id_jogo:1,vl_nota:9},'ludopedia')});
  assert.equal(response.body.ok,true);assert.equal(calls[1].body.comentario_privado,'original');assert.deepEqual(store.state.records,before);
});
test('editar coleção aceita os campos null realmente retornados pela Ludopedia',async()=>{
  const {store}=fixture();let saved;
  const current={id_jogo:1,fl_tem:1,fl_quer:null,fl_teve:null,fl_jogou:null,comentario:null,comentario_privado:null,vl_nota:null,vl_custo:0,tags:[]};
  const app=createApp(env,{store,ludo:{request:async(operation,params,body)=>{
    if(operation.key==='item')return result(current);
    saved=body;return result(body);
  }}});
  const response=await app({path:'/api/mutate',method:'POST',headers:headers(),body:mutation({id_jogo:1,vl_nota:9},'both')});
  assert.equal(response.body.ok,true);assert.equal(saved.vl_nota,9);assert.equal(saved.fl_tem,1);assert.equal(saved.fl_jogou,0);assert.equal(saved.comentario,'');assert.equal(current.fl_jogou,null);
});
test('ambos grava remoto antes do banco e preserva outros overrides',async()=>{
  const {store}=fixture();setLocal(store.state,'colecao',1,{comentario:'manter local',vl_nota:8});
  const app=createApp(env,{store,ludo:{request:async(operation,params,body)=>result(operation.key==='item'?{id_jogo:1,comentario:'remoto',fl_tem:1,vl_nota:7}:body)}});
  const response=await app({path:'/api/mutate',method:'POST',headers:headers(),body:mutation({id_jogo:1,vl_nota:9},'both')});
  assert.equal(response.body.ok,true);const row=store.state.records.colecao[1];assert.equal(row.remote.vl_nota,9);assert.equal(effective(row).comentario,'manter local');assert.ok(!Object.hasOwn(row.local,'vl_nota'));
});
test('falha remota não grava no banco; mesma requestId não repete operação',async()=>{
  const {store}=fixture();let writes=0;
  const app=createApp(env,{store,ludo:{request:async(operation)=>{if(operation.key==='item')return result({id_jogo:1});writes++;return {ok:false,status:400,data:{error:'inválido'},rawText:'{"error":"inválido"}'};}}});
  const body=mutation({id_jogo:1,vl_nota:9},'both');
  const first=await app({path:'/api/mutate',method:'POST',headers:headers(),body});const second=await app({path:'/api/mutate',method:'POST',headers:headers(),body});
  assert.equal(first.body.ok,false);assert.equal(second.body.ok,false);assert.equal(writes,1);assert.equal(store.state.records.colecao[1].remote.vl_nota,7);
});
test('gravação remota sem ID em criação reporta sucesso parcial e não repete',async()=>{
  const {store}=fixture();let writes=0;const app=createApp(env,{store,ludo:{request:async()=>{writes++;return result({});}}});
  const body={operation:'saveTag',data:{id_usuario_tag:0,nm_tag:'nova'},params:{},target:'both',requestId:randomUUID()};
  const response=await app({path:'/api/mutate',method:'POST',headers:headers(),body});
  assert.equal(response.status,207);assert.equal(response.body.partial,true);assert.deepEqual(store.state.records.tags,{});
  await app({path:'/api/mutate',method:'POST',headers:headers(),body});assert.equal(writes,1);
});
test('sincronização pagina todas as listas, preserva locais e só atualiza jogos vinculados',async()=>{
  const {store}=fixture();setLocal(store.state,'colecao',1,{comentario:'local'});
  setRemote(store.state,'jogos',999,{id_jogo:999,nm_jogo:'pesquisado anteriormente'});
  const calls=[];const ludo={request:async(operation,p)=>{
    calls.push([operation.key,p]);
    if(operation.key==='me')return result({id_usuario:42});
    if(operation.key==='jogo')return result({id_jogo:Number(p.id_jogo),nm_jogo:'Jogo',tp_jogo:'b'});
    if(operation.key==='colecao')return result({colecao:p.lista==='colecao'?[{id_jogo:1,fl_tem:1,comentario:'outro remoto'}]:[],total:p.lista==='colecao'?1:0});
    return result({[operation.key]:[],total:0});
  }};
  await startSync(store);let sync;do{sync=await stepSync(store,ludo);}while(sync.status==='running');
  assert.equal(sync.status,'complete');assert.equal(calls.filter(([key])=>key==='colecao').length,7);
  assert.deepEqual(calls.filter(([key])=>key==='jogo').map(([,p])=>p.id_jogo),['1']);
  assert.equal(effective(store.state.records.colecao[1]).comentario,'local');assert.deepEqual(conflicts(store.state.records.colecao[1]),['comentario']);
});
test('resposta malformada interrompe sync e conserva snapshot anterior',async()=>{
  const {store}=fixture();const before=structuredClone(store.state.records);
  await startSync(store);await stepSync(store,{request:async()=>result({id_usuario:42})});
  const sync=await stepSync(store,{request:async()=>result({erro:'não é lista'})});
  assert.equal(sync.status,'failed');assert.deepEqual(store.state.records,before);
});
test('sincronização busca páginas seguintes e só troca o snapshot no fim',async()=>{
  const {store}=fixture();let page2=false;
  const ludo={request:async(operation,p)=>{
    if(operation.key==='me')return result({id_usuario:42});
    if(operation.key==='jogo')return result({id_jogo:Number(p.id_jogo)});
    if(operation.key==='tags'){
      if(p.page==='2'){page2=true;return result({tags:[{id_usuario_tag:201,nm_tag:'Última'}],total:201});}
      return result({tags:Array.from({length:200},(_,i)=>({id_usuario_tag:i+1,nm_tag:String(i+1)})),total:201});
    }
    if(operation.key==='colecao')return result({colecao:[],total:0});
    return result({partidas:[],total:0});
  }};
  await startSync(store);await stepSync(store,ludo);
  assert.equal(store.state.records.colecao[1].remote.fl_tem,1);
  let sync;do{sync=await stepSync(store,ludo);}while(sync.status==='running');
  assert.equal(page2,true);assert.equal(Object.keys(store.state.records.tags).length,201);
  assert.equal(effective(store.state.records.colecao[1]),null);
});
test('conflitos não são inventados para novos registros locais ou campos ausentes',()=>{
  const state=initialState();setLocal(state,'tags',-1,{id_usuario_tag:-1,nm_tag:'só local'});
  assert.deepEqual(conflicts(state.records.tags[-1]),[]);
  setRemote(state,'colecao',1,{id_jogo:1});setLocal(state,'colecao',1,{comentario_privado:'local'});
  setRemote(state,'colecao',1,{id_jogo:1});assert.deepEqual(conflicts(state.records.colecao[1]),[]);
});
test('login pode usar senhas nos segredos da hospedagem sem utilitário local',async()=>{
  const {store}=fixture();const app=createApp({...env,ADMIN_PASSWORD_HASH:'',ADMIN_PASSWORD:'senha-secreta-de-producao'},{store,ludo:{}});
  const response=await app({path:'/api/login',method:'POST',headers:{origin:env.APP_ORIGIN},body:{role:'admin',nick:'dono',password:'senha-secreta-de-producao'}});
  assert.equal(response.status,200);
});
test('registro criado localmente recebe ID negativo e exclusão local persiste após sync',async()=>{
  const {store}=fixture();const app=createApp(env,{store,ludo:{}});
  const res=await app({path:'/api/mutate',method:'POST',headers:headers(),body:{operation:'saveTag',params:{},target:'database',data:{id_usuario_tag:0,nm_tag:'local'},requestId:randomUUID()}});
  assert.ok(res.body.id<0);setRemote(store.state,'partidas',1,{id_partida:1});setLocal(store.state,'partidas',1,{},true);setRemote(store.state,'partidas',1,{id_partida:1,descricao:'alterado'});assert.equal(effective(store.state.records.partidas[1]),null);
});
test('datas finais exclusivas, notas locais e agrupamentos locais',()=>{
  const {state}=fixture();setLocal(state,'colecao',1,{vl_nota:''});
  assert.equal(localQuery(state,operations.find(o=>o.key==='colecao'),{lista:'notas'}).data.total,0);
  setRemote(state,'partidas',1,{id_partida:1,dt_partida:'2026-11-27',qt_partidas:1,jogo:{id_jogo:1},jogadores:[],duracao:60});
  assert.equal(localQuery(state,operations.find(o=>o.key==='partidas'),{dt_fim:'2026-11-27'}).data.total,0);
  assert.equal(localQuery(state,operations.find(o=>o.key==='groupPartidas'),{groupby:'jogos'}).data.jogos[0].qtde,1);
});
test('partida exige participação do dono do token e números válidos',()=>{
  const body={id_partida:0,qt_partidas:1,dt_partida:'2026-11-27',duracao:null,descricao:null,jogo:{id_jogo:1},expansoes:[],jogadores:[{id_partida_jogador:0,id_usuario:1,nome:'',fl_vencedor:0,vl_pontos:null,observacao:null}]};
  assert.throws(()=>validateBody('Partida',body,{id_usuario:42}),/deve participar/);
  body.jogadores[0].id_usuario=42;assert.equal(validateBody('Partida',body,{id_usuario:42}).qt_partidas,1);
});
test('cliente só envia token no Authorization e preserva corpo original',async()=>{
  let call;const raw='{ "jogos": [], "total": 0 }';
  const ludo=new Ludopedia('secret',async(url,options)=>{call={url,options};return new Response(raw,{status:200});});
  const response=await ludo.request(operations[0],{search:'Catan & Terra'});
  assert.equal(response.rawText,raw);assert.ok(!call.url.includes('secret'));assert.equal(call.options.headers.Authorization,'Bearer secret');assert.match(call.url,/search=Catan\+%26\+Terra/);
});
