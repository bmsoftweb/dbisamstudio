/**
 * Aba de tabela (UFrmTb do MDBSYS): os dados da tabela editáveis na grade, na ordem do índice escolhido e com o
 * filtro (WHERE) aplicado. A BMapi devolve no máximo "maxRows" linhas por consulta e o DBISAM 4 não tem OFFSET:
 * as linhas vêm em páginas, pela chave (ver depoisDe em dbisam.ts), conforme a grade rola.
 *
 * Edição como no TDBGrid: alterar uma linha a deixa pendente; sair dela (ou Gravar) grava; Esc/Descartar volta.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Check, Copy, Minus, Plus, RotateCw, Undo2 } from 'lucide-react';
import { BotaoRodape, Grade, type ColunaGrade, type GradeApi } from './Grade';
import { Carregando } from './ui';
import { ImagemDialog, MemoDialog } from './CampoBlob';
import { Coluna, Estrutura, Valor, consulta, estrutura as lerEstrutura, gravarBlob, lerBlob, sql } from '../lib/api';
import type { AbaApi, StatusAba } from '../lib/abas';
import { avisar, confirmar } from '../lib/avisos';
import { milhar } from '../lib/db';
import { camposChave, depoisDe, ehBlob, ehMemo, ehNumero, literalOuParam, orderBy, ordemDoIndice, ordemUnica, q, rotuloTipo, whereChave, type Ordem } from '../lib/dbisam';

const PAGINA = 500;

interface Props {
  base: number;
  tabela: string;
  onStatus: (s: StatusAba) => void;
}

const fmtData = (iso?: string) => (iso ? iso.replace(/^(\d{4})-(\d{2})-(\d{2})T?/, '$3/$2/$1 ') : '');

export function colunasGrade(cols: Coluna[], est?: Estrutura | null): ColunaGrade[] {
  return cols.map((c) => {
    const f = est?.fields.find((x) => x.name === c.name);
    return {
      titulo: c.name,
      subtitulo: rotuloTipo(c.type) + (f && f.size ? ` [${f.size}]` : ''),
      alinhar: ehNumero(c.type) ? 'dir' : undefined,
      editor: ehBlob(c.type) || c.type === 'AutoInc' ? 'nenhum' : c.type === 'Boolean' ? 'check' : c.type === 'Date' ? 'data' : c.type === 'DateTime' ? 'datahora' : 'texto',
      dica: f?.description || undefined,
      largura: Math.min(300, Math.max(60, ((f?.size || 10) + 2) * 8)),
    };
  });
}

/** O PintaGrid do MDBSYS: negativo em vermelho, campo de índice em negrito */
export function classeDado(cols: Coluna[], linhas: Valor[][], negrito: Set<string>) {
  return (l: number, c: number) => {
    const v = linhas[l]?.[c];
    const k = [typeof v === 'number' && v < 0 ? 'text-rose-600 dark:text-rose-400' : '', negrito.has(cols[c]?.name.toLowerCase()) ? 'font-bold' : ''].join(' ').trim();
    return k || undefined;
  };
}

export const AbaTabela = forwardRef<AbaApi, Props>(function AbaTabela({ base, tabela, onStatus }, ref) {
  const [est, setEst] = useState<Estrutura | null>(null);
  const [cols, setCols] = useState<Coluna[]>([]);
  const [linhas, setLinhas] = useState<Valor[][]>([]);
  const [temMais, setTemMais] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  /** Registros antes de linhas[0] (depois do Último, as linhas são só o fim da tabela) */
  const [inicio, setInicio] = useState(0);
  const [indice, setIndice] = useState<string | null>(null);
  const [filtro, setFiltro] = useState('');
  const [foco, setFoco] = useState({ l: 0, c: 0 });
  const [pend, setPend] = useState<{ l: number; original: Valor[] | null } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [cortado, setCortado] = useState(false);
  const [dialogo, setDialogo] = useState<React.ReactNode>(null);
  const grade = useRef<GradeApi>(null);
  // Cópia do estado para as funções assíncronas (a página que chega depois de um await vê o atual)
  const atual = useRef({ est, cols, linhas, temMais, inicio, indice, filtro, pend, buscando: false });
  atual.current = { ...atual.current, est, cols, linhas, temMais, inicio, indice, filtro, pend };

  const ordemIndice = (e: Estrutura, ix: string | null): Ordem[] => {
    const i = ix === null ? e.indexes.find((x) => x.primary) : e.indexes.find((x) => x.name === ix);
    return i ? ordemDoIndice(i) : [];
  };

  /**
   * Uma página: do começo ou depois da linha dada. invertido = de trás para frente (do fim, ou antes da linha dada);
   * as linhas voltam na ordem normal.
   */
  const buscar = useCallback(
    async (e: Estrutura, ix: string | null, f: string, depois: { cols: Coluna[]; linha: Valor[] } | null, invertido = false) => {
      const ordem = ordemIndice(e, ix);
      const unica = ordemUnica(ordem, e);
      const pag = unica && invertido ? unica.map((o) => ({ ...o, desc: !o.desc })) : unica;
      const params: Record<string, unknown> = {};
      const conds: string[] = [];
      if (f.trim()) conds.push(`(${f})`);
      if (depois && pag) conds.push(depoisDe(pag, depois.cols, depois.linha, params));
      const texto = `SELECT * FROM ${q(tabela)}${conds.length ? ' WHERE ' + conds.join(' AND ') : ''}${orderBy(pag ?? ordem)}${pag ? ` TOP ${PAGINA}` : ''}`;
      const c = await consulta(base, texto, params);
      if (invertido) c.linhas.reverse();
      // Sem primário não dá para paginar: fica o que a BMapi devolveu (maxRows)
      return { c, mais: pag ? c.linhas.length >= PAGINA || c.truncado : false, cortado: !pag && c.truncado };
    },
    [base, tabela],
  );

  const contar = useCallback(
    (f: string) =>
      consulta(base, `SELECT COUNT(*) AS N FROM ${q(tabela)}${f.trim() ? ` WHERE (${f})` : ''}`)
        .then((c) => {
          const n = Number(c.linhas[0]?.[0] ?? 0);
          setTotal(n);
          return n;
        })
        .catch(() => {
          setTotal(null);
          return null;
        }),
    [base, tabela],
  );

  /** Lê de novo do começo (F5, troca de índice ou filtro). Exceção se o filtro for inválido. */
  const abrir = useCallback(
    async (ix: string | null, f: string, e?: Estrutura) => {
      setCarregando(true);
      try {
        const es = e ?? (await lerEstrutura(base, tabela));
        const r = await buscar(es, ix, f, null);
        setEst(es);
        setCols(r.c.colunas);
        setLinhas(r.c.linhas);
        // Já no ref: quem chamou (Ir Para, Exportar) continua lendo páginas antes do próximo render
        Object.assign(atual.current, { est: es, cols: r.c.colunas, linhas: r.c.linhas, temMais: r.mais, inicio: 0, indice: ix, filtro: f, pend: null });
        setTemMais(r.mais);
        setInicio(0);
        setCortado(r.cortado);
        setIndice(ix);
        setFiltro(f);
        setPend(null);
        setFoco((x) => ({ l: 0, c: Math.min(x.c, Math.max(0, r.c.colunas.length - 1)) }));
        setTotal(null);
        void contar(f);
      } finally {
        setCarregando(false);
      }
    },
    [base, tabela, buscar, contar],
  );

  useEffect(() => {
    abrir(null, '').catch((e) => {
      avisar.erro(e);
      setCarregando(false);
    });
  }, [abrir]);

  const carregarMais = useCallback(async (): Promise<boolean> => {
    const a = atual.current;
    if (!a.est || !a.temMais || a.buscando || !a.linhas.length) return false;
    atual.current.buscando = true;
    try {
      const r = await buscar(a.est, a.indice, a.filtro, { cols: a.cols, linha: a.linhas[a.linhas.length - 1] });
      const novas = [...a.linhas, ...r.c.linhas];
      atual.current.linhas = novas;
      atual.current.temMais = r.mais;
      setLinhas(novas);
      setTemMais(r.mais);
      return r.c.linhas.length > 0;
    } catch (e) {
      avisar.erro(e);
      setTemMais(false);
      return false;
    } finally {
      atual.current.buscando = false;
    }
  }, [buscar]);

  // ==========================================================
  // Edição
  // ==========================================================
  const chave = useMemo(() => camposChave(est, cols), [est, cols]);
  const autoInc = cols.findIndex((c) => c.type === 'AutoInc');

  /** Grava a linha pendente (o Post). false se deu erro (a linha continua pendente). */
  const gravar = useCallback(async (): Promise<boolean> => {
    const { pend: p, linhas: ls, cols: cs } = atual.current;
    if (!p) return true;
    const linha = ls[p.l];
    const params: Record<string, unknown> = {};
    try {
      if (!p.original) {
        const i = cs.map((_, k) => k).filter((k) => linha[k] !== null && k !== autoInc);
        if (!i.length) throw new Error('Preencha ao menos um campo.');
        await sql(
          base,
          `INSERT INTO ${q(tabela)} (${i.map((k) => q(cs[k].name)).join(', ')}) VALUES (${i.map((k) => literalOuParam(linha[k], cs[k].type, params)).join(', ')})`,
          params,
        );
        setTotal((t) => (t === null ? t : t + 1));
      } else {
        const orig = p.original;
        const i = cs.map((_, k) => k).filter((k) => linha[k] !== orig[k]);
        if (i.length) {
          const sets = i.map((k) => `${q(cs[k].name)} = ${literalOuParam(linha[k], cs[k].type, params)}`).join(', ');
          const r = await sql(base, `UPDATE ${q(tabela)} SET ${sets} WHERE ${whereChave(chave, cs, orig, params)}`, params);
          if (!r.afetadas) avisar.alerta('Nenhum registro foi alterado: a linha pode ter sido mudada ou excluída por outro usuário. Use Recarregar (F5).');
        }
      }
      // Valor do AutoInc gerado e memos digitados voltam ao formato da grade
      let ai: Valor | undefined;
      if (!p.original && autoInc >= 0) ai = (await consulta(base, `SELECT MAX(${q(cs[autoInc].name)}) AS N FROM ${q(tabela)}`)).linhas[0]?.[0];
      const nova = linha.map((v, k) => (k === autoInc && ai !== undefined ? ai : ehBlob(cs[k].type) && v !== null ? `(${cs[k].type})` : v));
      const ls2 = atual.current.linhas.map((x, k) => (k === p.l ? nova : x));
      atual.current.linhas = ls2;
      atual.current.pend = null;
      setLinhas(ls2);
      setPend(null);
      return true;
    } catch (e) {
      avisar.erro(e);
      return false;
    }
  }, [base, tabela, chave, autoInc]);

  const descartar = useCallback(() => {
    const p = atual.current.pend;
    if (!p) return;
    grade.current?.cancelarEdicao();
    const ls = p.original ? atual.current.linhas.map((x, k) => (k === p.l ? p.original! : x)) : atual.current.linhas.filter((_, k) => k !== p.l);
    atual.current.linhas = ls;
    atual.current.pend = null;
    setLinhas(ls);
    setPend(null);
    if (!p.original) setFoco((f) => ({ ...f, l: Math.max(0, Math.min(f.l, ls.length - 1)) }));
  }, []);

  /** Troca um valor da linha l (pendente: a linha passa a ser a pendente, gravando antes a outra que estava). */
  const alterar = async (l: number, c: number, v: Valor) => {
    const p = atual.current.pend;
    if (p && p.l !== l && !(await gravar())) return;
    const ls = atual.current.linhas;
    if (!atual.current.pend) {
      atual.current.pend = { l, original: ls[l] };
      setPend(atual.current.pend);
    }
    const novas = ls.map((x, k) => (k === l ? x.map((y, j) => (j === c ? v : y)) : x));
    atual.current.linhas = novas;
    setLinhas(novas);
  };

  const inserir = async (clonar = false) => {
    if (!(await gravar())) return;
    const ls = atual.current.linhas;
    const l = Math.min(foco.l, ls.length);
    const base0 = clonar && ls[l] ? ls[l].map((v, k) => (k === autoInc || ehBlob(cols[k].type) ? null : v)) : cols.map(() => null);
    const novas = [...ls.slice(0, l), base0, ...ls.slice(l)];
    atual.current.linhas = novas;
    atual.current.pend = { l, original: null };
    setLinhas(novas);
    setPend(atual.current.pend);
    setFoco({ l, c: foco.c });
    setTimeout(() => grade.current?.focar(l, Math.max(0, cols.findIndex((c) => c.type !== 'AutoInc'))));
  };

  const excluir = async () => {
    const l = foco.l;
    const p = atual.current.pend;
    if (p?.l === l && !p.original) return descartar();
    if (!linhas[l]) return;
    if (!(await confirmar({ titulo: 'Excluir registro', mensagem: `Excluir o registro ${l + 1} da tabela ${tabela}?`, confirmar: 'Excluir' }))) return;
    try {
      const orig = p?.l === l ? p.original! : linhas[l];
      const params: Record<string, unknown> = {};
      await sql(base, `DELETE FROM ${q(tabela)} WHERE ${whereChave(chave, cols, orig, params)}`, params);
      const ls = atual.current.linhas.filter((_, k) => k !== l);
      atual.current.linhas = ls;
      if (p?.l === l) setPend((atual.current.pend = null));
      setLinhas(ls);
      setTotal((t) => (t === null ? t : t - 1));
    } catch (e) {
      avisar.erro(e);
    }
  };

  // ==========================================================
  // Campos blob (botão "..." do MDBSYS: duplo clique)
  // ==========================================================
  const abrirBlob = async (l: number, c: number) => {
    const col = cols[c];
    if (!col || !ehBlob(col.type)) return;
    const p = atual.current.pend;
    const nova = p?.l === l && !p.original;
    if (p && !nova && !(await gravar())) return;
    const onde = () => {
      const params: Record<string, unknown> = {};
      return { w: whereChave(chave, cols, atual.current.linhas[l], params), params };
    };
    const fechar = () => setDialogo(null);
    if (ehMemo(col.type)) {
      setDialogo(
        <MemoDialog
          campo={col.name}
          ler={async () => {
            const v = atual.current.linhas[l][c];
            if (nova) return typeof v === 'string' ? v : '';
            if (v === null) return '';
            const { w, params } = onde();
            const b = await lerBlob(base, `SELECT ${q(col.name)} FROM ${q(tabela)} WHERE ${w}`, params);
            // O DBISAM 4 grava o memo em ANSI
            return b ? new TextDecoder('windows-1252').decode(await b.arrayBuffer()) : '';
          }}
          onGravar={async (texto) => {
            if (nova) return void alterar(l, c, texto);
            const { w, params } = onde();
            params.MEMO = texto;
            await sql(base, `UPDATE ${q(tabela)} SET ${q(col.name)} = :MEMO WHERE ${w}`, params);
            const ls = atual.current.linhas.map((x, k) => (k === l ? x.map((y, j) => (j === c ? (texto === '' ? null : `(${col.type})`) : y)) : x));
            atual.current.linhas = ls;
            setLinhas(ls);
          }}
          onFechar={fechar}
        />,
      );
      return;
    }
    if (nova) return avisar.alerta('Grave o registro antes de colocar a imagem.');
    setDialogo(
      <ImagemDialog
        campo={col.name}
        ler={async () => {
          if (atual.current.linhas[l][c] === null) return null;
          const { w, params } = onde();
          return lerBlob(base, `SELECT ${q(col.name)} FROM ${q(tabela)} WHERE ${w}`, params);
        }}
        onGravar={async (b64) => {
          const { w, params } = onde();
          if (b64 === null) await sql(base, `UPDATE ${q(tabela)} SET ${q(col.name)} = NULL WHERE ${w}`, params);
          else await gravarBlob(base, `UPDATE ${q(tabela)} SET ${q(col.name)} = :ARQUIVO WHERE ${w}`, params, b64, col.type === 'Graphic');
          const ls = atual.current.linhas.map((x, k) => (k === l ? x.map((y, j) => (j === c ? (b64 === null ? null : `(${col.type})`) : y)) : x));
          atual.current.linhas = ls;
          setLinhas(ls);
        }}
        onFechar={fechar}
      />,
    );
  };

  // ==========================================================
  // API para a janela principal e status
  // ==========================================================
  // ==========================================================
  // Primeiro / Último: direto ao fim da tabela, sem ler o meio
  // ==========================================================
  /** Depois do Último, ao rolar para cima: a página antes da primeira linha carregada */
  const buscarAntes = useCallback(async () => {
    const a = atual.current;
    if (!a.est || a.inicio <= 0 || a.buscando || !a.linhas.length) return;
    atual.current.buscando = true;
    try {
      const r = await buscar(a.est, a.indice, a.filtro, { cols: a.cols, linha: a.linhas[0] }, true);
      const n = r.c.linhas.length;
      const novas = [...r.c.linhas, ...a.linhas];
      // A página que veio incompleta é o começo de verdade (o COUNT pode ter mudado desde o Último)
      const ini = r.mais ? Math.max(1, a.inicio - n) : 0;
      if (a.pend) {
        const p = { ...a.pend, l: a.pend.l + n };
        atual.current.pend = p;
        setPend(p);
      }
      atual.current.linhas = novas;
      atual.current.inicio = ini;
      setLinhas(novas);
      setInicio(ini);
    } catch (e) {
      avisar.erro(e);
    } finally {
      atual.current.buscando = false;
    }
  }, [buscar]);

  const colunaFoco = () => grade.current?.foco()?.coluna ?? 0;

  /** Volta a ler do começo, se as linhas carregadas não começam no primeiro registro */
  const doComeco = useCallback(async () => {
    const a = atual.current;
    if (a.inicio <= 0) return;
    if (!(await gravar())) throw new Error('Grave ou descarte a linha alterada antes.');
    await abrir(a.indice, a.filtro, a.est ?? undefined);
  }, [gravar, abrir]);

  const irPrimeiro = async () => {
    const c = colunaFoco();
    try {
      await doComeco();
    } catch (e) {
      return avisar.erro(e);
    }
    setTimeout(() => grade.current?.focar(0, c));
  };

  const irUltimo = async () => {
    const a = atual.current;
    const c = colunaFoco();
    if (a.est && a.temMais) {
      if (a.buscando || !(await gravar())) return;
      atual.current.buscando = true;
      setCarregando(true);
      try {
        const [r, n] = await Promise.all([buscar(a.est, a.indice, a.filtro, null, true), contar(a.filtro)]);
        const ini = r.mais ? Math.max(1, (n ?? 0) - r.c.linhas.length) : 0;
        atual.current.linhas = r.c.linhas;
        atual.current.temMais = false;
        atual.current.inicio = ini;
        setPend(null);
        setLinhas(r.c.linhas);
        setTemMais(false);
        setInicio(ini);
      } catch (e) {
        return avisar.erro(e);
      } finally {
        atual.current.buscando = false;
        setCarregando(false);
      }
    }
    setTimeout(() => grade.current?.focar(atual.current.linhas.length - 1, c));
  };

  useImperativeHandle(
    ref,
    (): AbaApi => ({
      colunas: () => atual.current.cols,
      linhas: () => atual.current.linhas,
      foco: () => {
        const f = grade.current?.foco();
        return f ? { linha: f.linha, coluna: f.coluna } : null;
      },
      focar: (l, c) => grade.current?.focar(l, c),
      temMais: () => atual.current.temMais,
      carregarMais,
      inicio: () => atual.current.inicio,
      doComeco,
      tabela: {
        nome: tabela,
        estrutura: () => atual.current.est,
        indice: () => atual.current.indice,
        definirIndice: (ix) => {
          void (async () => {
            if (!(await gravar())) return;
            abrir(ix, atual.current.filtro, atual.current.est ?? undefined).catch(avisar.erro);
          })();
        },
        filtro: () => atual.current.filtro,
        definirFiltro: async (f) => {
          if (!(await gravar())) throw new Error('Grave ou descarte a linha alterada antes.');
          await abrir(atual.current.indice, f, atual.current.est ?? undefined);
        },
        recarregar: async () => {
          descartar();
          await abrir(atual.current.indice, atual.current.filtro);
        },
      },
    }),
    [tabela, carregarMais, doComeco, abrir, gravar, descartar],
  );

  const negrito = useMemo(() => {
    const s = new Set<string>();
    for (const ix of est?.indexes ?? []) for (const f of ix.fields.split(';')) if (f) s.add(f.toLowerCase());
    return s;
  }, [est]);

  useEffect(() => {
    const col = cols[foco.c];
    const f = col && est?.fields.find((x) => x.name === col.name);
    const ix = indice === null ? '<Primary>' : indice;
    onStatus({
      registro: linhas.length ? `${milhar(inicio + Math.min(foco.l + 1, linhas.length))} de ${milhar(total ?? inicio + linhas.length)}${total === null && temMais ? '+' : ''}` : '0 de 0',
      indice: est?.indexes.some((x) => x.primary) || indice !== null ? ix : '',
      filtrado: Boolean(filtro.trim()),
      coluna: col ? `${col.name} | ${rotuloTipo(col.type)}${f?.size ? ` [${f.size}]` : ''}` : '',
      modificado: fmtData(est?.lastUpdated),
      autoInc: est?.lastAutoInc !== undefined ? String(est.lastAutoInc) : '',
      tamanho: est?.tableSize !== undefined ? `${(est.tableSize / 1024 / 1024).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB` : '',
    });
  }, [foco, linhas.length, inicio, total, temMais, indice, filtro, cols, est, onStatus]);

  // Sair da linha pendente grava (como o TDBGrid)
  const mudarFoco = (l: number, c: number) => {
    setFoco({ l, c });
    const p = atual.current.pend;
    if (p && p.l !== l) void gravar();
  };

  const colunasG = useMemo(() => colunasGrade(cols, est), [cols, est]);
  if (carregando && !est) return <Carregando texto={`Abrindo ${tabela}...`} />;

  const campoFoco = est?.fields.find((x) => x.name === cols[foco.c]?.name);

  return (
    <div
      className="flex-1 min-h-0 flex flex-col"
      onKeyDown={(e) => {
        if (e.key === 'F5') {
          e.preventDefault();
          void (async () => {
            if (atual.current.pend && !(await confirmar({ titulo: 'Recarregar', mensagem: 'Descartar a alteração não gravada e ler a tabela de novo?', confirmar: 'Descartar' }))) return;
            descartar();
            abrir(atual.current.indice, atual.current.filtro).catch(avisar.erro);
          })();
        } else if (e.key === 'Delete' && e.ctrlKey) {
          e.preventDefault();
          void excluir();
        } else if (e.key === 'Escape' && pend) descartar();
      }}
    >
      <div className="shrink-0 h-7 flex items-center gap-3 px-2 border-b border-borda bg-fundo2 text-xs">
        <span className="font-semibold">{tabela}</span>
        <span className="text-texto2 truncate">{est?.description}</span>
        {cortado && <span className="text-amber-600">Mostrando só as primeiras {linhas.length} linhas (tabela sem índice primário)</span>}
        <span className="ml-auto text-texto2 truncate" title="Descrição do campo">
          {campoFoco?.description}
        </span>
      </div>
      <Grade
        ref={grade}
        colunas={colunasG}
        linhas={linhas}
        editavel
        onAlterar={(l, c, v) => void alterar(l, c, v)}
        onFoco={mudarFoco}
        onDuploClique={(l, c) => void abrirBlob(l, c)}
        onFimDaRolagem={() => void carregarMais()}
        onInicioDaRolagem={() => void buscarAntes()}
        deslocamento={inicio}
        onPrimeiro={() => void irPrimeiro()}
        onUltimo={() => void irUltimo()}
        rodape={(pos, t) => `Registro ${milhar(inicio + pos)} de ${milhar(total ?? inicio + t)}${total === null && temMais ? '+' : ''}`}
        onInserir={() => void inserir()}
        classeCelula={classeDado(cols, linhas, negrito)}
        classeLinha={(l) => (pend?.l === l ? 'bg-amber-50 dark:bg-amber-950/40' : undefined)}
        rodapeAcoes={
          <>
            <BotaoRodape titulo="Incluir (Insert)" icone={Plus} onClick={() => void inserir()} />
            <BotaoRodape titulo="Clonar: novo registro com os valores do atual" icone={Copy} onClick={() => void inserir(true)} disabled={!linhas.length} />
            <BotaoRodape titulo="Excluir (Ctrl+Delete)" icone={Minus} onClick={() => void excluir()} disabled={!linhas.length} perigo />
            <BotaoRodape titulo="Gravar" icone={Check} onClick={() => void gravar()} disabled={!pend} />
            <BotaoRodape titulo="Descartar (Esc)" icone={Undo2} onClick={descartar} disabled={!pend} />
            <BotaoRodape titulo="Recarregar (F5)" icone={RotateCw} girando={carregando} onClick={() => abrir(indice, filtro).catch(avisar.erro)} />
          </>
        }
        vazio={filtro ? 'Nenhum registro no filtro.' : 'Tabela vazia.'}
      />
      {dialogo}
    </div>
  );
});
