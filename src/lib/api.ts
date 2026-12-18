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
  /** Base local: o navegador chama a BMapi direto (id negativo, guardada só neste navegador) */
  local?: boolean;
}

export interface DadosConexao {
  id?: number;
  nome: string;
  url: string;
  /** '' ou undefined = mantém o salvo */
  token?: string;
  local?: boolean;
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

// ==========================================================
// Bases locais: guardadas neste navegador (com o token) e acessadas por ele direto, sem passar pelo servidor do app.
// Servem para a BMapi que roda no próprio computador (localhost) ou na rede local, que o servidor na internet não alcança.
// ==========================================================
interface BaseLocal extends Conexao {
  token: string;
}
let chaveLocais = 'dbisamstudio_locais';
/** As bases locais são de cada usuário do app */
export const usarLocaisDe = (usuarioId: number) => (chaveLocais = `dbisamstudio_locais_${usuarioId}`);
function locais(): BaseLocal[] {
  try {
    return JSON.parse(localStorage.getItem(chaveLocais) || '[]') as BaseLocal[];
  } catch {
    return [];
  }
}
const gravarLocais = (l: BaseLocal[]) => localStorage.setItem(chaveLocais, JSON.stringify(l));
const semToken = ({ id, nome, url }: BaseLocal): Conexao => ({ id, nome, url, local: true });

function urlValida(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u)) throw new ErroApi('URL da BMapi inválida (ex.: http://localhost:9000).');
  return u;
}

export async function listarConexoes(): Promise<Conexao[]> {
  const doServidor = await chamar<Conexao[]>('GET', '/api/conexoes');
  return [...doServidor, ...locais().map(semToken)].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
}

export async function salvarConexao(c: DadosConexao): Promise<Conexao> {
  if (!c.local) return c.id ? chamar<Conexao>('PUT', `/api/conexoes/${c.id}`, c) : chamar<Conexao>('POST', '/api/conexoes', c);
  const l = locais();
  const nome = c.nome.trim();
  if (!nome) throw new ErroApi('Informe o nome.');
  if (l.some((x) => x.id !== c.id && x.nome.toLowerCase() === nome.toLowerCase())) throw new ErroApi('Já existe uma base local com esse nome.');
  const antiga = l.find((x) => x.id === c.id);
  const token = c.token || antiga?.token;
  if (!token) throw new ErroApi('Informe o token.');
  const nova: BaseLocal = { id: antiga?.id ?? Math.min(0, ...l.map((x) => x.id)) - 1, nome, url: urlValida(c.url), token, local: true };
  gravarLocais(antiga ? l.map((x) => (x.id === nova.id ? nova : x)) : [...l, nova]);
  return semToken(nova);
}

export async function excluirConexao(id: number) {
  if (id < 0) gravarLocais(locais().filter((x) => x.id !== id));
  else await chamar<{ ok: true }>('DELETE', `/api/conexoes/${id}`);
}

export async function testarConexao(c: DadosConexao): Promise<{ tabelas: number }> {
  if (!c.local) return chamar<{ tabelas: number }>('POST', '/api/conexoes/testar', c);
  const token = c.token || locais().find((x) => x.id === c.id)?.token;
  if (!token) throw new ErroApi('Informe o token.');
  const d = (await (await requisitarLocal({ url: urlValida(c.url), token }, 'GET', 'tables')).json()) as { tables: string[] };
  return { tabelas: d.tables.length };
}

// ==========================================================
// Importar do BMapi: as bases do config.ini da BMapi (GET /bases, com a chave de administrador dela)
// ==========================================================
export interface BaseBmapi {
  nome: string;
  /** allowWrite da base na BMapi */
  gravacao: boolean;
  maxRows: number;
}
/** Tokens da última lista de uma BMapi local (só em memória): a importação local grava a base com ele */
const tokensLidos = new Map<string, string>();

export async function basesDaBmapi(url: string, chave: string, local: boolean): Promise<BaseBmapi[]> {
  if (!local) return chamar<BaseBmapi[]>('POST', '/api/conexoes/bmapi-bases', { url, chave });
  const u = urlValida(url);
  if (!chave.trim()) throw new ErroApi('Informe a chave de administrador da BMapi.');
  let r: globalThis.Response;
  try {
    r = await fetch(`${u}/bases`, { headers: { 'X-Admin-Key': chave.trim() } });
  } catch {
    throw new ErroApi(`Sem resposta da BMapi em ${u}. Confira se ela está rodando e se o navegador tem permissão de acessar a rede local.`);
  }
  const d = (await r.json().catch(() => ({}))) as { success?: boolean; error?: string; bases?: { name: string; apiKey: string; allowWrite: boolean; maxRows: number }[] };
  if (r.status === 401) throw new ErroApi('Esta BMapi ainda não lista as bases: atualize-a para a versão com o "Importar do BMapi".');
  if (!d.success || !d.bases) throw new ErroApi(d.error || `Erro ${r.status} na BMapi.`);
  tokensLidos.clear();
  for (const b of d.bases) tokensLidos.set(b.name, b.apiKey);
  return d.bases.map((b) => ({ nome: b.name, gravacao: b.allowWrite, maxRows: b.maxRows }));
}

/** Cria a conexão com o nome e o token da base na BMapi */
export async function importarDaBmapi(url: string, chave: string, nome: string, local: boolean): Promise<Conexao> {
  if (!local) return chamar<Conexao>('POST', '/api/conexoes/importar', { url, chave, nome });
  const token = tokensLidos.get(nome);
  if (!token) throw new ErroApi('Liste as bases de novo.');
  return salvarConexao({ nome, url, token, local: true });
}

/** Chama a BMapi direto do navegador, com o mesmo tratamento de erro do repasse do servidor (server/bmapi.ts) */
async function requisitarLocal(b: { url: string; token: string }, metodo: string, rota: string, corpo?: unknown): Promise<globalThis.Response> {
  let r: globalThis.Response;
  try {
    r = await fetch(`${b.url}/${rota}`, {
      method: metodo,
      headers: { 'X-API-Key': b.token, ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi(
      `Sem resposta da BMapi em ${b.url}. Confira se ela está rodando neste computador e se o navegador tem permissão de acessar a rede local (ícone na barra de endereço).`,
    );
  }
  const status = (s: number) => (s === 404 ? 404 : 400);
  if ((r.headers.get('content-type') || '').includes('application/json')) {
    const d = (await r.clone().json().catch(() => ({}))) as { success?: boolean; error?: string };
    if (r.status >= 400 || d.success === false)
      throw new ErroApi(r.status === 401 ? 'Token da BMapi recusado (não cadastrado ou inválido).' : d.error || `Erro ${r.status} na BMapi.`, status(r.status));
    return r;
  }
  if (r.status >= 400) throw new ErroApi((await r.text()) || `Erro ${r.status} na BMapi.`, status(r.status));
  return r;
}

// ==========================================================
// BMapi
// ==========================================================
/** Rota da BMapi da base: pelo repasse do servidor, ou direto do navegador na base local */
function requisitarBase(base: number, metodo: string, rota: string, corpo?: unknown): Promise<globalThis.Response> {
  if (base > 0) return requisitar(metodo, `/api/bmapi/${base}/${rota}`, corpo);
  const b = locais().find((x) => x.id === base);
  if (!b) return Promise.reject(new ErroApi('Base local não encontrada neste navegador.', 404));
  return requisitarLocal(b, metodo, rota, corpo);
}
const chamarBase = async <T>(base: number, metodo: string, rota: string, corpo?: unknown) => (await (await requisitarBase(base, metodo, rota, corpo)).json()) as T;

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
  const d = await chamarBase<RespostaBmapi>(base, 'POST', 'sql', { sql: texto, params });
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
  const d = await chamarBase<{ tables: string[] }>(base, 'GET', 'tables');
  return d.tables.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

export const estrutura = (base: number, tabela: string) => chamarBase<Estrutura>(base, 'GET', `structure/${encodeURIComponent(tabela)}`);

/** Bytes do campo blob/memo/graphic da 1ª linha do SELECT (imagem já sem o cabeçalho do Delphi); null se vazio. */
export async function lerBlob(base: number, texto: string, params?: Record<string, unknown>): Promise<Blob | null> {
  try {
    return await (await requisitarBase(base, 'POST', 'blob', { sql: texto, params })).blob();
  } catch (e) {
    if (e instanceof ErroApi && e.status === 404) return null;
    throw e;
  }
}

/** Grava uma imagem (JPEG/PNG/GIF/BMP) no parâmetro :ARQUIVO de um INSERT/UPDATE. graphic = cabeçalho do TGraphicField. */
export const gravarBlob = (base: number, texto: string, params: Record<string, unknown>, base64: string, graphic: boolean) =>
  chamarBase<{ rowsAffected: number }>(base, 'POST', 'blob/upload', { sql: texto, params, blobParam: 'ARQUIVO', data: base64, delphiHeader: graphic });
