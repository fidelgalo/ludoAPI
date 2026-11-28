import {randomUUID} from 'node:crypto';
import {collectionLists,operations} from './contract.js';
import {effective,setRemote} from './store.js';
import {arrayOf,requireSuccess} from './ludopedia.js';
const operation = key => operations.find(o=>o.key===key);
export async function startSync(store) {
  return store.change(state=>{
    if(state.sync?.status==='running')return publicSync(state.sync);
    if(Object.values(state.mutations).some(m=>m.status==='pending'&&Date.parse(m.at)>Date.now()-120000))throw Object.assign(new Error('Há uma gravação em andamento. Aguarde para sincronizar.'),{status:409});
    state.sync={id:randomUUID(),status:'running',startedAt:new Date().toISOString(),done:0,tasks:[{key:'me',params:{}},...collectionLists.map(lista=>({key:'colecao',params:{lista,page:'1',rows:'200'}})),{key:'tags',params:{page:'1',rows:'200'}},{key:'partidas',params:{page:'1',rows:'200'}}],staged:{colecao:{},tags:{},partidas:{},jogos:{},memberships:{}},gamesPrepared:false,lease:null};
    return publicSync(state.sync);
  });
}
export function publicSync(sync) {return sync?{id:sync.id,status:sync.status,startedAt:sync.startedAt,finishedAt:sync.finishedAt,done:sync.done,remaining:sync.tasks?.length??0,current:sync.tasks?.[0]?.key,error:sync.error}:null;}
function linkedIds(records) {
  const ids=new Set();
  for(const r of Object.values(records.colecao)) {const v=effective(r);if(v?.id_jogo)ids.add(v.id_jogo);}
  for(const r of Object.values(records.partidas)) {const v=effective(r);if(!v)continue;if(v.jogo?.id_jogo)ids.add(v.jogo.id_jogo);for(const x of v.expansoes??[])ids.add(x.id_jogo);}
  return ids;
}
export async function stepSync(store,ludo) {
  const lease=randomUUID();
  const task=await store.change(state=>{
    const s=state.sync;
    if(!s||s.status!=='running')return null;
    if(s.lease&&s.lease.until>Date.now())return null;
    s.lease={id:lease,until:Date.now()+90000};
    return {...s.tasks[0],syncId:s.id};
  });
  if(!task)return publicSync((await store.load()).state.sync);
  try {
    const result=await ludo.request(operation(task.key),task.params);
    const data=task.key==='jogo'&&result.status===404?null:requireSuccess(result);
    await store.change(state=>{
      const s=state.sync;
      if(s?.id!==task.syncId||s.lease?.id!==lease)return;
      s.tasks.shift();s.done++;s.lease=null;
      if(task.key==='me') {
        if(!Number.isSafeInteger(data?.id_usuario)||data.id_usuario<1)throw new Error('Resposta /me inválida');
        s.me=data;
      } else if(task.key==='jogo') {
        if(data!==null&&(!data||data.id_jogo!==Number(task.params.id_jogo)))throw new Error('Ficha de jogo inválida');
        if(data)s.staged.jogos[data.id_jogo]=data;
      } else {
        const kind=task.key;
        const items=arrayOf(data,kind==='tags'?'tags':kind);
        const idField={colecao:'id_jogo',tags:'id_usuario_tag',partidas:'id_partida'}[kind];
        for(const item of items) {
          if(!Number.isSafeInteger(item?.[idField])||item[idField]<1)throw new Error(`Identificador inválido em ${kind}`);
          s.staged[kind][item[idField]]=item;
        }
        if(kind==='colecao')s.staged.memberships[task.params.lista]=[...new Set([...(s.staged.memberships[task.params.lista]??[]),...items.map(i=>i.id_jogo)])];
        const page=Number(task.params.page);
        if((Number.isFinite(data?.total)?page*200<data.total:items.length===200)) {
          if(page>=5000||!items.length)throw new Error('Paginação inconsistente ou limite de segurança atingido');
          s.tasks.unshift({key:task.key,params:{...task.params,page:String(page+1)}});
        }
      }
      if(!s.tasks.length&&!s.gamesPrepared) {
        s.gamesPrepared=true;
        const merged={colecao:{...state.records.colecao},partidas:{...state.records.partidas}};
        for(const kind of ['colecao','partidas']) for(const [key,remote] of Object.entries(s.staged[kind])) merged[kind][key]={...merged[kind][key],remote};
        s.tasks=[...linkedIds(merged)].map(id=>({key:'jogo',params:{id_jogo:String(id)}}));
      }
      if(!s.tasks.length) {
        for(const kind of ['colecao','tags','partidas','jogos']) {
          if(kind!=='jogos')for(const r of Object.values(state.records[kind]))if(r.remote)r.remoteMissing=true;
          for(const [key,data] of Object.entries(s.staged[kind]))setRemote(state,kind,key,data);
        }
        state.memberships=s.staged.memberships;state.me=s.me;
        s.status='complete';s.finishedAt=new Date().toISOString();delete s.staged;
      }
    });
  } catch(error) {
    await store.change(state=>{
      const s=state.sync;
      if(s?.id===task.syncId&&s.lease?.id===lease){s.status='failed';s.error=error.message;s.lease=null;delete s.staged;}
    });
  }
  return publicSync((await store.load()).state.sync);
}
