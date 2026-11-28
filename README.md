# Laboratório LudoAPI

Aplicativo web para testar a API Ludopedia sem estilos visuais personalizados. Código no GitHub, execução na Vercel e persistência no Supabase. O uso normal exige somente acessar a URL e entrar: nenhum servidor, banco ou arquivo precisa ser mantido no computador/celular do usuário.

## Estado desta entrega

Implementação publicada em https://ludoapi-galodoido.vercel.app, com página de login verificada no navegador. O projeto Supabase `LudoAPI` está provisionado na região de São Paulo; a migração foi aplicada e as funções de leitura, gravação com controle de revisão e limitação de login foram verificadas no banco real. As funções só permitem execução pela role do servidor.

As oito configurações de produção foram cadastradas no Vercel. O login de administrador e a sincronização foram confirmados na aplicação publicada, e as 19 operações GET retornaram HTTP 200 em testes com a API real. Foram conferidos 131 itens na coleção, 8 partidas, os dois modos de apresentação e a decodificação de uma imagem gerada de 1080 × 360 pixels. Isso valida as consultas usadas nos testes, sem afirmar cobertura de todas as combinações de filtros.

Os 20 testes automatizados usam respostas simuladas para cobrir também gravações, permissões, conflitos e falhas parciais. Nenhuma gravação ou exclusão de teste foi feita na conta real da Ludopedia. Foi corrigido o tratamento de flags e comentários nulos realmente retornados pela API na preparação de edições da coleção. O código está versionado em https://github.com/fidelgalo/ludoAPI e conectado ao projeto existente na Vercel. A branch main é a fonte de produção; novos commits nessa branch disparam publicações automáticas.

## Funcionalidades

- As 24 operações documentadas de Jogos, Usuários, Coleção, Partidas e Extra, incluindo séries, lançamentos, mecânicas e categorias. Nenhum endpoint de loja, produtos ou pedidos é permitido.
- Todos os parâmetros formalmente documentados dessas operações, com validação no servidor.
- Administrador com nick/senha e acesso a consultas e alterações. Convidados com nick informado e senha genérica, limitados a leitura pelo servidor. O nick do convidado não é verificado na Ludopedia e não pode coincidir com o administrador.
- Consulta à Ludopedia ou ao banco próprio. Resultados em duas colunas lado a lado: corpo original recebido da API e campos identificados. Quando a fonte é o banco, o JSON é identificado como JSON do banco, sem alegar que veio da API.
- Visualização e download do PNG gerado por Extra. O único CSS dispõe as colunas e impede transbordamento; não define cores ou estilos de texto.
- Formulários para escrita, editor JSON opcional e escolha explícita do destino: Ludopedia, banco próprio ou ambos.
- Sincronização iniciada em cada login e executada em etapas, com progresso e retomada. Atualiza todas as listas da coleção, tags, partidas, identidade do proprietário e fichas dos jogos vinculados. Outros dados de referência só são consultados quando pesquisados.
- Alterações locais preservadas em camada separada. O banco mantém a cópia remota, os campos modificados localmente e sua base de comparação. Divergências ficam disponíveis em “Ver banco, divergências e histórico”.
- Histórico de gravações com identificação do destino, falhas parciais e identificador para impedir a repetição automática da mesma requisição.

## Como os três destinos funcionam

| Destino | Ludopedia | Banco próprio |
| --- | --- | --- |
| Somente Ludopedia | Grava a alteração | Conserva a cópia anterior até o próximo login/sincronização; mantém alterações locais |
| Somente banco | Não faz gravação remota | Guarda os campos alterados como sobrescritas locais |
| Ambos | Grava primeiro na Ludopedia | Atualiza a cópia remota e remove as sobrescritas apenas dos campos enviados; preserva outras alterações locais |

A sincronização consulta os dados remotos antes de trocar o snapshot do banco; uma falha conserva o snapshot anterior. O navegador conduz as etapas enquanto a página estiver aberta. Se fechar a página, a fila fica no Supabase e pode ser retomada pelo próximo acesso. Durante a sincronização, alterações manuais ficam bloqueadas para evitar inconsistências.

Não há transação distribuída entre Ludopedia e Supabase. Se a gravação remota for confirmada e a persistência local falhar, a resposta informa sucesso parcial. Se houver timeout de escrita, o resultado pode ser desconhecido. Nesses casos, confira o registro e sincronize antes de repetir. O sistema não repete gravações remotas automaticamente.

Tags e partidas criadas só no banco recebem IDs negativos. Para publicar uma delas, carregue-a do banco e selecione “ambos”: ela será criada remotamente, passando ID 0 à Ludopedia, e reconciliada com o ID retornado. Uma tag local precisa ser publicada antes de ser associada a um jogo na Ludopedia. Exclusões locais são mantidas mesmo se o registro ainda existir remotamente.

Para abandonar uma alteração local de campo e igualá-lo ao remoto, carregue os valores da fonte Ludopedia, marque esse campo e salve em “ambos”. Isso também envia o valor à Ludopedia; não existe botão de descarte local em lote nesta versão.

## Instalação totalmente online

1. Crie um repositório privado novo no GitHub e publique o conteúdo desta pasta na raiz. As ações de CI executam a validação de sintaxe e os testes a cada push/PR.
2. Crie um projeto Supabase e execute `supabase/migrations/001_workspace.sql` no SQL Editor. Isso cria o workspace, o controle de revisão e o limite de tentativas de login. As tabelas têm RLS habilitada; usuários anônimos/autenticados não têm acesso direto. Apenas o servidor utiliza a chave `service_role`.
3. Importe o repositório na Vercel, usando o preset Other. `vercel.json` configura os arquivos públicos, a função Node e as rotas. A cada push na branch de produção vinculada, a Vercel publica uma nova versão.
4. Configure as variáveis de ambiente de produção abaixo como segredos. `APP_ORIGIN` deve ser a origem HTTPS exata da URL final, sem caminho; quando o domínio mudar, atualize-a. Não coloque credenciais no código ou no repositório.
5. Publique/republique depois de configurar as variáveis. Consulte `/api/health`: ele informa apenas nomes de configurações faltantes, nunca seus valores. Faça o primeiro login e aguarde a sincronização.
6. Valide `/me`, consultas da coleção, filtros de partidas e imagem. Teste as gravações com um registro controlado e entre como convidado para confirmar o bloqueio da escrita.

### Variáveis de ambiente

| Variável | Uso |
| --- | --- |
| `APP_ORIGIN` | Ex.: `https://seu-aplicativo.vercel.app` |
| `ADMIN_NICK` | Nick reservado do administrador |
| `ADMIN_PASSWORD` | Senha do administrador, pelo menos 12 caracteres, configurada como segredo na Vercel |
| `GUEST_PASSWORD` | Senha genérica criada pelo administrador, pelo menos 12 caracteres, configurada como segredo |
| `SESSION_SECRET` | Segredo aleatório independente de pelo menos 32 caracteres para assinar sessões |
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave de serviço do projeto, exclusivamente no servidor |
| `LUDOPEDIA_ACCESS_TOKEN` | Token do proprietário do aplicativo na Ludopedia |

Opcionalmente, `ADMIN_PASSWORD_HASH` e `GUEST_PASSWORD_HASH` podem substituir as senhas em texto nas variáveis secretas. O hash, se presente, tem precedência. O utilitário `npm run password` gera um hash scrypt com entrada oculta; ele é uma alternativa de desenvolvimento, não um requisito de instalação ou uso. O aplicativo não retorna senhas, hashes ou tokens ao navegador.

`app_id` e `app_key` não são necessários para utilizar o token já existente. Não são armazenados nesta fase. OAuth de contas individuais não foi incluído: convidados consultam os dados do proprietário, sem conectar conta própria. A API restringe coleção e partidas ao usuário do token.

Trocar uma senha de ambiente impede novos logins com a senha antiga. Para invalidar também todas as sessões já emitidas, troque `SESSION_SECRET` e publique novamente. As sessões expiram em oito horas e usam cookie HttpOnly, Secure e SameSite Strict, com proteção de origem e CSRF para as chamadas POST. Os nicks de convidados são identificações informais, não identidades comprovadas.

## Limites da fonte banco próprio

O banco é uma cópia dos dados vinculados e pesquisados, não do catálogo inteiro. Consultas locais de coleção, partidas, tags, contagens e resumos incluem alterações locais. As contagens de partidas registradas em cada item da coleção refletem o valor recebido pela API; não são recalculadas quando partidas são alteradas apenas localmente. Agrupamentos locais usam formato explícito próprio, sem prometer reproduzir o algoritmo da Ludopedia.

Séries, lançamentos, usuários, mecânicas, categorias e imagem usam a resposta salva da consulta exata, quando disponível (até 100 consultas de referência). A busca local de jogos só alcança fichas já armazenadas. O filtro de expansões por jogo base exige uma resposta previamente consultada à Ludopedia. Ordenação local por ranking é recusada se o valor não estiver presente nas fichas, pois o schema público não o declara. Todos os filtros continuam disponíveis na fonte Ludopedia.

Em `dt_fim`, a data final das consultas de partidas é **exclusiva**, conforme a documentação. O filtro `id_mecanica` é mencionado em um texto auxiliar da documentação, mas não é declarado nos parâmetros de `/jogos`; por isso não foi inventado como campo suportado. A API está em versão alpha e seus retornos precisam ser confirmados em integração real.

## Verificação do código

O código de produção não usa dependências npm externas. Node.js 22 ou superior é suficiente para desenvolvimento e CI:

```sh
npm run check
npm test
```

Os testes usam um banco em memória somente dentro da suíte. A aplicação de produção não faz fallback para armazenamento local. O Supabase persiste o workspace como JSONB com controle otimista de revisão, adequado a esta fase de testes de uma única conta; o acesso em grande escala exigirá avaliar paginação do banco e normalização das tabelas. Nenhuma operação de sincronização tenta varrer o catálogo inteiro da Ludopedia.

Referências: [documentação Ludopedia](https://ludopedia.com.br/api/documentacao.html), [OpenAPI](https://ludopedia.com.br/api/openapi.yaml), [funções Node na Vercel](https://vercel.com/docs/functions/runtimes/node-js), [segurança da API Supabase](https://supabase.com/docs/guides/api/securing-your-api).
