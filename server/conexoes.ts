import { Request, Response, Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from './db.js';
import { cifrar } from './segredo.js';
import { chamarBmapi, dadosDaConexao, validarUrl } from './bmapi.js';

/**
 * Bases salvas do usuário logado (a lista "Abrir Base" do MDBSYS): nome, URL da BMapi e o token (X-API-Key) que
 * escolhe a base DBISAM. O token fica cifrado e nunca volta para o navegador.
 */

class Invalido extends Error {}

interface Entrada {
  nome: string;
  url: string;
  /** undefined = mantém o salvo */
  token?: string;
}

function ler(body: unknown): Entrada {
  const b = (body || {}) as Record<string, unknown>;
  const nome = String(b.nome ?? '').trim();
  if (!nome) throw new Invalido('Informe o nome da base.');
  if (nome.length > 100) throw new Invalido('Nome grande demais.');
  let url: string;
  try {
    url = validarUrl(String(b.url ?? ''));
  } catch (e) {
    throw new Invalido((e as Error).message);
  }
  if (url.length > 255) throw new Invalido('URL grande demais.');
  const token = b.token === undefined || b.token === '' ? undefined : String(b.token).trim();
  if (token !== undefined && token.length > 200) throw new Invalido('Token grande demais.');
  return { nome, url, token };
}

const COLUNAS = 'id, nome, url';

/** Linha de bmapi.servidores como base a importar: url + port viram a URL da BMapi */
function doServidor(l: RowDataPacket) {
  const host = String(l.url ?? '').trim().replace(/\/+$/, '');
  const porta = String(l.port ?? '').trim();
  const url = (/^https?:\/\//i.test(host) ? host : `http://${host}`) + (porta && !/:\d+$/.test(host) ? `:${porta}` : '');
  return {
    id: Number(l.id),
    nome: String(l.identificacao || host).trim().slice(0, 100),
    url,
    // localhost só é alcançado pelo navegador deste computador
    local: /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url),
  };
}
const publica = (l: RowDataPacket) => ({ id: Number(l.id), nome: String(l.nome), url: String(l.url) });

export function createConexoesRouter(): Router {
  const r = Router();

  const falha = (res: Response, e: unknown) => {
    const err = e as { message: string; code?: string; status?: number };
    if (e instanceof Invalido) return res.status(400).json({ erro: err.message });
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ erro: 'Já existe uma base com esse nome.' });
    res.status(err.status || 500).json({ erro: err.message });
  };

  const uma = async (usuarioId: number, id: number) => {
    const [l] = await pool.query<RowDataPacket[]>(`SELECT ${COLUNAS} FROM conexoes WHERE id = ? AND usuario_id = ?`, [id, usuarioId]);
    return l.length ? publica(l[0]) : null;
  };

  r.get('/api/conexoes', async (_req: Request, res: Response) => {
    try {
      const [l] = await pool.query<RowDataPacket[]>(`SELECT ${COLUNAS} FROM conexoes WHERE usuario_id = ? ORDER BY nome`, [res.locals.usuarioId]);
      res.json(l.map(publica));
    } catch (e) {
      falha(res, e);
    }
  });

  r.post('/api/conexoes', async (req: Request, res: Response) => {
    try {
      const c = ler(req.body);
      if (!c.token) throw new Invalido('Informe o token da BMapi.');
      const [ok] = await pool.query<ResultSetHeader>('INSERT INTO conexoes (usuario_id, nome, url, token) VALUES (?, ?, ?, ?)', [
        res.locals.usuarioId,
        c.nome,
        c.url,
        cifrar(c.token),
      ]);
      res.status(201).json(await uma(res.locals.usuarioId, ok.insertId));
    } catch (e) {
      falha(res, e);
    }
  });

  r.put('/api/conexoes/:id', async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const c = ler(req.body);
      const [ok] = await pool.query<ResultSetHeader>(
        `UPDATE conexoes SET nome = ?, url = ?${c.token ? ', token = ?' : ''} WHERE id = ? AND usuario_id = ?`,
        c.token ? [c.nome, c.url, cifrar(c.token), id, res.locals.usuarioId] : [c.nome, c.url, id, res.locals.usuarioId],
      );
      if (!ok.affectedRows) return res.status(404).json({ erro: 'Base não encontrada.' });
      res.json(await uma(res.locals.usuarioId, id));
    } catch (e) {
      falha(res, e);
    }
  });

  r.delete('/api/conexoes/:id', async (req: Request, res: Response) => {
    try {
      const [ok] = await pool.query<ResultSetHeader>('DELETE FROM conexoes WHERE id = ? AND usuario_id = ?', [Number(req.params.id), res.locals.usuarioId]);
      if (!ok.affectedRows) return res.status(404).json({ erro: 'Base não encontrada.' });
      res.json({ ok: true });
    } catch (e) {
      falha(res, e);
    }
  });

  /**
   * "Importar do BMapi": as BMapis cadastradas no banco central (bmapi.servidores, o mesmo de onde a BMapi tira o
   * maxRows/allowWrite de cada token). Ao navegador vão nome e URL; o token só na importação de base local.
   */
  const servidor = async (id: number) => {
    const [l] = await pool.query<RowDataPacket[]>('SELECT id, url, port, token, identificacao FROM bmapi.servidores WHERE id = ?', [id]);
    if (!l.length) throw new Invalido('Base não encontrada em bmapi.servidores.');
    return { ...doServidor(l[0]), token: String(l[0].token ?? '') };
  };

  r.get('/api/conexoes/bmapi-servidores', async (_req: Request, res: Response) => {
    try {
      const [l] = await pool.query<RowDataPacket[]>('SELECT id, url, port, identificacao FROM bmapi.servidores ORDER BY identificacao');
      res.json(l.map(doServidor));
    } catch (e) {
      falha(res, e);
    }
  });

  /** Cria a conexão (base pelo servidor) ou devolve os dados com o token (base local, que fica no navegador) */
  r.post('/api/conexoes/importar', async (req: Request, res: Response) => {
    try {
      const s = await servidor(Number(req.body?.id));
      if (!s.token) throw new Invalido('Esta base não tem token em bmapi.servidores.');
      if (req.body?.local) return res.json({ nome: s.nome, url: s.url, token: s.token });
      const [ok] = await pool.query<ResultSetHeader>('INSERT INTO conexoes (usuario_id, nome, url, token) VALUES (?, ?, ?, ?)', [
        res.locals.usuarioId,
        s.nome,
        s.url,
        cifrar(s.token),
      ]);
      res.status(201).json(await uma(res.locals.usuarioId, ok.insertId));
    } catch (e) {
      falha(res, e);
    }
  });

  /** Testa os dados digitados (ainda não salvos); com id e sem token, usa o salvo. Devolve quantas tabelas a base tem. */
  r.post('/api/conexoes/testar', async (req: Request, res: Response) => {
    try {
      const c = ler(req.body);
      let token = c.token;
      if (!token && req.body?.id) token = (await dadosDaConexao(res.locals.usuarioId, Number(req.body.id))).token;
      if (!token) throw new Invalido('Informe o token da BMapi.');
      const resp = await chamarBmapi({ url: c.url, token }, 'GET', 'tables');
      const d = JSON.parse(resp.corpo.toString('utf8') || '{}');
      if (resp.status === 401) throw new Invalido('Token recusado pela BMapi (não cadastrado ou inválido).');
      if (!d.success) throw new Invalido(d.error || `Erro ${resp.status} na BMapi.`);
      res.json({ tabelas: (d.tables as string[]).length });
    } catch (e) {
      falha(res, e);
    }
  });

  return r;
}
