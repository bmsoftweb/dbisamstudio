import { Request, Response, Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { pool } from './db.js';
import { decifrar } from './segredo.js';

/**
 * Repasse para a BMapi (servidor Delphi que abre as bases DBISAM). O navegador monta o SQL e a lógica das telas;
 * aqui só se troca a conexão salva (URL + token) pela chamada à BMapi, sem expor o token ao navegador.
 */

export interface DadosBmapi {
  url: string;
  token: string;
}

/** Rotas da BMapi que o app usa. structure/<nome> já é validado pela própria BMapi (só letras, dígitos e _). */
const ROTAS = /^(sql|tables|structure\/[A-Za-z0-9_]+|blob|blob\/upload)$/;
const TEMPO_MS = 280_000; // abaixo do maxDuration da Vercel (vercel.json)

class Recusado extends Error {
  constructor(
    mensagem: string,
    public status = 400,
  ) {
    super(mensagem);
  }
}

export function validarUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u)) throw new Recusado('URL da BMapi inválida (ex.: http://servidor:9000).');
  return u;
}

export async function dadosDaConexao(usuarioId: number, id: number): Promise<DadosBmapi> {
  const [l] = await pool.query<RowDataPacket[]>('SELECT url, token FROM conexoes WHERE id = ? AND usuario_id = ?', [id, usuarioId]);
  if (!l.length) throw new Recusado('Conexão não encontrada.', 404);
  const token = decifrar(String(l[0].token));
  if (token === null) throw new Recusado('O token salvo desta conexão não abre mais (a chave do servidor mudou). Edite a conexão e informe o token de novo.');
  return { url: String(l[0].url), token };
}

/** Chama a BMapi; devolve status, tipo e corpo como vieram (o tratamento do erro é de quem chama). */
export async function chamarBmapi(b: DadosBmapi, metodo: string, rota: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) {
  let r: globalThis.Response;
  try {
    r = await fetch(`${b.url}/${rota}`, {
      method: metodo,
      headers: { 'X-API-Key': b.token, ...cabecalhos, ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_MS),
    });
  } catch (e) {
    const err = e as Error;
    if (err.name === 'TimeoutError') throw new Recusado('A BMapi não respondeu a tempo.', 502);
    // localhost/rede local é o computador de quem usa, não o do servidor: só a base local (o navegador chama direto) alcança
    const daRedeLocal = /^https?:\/\/(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(b.url);
    throw new Recusado(
      `Sem resposta da BMapi em ${b.url}.${daRedeLocal ? ' Para a BMapi do seu computador, exclua esta base e cadastre de novo com "Base local" ligado.' : ''}`,
      502,
    );
  }
  return { status: r.status, tipo: r.headers.get('content-type') || '', corpo: Buffer.from(await r.arrayBuffer()) };
}

export function createBmapiRouter(): Router {
  const r = Router();

  // /api/bmapi/:id/<rota da BMapi>: GET tables, GET structure/X, POST sql, POST blob, POST blob/upload
  r.all(/^\/api\/bmapi\/(\d+)\/(.+)$/, async (req: Request, res: Response) => {
    try {
      const id = Number(req.params[0]);
      const rota = String(req.params[1]);
      if (!ROTAS.test(rota)) throw new Recusado('Rota da BMapi não permitida.', 404);
      const b = await dadosDaConexao(res.locals.usuarioId, id);
      const resp = await chamarBmapi(b, req.method, rota, req.method === 'GET' ? undefined : req.body);

      if (resp.tipo.includes('application/json')) {
        const d = JSON.parse(resp.corpo.toString('utf8') || '{}');
        if (resp.status >= 400 || d.success === false) {
          // 401 da BMapi é token errado, não a sessão do app: não pode deslogar o usuário
          const erro = resp.status === 401 ? 'Token da BMapi recusado (não cadastrado ou inválido).' : d.error || `Erro ${resp.status} na BMapi.`;
          return res.status(resp.status === 404 ? 404 : 400).json({ erro });
        }
        return res.json(d);
      }
      // /blob: os bytes do campo (imagem, ou o conteúdo cru de um memo)
      if (resp.status >= 400) return res.status(resp.status === 404 ? 404 : 400).json({ erro: resp.corpo.toString('utf8') || `Erro ${resp.status} na BMapi.` });
      res.status(resp.status).type(resp.tipo || 'application/octet-stream').send(resp.corpo);
    } catch (e) {
      const err = e as Recusado;
      res.status(err instanceof Recusado ? err.status : 500).json({ erro: err.message });
    }
  });

  return r;
}
