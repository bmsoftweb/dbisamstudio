/**
 * Regras do DBISAM portadas do MDBSYS (UFrmDesign, UFrmDsnField, UFrmDsnIndex, UFrmFunc...): tipos de campo,
 * literais, e o SQL de criar/alterar tabela, que o Delphi fazia com CreateTable/AlterTable e aqui vai pela BMapi.
 * Funções puras (sem rede): testadas em dbisam.test.ts.
 */
import type { CampoEstrutura, Coluna, Estrutura, IndiceEstrutura, Valor } from './api';

/** Nome entre aspas duplas (o DBISAM aceita "nome" ou [nome]) */
export const q = (nome: string) => `"${nome.replace(/"/g, '')}"`;

/** Texto como literal: 'it''s' */
export const lit = (s: string) => "'" + s.replace(/'/g, "''") + "'";

// ==========================================================
// Tipos de campo (os do combo "Tipo" do UFrmDsnField)
// ==========================================================
/** tipo (nome do TFieldType sem "ft", como a BMapi devolve) -> SQL; com tamanho quando tem */
const TIPOS: Record<string, { rotulo: string; sql: string; tamanho?: boolean }> = {
  String: { rotulo: 'String', sql: 'VARCHAR', tamanho: true },
  FixedChar: { rotulo: 'FixedChar', sql: 'CHAR', tamanho: true },
  Guid: { rotulo: 'GUID', sql: 'GUID' },
  Bytes: { rotulo: 'Bytes', sql: 'BYTES', tamanho: true },
  VarBytes: { rotulo: 'VarBytes', sql: 'VARBYTES', tamanho: true },
  Blob: { rotulo: 'BLOB', sql: 'BLOB' },
  Graphic: { rotulo: 'Graphic', sql: 'GRAPHIC' },
  Memo: { rotulo: 'Memo', sql: 'MEMO' },
  Date: { rotulo: 'Date', sql: 'DATE' },
  Time: { rotulo: 'Time', sql: 'TIME' },
  DateTime: { rotulo: 'DateTime', sql: 'TIMESTAMP' },
  Boolean: { rotulo: 'Boolean', sql: 'BOOLEAN' },
  Smallint: { rotulo: 'SmallInt', sql: 'SMALLINT' },
  Word: { rotulo: 'Word', sql: 'WORD' },
  Integer: { rotulo: 'Integer', sql: 'INTEGER' },
  AutoInc: { rotulo: 'AutoInc', sql: 'AUTOINC' },
  Largeint: { rotulo: 'LargeInt', sql: 'LARGEINT' },
  Float: { rotulo: 'Float', sql: 'FLOAT' },
  Currency: { rotulo: 'Currency', sql: 'MONEY' },
  BCD: { rotulo: 'BCD', sql: 'DECIMAL', tamanho: true },
};

export const LISTA_TIPOS = Object.keys(TIPOS);
export const rotuloTipo = (tipo: string) => TIPOS[tipo]?.rotulo ?? tipo;
/** Tipos em que o tamanho vale (no BCD é o número de casas decimais) */
export const temTamanho = (tipo: string) => Boolean(TIPOS[tipo]?.tamanho);

const NUMEROS = ['Smallint', 'Word', 'Integer', 'AutoInc', 'Largeint', 'Float', 'Currency', 'BCD', 'FMTBcd'];
export const ehNumero = (tipo: string) => NUMEROS.includes(tipo);
export const ehInteiro = (tipo: string) => ['Smallint', 'Word', 'Integer', 'AutoInc', 'Largeint'].includes(tipo);
/** Campos que a BMapi devolve como '[blob]': o conteúdo só sai pelo /blob */
export const ehBlob = (tipo: string) => ['Memo', 'WideMemo', 'Blob', 'Graphic', 'OraBlob', 'OraClob'].includes(tipo);
export const ehMemo = (tipo: string) => tipo === 'Memo' || tipo === 'WideMemo';

export function tipoSql(tipo: string, tamanho: number): string {
  const t = TIPOS[tipo];
  if (!t) throw new Error(`Tipo de campo não suportado: ${tipo}`);
  if (tipo === 'BCD') return `DECIMAL(20,${tamanho || 0})`;
  return t.tamanho ? `${t.sql}(${tamanho})` : t.sql;
}

// ==========================================================
// Literais de valor (datas em ANSI, como o DBISAM exige no SQL)
// ==========================================================
/**
 * Valor da Grade como literal SQL do tipo da coluna. Datas no formato da BMapi (aaaa-mm-dd[Thh:nn:ss]).
 * Texto: undefined (vai por parâmetro, para não depender de escape).
 */
export function literal(v: Valor, tipo: string): string | undefined {
  if (v === null) return 'NULL';
  if (typeof v === 'object') throw new Error('Valor binário não pode ir no SQL.');
  const s = String(v);
  if (tipo === 'Boolean') return s === '1' || s.toLowerCase() === 'true' ? 'TRUE' : 'FALSE';
  if (ehNumero(tipo)) {
    const n = s.trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(n)) throw new Error(`Número inválido: ${s}`);
    return n;
  }
  if (tipo === 'Date') return lit(s.slice(0, 10));
  if (tipo === 'DateTime' || tipo === 'TimeStamp') return lit(s.replace('T', ' '));
  if (tipo === 'Time') return lit(s);
  return undefined;
}

/** Literal de um valor, com os textos em parâmetros (:P0, :P1...) acumulados em params. */
export function literalOuParam(v: Valor, tipo: string, params: Record<string, unknown>): string {
  const l = literal(v, tipo);
  if (l !== undefined) return l;
  const nome = `P${Object.keys(params).length}`;
  params[nome] = String(v);
  return `:${nome}`;
}

// ==========================================================
// Chave da linha (UPDATE/DELETE/blob) e paginação
// ==========================================================
/** Campos do índice primário; sem primário, todos os que não são blob (a linha inteira identifica). */
export function camposChave(est: Estrutura | null, colunas: Coluna[]): string[] {
  const pri = est?.indexes.find((i) => i.primary);
  if (pri && pri.fields) return pri.fields.split(';').filter(Boolean);
  // shortcut: sem primário, linhas idênticas são alteradas juntas; tabelas DBISAM do ERP sempre têm primário.
  return colunas.filter((c) => !ehBlob(c.type)).map((c) => c.name);
}

/** WHERE que identifica a linha pelos valores originais dos campos chave. */
export function whereChave(chave: string[], colunas: Coluna[], linha: Valor[], params: Record<string, unknown>): string {
  return chave
    .map((nome) => {
      const i = colunas.findIndex((c) => c.name.toLowerCase() === nome.toLowerCase());
      if (i < 0) throw new Error(`Campo chave ${nome} não está no resultado.`);
      const v = linha[i];
      return v === null ? `${q(nome)} IS NULL` : `${q(nome)} = ${literalOuParam(v, colunas[i].type, params)}`;
    })
    .join(' AND ');
}

export interface Ordem {
  campo: string;
  desc: boolean;
}

/** Ordem de um índice: campos e os que são descendentes (DescFields ou o índice todo). */
export function ordemDoIndice(ix: IndiceEstrutura): Ordem[] {
  const desc = new Set((ix.descFields ?? '').split(';').filter(Boolean).map((s) => s.toLowerCase()));
  return ix.fields
    .split(';')
    .filter(Boolean)
    .map((campo) => ({ campo, desc: ix.descending || desc.has(campo.toLowerCase()) }));
}

/** Ordem única para paginar: a escolhida + os campos do primário que faltam (null se não há primário). */
export function ordemUnica(ordem: Ordem[], est: Estrutura): Ordem[] | null {
  const pri = est.indexes.find((i) => i.primary);
  if (!pri) return null;
  const r = [...ordem];
  for (const o of ordemDoIndice(pri)) if (!r.some((x) => x.campo.toLowerCase() === o.campo.toLowerCase())) r.push(o);
  return r;
}

export const orderBy = (ordem: Ordem[]) => (ordem.length ? ' ORDER BY ' + ordem.map((o) => q(o.campo) + (o.desc ? ' DESC' : '')).join(', ') : '');

/**
 * Condição "depois da última linha lida" na ordem dada (paginação por chave, o DBISAM 4 não tem OFFSET):
 * (a > x) OR (a = x AND b > y) ...
 */
export function depoisDe(ordem: Ordem[], colunas: Coluna[], linha: Valor[], params: Record<string, unknown>): string {
  // shortcut: NULL na chave de ordenação não compara; linhas com NULL nesses campos podem ficar fora das páginas seguintes.
  const partes: string[] = [];
  for (let k = 0; k < ordem.length; k++) {
    const termos: string[] = [];
    for (let j = 0; j <= k; j++) {
      const i = colunas.findIndex((c) => c.name.toLowerCase() === ordem[j].campo.toLowerCase());
      if (i < 0) throw new Error(`Campo ${ordem[j].campo} não está no resultado.`);
      const v = linha[i];
      if (v === null) return partes.length ? `(${partes.join(' OR ')})` : '1 = 0';
      const val = literalOuParam(v, colunas[i].type, params);
      termos.push(`${q(ordem[j].campo)} ${j < k ? '=' : ordem[j].desc ? '<' : '>'} ${val}`);
    }
    partes.push(`(${termos.join(' AND ')})`);
  }
  return `(${partes.join(' OR ')})`;
}

// ==========================================================
// Estrutura (design da tabela)
// ==========================================================
export interface CampoDef {
  nome: string;
  tipo: string;
  tamanho: number;
  requerido: boolean;
  descricao: string;
  padrao: string;
  minimo: string;
  maximo: string;
  /** '' = sem mudança */
  caixa: '' | 'UPPER' | 'LOWER';
  compressao: number;
  /** Nome na tabela antes da alteração (campo que já existia) */
  orig?: string;
  /** Alterado no diálogo do campo */
  mexido?: boolean;
}

export type Compressao = 'NONE' | 'DUPBYTE' | 'TRAILBYTE' | 'FULL';

export interface IndiceDef {
  nome: string;
  /** Campos separados por ; */
  campos: string;
  /** Campos descendentes, separados por ; */
  desc: string;
  primario: boolean;
  unico: boolean;
  semCaixa: boolean;
  compressao: Compressao;
  orig?: string;
  mexido?: boolean;
}

export interface TabelaDef {
  nome: string;
  descricao: string;
  localeId: number;
  versaoMaior: number;
  versaoMenor: number;
  paginaIndice: number;
  blocoBlob: number;
  autoInc: number;
  /** Senha de criptografia: só vai no SQL se digitada */
  senha: string;
}

export const TABELA_NOVA: TabelaDef = {
  nome: '',
  descricao: '',
  localeId: 1046, // Portuguese (Brazil), o padrão do MDBSYS
  versaoMaior: 1,
  versaoMenor: 0,
  paginaIndice: 4096,
  blocoBlob: 512,
  autoInc: 0,
  senha: '',
};

export const campoNovo = (): CampoDef => ({
  nome: '',
  tipo: 'String',
  tamanho: 0,
  requerido: false,
  descricao: '',
  padrao: '',
  minimo: '',
  maximo: '',
  caixa: '',
  compressao: 0,
});

const compressaoIndice = (c?: string): Compressao =>
  !c ? 'NONE' : /Full/i.test(c) ? 'FULL' : /Duplicate/i.test(c) ? 'DUPBYTE' : /Trailing/i.test(c) ? 'TRAILBYTE' : 'NONE';

export function defsDaEstrutura(est: Estrutura): { tabela: TabelaDef; campos: CampoDef[]; indices: IndiceDef[] } {
  return {
    tabela: {
      nome: est.table,
      descricao: est.description ?? '',
      localeId: est.localeId ?? TABELA_NOVA.localeId,
      versaoMaior: est.userMajorVersion ?? 1,
      versaoMenor: est.userMinorVersion ?? 0,
      paginaIndice: est.indexPageSize ?? 4096,
      blocoBlob: est.blobBlockSize ?? 512,
      autoInc: est.lastAutoInc ?? 0,
      senha: '',
    },
    campos: est.fields.map((f: CampoEstrutura) => ({
      nome: f.name,
      tipo: f.type,
      tamanho: f.size,
      requerido: f.required,
      descricao: f.description ?? '',
      padrao: f.default ?? '',
      minimo: f.min ?? '',
      maximo: f.max ?? '',
      caixa: /Upper/i.test(f.charCase ?? '') ? 'UPPER' : /Lower/i.test(f.charCase ?? '') ? 'LOWER' : '',
      compressao: f.compression ?? 0,
      orig: f.name,
    })),
    indices: est.indexes.map((i) => ({
      nome: i.primary ? '' : i.name,
      campos: i.fields,
      desc: i.descFields ?? '',
      primario: i.primary,
      unico: i.unique,
      semCaixa: Boolean(i.caseInsensitive),
      compressao: compressaoIndice(i.compression),
      orig: i.primary ? '<Primary>' : i.name,
    })),
  };
}

/** Valor de DEFAULT/MIN/MAX: número e booleano crus, CURRENT_* como está, o resto entre aspas. */
function valorPadrao(s: string, tipo: string): string {
  if (/^CURRENT_(DATE|TIME|TIMESTAMP|GUID)$/i.test(s.trim())) return s.trim().toUpperCase();
  if (tipo === 'Boolean') return /^(true|1|s|sim)$/i.test(s.trim()) ? 'TRUE' : 'FALSE';
  if (ehNumero(tipo)) return s.trim().replace(',', '.');
  return lit(s);
}

/** Definição da coluna; at = posição (1..n) no ALTER TABLE. */
export function sqlCampo(c: CampoDef, at?: number): string {
  let s = `${q(c.nome)} ${tipoSql(c.tipo, c.tamanho)}`;
  if (at) s += ` AT ${at}`;
  if (c.descricao) s += ` DESCRIPTION ${lit(c.descricao.slice(0, 50))}`;
  if (c.requerido) s += ' NOT NULL';
  if (c.padrao !== '') s += ` DEFAULT ${valorPadrao(c.padrao, c.tipo)}`;
  if (c.minimo !== '') s += ` MIN ${valorPadrao(c.minimo, c.tipo)}`;
  if (c.maximo !== '') s += ` MAX ${valorPadrao(c.maximo, c.tipo)}`;
  if (c.caixa) s += ` CHARCASE ${c.caixa}`;
  if (c.compressao > 0) s += ` COMPRESS ${c.compressao}`;
  return s;
}

const colunasIndice = (ix: IndiceDef) => {
  const desc = new Set(ix.desc.split(';').filter(Boolean).map((x) => x.toLowerCase()));
  return ix.campos
    .split(';')
    .filter(Boolean)
    .map((c) => q(c) + (desc.has(c.toLowerCase()) ? ' DESC' : ''))
    .join(', ');
};

const sqlPrimario = (ix: IndiceDef) => `${ix.semCaixa ? 'NOCASE ' : ''}PRIMARY KEY (${colunasIndice(ix)}) COMPRESS ${ix.compressao}`;

export const sqlCriarIndice = (tabela: string, ix: IndiceDef) =>
  `CREATE ${ix.unico ? 'UNIQUE ' : ''}${ix.semCaixa ? 'NOCASE ' : ''}INDEX ${q(ix.nome)} ON ${q(tabela)} (${colunasIndice(ix)}) COMPRESS ${ix.compressao}`;

export const sqlExcluirIndice = (tabela: string, nome: string) => `DROP INDEX ${q(tabela)}.${q(nome)}`;

function opcoesTabela(t: TabelaDef, antes?: TabelaDef): string {
  const p: string[] = [];
  const mudou = (k: keyof TabelaDef) => !antes || antes[k] !== t[k];
  if (mudou('descricao')) p.push(`DESCRIPTION ${lit(t.descricao)}`);
  if (mudou('paginaIndice')) p.push(`INDEX PAGE SIZE ${t.paginaIndice}`);
  if (mudou('blocoBlob')) p.push(`BLOB BLOCK SIZE ${t.blocoBlob}`);
  if (mudou('localeId')) p.push(`LOCALE CODE ${t.localeId}`);
  if (t.senha) p.push(`ENCRYPTED WITH ${lit(t.senha)}`);
  if (mudou('versaoMaior') || mudou('versaoMenor')) p.push(`USER MAJOR VERSION ${t.versaoMaior} USER MINOR VERSION ${t.versaoMenor}`);
  if (mudou('autoInc')) p.push(`LAST AUTOINC ${t.autoInc}`);
  return p.join(' ');
}

export function validarDefs(t: TabelaDef, campos: CampoDef[], indices: IndiceDef[]) {
  if (!t.nome.trim()) throw new Error('Digite o nome da tabela');
  if (!campos.length) throw new Error('A tabela está sem campos');
  const nomes = new Set<string>();
  for (const c of campos) {
    if (!c.nome.trim()) throw new Error('Há campo sem nome');
    if (nomes.has(c.nome.toLowerCase())) throw new Error(`Campo repetido: ${c.nome}`);
    nomes.add(c.nome.toLowerCase());
  }
  if (indices.filter((i) => i.primario).length > 1) throw new Error('Só pode haver um índice primário');
  for (const i of indices) {
    if (!i.primario && !i.nome.trim()) throw new Error('Há índice sem nome');
    for (const f of i.campos.split(';').filter(Boolean)) if (!nomes.has(f.toLowerCase())) throw new Error(`Índice ${i.nome || 'primário'}: campo ${f} não existe`);
    if (!i.campos) throw new Error(`Índice ${i.nome || 'primário'} sem campos`);
  }
}

/** Comandos para criar a tabela: CREATE TABLE (com o primário e as opções) e um CREATE INDEX por secundário. */
export function sqlCriarTabela(t: TabelaDef, campos: CampoDef[], indices: IndiceDef[]): string[] {
  validarDefs(t, campos, indices);
  const partes = campos.map((c) => sqlCampo(c));
  const pri = indices.find((i) => i.primario);
  if (pri) partes.push(sqlPrimario(pri));
  const ops = opcoesTabela(t);
  return [
    `CREATE TABLE ${q(t.nome)} (${partes.join(', ')}${ops ? ' ' + ops : ''})`,
    ...indices.filter((i) => !i.primario).map((i) => sqlCriarIndice(t.nome, i)),
  ];
}

const mesmoIndice = (a: IndiceDef, b: IndiceDef) =>
  a.nome === b.nome && a.campos === b.campos && a.desc === b.desc && a.unico === b.unico && a.semCaixa === b.semCaixa && a.compressao === b.compressao;

/**
 * Comandos para alterar a tabela (o AlterTable do UFrmDesign): DROP INDEX dos secundários removidos ou mudados,
 * um ALTER TABLE (DROP/ADD/REDEFINE de campos, primário e opções, sem backup) e CREATE INDEX dos novos ou mudados.
 * Só campos novos, mexidos ou fora de lugar entram no ALTER: os outros ficam como estão no arquivo.
 */
export function sqlAlterarTabela(
  antes: { tabela: TabelaDef; campos: CampoDef[]; indices: IndiceDef[] },
  t: TabelaDef,
  campos: CampoDef[],
  indices: IndiceDef[],
): string[] {
  validarDefs(t, campos, indices);
  const nome = antes.tabela.nome;
  const cmds: string[] = [];

  // Índices secundários: os que sumiram ou mudaram saem antes do ALTER (podem usar campos que vão sair)
  const secAntes = antes.indices.filter((i) => !i.primario);
  const secDepois = indices.filter((i) => !i.primario);
  for (const a of secAntes) {
    const d = secDepois.find((x) => x.orig === a.orig);
    if (!d || d.mexido || !mesmoIndice(a, d)) cmds.push(sqlExcluirIndice(nome, a.orig!));
  }

  const ops: string[] = [];
  const mantidos = new Set(campos.filter((c) => c.orig).map((c) => c.orig!.toLowerCase()));
  const sim = antes.campos.map((c) => c.orig!).filter((o) => mantidos.has(o.toLowerCase()));
  for (const c of antes.campos) if (!mantidos.has(c.orig!.toLowerCase())) ops.push(`DROP COLUMN ${q(c.orig!)}`);

  // Posições: simula o ALTER aplicando cada ADD/REDEFINE ... AT na ordem
  campos.forEach((c, i) => {
    if (!c.orig) {
      ops.push(`ADD COLUMN ${sqlCampo(c, i + 1)}`);
      sim.splice(i, 0, c.nome);
      return;
    }
    const j = sim.findIndex((o) => o.toLowerCase() === c.orig!.toLowerCase());
    if (c.mexido || j !== i) {
      ops.push(`REDEFINE COLUMN ${q(c.orig)} ${sqlCampo(c, i + 1)}`);
      sim.splice(j, 1);
      sim.splice(i, 0, c.orig);
    }
  });

  const priAntes = antes.indices.find((i) => i.primario);
  const priDepois = indices.find((i) => i.primario);
  if (priAntes && !priDepois) ops.push('DROP PRIMARY KEY');
  else if (!priAntes && priDepois) ops.push(`ADD ${sqlPrimario(priDepois)}`);
  else if (priAntes && priDepois && (priDepois.mexido || !mesmoIndice(priAntes, priDepois))) ops.push(`REDEFINE ${sqlPrimario(priDepois)}`);

  const opcoes = opcoesTabela(t, antes.tabela);
  if (ops.length || opcoes) cmds.push(`ALTER TABLE ${q(nome)} ${ops.join(', ')}${opcoes ? ' ' + opcoes : ''} NOBACKUP`.replace(/  +/g, ' '));

  for (const d of secDepois) {
    const a = d.orig ? secAntes.find((x) => x.orig === d.orig) : undefined;
    if (!a || d.mexido || !mesmoIndice(a, d)) cmds.push(sqlCriarIndice(nome, d));
  }
  return cmds;
}

/** Colunas de um resultado de SELECT como campos de tabela nova (o SaveToTable do UFrmSaveResult). */
export function camposDoResultado(colunas: Coluna[]): CampoDef[] {
  return colunas.map((c) => ({
    ...campoNovo(),
    nome: c.name,
    tipo: c.type === 'AutoInc' ? 'Integer' : TIPOS[c.type] ? c.type : c.type === 'WideString' ? 'String' : 'Memo',
    tamanho: temTamanho(c.type) ? (c.type === 'BCD' ? 4 : 250) : 0,
  }));
}
