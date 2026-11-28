export class Ludopedia {
  constructor(token,fetcher=fetch) {this.token=token;this.fetcher=fetcher;}
  async request(operation,params={},body) {
    let path=operation.path;
    const query=new URLSearchParams();
    for(const [key,value] of Object.entries(params)) {
      if(path.includes(`{${key}}`))path=path.replace(`{${key}}`,encodeURIComponent(value));else query.set(key,value);
    }
    if(path.includes('{'))throw new Error('Parâmetro de caminho ausente');
    const started=Date.now();
    let response;
    try {
      response=await this.fetcher(`https://ludopedia.com.br/api/v1${path}${query.size?'?'+query:''}`,{method:operation.method,headers:{Authorization:`Bearer ${this.token}`,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(20000)});
    } catch {
      throw Object.assign(new Error(operation.method==='GET'?'Não foi possível consultar a Ludopedia.':'Não foi possível confirmar o resultado na Ludopedia. Consulte o registro antes de tentar novamente.'),{status:502,uncertain:operation.method!=='GET'});
    }
    const text=await response.text();
    let data;try {data=text?JSON.parse(text):null;}catch {data=text;}
    // A JSON round trip preserves values, while rawText also retains the original body.
    return {status:response.status,ok:response.ok,elapsedMs:Date.now()-started,data,rawText:text,method:operation.method,path,query:Object.fromEntries(query)};
  }
}
export function requireSuccess(result) {
  if(!result.ok) throw Object.assign(new Error(`Ludopedia respondeu HTTP ${result.status}`),{status:502,upstream:result});
  return result.data;
}
export function arrayOf(data,key) {
  const items=Array.isArray(data)?data:data?.[key];
  if(!Array.isArray(items))throw Object.assign(new Error(`Resposta inesperada da Ludopedia: lista ${key} ausente. A sincronização foi interrompida sem apagar os dados anteriores.`),{status:502});
  return items;
}
