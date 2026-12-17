# DBISAM Studio (dbsysweb)

@../../_claude/web.md

Versão web do MDBSYS (Delphi, em `../delphi/MDBSYS`), no mesmo molde do mysqlStudio, acessando as bases DBISAM pela BMapi (`D:\projetos\bm-api`).

- Porta fixa: 3079 (`PORT` no `.env`). `npm run dev`, `npm run lint`, `npm test`, `npm run build`.
- Banco do app (MySQL `bmdbisamstudio`): só `usuarios` e `conexoes` (`sql/001_criar_tabelas.sql`). O token da BMapi fica cifrado em `conexoes.token` e nunca volta ao navegador.
- Servidor fino: login, conexões e o proxy `/api/bmapi/:id/(sql|tables|structure/:t|blob|blob/upload)`. A lógica (DDL, paginação, edição, imp/exp) roda no navegador (`src/lib/dbisam.ts`, `src/lib/dados.ts`).
- SQL do DBISAM 4: `TOP n` vai no fim do SELECT; sem OFFSET (paginação por chave, `depoisDe`); opções de tabela sem vírgula depois das colunas; COMPRESS só em blobs.
- Testes de integração (`npm test` com `BMAPI_URL`/`BMAPI_TOKEN`) usam só tabelas `MEMORY\`; nunca gravar em base de cliente.
- As propriedades extras da estrutura (descrição, default, min/max, opções da tabela) dependem do `uTablesRoutes.pas` da BMapi recompilado; sem elas o Design avisa e trabalha com o básico.
