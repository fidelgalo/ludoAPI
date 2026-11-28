const $=id=>document.getElementById(id);
let user=null,csrf='',contract=null,syncing=false,activeSync=null,bodyControls=new Map(),lastRequest=null;
const selected=()=>contract.operations.find(o=>o.key===$('operation').value);
const status=text=>{$('status').textContent=text;};
async function api(path,body) {
  const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let data;try{data=await res.json();}catch{throw new Error(`Servidor respondeu HTTP ${res.status} sem JSON válido`);}
  if(!res.ok) {const error=new Error(data.error??data.message??`HTTP ${res.status}`);error.result=data;throw error;}
  return data;
}
function inputFor(field,value) {
  let input;
  if(field.values){input=document.createElement('select');input.add(new Option('Selecione / não informar',''));for(const v of field.values)input.add(new Option(v,v));}
  else if(field.type==='json'){input=document.createElement('textarea');input.rows=3;}
  else {input=document.createElement('input');input.type=field.format==='date'?'date':field.format==='month'?'month':field.type==='integer'||field.type==='number'?'number':'text';if(input.type==='number'){input.step=field.type==='integer'?'1':'any';if(field.min!==undefined)input.min=field.min;if(field.max!==undefined)input.max=field.max;}}
  input.value=value===undefined||value===null?'':field.type==='json'?JSON.stringify(value):String(value);
  return input;
}
function renderOperation() {
  const operation=selected(),writing=operation.method!=='GET';
  $('params').replaceChildren();$('bodyFields').replaceChildren();bodyControls=new Map();
  for(const field of operation.params) {
    const label=document.createElement('label');label.textContent=field.label+(field.required?' (obrigatório)':'')+' ';
    const input=inputFor(field,field.default);input.name=field.name;input.required=!!field.required;label.append(input);$('params').append(label);
  }
  $('editor').hidden=!operation.schema;$('destination').hidden=!writing;
  $('execute').textContent=writing?'Salvar no destino selecionado':'Executar consulta';
  $('execute').disabled=writing&&(user.role!=='admin'||activeSync?.status==='running');
  if(operation.schema) {
    const schema=contract.schemas[operation.schema];
    for(const field of schema.fields) {
      const line=document.createElement('div'),label=document.createElement('label'),include=document.createElement('input');include.type='checkbox';include.checked=schema.required.includes(field.name);include.setAttribute('aria-label','Incluir '+field.name);
      label.append(include,document.createTextNode(' '+field.label+' '));const input=inputFor(field,field.default??(field.name.startsWith('id_')?0:undefined));
      input.addEventListener('input',()=>{include.checked=true;});label.append(input);line.append(label);$('bodyFields').append(line);bodyControls.set(field.name,{field,input,include});
    }
    const defaults=operation.schema==='Partida'?{id_partida:0,qt_partidas:1,fl_digital:0,dt_partida:new Date().toLocaleDateString('en-CA'),duracao:null,descricao:null,jogo:{id_jogo:397},expansoes:[],jogadores:[{id_partida_jogador:0,id_usuario:null,nome:'',fl_vencedor:0,vl_pontos:null,observacao:null}]}:operation.schema==='UsuarioTag'?{id_usuario_tag:0,nm_tag:''}:{id_jogo:0};
    fillBody(defaults,true);
    $('editNotice').textContent=operation.schema==='JogoUsuario'?'Carregue o item antes de alterar. Nota vazia apaga a nota; array de tags vazio remove todas as tags.':operation.schema==='Partida'?'Para criar, use ID 0. Inclua o ID do proprietário do token entre os jogadores. Consulte /me para identificá-lo.':'Para criar, use ID 0. IDs negativos identificam registros criados apenas no banco próprio.';
  }
}
function fillBody(value,includeAll=false) {
  const schema=contract.schemas[selected().schema];
  for(const [name,c] of bodyControls) {
    const v=value[name];c.input.value=v===null||v===undefined?'':c.field.type==='json'?JSON.stringify(v):String(v);
    c.include.checked=schema.required.includes(name)||includeAll&&Object.hasOwn(value,name);
  }
  $('bodyJson').value=JSON.stringify(value,null,2);
}
function collectBody() {
  const value={};
  for(const [name,{field,input,include}] of bodyControls)if(include.checked) {
    const v=input.value;
    value[name]=field.type==='json'?JSON.parse(v||'null'):field.type==='integer'||field.type==='number'?v===''?(name==='vl_nota'?'':null):Number(v):v===''&&['descricao'].includes(name)?null:field.values&&['fl_tem','fl_quer','fl_teve','fl_jogou','fl_digital'].includes(name)?Number(v):v;
  }
  return value;
}
const fieldNames={id_jogo:'ID do jogo',nm_jogo:'Nome do jogo',id_usuario:'ID do usuário',nm_usuario:'Nome do usuário',id_partida:'ID da partida',dt_partida:'Data da partida',qt_partidas:'Quantidade de partidas',fl_digital:'Partida digital',descricao:'Descrição',duracao:'Duração',jogadores:'Jogadores',expansoes:'Expansões',jogo:'Jogo',colecao:'Coleção',tags:'Tags',id_usuario_tag:'ID da tag',nm_tag:'Nome da tag',fl_tem:'Tenho',fl_quer:'Quero',fl_teve:'Já tive',fl_jogou:'Já joguei',vl_nota:'Nota',vl_custo:'Custo',comentario:'Comentário',comentario_privado:'Comentário privado',nome:'Nome',fl_vencedor:'Vencedor',vl_pontos:'Pontos',observacao:'Observação',total:'Total',page:'Página',rows:'Itens por página',records:'Registros',conflicts:'Divergências',history:'Histórico'};
const fieldLabel=key=>fieldNames[key]??key.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
function renderFields(value,container,title='') {
  if(value&&typeof value==='object') {
    const group=document.createElement('section');group.className='data-group';
    if(title){const heading=document.createElement('h3');heading.textContent=title+(Array.isArray(value)?` (${value.length})`:'');group.append(heading);}
    const entries=Object.entries(value).filter(([key])=>!['rawText','imagem'].includes(key));
    if(!entries.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=Array.isArray(value)?'Nenhum item.':'Sem campos adicionais.';group.append(empty);}
    let list=null;
    for(const [key,item] of entries) {
      const label=Array.isArray(value)?`Item ${Number(key)+1}`:fieldLabel(key);
      if(item&&typeof item==='object'){list=null;renderFields(item,group,label);}
      else {if(!list){list=document.createElement('dl');list.className='data-list';group.append(list);}const row=document.createElement('div');row.className='data-row';const term=document.createElement('dt'),description=document.createElement('dd');term.textContent=label;description.textContent=item===null||item===''?'Não informado':typeof item==='boolean'?(item?'Sim':'Não'):String(item);row.append(term,description);list.append(row);}
    }
    container.append(group);
  }else {const text=document.createElement('p');text.textContent=value===null?'Não informado':String(value);container.append(text);}
}
function present(result) {
  const remote=result.source==='ludopedia'?result:result.remote;
  const data=remote?remote.data:result.data??result;
  $('fields').replaceChildren();renderFields(data,$('fields'));
  $('responseStatus').textContent=[result.source?`Fonte: ${result.source==='ludopedia'?'Ludopedia':'banco próprio'}`:'',remote?`HTTP Ludopedia: ${remote.status}`:result.status?`Status: ${result.status}`:'',remote?.elapsedMs!==undefined?`Tempo: ${remote.elapsedMs} ms`:'',result.message??result.notice??'',result.conflicts?.length?`${result.conflicts.length} registro(s) com divergências. Consulte o banco.`:'',result.error??''].filter(Boolean).join(' | ');
  const png=data?.imagem;
  $('imageOutput').hidden=true;
  if(typeof png==='string'&&/^[A-Za-z0-9+/=\s]+$/.test(png)&&png.length<12000000){const url='data:image/png;base64,'+png.replace(/\s/g,'');$('generatedImage').src=url;$('downloadImage').href=url;$('imageOutput').hidden=false;}
}
async function driveSync(sync) {
  activeSync=sync;
  if(syncing)return;
  syncing=true;$('sync').hidden=false;
  try {
    while(activeSync?.status==='running') {
      $('syncStatus').textContent=`Verificando dados no login: ${activeSync.done} etapa(s) concluída(s), ${activeSync.remaining} restante(s). Atual: ${activeSync.current??''}.`;
      $('resumeSync').hidden=false;renderWriteAccess();
      activeSync=await api('sync/step',{});
      if(activeSync?.status==='running')await new Promise(resolve=>setTimeout(resolve,150));
    }
    $('syncStatus').textContent=activeSync?.status==='complete'?`Dados verificados em ${new Date(activeSync.finishedAt).toLocaleString('pt-BR')}. Alterações locais preservadas.`:`A sincronização falhou: ${activeSync?.error??'não iniciada'}. A cópia anterior do banco foi preservada.`;
    $('resumeSync').hidden=activeSync?.status!=='running';
  } catch(error) {$('syncStatus').textContent='Sincronização interrompida: '+error.message+'. Use Continuar sincronização.';$('resumeSync').hidden=false;}
  finally {syncing=false;renderWriteAccess();}
}
function renderWriteAccess() {if(contract)$('execute').disabled=selected().method!=='GET'&&(user.role!=='admin'||activeSync?.status==='running');}
async function enter(session) {
  user=session.user;csrf=session.csrf;activeSync=session.sync;
  $('login').hidden=true;$('login').reset();$('session').hidden=false;$('main').hidden=false;$('sync').hidden=false;
  $('identity').textContent=`${user.nick} — ${user.role==='admin'?'administrador':'convidado; somente leitura'}`;
  $('syncButton').hidden=user.role!=='admin';
  contract=await api('contract');$('operation').replaceChildren();
  for(const group of [...new Set(contract.operations.map(o=>o.group))]) {
    const optgroup=document.createElement('optgroup');optgroup.label=group;
    for(const o of contract.operations.filter(o=>o.group===group)){const option=new Option(`${o.method} ${o.title}`,o.key);option.disabled=o.method!=='GET'&&user.role!=='admin';optgroup.append(option);}
    $('operation').append(optgroup);
  }
  renderOperation();status('');await driveSync(session.sync);
}
$('login').addEventListener('submit',async event=>{
  event.preventDefault();const button=$('login').querySelector('button');button.disabled=true;status('Entrando...');
  try{await enter(await api('login',Object.fromEntries(new FormData(event.target))));}catch(error){status(error.message);}finally{button.disabled=false;}
});
$('logout').onclick=async()=>{try{await api('logout',{});location.reload();}catch(error){status(error.message);}};
$('operation').onchange=renderOperation;
$('syncButton').onclick=async()=>{try{await driveSync(await api('sync/start',{}));}catch(error){status(error.message);}};
$('resumeSync').onclick=async()=>{try{const session=await api('session');await driveSync(session.sync);}catch(error){status(error.message);}};
$('inspectDatabase').onclick=async()=>{try{present({data:await api('database'),source:'database'});}catch(error){status(error.message);}};
$('showJson').onclick=()=>{try{$('bodyJson').value=JSON.stringify(collectBody(),null,2);}catch(error){status(error.message);}};
$('applyJson').onclick=()=>{try{fillBody(JSON.parse($('bodyJson').value),true);status('JSON aplicado. Confira os campos selecionados antes de salvar.');}catch(error){status(error.message);}};
$('loadRecord').onclick=async()=>{
  try {
    const operation=selected(),id=Number($('loadId').value);if(!Number.isSafeInteger(id)||id===0)throw new Error('Informe o ID a carregar');
    let data,result;
    if(operation.entity==='tags') {
      if($('source').value==='database'){data=(await api('database')).records.tags.find(x=>Number(x.id)===id)?.data;}
      else {let page=1;do{result=await api('query',{operation:'tags',source:'ludopedia',params:{page:String(page),rows:'200'}});if(!result.ok)throw new Error('Falha ao consultar tags');data=result.data.tags?.find(x=>x.id_usuario_tag===id);if(data||!result.data.tags?.length||page*200>=result.data.total)break;page++;if(page>5000)throw new Error('Paginação inconsistente');}while(true);}
    }else {result=await api('query',{operation:operation.entity==='colecao'?'item':'partida',source:$('source').value,params:{[operation.entity==='colecao'?'id_jogo':'id_partida']:String(id)}});if(!result.ok)throw new Error(`Ludopedia HTTP ${result.status}`);data=Array.isArray(result.data)?result.data[0]:result.data;}
    if(!data)throw new Error('Registro não encontrado');fillBody(data);present(result??{data,source:'database'});status('Registro carregado. Selecione os campos a alterar.');
  }catch(error){status(error.message);}
};
$('request').addEventListener('submit',async event=>{
  event.preventDefault();const operation=selected();$('execute').disabled=true;status('Processando...');
  try {
    const params=Object.fromEntries([...$('params').querySelectorAll('[name]')].filter(x=>x.value!=='').map(x=>[x.name,x.value]));
    let result;
    if(operation.method==='GET')result=await api('query',{operation:operation.key,source:$('source').value,params});
    else {
      if(user.role!=='admin')throw new Error('Convidado pode apenas consultar');
      const target=$('target').value,data=operation.schema?collectBody():undefined;
      if(!confirm(`${operation.title}\nDestino: ${$('target').selectedOptions[0].textContent}\n${operation.method==='DELETE'?'Esta operação exclui o registro.':'Salvar os campos selecionados?'} `)){status('Operação cancelada');return;}
      const payload={operation:operation.key,target,params,data};
      const signature=JSON.stringify(payload);
      if(!lastRequest||lastRequest.signature!==signature)lastRequest={signature,requestId:crypto.randomUUID()};
      result=await api('mutate',{...payload,requestId:lastRequest.requestId});
      if(result.ok)lastRequest=null;
    }
    present(result);status(result.ok===false?'A operação retornou erro. Confira o resultado.':'Concluído.');
  }catch(error){status(error.message);if(error.result)present(error.result);}finally{renderWriteAccess();}
});
try{await enter(await api('session'));}catch(error){if(error.result?.error!=='Faça login para continuar')status(error.message);}
