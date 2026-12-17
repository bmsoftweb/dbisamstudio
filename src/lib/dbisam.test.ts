import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Coluna, Estrutura } from './api';
import { campoNovo, defsDaEstrutura, depoisDe, literal, ordemUnica, sqlAlterarTabela, sqlCriarTabela, TABELA_NOVA, whereChave, type CampoDef, type IndiceDef } from './dbisam';

const campo = (nome: string, tipo: string, extra: Partial<CampoDef> = {}): CampoDef => ({ ...campoNovo(), nome, tipo, ...extra });
const pri = (campos: string): IndiceDef => ({ nome: '', campos, desc: '', primario: true, unico: true, semCaixa: false, compressao: 'NONE' });

test('literais: datas em ANSI, número com vírgula, booleano, texto fica para parâmetro', () => {
  assert.equal(literal('2026-12-17', 'Date'), "'2026-12-17'");
  assert.equal(literal('2026-12-17T10:20:30', 'DateTime'), "'2026-12-17 10:20:30'");
  assert.equal(literal('12,5', 'Float'), '12.5');
  assert.equal(literal('1', 'Boolean'), 'TRUE');
  assert.equal(literal(null, 'String'), 'NULL');
  assert.equal(literal("it's", 'String'), undefined);
  assert.throws(() => literal('abc', 'Integer'));
});

test('WHERE da chave usa parâmetro para texto e IS NULL', () => {
  const cols: Coluna[] = [
    { name: 'ID', type: 'Integer' },
    { name: 'Nome', type: 'String' },
  ];
  const p: Record<string, unknown> = {};
  assert.equal(whereChave(['ID', 'Nome'], cols, [5, "O'Neil"], p), '"ID" = 5 AND "Nome" = :P0');
  assert.deepEqual(p, { P0: "O'Neil" });
  assert.equal(whereChave(['Nome'], cols, [5, null], {}), '"Nome" IS NULL');
});

test('paginação por chave: ordem completada com o primário e condição lexicográfica', () => {
  const est = { table: 't', fields: [], indexes: [{ name: '', fields: 'ID', primary: true, unique: true, descending: false }] } as Estrutura;
  const ordem = ordemUnica([{ campo: 'Nome', desc: true }], est)!;
  assert.deepEqual(ordem, [
    { campo: 'Nome', desc: true },
    { campo: 'ID', desc: false },
  ]);
  const cols: Coluna[] = [
    { name: 'ID', type: 'Integer' },
    { name: 'Nome', type: 'String' },
  ];
  const p: Record<string, unknown> = {};
  assert.equal(depoisDe(ordem, cols, [7, 'B'], p), '(("Nome" < :P0) OR ("Nome" = :P1 AND "ID" > 7))');
});

test('CREATE TABLE com primário, opções e índice secundário', () => {
  const cmds = sqlCriarTabela(
    { ...TABELA_NOVA, nome: 'Teste', descricao: 'x' },
    [campo('ID', 'AutoInc'), campo('Nome', 'String', { tamanho: 30, requerido: true, padrao: 'a', caixa: 'UPPER' }), campo('V', 'BCD', { tamanho: 2, minimo: '0' })],
    [pri('ID'), { nome: 'ixNome', campos: 'Nome', desc: 'Nome', primario: false, unico: false, semCaixa: true, compressao: 'FULL' }],
  );
  assert.equal(
    cmds[0],
    `CREATE TABLE "Teste" ("ID" AUTOINC, "Nome" VARCHAR(30) NOT NULL DEFAULT 'a' CHARCASE UPPER, "V" DECIMAL(20,2) MIN 0, PRIMARY KEY ("ID") COMPRESS NONE DESCRIPTION 'x' INDEX PAGE SIZE 4096 BLOB BLOCK SIZE 512 LOCALE CODE 1046 USER MAJOR VERSION 1 USER MINOR VERSION 0 LAST AUTOINC 0)`,
  );
  assert.equal(cmds[1], 'CREATE NOCASE INDEX "ixNome" ON "Teste" ("Nome" DESC) COMPRESS FULL');
});

test('ALTER TABLE só mexe no que mudou e acerta as posições', () => {
  const est: Estrutura = {
    table: 'T',
    fields: [
      { name: 'ID', type: 'AutoInc', size: 0, required: false },
      { name: 'A', type: 'String', size: 10, required: false },
      { name: 'B', type: 'Integer', size: 0, required: false },
      { name: 'C', type: 'Date', size: 0, required: false },
    ],
    indexes: [
      { name: '', fields: 'ID', primary: true, unique: true, descending: false },
      { name: 'ixB', fields: 'B', primary: false, unique: false, descending: false },
    ],
  };
  const antes = defsDaEstrutura(est);
  // tira C, põe N na 2ª posição, renomeia B para B2 (mexido), A sem mudança
  const [id, a, b] = antes.campos;
  const campos = [id, campo('N', 'Integer'), a, { ...b, nome: 'B2', mexido: true }];
  const indices = [antes.indices[0], { ...antes.indices[1], campos: 'B2' }];
  assert.deepEqual(sqlAlterarTabela(antes, antes.tabela, campos, indices), [
    'DROP INDEX "T"."ixB"',
    'ALTER TABLE "T" DROP COLUMN "C", ADD COLUMN "N" INTEGER AT 2, REDEFINE COLUMN "B" "B2" INTEGER AT 4 NOBACKUP',
    'CREATE INDEX "ixB" ON "T" ("B2") COMPRESS NONE',
  ]);
  // nada mudou: nenhum comando
  assert.deepEqual(sqlAlterarTabela(antes, antes.tabela, antes.campos, antes.indices), []);
});

// Integração com uma BMapi de verdade, só em tabela de memória (nada vai para o disco da base):
// BMAPI_URL=http://localhost:9000 BMAPI_TOKEN=... npm test
const URL_BMAPI = process.env.BMAPI_URL;
const TOKEN = process.env.BMAPI_TOKEN;

test('SQL gerado roda no DBISAM (tabela em memória)', { skip: !URL_BMAPI || !TOKEN }, async () => {
  const rodar = async (sql: string) => {
    const r = await fetch(`${URL_BMAPI}/sql`, { method: 'POST', headers: { 'X-API-Key': TOKEN!, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql }) });
    const d = await r.json();
    assert.ok(d.success, `${sql}\n-> ${d.error}`);
    return d;
  };
  const nome = 'MEMORY\\zzdbisamstudio';
  await rodar(`DROP TABLE IF EXISTS "${nome}"`);
  const campos = [
    campo('ID', 'AutoInc'),
    campo('Nome', 'String', { tamanho: 30, requerido: true, padrao: 'x', descricao: 'Nome', caixa: 'UPPER' }),
    campo('Valor', 'Currency', { minimo: '0', maximo: '1000' }),
    campo('D', 'BCD', { tamanho: 2 }),
    campo('Obs', 'Memo', { compressao: 5 }),
    campo('Dt', 'Date'),
    campo('Ativo', 'Boolean', { padrao: 'true' }),
    campo('C', 'FixedChar', { tamanho: 3 }),
  ];
  const indices: IndiceDef[] = [pri('ID'), { nome: 'ixNome', campos: 'Nome;Dt', desc: 'Dt', primario: false, unico: false, semCaixa: true, compressao: 'DUPBYTE' }];
  const tabela = { ...TABELA_NOVA, nome, descricao: 'teste' };
  try {
    for (const c of sqlCriarTabela(tabela, campos, indices)) await rodar(c);
    await rodar(`INSERT INTO "${nome}" (Nome, Valor, Dt) VALUES ('ab', 10, ${literal('2026-12-17', 'Date')})`);

    const antes = { tabela, campos: campos.map((c) => ({ ...c, orig: c.nome })), indices: indices.map((i) => ({ ...i, orig: i.primario ? '<Primary>' : i.nome })) };
    const [id, n, v, d, obs, dt, ativo, c] = antes.campos;
    const novos = [id, { ...n, nome: 'Nome2', tamanho: 40, mexido: true }, campo('Novo', 'Integer'), d, v, obs, dt, ativo, c];
    const novosIdx = [antes.indices[0], { ...antes.indices[1], campos: 'Nome2;Dt' }];
    for (const cmd of sqlAlterarTabela(antes, { ...tabela, descricao: 'alterada', autoInc: 100 }, novos, novosIdx)) await rodar(cmd);

    const r = await rodar(`SELECT * FROM "${nome}"`);
    assert.deepEqual(
      r.columns.map((x: Coluna) => x.name),
      ['ID', 'Nome2', 'Novo', 'D', 'Valor', 'Obs', 'Dt', 'Ativo', 'C'],
    );
    assert.equal(r.rows[0].Nome2, 'AB');
    assert.equal(r.rows[0].Valor, 10);
  } finally {
    await rodar(`DROP TABLE IF EXISTS "${nome}"`);
  }
});
