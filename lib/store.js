export function initialState() {return {records:{colecao:{},tags:{},partidas:{},jogos:{}},memberships:{},cache:{},me:null,sync:null,mutations:{}};}
export class Store {
  constructor(env,fetcher=fetch) {this.env=env;this.fetcher=fetcher;}
  async rpc(name,args) {
    const response=await this.fetcher(`${this.env.SUPABASE_URL}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:this.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${this.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw Object.assign(new Error('Falha no banco de dados. Verifique a configuração e a migração SQL.'),{status:503});
    return response.json();
  }
  async load() {const row=await this.rpc('ludo_read',{});return {revision:row.revision,state:row.state?.records?row.state:initialState()};}
  async change(fn) {
    for(let attempt=0;attempt<8;attempt++) {
      const {revision,state}=await this.load();
      const result=await fn(state);
      if(await this.rpc('ludo_compare_swap',{expected_revision:revision,new_state:state})) return result;
    }
    throw Object.assign(new Error('Dados alterados por outra operação. Recarregue e tente novamente.'),{status:409});
  }
  async allowLogin(key) {return this.rpc('ludo_login_attempt',{attempt_key:key});}
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function effective(record) {return !record||record.deleted||record.remoteMissing&&!Object.keys(record.local??{}).length?null:{...(record.remote??{}),...(record.local??{})};}
export function conflicts(record) {
  if(!record?.remote)return [];
  return Object.keys(record.local??{}).filter(key=>!same(record.remote?.[key]??null,record.base?.[key]??null)&&!same(record.remote?.[key],record.local[key]));
}
export function setRemote(state,kind,key,data) {
  const old=state.records[kind][key]??{};
  state.records[kind][key]={...old,remote:data,remoteMissing:false,syncedAt:new Date().toISOString()};
}
export function setLocal(state,kind,key,patch,deleted=false) {
  const row=state.records[kind][key]??{remote:null};
  const local={...row.local},base={...row.base};
  for(const [field,value] of Object.entries(patch)) {
    if(!Object.hasOwn(local,field)) base[field]=row.remote?.[field]??null;
    local[field]=value;
  }
  state.records[kind][key]={...row,local,base,deleted,changedAt:new Date().toISOString()};
}
export function snapshot(state) {
  return Object.fromEntries(Object.entries(state.records).map(([kind,records])=>[kind,Object.entries(records).map(([id,r])=>({id,data:effective(r),remote:r.remote,local:r.local??{},deleted:!!r.deleted,remoteMissing:!!r.remoteMissing,conflicts:conflicts(r),syncedAt:r.syncedAt}))]));
}
