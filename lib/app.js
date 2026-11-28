import {randomUUID,randomInt} from 'node:crypto';
import {operations,schemas,invalid,validateParams,validateBody,collectionUpdateBody} from './contract.js';
import {Store,effective,setRemote,setLocal,snapshot} from './store.js';
import {Ludopedia,requireSuccess} from './ludopedia.js';
import {verifyConfiguredPassword,signSession,readSession,fingerprint} from './security.js';
import {startSync,stepSync,publicSync} from './sync.js';
import {localQuery,cacheKey} from './local.js';
const op = key => operations.find(o=>o.key===key);
const failure=(message,status)=>Object.assign(new Error(message),{status});
const idField={colecao:'id_jogo',tags:'id_usuario_tag',partidas:'id_partida'};
const requiredEnv=['APP_ORIGIN','ADMIN_NICK','SESSION_SECRET','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','LUDOPEDIA_ACCESS_TOKEN'];
const missingConfig=env=>[...requiredEnv.filter(k=>!env[k]),...(!env.ADMIN_PASSWORD_HASH&&!(env.ADMIN_PASSWORD?.length>=12)?['ADMIN_PASSWORD (mínimo 12 caracteres) ou ADMIN_PASSWORD_HASH']:[]),...(!env.GUEST_PASSWORD_HASH&&!(env.GUEST_PASSWORD?.length>=12)?['GUEST_PASSWORD (mínimo 12 caracteres) ou GUEST_PASSWORD_HASH']:[]),...(env.SESSION_SECRET&&env.SESSION_SECRET.length<32?['SESSION_SECRET (mínimo 32 caracteres)']:[])];
function recordFrom(data,kind) {
  if(Array.isArray(data))return data[0];
  if(data?.[idField[kind]])return data;
  for(const key of [kind,'colecao','partida','tag'])if(data?.[key])return Array.isArray(data[key])?data[key][0]:data[key];
  return null;
}
function newLocalId(records) {let id;do{id=-randomInt(1,2**47);}while(records[id]);return id;}
export function createApp(env,{store=new Store(env),ludo=new Ludopedia(env.LUDOPEDIA_ACCESS_TOKEN)}={}) {
  return async function handle({path,method='GET',headers={},body={},ip='unknown'}) {
    const reply=(status,data,extra={})=>({status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra},body:data});
    try {
      if(path==='/api/health')return reply(200,{configured:missingConfig(env).length===0,missing:missingConfig(env),service:'LudoAPI laboratório'});
      if(missingConfig(env).length)throw failure('Configuração de produção incompleta. Consulte /api/health.',503);
      const origin=new URL(env.APP_ORIGIN).origin;
      if(method!=='GET'&&headers.origin!==origin)throw failure('Origem da requisição não autorizada',403);
      if(path==='/api/login'&&method==='POST') {
        const nick=String(body.nick??'').trim(),password=body.password;
        if(!nick||nick.length>60||/[\u0000-\u001f]/.test(nick)||!['admin','guest'].includes(body.role))throw invalid('Informe um nick e um tipo de acesso válidos');
        if(!await store.allowLogin(fingerprint(ip)))throw failure('Limite de tentativas atingido. Tente novamente em 15 minutos.',429);
        const isAdmin=body.role==='admin';
        const validNick=isAdmin?nick.toLowerCase()===env.ADMIN_NICK.toLowerCase():nick.toLowerCase()!==env.ADMIN_NICK.toLowerCase();
        if(!validNick||!verifyConfiguredPassword(password,isAdmin?env.ADMIN_PASSWORD_HASH:env.GUEST_PASSWORD_HASH,isAdmin?env.ADMIN_PASSWORD:env.GUEST_PASSWORD))throw failure('Nick ou senha inválidos',401);
        const user={nick,role:isAdmin?'admin':'guest'};
        const token=signSession(user,env.SESSION_SECRET);
        const session=readSession(token,env.SESSION_SECRET);
        const sync=await startSync(store);
        return reply(200,{user,csrf:session.csrf,sync},{'Set-Cookie':`ludo_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`});
      }
      const token=String(headers.cookie??'').split(';').map(x=>x.trim()).find(x=>x.startsWith('ludo_session='))?.slice(13);
      const user=readSession(token??'',env.SESSION_SECRET);
      if(!user)throw failure('Faça login para continuar',401);
      if(method!=='GET'&&headers['x-csrf-token']!==user.csrf)throw failure('Sessão inválida. Recarregue a página.',403);
      if(path==='/api/session'&&method==='GET')return reply(200,{user:{nick:user.nick,role:user.role},csrf:user.csrf,sync:publicSync((await store.load()).state.sync)});
      if(path==='/api/logout'&&method==='POST')return reply(200,{ok:true},{'Set-Cookie':'ludo_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
      if(path==='/api/contract'&&method==='GET')return reply(200,{operations,schemas});
      if(path==='/api/sync/start'&&method==='POST') {
        if(user.role!=='admin')throw failure('Somente o administrador pode iniciar sincronização manual',403);
        return reply(200,await startSync(store));
      }
      if(path==='/api/sync/step'&&method==='POST')return reply(200,await stepSync(store,ludo));
      if(path==='/api/database'&&method==='GET') {
        const {state}=await store.load();
        return reply(200,{records:snapshot(state),sync:publicSync(state.sync),...(user.role==='admin'?{mutations:state.mutations}:{})});
      }
      if(path==='/api/query'&&method==='POST') {
        const operation=op(body.operation);
        if(!operation||operation.method!=='GET')throw invalid('Consulta não permitida');
        if(!['ludopedia','database'].includes(body.source))throw invalid('Fonte inválida');
        const params=validateParams(operation,body.params,body.source==='database');
        if(body.source==='database')return reply(200,localQuery((await store.load()).state,operation,params));
        const result=await ludo.request(operation,params);
        if(result.ok)await store.change(state=>{
          // Only explicitly researched references are cached; private workspace records update on login/sync.
          if(['jogo'].includes(operation.key)&&result.data?.id_jogo)setRemote(state,'jogos',result.data.id_jogo,result.data);
          if(operation.key==='item'&&result.data?.id_jogo&&!state.records.colecao[result.data.id_jogo])setRemote(state,'colecao',result.data.id_jogo,result.data);
          if(operation.key==='partida') {const item=recordFrom(result.data,'partidas');if(item?.id_partida&&!state.records.partidas[item.id_partida])setRemote(state,'partidas',item.id_partida,item);}
          if(['jogos','serie','series','lancamentos','mecanicas','categorias','usuarios','imagem'].includes(operation.key)) {
            state.cache[cacheKey(operation,params)]={data:result.data,at:new Date().toISOString()};
            const keys=Object.keys(state.cache);while(keys.length>100)delete state.cache[keys.shift()];
          }
        });
        return reply(200,{...result,source:'ludopedia'});
      }
      if(path==='/api/mutate'&&method==='POST') {
        if(user.role!=='admin')throw failure('Convidados podem apenas consultar. Alteração bloqueada no servidor.',403);
        const operation=op(body.operation);
        if(!operation||operation.method==='GET'||!operation.entity)throw invalid('Alteração não permitida');
        if(!['ludopedia','database','both'].includes(body.target))throw invalid('Destino inválido');
        if(!/^[a-f0-9-]{36}$/i.test(body.requestId??''))throw invalid('Identificador de operação inválido');
        const params=validateParams(operation,body.params??{},body.target==='database');
        const {state:before}=await store.load();
        if(before.sync?.status==='running')throw failure('Aguarde a sincronização terminar antes de alterar dados',409);
        if(!before.me?.id_usuario)throw failure('Sincronize para identificar o usuário do token',409);
        const kind=operation.entity,field=idField[kind],deleting=operation.method==='DELETE';
        let payload=deleting?null:validateBody(operation.schema,body.data,before.me);
        let key=deleting?Number(params[field]):payload[field];
        if(deleting&&body.target!=='database'&&key<1)throw invalid('Registro local não pode ser excluído na Ludopedia');
        if(body.target!=='database'&&kind==='colecao'&&payload?.tags?.some(t=>t.id_usuario_tag<1))throw invalid('Publique as tags locais antes de associá-las na Ludopedia');
        if(kind==='colecao'&&payload.vl_nota===null)delete payload.vl_nota;
        const digest=fingerprint(JSON.stringify({operation:operation.key,params,payload,target:body.target}));
        const existing=await store.change(state=>{
          const old=state.mutations[body.requestId];
          if(old){if(old.digest!==digest)throw failure('Identificador reutilizado com dados diferentes',409);return old;}
          if(state.sync?.status==='running')throw failure('Aguarde a sincronização terminar antes de alterar dados',409);
          if(Object.values(state.mutations).some(m=>m.status==='pending'&&Date.parse(m.at)>Date.now()-120000))throw failure('Há outra gravação em andamento. Aguarde sua conclusão.',409);
          state.mutations[body.requestId]={digest,status:'pending',operation:operation.key,target:body.target,nick:user.nick,at:new Date().toISOString()};
          const keys=Object.keys(state.mutations);for(const oldKey of keys.slice(0,Math.max(0,keys.length-300)))if(state.mutations[oldKey].status!=='pending')delete state.mutations[oldKey];
          return null;
        });
        if(existing) {
          if(existing.result)return reply(200,existing.result);
          throw failure('Esta operação já foi iniciada e seu resultado não está confirmado. Consulte o histórico e a Ludopedia antes de repetir.',409);
        }
        let remoteResult=null,remoteDone=false;
        try {
          if(body.target!=='database') {
            if(kind==='colecao'&&!deleting) {
              // Never send unrelated local overrides to Ludopedia.
              const current=await ludo.request(op('item'),{id_jogo:String(key)});
              const live=requireSuccess(current);
              if(!live||Array.isArray(live)||live.id_jogo!==key)throw failure('Resposta inesperada ao carregar item atual da coleção',502);
              payload=collectionUpdateBody(live,payload,before.me);
            }
            if(!deleting&&key<0)payload={...payload,[field]:0};
            remoteResult=await ludo.request(operation,params,payload);
            requireSuccess(remoteResult);remoteDone=true;
          }
          const result=await store.change(state=>{
            let persistedKey=key;
            if(body.target!=='ludopedia') {
              if(body.target==='both') {
                if(deleting) {
                  const r=state.records[kind][key]??{};
                  state.records[kind][key]={...r,remote:null,local:{},base:{},deleted:true};
                } else {
                  const returned=recordFrom(remoteResult.data,kind);
                  persistedKey=Number(returned?.[field]??(key>0?key:NaN));
                  if(!Number.isSafeInteger(persistedKey)||persistedKey<1)throw failure('A Ludopedia confirmou a gravação, mas não retornou um ID identificável. Atualize a sincronização para reconciliar o banco.',502);
                  const row=state.records[kind][key]??{};
                  // Preserve only overrides for fields not explicitly edited in this request.
                  const edited=Object.keys(body.data??{}),local={...row.local},base={...row.base};
                  for(const name of edited){delete local[name];delete base[name];}
                  if(key<0) {delete state.records[kind][key];}
                  setRemote(state,kind,persistedKey,{...(row.remote??{}),...payload,...returned,[field]:persistedKey});
                  Object.assign(state.records[kind][persistedKey],{local,base,deleted:false});
                  if(kind==='tags'&&key<0)for(const [gameId,record] of Object.entries(state.records.colecao)){const tags=effective(record)?.tags;if(tags?.some(t=>t.id_usuario_tag===key))setLocal(state,'colecao',gameId,{tags:tags.map(t=>t.id_usuario_tag===key?{...t,id_usuario_tag:persistedKey}:t)});}
                }
              } else {
                if(!deleting&&key===0)persistedKey=newLocalId(state.records[kind]);
                if(kind==='colecao'&&!state.records.colecao[key]?.remote)throw invalid('Consulte/sincronize o item antes de fazer uma alteração local');
                setLocal(state,kind,persistedKey,deleting?{}:{...payload,[field]:persistedKey},deleting);
              }
              if(kind==='tags'&&deleting)for(const [gameId,row] of Object.entries(state.records.colecao)) {const tags=effective(row)?.tags;if(tags?.some(t=>t.id_usuario_tag===key))setLocal(state,'colecao',gameId,{tags:tags.filter(t=>t.id_usuario_tag!==key)});}
            }
            const result={ok:true,target:body.target,id:persistedKey,remote:remoteResult,database:body.target==='ludopedia'?null:{entity:kind,id:persistedKey,data:effective(state.records[kind][persistedKey])},message:body.target==='ludopedia'?'Alterado somente na Ludopedia. O banco será verificado no próximo login ou sincronização.':body.target==='database'?'Alterado somente no banco próprio. A alteração local será preservada na sincronização.':'Alterado na Ludopedia e no banco próprio.'};
            state.mutations[body.requestId]={...state.mutations[body.requestId],status:'complete',result};
            return result;
          });
          return reply(200,result);
        } catch(error) {
          const result={ok:false,target:body.target,partial:remoteDone,uncertain:!!error.uncertain,error:error.message,remote:remoteResult,database:null,message:remoteDone?'Gravação confirmada na Ludopedia; banco não confirmado. Não repita a gravação. Sincronize e confira o registro.':error.uncertain?'Resultado remoto desconhecido; confira a Ludopedia antes de repetir.':'Operação não concluída.'};
          try {await store.change(state=>{state.mutations[body.requestId]={...state.mutations[body.requestId],status:remoteDone?'partial':error.uncertain?'uncertain':'failed',result};});} catch {}
          return reply(remoteDone?207:error.status??500,result);
        }
      }
      throw failure('Rota não encontrada',404);
    } catch(error) {
      return reply(error.status??500,{ok:false,error:error.status?error.message:'Erro interno. Verifique os logs do servidor.',...(error.upstream?{upstream:error.upstream}:{})});
    }
  };
}
