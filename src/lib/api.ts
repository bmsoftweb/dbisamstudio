/**
 * Acesso ao servidor: login, bases salvas e as chamadas à BMapi (SQL, tabelas, estrutura, blobs).
 *
 * O servidor só repassa para a BMapi; a lógica das telas roda aqui no navegador. A BMapi devolve no máximo
 * "maxRows" linhas por consulta (truncated): quem precisa de mais busca em páginas (ver dbisam.ts).
 */

/** Valor de célula como a Grade usa. Booleano vira '1'/'0'; memo e blob vêm como '(Memo)', '(Graphic)'... (conteúdo só pelo /blob). */
export type Valor = string | number | null | { bin: string | null; bytes?: number };

/** Coluna de um resultado: nome e tipo do TFieldType sem o "ft" (String, Integer, Memo, Graphic...) */
export interface Coluna {
  name: string;
  type: string;
}

export interface Conjunto {
  colunas: Coluna[];
  linhas: Valor[][];
  /** Passou do maxRows da BMapi: há mais linhas */
  truncado: boolean;
}

export interface ResultadoSql {
  conjunto?: Conjunto;
  afetadas?: number;
  ms: number;
}

export interface CampoEstrutura {
  name: string;
  type: string;
  size: number;
  required: boolean;
  // Só com a BMapi atualizada (uTablesRoutes com as propriedades DBISAM)
  description?: string;
  default?: string;
  min?: string;
  max?: string;
  /** fcNoChange | fcUpper | fcLower */
  charCase?: string;
  compression?: number;
}

export interface IndiceEstrutura {
  name: string;
  /** Campos separados por ; */
  fields: string;
  primary: boolean;
  unique: boolean;
  descending: boolean;
  caseInsensitive?: boolean;
  descFields?: string;
  /** icNone | icDuplicateByte | icTrailingByte | icFull */
  compression?: string;
}

export interface Estrutura {
  table: string;
  fields: CampoEstrutura[];
  indexes: IndiceEstrutura[];
  description?: string;
  localeId?: number;
  userMajorVersion?: number;
  userMinorVersion?: number;
  lastAutoInc?: number;
  indexPageSize?: number;
  blobBlockSize?: number;
  encrypted?: boolean;
  recordCount?: number;
  tableSize?: number;
  lastUpdated?: string;
}

/** Base salva: a BMapi (url) e o token que escolhe a base DBISAM no config.ini dela */
export interface Conexao {
  id: number;
  nome: string;
  url: string;
}

export interface DadosConexao {
  id?: number;
  nome: string;
  url: string;
  /** '' ou undefined = mantém o salvo */
  token?: string;
}

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    public status = 0,
  ) {
    super(mensagem);
  }
}

export interface UsuarioSessao {
  id: number;
  nome: string;
  email: string;
}

let token = '';
let aoExpirar: (mensagem: string) => void = () => {};

export const definirToken = (t: string) => {
  token = t;
};
export const aoExpirarSessao = (fn: (mensagem: string) => void) => {
  aoExpirar = fn;
};

async function requisitar(metodo: string, rota: string, corpo?: unknown): Promise<globalThis.Response> {
  let resposta: globalThis.Response;
  try {
    resposta = await fetch(rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi('Sem resposta do servidor. Confira a sua conexão com a internet.');
  }
  if (!resposta.ok) {
    let d: { erro?: string } = {};
    try {
      d = await resposta.json();
    } catch {
      // resposta sem JSON (ex.: erro da própria Vercel)
    }
    const mensagem = d.erro || (resposta.status === 413 ? 'O conteúdo é grande demais para uma requisição.' : `Erro ${resposta.status} no servidor.`);
    if (resposta.status === 401 && rota !== '/api/login') aoExpirar(mensagem);
    throw new ErroApi(mensagem, resposta.status);
  }
  return resposta;
}

async function chamar<T>(metodo: string, rota: string, corpo?: unknown): Promise<T> {
  return (await (await requisitar(metodo, rota, corpo)).json()) as T;
}

export const login = (email: string, senha: string) =>
  chamar<{ token: string; usuario: UsuarioSessao; primeiroAcesso: boolean }>('POST', '/api/login', { email, senha });
export const validarSessao = () => chamar<{ usuario: UsuarioSessao }>('GET', '/api/sessao');
export const trocarSenha = (atual: string, nova: string) => chamar<{ ok: true }>('POST', '/api/minha-senha', { atual, nova });

export const listarConexoes = () => chamar<Conexao[]>('GET', '/api/conexoes');
export const salvarConexao = (c: DadosConexao) =>
  c.id ? chamar<Conexao>('PUT', `/api/conexoes/${c.id}`, c) : chamar<Conexao>('POST', '/api/conexoes', c);
export const excluirConexao = (id: number) => chamar<{ ok: true }>('DELETE', `/api/conexoes/${id}`);
export const testarConexao = (c: DadosConexao) => chamar<{ tabelas: number }>('POST', '/api/conexoes/testar', c);

// ==========================================================
// BMapi
// ==========================================================
const rotaBase = (base: number, rota: string) => `/api/bmapi/${base}/${rota}`;

/** Valor do JSON da BMapi como célula da Grade: data/hora com espaço no lugar do T, blob como (Memo), (Graphic)... */
function valorCelula(v: unknown, tipo: string): Valor {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (v === '[blob]' && ['Memo', 'WideMemo', 'Blob', 'Graphic', 'OraBlob', 'OraClob'].includes(tipo)) return `(${tipo})`;
  if (typeof v === 'string' && (tipo === 'DateTime' || tipo === 'TimeStamp')) return v.replace('T', ' ');
  if (typeof v === 'number' || typeof v === 'string') return v;
  return String(v);
}

interface RespostaBmapi {
  columns?: Coluna[];
  rows?: Record<string, unknown>[];
  truncated?: boolean;
  rowsAffected?: number;
}

/** Executa um comando (ou script separado por ";"). Parâmetros :NOME no SQL, valores em params. Exceção com a mensagem do DBISAM. */
export async function sql(base: number, texto: string, params?: Record<string, unknown>): Promise<ResultadoSql> {
  const ini = performance.now();
  const d = await chamar<RespostaBmapi>('POST', rotaBase(base, 'sql'), { sql: texto, params });
  const ms = performance.now() - ini;
  if (!d.columns) return { afetadas: d.rowsAffected ?? 0, ms };
  const colunas = d.columns;
  return {
    conjunto: { colunas, truncado: Boolean(d.truncated), linhas: (d.rows ?? []).map((r) => colunas.map((c) => valorCelula(r[c.name], c.type))) },
    ms,
  };
}

/** Linhas de um SELECT (exceção se não for SELECT). */
export async function consulta(base: number, texto: string, params?: Record<string, unknown>): Promise<Conjunto> {
  const r = await sql(base, texto, params);
  if (!r.conjunto) throw new Error('O comando não devolveu linhas.');
  return r.conjunto;
}

export async function tabelas(base: number): Promise<string[]> {
  const d = await chamar<{ tables: string[] }>('GET', rotaBase(base, 'tables'));
  return d.tables.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

export const estrutura = (base: number, tabela: string) => chamar<Estrutura>('GET', rotaBase(base, `structure/${encodeURIComponent(tabela)}`));

/** Bytes do campo blob/memo/graphic da 1ª linha do SELECT (imagem já sem o cabeçalho do Delphi); null se vazio. */
export async function lerBlob(base: number, texto: string, params?: Record<string, unknown>): Promise<Blob | null> {
  try {
    return await (await requisitar('POST', rotaBase(base, 'blob'), { sql: texto, params })).blob();
  } catch (e) {
    if (e instanceof ErroApi && e.status === 404) return null;
    throw e;
  }
}

/** Grava uma imagem (JPEG/PNG/GIF/BMP) no parâmetro :ARQUIVO de um INSERT/UPDATE. graphic = cabeçalho do TGraphicField. */
export const gravarBlob = (base: number, texto: string, params: Record<string, unknown>, base64: string, graphic: boolean) =>
  chamar<{ rowsAffected: number }>('POST', rotaBase(base, 'blob/upload'), { sql: texto, params, blobParam: 'ARQUIVO', data: base64, delphiHeader: graphic });
