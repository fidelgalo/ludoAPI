import {effective,conflicts} from './store.js';
import {invalid} from './contract.js';
export const cacheKey=(operation,params)=>JSON.stringify([operation.key,Object.entries(params).sort(([a],[b])=>a.localeCompare(b))]);
const rows=(state,kind)=>Object.values(state.records[kind]).filter(r=>!r.deleted&&(!r.remoteMissing||Object.keys(r.local??{}).length)).map(effective).filter(Boolean);
const compare=(a,b)=>String(a??'').localeCompare(String(b??''),'pt-BR',{numeric:true,sensitivity:'base'});
const contains=(text,search)=>String(text??'').toLocaleLowerCase('pt-BR').includes(String(search??'').toLocaleLowerCase('pt-BR'));
function page(items,p) {const size=Number(p.rows??20),start=(Number(p.page??1)-1)*size;return items.slice(start,start+size);}
function games(state,item) {return effective(state.records.jogos[item.id_jogo??item.jogo?.id_jogo])??{};}
function collection(state,p) {
  const flag={colecao:'fl_tem',lista_desejos:'fl_quer',teve:'fl_teve',jogados:'fl_jogou'}[p.lista];
  let items=rows(state,'colecao').filter(x=>{
    if(flag)return Number(x[flag])===1;
    if(p.lista==='notas')return x.vl_nota!==null&&x.vl_nota!==undefined&&x.vl_nota!=='';
    if(p.lista==='comentados')return !!x.comentario;
    return state.memberships[p.lista]?.includes(x.id_jogo);
  });
  items=items.filter(x=>contains(x.nm_jogo??games(state,x).nm_jogo,p.search)&&(!p.tp_jogo||p.tp_jogo==='t'||games(state,x).tp_jogo===p.tp_jogo)&&(!p.qt_jogadores||(Number(games(state,x).qt_jogadores_min)<=Number(p.qt_jogadores)&&Number(games(state,x).qt_jogadores_max)>=Number(p.qt_jogadores))));
  const sort=p.ordem??'nome';
  if(sort==='rank'&&items.some(x=>games(state,x).rank===undefined))throw invalid('O ranking não está presente nas fichas salvas. Use a fonte Ludopedia para esta ordenação.');
  items.sort((a,b)=>sort==='nome'?compare(a.nm_jogo??games(state,a).nm_jogo,b.nm_jogo??games(state,b).nm_jogo):sort==='rank'?Number(games(state,a).rank??Infinity)-Number(games(state,b).rank??Infinity):Number(b[sort==='nota'?'vl_nota':'qt_partidas']??0)-Number(a[sort==='nota'?'vl_nota':'qt_partidas']??0));
  return items;
}
function plays(state,p) {
  return rows(state,'partidas').filter(x=>(!p.dt_ini||x.dt_partida>=p.dt_ini)&&(!p.dt_fim||x.dt_partida<p.dt_fim)&&(!p.id_jogo||Number(x.jogo?.id_jogo)===Number(p.id_jogo)||(x.expansoes??[]).some(e=>e.id_jogo===Number(p.id_jogo)))&&(!p.id_usuario_jogador||(x.jogadores??[]).some(j=>j.id_usuario===Number(p.id_usuario_jogador)))&&(!p.jogador||(x.jogadores??[]).some(j=>!j.id_usuario&&contains(j.nome,p.jogador)))&&(!p.weekday||new Date(x.dt_partida+'T12:00:00Z').getUTCDay()+1===Number(p.weekday))).sort((a,b)=>compare(b.dt_partida,a.dt_partida));
}
function group(items,keyFn,quantity=x=>1,p={}) {
  const groups=new Map();
  for(const item of items)for(const [id,nome] of keyFn(item)) {
    const g=groups.get(String(id))??{id,nome,qtde:0,duracao:0,dt_ultima_partida:null};
    g.qtde+=quantity(item);g.duracao+=Number(item.duracao??0);
    if(item.dt_partida&&(!g.dt_ultima_partida||item.dt_partida>g.dt_ultima_partida))g.dt_ultima_partida=item.dt_partida;
    groups.set(String(id),g);
  }
  return page([...groups.values()].sort((a,b)=>p.order==='dt_ultima_partida'?compare(b.dt_ultima_partida,a.dt_ultima_partida):Number(b[p.order??'qtde'])-Number(a[p.order??'qtde'])),p);
}
export function localQuery(state,operation,p) {
  const key=operation.key;
  let data;
  if(key==='me')data=state.me;
  else if(key==='colecao') {const all=collection(state,p);data={colecao:page(all,p),total:all.length,qt_base:all.filter(x=>games(state,x).tp_jogo==='b').length,qt_exp:all.filter(x=>games(state,x).tp_jogo==='e').length};}
  else if(key==='item')data=effective(state.records.colecao[p.id_jogo]);
  else if(key==='tags'){const all=rows(state,'tags');data={tags:page(all,p),total:all.length};}
  else if(key==='count')data=['colecao','favoritos','teve','lista_desejos','comentados','notas','jogados'].map(lista=>({lista,qtde:collection(state,{lista}).length}));
  else if(key==='partida')data=effective(state.records.partidas[p.id_partida]);
  else if(key==='partidas'){const all=plays(state,p);data={partidas:page(all,p),total:all.length};}
  else if(key==='resumo') {
    const all=plays(state,p),count=x=>Number(x.qt_partidas??1);
    data={qt_partidas:all.reduce((n,x)=>n+count(x),0),vl_duracao:all.reduce((n,x)=>n+Number(x.duracao??0),0),qt_duracao:all.filter(x=>x.duracao!==null&&x.duracao!==undefined).reduce((n,x)=>n+count(x),0),qt_jogos:new Set(all.map(x=>x.jogo?.id_jogo)).size,qt_expansoes:new Set(all.flatMap(x=>(x.expansoes??[]).map(e=>e.id_jogo))).size,qt_vitorias:all.filter(x=>(x.jogadores??[]).some(j=>j.id_usuario===state.me?.id_usuario&&j.fl_vencedor===1)).reduce((n,x)=>n+count(x),0),qt_usuarios:new Set(all.flatMap(x=>(x.jogadores??[]).filter(j=>j.id_usuario).map(j=>j.id_usuario))).size,qt_nao_usuarios:new Set(all.flatMap(x=>(x.jogadores??[]).filter(j=>!j.id_usuario).map(j=>j.nome))).size};
  } else if(key==='groupColecao') {
    data={};const all=collection(state,p);
    for(const groupby of p.groupby.split('|'))data[groupby]=group(all,x=>groupby==='tags'?(x.tags??[]).map(t=>[t.id_usuario_tag,effective(state.records.tags[t.id_usuario_tag])?.nm_tag??t.nm_tag??String(t.id_usuario_tag)]):groupby==='jogadores'?Array.from({length:Math.max(0,Math.min(100,Number(games(state,x).qt_jogadores_max??0)-Number(games(state,x).qt_jogadores_min??0)+1))},(_,i)=>{const n=Number(games(state,x).qt_jogadores_min)+i;return [n,String(n)];}):(games(state,x)[groupby]??[]).map(g=>[g[groupby==='mecanicas'?'id_mecanica':'id_tema'],g[groupby==='mecanicas'?'nm_mecanica':'nm_tema']]),undefined,p);
  } else if(key==='groupPartidas') {
    data={};const all=plays(state,p);
    for(const groupby of p.groupby.split('|'))data[groupby]=group(all,x=>{
      if(groupby==='jogos')return [[x.jogo?.id_jogo,x.jogo?.nm_jogo??games(state,x).nm_jogo]];
      if(groupby==='expansoes')return (x.expansoes??[]).map(e=>[e.id_jogo,e.nm_jogo]);
      if(groupby==='jogadores')return (x.jogadores??[]).map(j=>[j.id_usuario??j.nome,j.nome??String(j.id_usuario)]);
      if(groupby==='qt_jogadores')return [[x.jogadores?.length??0,String(x.jogadores?.length??0)]];
      if(groupby==='diasemana'){const d=new Date(x.dt_partida+'T12:00:00Z').getUTCDay()+1;return [[d,['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'][d-1]]];}
      return x.grupo?[[x.grupo.id_grupo_jogo,x.grupo.nm_grupo]]:[];
    },x=>Number(x.qt_partidas??1),p);
  } else if(key==='jogo')data=effective(state.records.jogos[p.id_jogo]);
  else if(key==='jogos') {let all=rows(state,'jogos').filter(x=>contains(x.nm_jogo,p.search)&&(!p.tp_jogo||x.tp_jogo===p.tp_jogo));if(p.id_jogo_base){const cached=state.cache[cacheKey(operation,p)];if(!cached)throw invalid('O vínculo de expansões não é completo no banco. Consulte a Ludopedia para este filtro.');data=cached.data;}else data={jogos:page(all,p),total:all.length};}
  else {const cached=state.cache[cacheKey(operation,p)];if(!cached)throw invalid('Não há resposta salva para esta consulta. Consulte a fonte Ludopedia primeiro.');data=cached.data;}
  if(data===undefined||data===null)throw invalid('Registro ainda não disponível no banco próprio. Sincronize ou consulte a Ludopedia.');
  return {source:'database',status:200,ok:true,data,rawText:JSON.stringify(data),notice:'Resultado calculado no banco próprio. Agrupamentos locais usam formato próprio; dados de referência refletem a última consulta/sincronização.',conflicts:Object.entries(state.records).flatMap(([kind,records])=>Object.entries(records).filter(([,r])=>conflicts(r).length||r.remoteMissing&&Object.keys(r.local??{}).length).map(([id,r])=>({kind,id,fields:conflicts(r),remoteMissing:!!r.remoteMissing})))};
}
