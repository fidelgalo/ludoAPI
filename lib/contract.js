const str = (name, label = name, extra = {}) => ({name, label, type: 'string', ...extra});
const int = (name, label = name, extra = {}) => ({name, label, type: 'integer', ...extra});
const choice = (name, label, values, extra = {}) => str(name, label, {values, ...extra});
const id = name => int(name, name, {required: true, min: 1, location: 'path'});
const pagination = [int('page', 'Página', {min: 1, default: 1}), int('rows', 'Registros por página', {min: 1, max: 200, default: 20})];
const lists = ['colecao','favoritos','teve','lista_desejos','comentados','notas','jogados'];
const list = choice('lista','Lista',lists,{required:true, default:'colecao'});
const dates = [str('dt_ini','Data inicial (inclusive)',{format:'date'}),str('dt_fim','Data final (exclusiva)',{format:'date'})];
const playFilters = [...dates,int('id_jogo','ID do jogo',{min:1}),int('id_usuario_jogador','ID do participante na Ludopedia',{min:1}),str('jogador','Participante sem cadastro'),choice('weekday','Dia da semana (1 domingo, 7 sábado)',['1','2','3','4','5','6','7'])];
const op = (key, group, title, method, path, params = [], extra = {}) => ({key, group, title, method, path, params, ...extra});
export const operations = [
  op('jogos','Jogos','Pesquisar jogos','GET','/jogos',[str('search','Nome do jogo'),choice('tp_jogo','Tipo (b base, e expansão)',['b','e']),int('id_jogo_base','ID do jogo base (listar expansões)',{min:1}),...pagination]),
  op('jogo','Jogos','Ficha do jogo','GET','/jogos/{id_jogo}',[id('id_jogo')]),
  op('series','Jogos','Pesquisar séries','GET','/series',[str('q','Nome da série')]),
  op('serie','Jogos','Jogos da série','GET','/series/{id_serie}',[id('id_serie')]),
  op('lancamentos','Jogos','Lançamentos nacionais','GET','/lancamentos',[str('mes','Mês',{required:true,format:'month'}),str('status','Status separados por vírgula (1 lançado, 2 cancelado, 3 anunciado, 4 pré-venda, 5 financiamento, 6 desenvolvimento)',{format:'statuses'}),int('id_editora','ID da editora',{min:1}),choice('fl_jogo_base','Base (1) / expansão (0)',['1','0']),str('q','Nome do jogo ou editora'),choice('o','Ordenação',['comentarios','nome'],{default:'comentarios'}),choice('tp_jogo','Tipo',['bg','rpg','brinquedo'])]),
  op('mecanicas','Jogos','Listar mecânicas','GET','/mecanicas'),
  op('categorias','Jogos','Listar categorias','GET','/categorias'),
  op('me','Usuários','Usuário do token','GET','/me'),
  op('usuarios','Usuários','Pesquisar usuários','GET','/usuarios',[str('search','Usuário'),pagination[0]]),
  op('colecao','Coleção','Consultar listas da coleção','GET','/colecao',[list,str('search','Nome do jogo'),choice('ordem','Ordenação',['nome','rank','nota','partidas']),choice('tp_jogo','Tipo (t todos, b base, e expansão)',['t','b','e']),int('qt_jogadores','Quantidade de jogadores',{min:1}),...pagination]),
  op('item','Coleção','Relação com um jogo','GET','/colecao/item/{id_jogo}',[id('id_jogo')]),
  op('saveColecao','Coleção','Inserir ou alterar item','POST','/colecao',[],{entity:'colecao',schema:'JogoUsuario'}),
  op('tags','Coleção','Listar tags','GET','/colecao/tags',pagination),
  op('saveTag','Coleção','Criar ou alterar tag','POST','/colecao/tags',[],{entity:'tags',schema:'UsuarioTag'}),
  op('deleteTag','Coleção','Excluir tag','DELETE','/colecao/tags/{id_usuario_tag}',[id('id_usuario_tag')],{entity:'tags'}),
  op('count','Coleção','Contagens da coleção','GET','/colecao/count'),
  op('groupColecao','Coleção','Agrupar coleção','GET','/colecao/group',[list,str('groupby','Agrupar por (separar com |)',{required:true,format:'groups',valuesAllowed:['tags','jogadores','mecanicas','temas'],default:'tags|mecanicas'}),...pagination]),
  op('partidas','Partidas','Consultar partidas','GET','/partidas',[...playFilters,...pagination]),
  op('partida','Partidas','Detalhes da partida','GET','/partidas/{id_partida}',[id('id_partida')]),
  op('savePartida','Partidas','Criar ou alterar partida','POST','/partidas',[],{entity:'partidas',schema:'Partida'}),
  op('deletePartida','Partidas','Excluir partida','DELETE','/partidas/{id_partida}',[id('id_partida')],{entity:'partidas'}),
  op('groupPartidas','Partidas','Agrupar partidas','GET','/partidas/group',[str('groupby','Agrupar por (separar com |)',{required:true,format:'groups',valuesAllowed:['jogos','jogadores','qt_jogadores','expansoes','diasemana','grupos'],default:'jogos|jogadores'}),...playFilters,choice('order','Ordenação',['qtde','dt_ultima_partida','duracao'],{default:'qtde'}),...pagination]),
  op('resumo','Partidas','Resumo de partidas','GET','/partidas/resumo',playFilters),
  op('imagem','Extra','Gerar imagem com capas','GET','/extra/generateimage',[str('jogos','IDs dos jogos separados por vírgula (até 9)',{required:true,format:'games'}),choice('crop_cover','Recortar capas',['true','false'])])
];
export const collectionLists = lists;
export const schemas = {
  UsuarioTag: {required:['id_usuario_tag','nm_tag'], fields:[int('id_usuario_tag','ID (0 para criar)'),str('nm_tag','Nome da tag')]},
  JogoUsuario: {required:['id_jogo'], fields:[int('id_jogo','ID do jogo'),...['fl_tem','fl_quer','fl_teve','fl_jogou'].map(n=>choice(n,({fl_tem:'Tenho',fl_quer:'Quero',fl_teve:'Já tive',fl_jogou:'Já joguei'})[n],['0','1'])),str('comentario','Comentário'),str('comentario_privado','Comentário privado'),{name:'vl_nota',label:'Nota (0 a 10); vazio para apagar',type:'number'}, {name:'vl_custo',label:'Custo',type:'number'}, {name:'tags',label:'Tags (array de objetos com id_usuario_tag)',type:'json'}]},
  Partida: {required:['id_partida','qt_partidas','dt_partida','duracao','descricao','jogo','expansoes','jogadores'], fields:[int('id_partida','ID (0 para criar)'),int('qt_partidas','Quantidade (1 a 5)',{default:1}),choice('fl_digital','Digital',['0','1']),str('dt_partida','Data',{format:'date'}),int('duracao','Duração em minutos (até 1435)'),str('descricao','Observações'),{name:'grupo',label:'Grupo: {"id_grupo_jogo": 1}',type:'json'},{name:'jogo',label:'Jogo: {"id_jogo": 397}',type:'json'},{name:'expansoes',label:'Expansões: [{"id_jogo": 1}]',type:'json'},{name:'jogadores',label:'Jogadores: array com id_partida_jogador, id_usuario, nome, fl_vencedor, vl_pontos, observacao',type:'json'}]}
};
export function invalid(message) { return Object.assign(new Error(message), {status:400}); }
export function validateParams(operation, input = {}, local = false) {
  const result = {};
  for (const key of Object.keys(input)) if (!operation.params.some(p=>p.name===key)) throw invalid(`Parâmetro não documentado: ${key}`);
  for (const p of operation.params) {
    let v = input[p.name];
    if (v === '' || v === undefined || v === null) {if(p.required) throw invalid(`Preencha ${p.label}`); continue;}
    if (typeof v !== 'string' && typeof v !== 'number') throw invalid(`Valor inválido: ${p.name}`);
    v = String(v);
    if (v.length > 2000) throw invalid(`Parâmetro muito longo: ${p.name}`);
    if (p.type === 'integer') {
      if(!/^-?\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || (Number(v)<(local&&p.location==='path'?-Number.MAX_SAFE_INTEGER:p.min??0)) || (p.max!==undefined&&Number(v)>p.max)) throw invalid(`Número inválido: ${p.name}`);
      v=String(Number(v));
    }
    if(p.values&&!p.values.includes(v)) throw invalid(`Opção inválida: ${p.name}`);
    if(p.format==='date'&&!validDate(v)) throw invalid(`Data inválida: ${p.name}`);
    if(p.format==='month'&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw invalid('Mês inválido');
    if(p.format==='statuses'&&!/^[1-6](,[1-6])*$/.test(v)) throw invalid('Status inválidos');
    if(p.format==='games'&&(!/^\d+(,\d+){0,8}$/.test(v)||v.split(',').some(x=>Number(x)<1))) throw invalid('Informe de 1 a 9 IDs positivos');
    if(p.format==='groups'&&v.split('|').some(g=>!p.valuesAllowed.includes(g))) throw invalid('Agrupamento inválido');
    result[p.name]=v;
  }
  if(result.dt_ini&&result.dt_fim&&result.dt_ini>=result.dt_fim) throw invalid('A data final é exclusiva e deve ser posterior à inicial');
  return result;
}
export function validDate(v) {return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
export function collectionUpdateBody(current,patch,me) {
  // Live responses use null for unset flags/comments, despite their non-null schema.
  const preserved={...current};
  for(const name of ['fl_tem','fl_quer','fl_teve','fl_jogou'])if(preserved[name]===null)preserved[name]=0;
  for(const name of ['comentario','comentario_privado'])if(preserved[name]===null)preserved[name]='';
  if(preserved.tags===null)preserved.tags=[];
  if(preserved.vl_custo===null)delete preserved.vl_custo;
  return validateBody('JogoUsuario',{...preserved,...patch},me);
}
export function validateBody(schema, body, me) {
  if(!body||Array.isArray(body)||typeof body!=='object') throw invalid('Corpo deve ser objeto JSON');
  const s=schemas[schema];
  const out={};
  for(const p of s.fields) if(Object.hasOwn(body,p.name)) out[p.name]=body[p.name];
  for(const p of s.required) if(!Object.hasOwn(out,p)) throw invalid(`Campo obrigatório: ${p}`);
  const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  const text=(v,nullable=false)=>typeof v==='string'||(nullable&&v===null);
  if(schema==='UsuarioTag') {
    if(!integer(out.id_usuario_tag,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER)||!text(out.nm_tag)||!out.nm_tag.trim()||out.nm_tag.length>200) throw invalid('Tag inválida');
  }
  if(schema==='JogoUsuario') {
    if(!integer(out.id_jogo,1,Number.MAX_SAFE_INTEGER)) throw invalid('ID de jogo inválido');
    for(const n of ['fl_tem','fl_quer','fl_teve','fl_jogou']) if(n in out&&![0,1].includes(out[n])) throw invalid(`Flag inválida: ${n}`);
    for(const n of ['comentario','comentario_privado']) if(n in out&&!text(out[n])) throw invalid(`Texto inválido: ${n}`);
    if('vl_nota' in out&&out.vl_nota!==''&&out.vl_nota!==null&&!(typeof out.vl_nota==='number'&&Number.isFinite(out.vl_nota)&&out.vl_nota>=0&&out.vl_nota<=10)) throw invalid('Nota deve estar entre 0 e 10');
    if('vl_custo' in out&&!(typeof out.vl_custo==='number'&&Number.isFinite(out.vl_custo)&&out.vl_custo>=0)) throw invalid('Custo inválido');
    if('tags' in out&&(!Array.isArray(out.tags)||out.tags.some(t=>!t||!integer(t.id_usuario_tag,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER)))) throw invalid('Tags inválidas');
  }
  if(schema==='Partida') {
    if(!integer(out.id_partida,-Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER)||!integer(out.qt_partidas,1,5)||!validDate(out.dt_partida)||!(out.duracao===null||integer(out.duracao,0,1435))||!text(out.descricao,true)||!out.jogo||!integer(out.jogo.id_jogo,1,Number.MAX_SAFE_INTEGER)) throw invalid('Dados da partida inválidos');
    if('fl_digital' in out&&![0,1].includes(out.fl_digital)) throw invalid('Flag digital inválida');
    if('grupo' in out&&out.grupo!==null&&(!out.grupo||!integer(out.grupo.id_grupo_jogo,1,Number.MAX_SAFE_INTEGER))) throw invalid('Grupo inválido');
    if(!Array.isArray(out.expansoes)||out.expansoes.some(x=>!x||!integer(x.id_jogo,1,Number.MAX_SAFE_INTEGER))) throw invalid('Expansões inválidas');
    if(!Array.isArray(out.jogadores)||!out.jogadores.length||out.jogadores.some(x=>!x||!integer(x.id_partida_jogador,0,Number.MAX_SAFE_INTEGER)||!(x.id_usuario===null||integer(x.id_usuario,1,Number.MAX_SAFE_INTEGER))||!text(x.nome)||(!x.id_usuario&&!x.nome.trim())||![0,1].includes(x.fl_vencedor)||!(x.vl_pontos===null||integer(x.vl_pontos,-999,999))||!text(x.observacao,true)||(x.observacao?.length??0)>100)) throw invalid('Jogadores inválidos; preencha todos os campos do modelo');
    if(!out.jogadores.some(x=>x.id_usuario===me.id_usuario)) throw invalid('O usuário do token deve participar da partida');
  }
  return out;
}
