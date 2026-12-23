/**
 * Janela principal (o TFrmMain do MDBSYS): barra com Abrir Base, Novo SQL, Extras, Index, Filtro, Locate, Coluna,
 * Ir Para, Imp/Exp; lista de tabelas à esquerda; tabelas e SQLs em abas; barra de status. Antes disso, o login.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, Columns3, Database, FileCode, FileDown, Filter, FilterX, FolderOpen, KeyRound, ListOrdered, LogOut, Moon, RefreshCw, Search, Sun, Table2, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import { Conexao, ErroApi, UsuarioSessao, aoExpirarSessao, definirToken, listarConexoes, sql, tabelas as lerTabelas, trocarSenha, usarLocaisDe, validarSessao } from './lib/api';
import { Tema, aplicarTema, lerSessao, limparSessao, salvarSessao, temaInicial } from './lib/sessao';
import { avisar, pedirTexto } from './lib/avisos';
import type { AbaApi, StatusAba } from './lib/abas';
import { milhar } from './lib/db';
import { q } from './lib/dbisam';
import { Avisos } from './components/Avisos';
import { Login } from './components/Login';
import { AbaTabela } from './components/AbaTabela';
import { AbaSql } from './components/AbaSql';
import { Design, ListaFiltrada } from './components/Design';
import { AbrirBase, CopiarTabela, EscolherIndice, Filtro, Funcao, ImpExp, IrPara, Localizar, exportarExcel, type TipoFuncao } from './components/Ferramentas';
import { Barra, Botao, BotaoBarra, CAMPO, Carregando, Dialogo, Divisor, ItemMenu, LinhaCampo, MenuContexto, SeparadorBarra, useTamanho } from './components/ui';

const BASE = 'dbisamstudio_base';

export default function App() {
  const [tema, setTema] = useState<Tema>(temaInicial);
  const [sessao, setSessao] = useState(lerSessao);
  const [conferida, setConferida] = useState(false);
  const [avisoLogin, setAvisoLogin] = useState<string | null>(null);

  useEffect(() => aplicarTema(tema), [tema]);

  const sair = useCallback((mensagem: string | null = null) => {
    limparSessao();
    definirToken('');
    setSessao(null);
    setAvisoLogin(mensagem);
  }, []);

  // Sessão guardada no navegador: confere no servidor antes de abrir o app
  useEffect(() => {
    aoExpirarSessao((mensagem) => sair(mensagem));
    if (!sessao) return setConferida(true);
    definirToken(sessao.token);
    validarSessao()
      .catch((e) => {
        if (e instanceof ErroApi && e.status === 401) sair(e.message);
      })
      .finally(() => setConferida(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entrar = (usuario: UsuarioSessao, token: string, lembrar: boolean) => {
    definirToken(token);
    salvarSessao({ usuario, token }, lembrar);
    setAvisoLogin(null);
    setSessao({ usuario, token });
  };

  const trocarTema = () => setTema(tema === 'dark' ? 'light' : 'dark');
  return (
    <>
      {!conferida ? (
        <div className="h-full flex">
          <Carregando />
        </div>
      ) : sessao ? (
        <Principal key={sessao.usuario.id} usuario={sessao.usuario} tema={tema} onTema={trocarTema} onSair={() => sair()} />
      ) : (
        <Login avisoInicial={avisoLogin} tema={tema} onTrocarTema={trocarTema} onEntrar={entrar} />
      )}
      <Avisos />
    </>
  );
}

// ==========================================================
// Janela principal
// ==========================================================
interface Aba {
  id: string;
  tipo: 'tabela' | 'sql';
  titulo: string;
  tabela?: string;
  /** Muda ao alterar a estrutura: remonta a aba */
  versao: number;
}

let proximaAba = 1;
const novoId = () => `aba${proximaAba++}`;

const Principal: React.FC<{ usuario: UsuarioSessao; tema: Tema; onTema: () => void; onSair: () => void }> = ({ usuario, tema, onTema, onSair }) => {
  const [base, setBase] = useState<Conexao | null>(null);
  const [lista, setLista] = useState<string[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [filtroLista, setFiltroLista] = useState('');
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [ancora, setAncora] = useState<string | null>(null);
  const [abas, setAbas] = useState<Aba[]>([]);
  const [ativa, setAtiva] = useState('');
  const [status, setStatus] = useState<Record<string, StatusAba>>({});
  const [dialogo, setDialogo] = useState<React.ReactNode>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; itens: ItemMenu[] } | null>(null);
  const [largura, arrastar] = useTamanho(240, 150);
  const apis = useRef(new Map<string, AbaApi>());
  const contadorSql = useRef(0);

  const fecharDialogo = () => setDialogo(null);
  const aba = abas.find((a) => a.id === ativa);
  const api = () => (aba ? apis.current.get(aba.id) : undefined);

  const lerLista = useCallback(async (b: Conexao) => {
    setCarregandoLista(true);
    try {
      const t = await lerTabelas(b.id);
      setLista(t);
      setMarcadas((m) => new Set([...m].filter((x) => t.includes(x))));
    } catch (e) {
      avisar.erro(e);
    } finally {
      setCarregandoLista(false);
    }
  }, []);

  const abrirBase = useCallback(
    (c: Conexao) => {
      setDialogo(null);
      setBase(c);
      setAbas([]);
      setStatus({});
      setMarcadas(new Set());
      setLista([]);
      localStorage.setItem(BASE, String(c.id));
      void lerLista(c);
    },
    [lerLista],
  );

  // Reabre a última base usada (o MDBSYS abria a base do último uso)
  useEffect(() => {
    usarLocaisDe(usuario.id);
    const ultima = Number(localStorage.getItem(BASE));
    listarConexoes()
      .then((l) => {
        const c = l.find((x) => x.id === ultima);
        if (c) abrirBase(c);
        else setDialogo(<AbrirBase atual={null} onAbrir={abrirBase} onFechar={() => setDialogo(null)} />);
      })
      .catch(avisar.erro);
  }, [abrirBase, usuario.id]);

  const visiveis = useMemo(() => lista.filter((t) => t.toLowerCase().includes(filtroLista.toLowerCase())), [lista, filtroLista]);
  const selecao = () => lista.filter((t) => marcadas.has(t));

  const abrirTabela = (t: string) => {
    const ja = abas.find((a) => a.tipo === 'tabela' && a.tabela === t);
    if (ja) return setAtiva(ja.id);
    const id = novoId();
    setAbas((as) => [...as, { id, tipo: 'tabela', titulo: t, tabela: t, versao: 0 }]);
    setAtiva(id);
  };

  const novoSql = () => {
    if (!base) return avisar.alerta('Abra uma base primeiro');
    const id = novoId();
    setAbas((as) => [...as, { id, tipo: 'sql', titulo: `SQL ${++contadorSql.current}`, versao: 0 }]);
    setAtiva(id);
  };

  const fechar = (id: string) => {
    apis.current.delete(id);
    setAbas((as) => {
      const i = as.findIndex((a) => a.id === id);
      const resto = as.filter((a) => a.id !== id);
      if (id === ativa) setAtiva(resto[Math.min(i, resto.length - 1)]?.id ?? '');
      return resto;
    });
  };

  /** Depois de alterar, renomear, esvaziar ou deletar: as abas da tabela remontam (ou fecham) */
  const tabelasMudaram = (nomes: string[], fecharAbas = false) => {
    const n = nomes.map((x) => x.toLowerCase());
    const afetada = (a: Aba) => a.tipo === 'tabela' && n.includes(a.tabela!.toLowerCase());
    if (fecharAbas) abas.filter(afetada).forEach((a) => fechar(a.id));
    else setAbas((as) => as.map((a) => (afetada(a) ? { ...a, versao: a.versao + 1 } : a)));
    if (base) void lerLista(base);
  };

  // ---------- Lista de tabelas: seleção como no ListBox multiselect ----------
  const clicarTabela = (e: React.MouseEvent, t: string) => {
    if (e.shiftKey && ancora) {
      const [a, b] = [visiveis.indexOf(ancora), visiveis.indexOf(t)].sort((x, y) => x - y);
      setMarcadas(new Set(visiveis.slice(a, b + 1)));
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const m = new Set(marcadas);
      if (m.has(t)) m.delete(t);
      else m.add(t);
      setMarcadas(m);
    } else setMarcadas(new Set([t]));
    setAncora(t);
  };

  const teclaLista = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setMarcadas(new Set(visiveis));
    } else if (e.key === 'Enter') selecao().forEach(abrirTabela);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = ancora ? visiveis.indexOf(ancora) : -1;
      const t = visiveis[Math.max(0, Math.min(visiveis.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (!t) return;
      setMarcadas(new Set([t]));
      setAncora(t);
      document.getElementById(`tab-${t}`)?.scrollIntoView({ block: 'nearest' });
    }
  };

  // ---------- Ações da barra ----------
  const precisaBase = () => {
    if (!base) avisar.alerta('Abra uma base primeiro');
    return base;
  };
  const precisaSelecao = (uma = false) => {
    const s = selecao();
    if (!s.length) avisar.alerta('Selecione a tabela na lista');
    else if (uma && s.length > 1) avisar.alerta('Selecione só uma tabela');
    else return s;
    return null;
  };
  const precisaAba = (tabela = false) => {
    const a = api();
    if (!a) avisar.alerta('Abra uma tabela ou um SQL');
    else if (tabela && !a.tabela) avisar.alerta('Só nas abas de tabela');
    else return a;
    return null;
  };

  const design = (tabela?: string) => {
    const b = precisaBase();
    if (!b) return;
    setDialogo(
      <Design
        base={b.id}
        tabela={tabela}
        onFechar={fecharDialogo}
        onFeito={(nome) => {
          fecharDialogo();
          tabelasMudaram(tabela ? [tabela, nome] : [nome], Boolean(tabela && tabela.toLowerCase() !== nome.toLowerCase()));
        }}
      />,
    );
  };

  const renomear = async () => {
    const b = precisaBase();
    const s = b && precisaSelecao(true);
    if (!b || !s) return;
    const novo = await pedirTexto({
      titulo: 'Renomear Tabela',
      rotulo: 'Novo nome:',
      padrao: s[0],
      tom: 'normal',
      validar: (v) => (!/^[A-Za-z0-9_]+$/.test(v) ? 'Nome inválido' : lista.some((t) => t.toLowerCase() === v.toLowerCase() && t !== s[0]) ? 'Já existe uma tabela com esse nome' : ''),
    });
    if (!novo || novo === s[0]) return;
    try {
      await sql(b.id, `RENAME TABLE ${q(s[0])} TO ${q(novo)}`);
      tabelasMudaram([s[0]], true);
      setMarcadas(new Set([novo]));
    } catch (e) {
      avisar.erro(e);
    }
  };

  const funcao = (tipo: TipoFuncao) => {
    const b = precisaBase();
    const s = b && precisaSelecao();
    if (!b || !s) return;
    setDialogo(<Funcao base={b.id} tipo={tipo} tabelas={s} onFeito={() => tabelasMudaram(s, tipo === 'deletar')} onFechar={fecharDialogo} />);
  };

  const copiar = () => {
    const b = precisaBase();
    const s = b && precisaSelecao();
    if (!b || !s) return;
    setDialogo(<CopiarTabela base={b.id} tabelas={s} existentes={lista} onFeito={() => void lerLista(b)} onFechar={fecharDialogo} />);
  };

  const indice = () => {
    const a = precisaAba(true);
    if (a) setDialogo(<EscolherIndice aba={a} onFechar={fecharDialogo} />);
  };
  const filtro = () => {
    const a = precisaAba(true);
    if (a) setDialogo(<Filtro aba={a} onFechar={fecharDialogo} />);
  };
  const localizar = () => {
    const a = precisaAba();
    if (a) setDialogo(<Localizar aba={a} onFechar={fecharDialogo} />);
  };
  const irPara = () => {
    const a = precisaAba();
    if (a) setDialogo(<IrPara aba={a} onFechar={fecharDialogo} />);
  };
  const coluna = () => {
    const a = precisaAba();
    if (!a) return;
    const cols = a.colunas().map((c) => c.name);
    const f = a.foco();
    setDialogo(
      <ListaFiltrada
        titulo="Coluna"
        itens={cols}
        inicial={cols[f?.coluna ?? 0]}
        onFechar={fecharDialogo}
        onOk={(c) => {
          fecharDialogo();
          a.focar(f?.linha ?? 0, cols.indexOf(c));
        }}
      />,
    );
  };
  const impExp = (exportar: boolean) => {
    const a = precisaAba(true);
    if (a && base) setDialogo(<ImpExp aba={a} exportar={exportar} nome={a.tabela!.nome} base={base.id} onFeito={() => void a.tabela!.recarregar()} onFechar={fecharDialogo} />);
  };
  const excel = async () => {
    const a = precisaAba();
    if (!a) return;
    try {
      await exportarExcel(a, a.tabela?.nome ?? aba!.titulo);
    } catch (e) {
      avisar.erro(e);
    }
  };
  const recarregar = () => {
    if (!precisaBase()) return;
    void lerLista(base!);
    void api()?.tabela?.recarregar().catch(avisar.erro);
  };

  const abrirMenu = (e: React.MouseEvent, itens: ItemMenu[]) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 2, itens });
  };
  const it = (texto: string, onClick: () => void, icone?: LucideIcon, extra: Partial<Exclude<ItemMenu, '-'>> = {}): ItemMenu => ({ texto, onClick, icone, ...extra });

  const menuExtras: ItemMenu[] = [
    it('Nova Tabela...', () => design()),
    it('Alterar Tabela...', () => {
      const s = precisaSelecao(true);
      if (s) design(s[0]);
    }),
    it('Renomear Tabela...', () => void renomear()),
    it('Copiar Tabela...', copiar),
    '-',
    it('Reparar Tabela...', () => funcao('reparar')),
    it('Verificar Tabela...', () => funcao('verificar')),
    it('Otimizar Tabela...', () => funcao('otimizar')),
    '-',
    it('Esvaziar Tabela...', () => funcao('esvaziar'), undefined, { perigo: true }),
    it('Deletar Tabela...', () => funcao('deletar'), undefined, { perigo: true }),
  ];

  // Atalhos do MDBSYS (fora dos diálogos)
  const atalhos = useRef<(e: KeyboardEvent) => void>(() => {});
  atalhos.current = (e) => {
    if (dialogo || menu) return;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    const fazer = (f: () => void) => {
      e.preventDefault();
      f();
    };
    if (k === 'F1') fazer(() => setDialogo(<AbrirBase atual={base?.id ?? null} onAbrir={abrirBase} onFechar={fecharDialogo} />));
    else if (ctrl && k.toLowerCase() === 'q') fazer(() => novoSql());
    else if (k === 'F3') fazer(filtro);
    else if (k === 'F4') fazer(localizar);
    else if (k === 'F6') fazer(coluna);
    else if (ctrl && k.toLowerCase() === 'r') fazer(recarregar);
    else if (ctrl && k === 'F4' && aba) fazer(() => fechar(aba.id));
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => atalhos.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  const esquema = useMemo(() => Object.fromEntries(lista.map((t) => [t, [] as string[]])), [lista]);
  const st = aba ? status[aba.id] : undefined;
  const onStatus = useCallback((id: string) => (s: StatusAba) => setStatus((x) => ({ ...x, [id]: s })), []);
  const statusPor = useMemo(() => new Map<string, (s: StatusAba) => void>(), []);
  const statusDe = (id: string) => {
    if (!statusPor.has(id)) statusPor.set(id, onStatus(id));
    return statusPor.get(id)!;
  };

  return (
    <div className="h-full flex flex-col bg-fundo text-texto text-xs">
      {/* Barra principal */}
      <Barra>
        <Database className="w-4 h-4 mx-1.5 text-yellow-600 shrink-0" />
        <BotaoBarra icone={FolderOpen} titulo="Abrir Base (F1)" texto onClick={() => setDialogo(<AbrirBase atual={base?.id ?? null} onAbrir={abrirBase} onFechar={fecharDialogo} />)} />
        <BotaoBarra icone={FileCode} titulo="Novo SQL (Ctrl+Q)" texto onClick={() => novoSql()} />
        <BotaoBarra icone={Table2} titulo="Abrir Tabela" onClick={() => precisaSelecao()?.forEach(abrirTabela)} />
        <BotaoBarra icone={Wrench} titulo="Extras" texto onClick={(e) => abrirMenu(e, menuExtras)} />
        <SeparadorBarra />
        <BotaoBarra icone={ListOrdered} titulo="Index" texto onClick={indice} />
        <BotaoBarra icone={Filter} titulo="Filtro (F3)" texto onClick={filtro} />
        <BotaoBarra icone={FilterX} titulo="Limpar Filtro" disabled={!st?.filtrado} onClick={() => void api()?.tabela?.definirFiltro('').catch(avisar.erro)} />
        <BotaoBarra icone={Search} titulo="Locate (F4)" texto onClick={localizar} />
        <BotaoBarra icone={Columns3} titulo="Coluna (F6)" texto onClick={coluna} />
        <BotaoBarra icone={ArrowDownUp} titulo="Ir Para" texto onClick={irPara} />
        <BotaoBarra
          icone={FileDown}
          titulo="Imp/Exp"
          texto
          onClick={(e) => abrirMenu(e, [it('Importar TXT...', () => impExp(false)), it('Exportar TXT...', () => impExp(true)), it('Exportar Excel (CSV)...', () => void excel())])}
        />
        <SeparadorBarra />
        <BotaoBarra icone={RefreshCw} titulo="Recarregar (Ctrl+R)" onClick={recarregar} />
        <button
          type="button"
          onClick={(e) =>
            abrirMenu(e, [
              it('Trocar a minha senha...', () => setDialogo(<TrocarSenha onFechar={fecharDialogo} />), KeyRound),
              it(tema === 'dark' ? 'Tema claro' : 'Tema escuro', onTema, tema === 'dark' ? Sun : Moon),
              '-',
              it('Sair', onSair, LogOut),
            ])
          }
          className="ml-auto h-7 px-2.5 rounded hover:bg-fundo3 cursor-pointer text-texto2 shrink-0"
          title={usuario.email}
        >
          {usuario.nome}
        </button>
      </Barra>

      <div className="flex-1 min-h-0 flex">
        {/* Tabelas da base */}
        <div style={{ width: largura }} className="shrink-0 min-h-0 flex flex-col border-r border-borda">
          <div className="p-1.5 border-b border-borda flex flex-col gap-1">
            <input value={filtroLista} onChange={(e) => setFiltroLista(e.target.value)} placeholder="Filtrar tabelas..." className={`${CAMPO} w-full`} />
            <div className="flex items-center gap-1 text-[11px] text-texto2">
              <span className="flex-1">
                {milhar(marcadas.size)} / {milhar(lista.length)}
              </span>
              <button type="button" onClick={() => setMarcadas(new Set(visiveis))} className="px-1 rounded hover:bg-fundo3 cursor-pointer">
                Selecionar todas
              </button>
            </div>
          </div>
          <div tabIndex={0} onKeyDown={teclaLista} className="flex-1 min-h-0 overflow-auto py-0.5 outline-none select-none">
            {carregandoLista ? (
              <Carregando />
            ) : (
              visiveis.map((t) => (
                <div
                  key={t}
                  id={`tab-${t}`}
                  onClick={(e) => clicarTabela(e, t)}
                  onDoubleClick={() => abrirTabela(t)}
                  className={`flex items-center gap-1.5 px-2 py-0.5 cursor-default ${marcadas.has(t) ? 'bg-selecao' : 'hover:bg-selecao2'}`}
                >
                  <Table2 className="w-3.5 h-3.5 text-texto2 shrink-0" />
                  <span className="truncate">{t}</span>
                </div>
              ))
            )}
            {!carregandoLista && base && !lista.length && <div className="p-3 text-texto2">Nenhuma tabela.</div>}
          </div>
        </div>
        <Divisor vertical aoArrastar={arrastar} />

        {/* Abas */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="shrink-0 flex items-stretch bg-fundo2 border-b border-borda overflow-x-auto">
            {abas.map((a) => (
              <div
                key={a.id}
                onMouseDown={(e) => (e.button === 1 ? (e.preventDefault(), fechar(a.id)) : e.button === 0 && setAtiva(a.id))}
                title={a.titulo}
                className={`group h-7.5 max-w-56 pl-2.5 pr-1 flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-default ${
                  a.id === ativa ? 'bg-fundo border-realce font-semibold' : 'border-transparent text-texto2 hover:bg-fundo3'
                }`}
              >
                {a.tipo === 'sql' ? <FileCode className="w-3.5 h-3.5 shrink-0" /> : <Table2 className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{a.titulo}</span>
                <button
                  type="button"
                  title="Fechar aba"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => fechar(a.id)}
                  className="p-0.5 rounded shrink-0 text-texto2 hover:bg-fundo3 hover:text-texto cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex-1 min-h-0 flex flex-col">
            {base &&
              abas.map((a) => (
                <div key={`${a.id}-${a.versao}`} className={`flex-1 min-h-0 flex-col ${a.id === ativa ? 'flex' : 'hidden'}`}>
                  {a.tipo === 'tabela' ? (
                    <AbaTabela ref={(r) => void (r ? apis.current.set(a.id, r) : apis.current.delete(a.id))} base={base.id} tabela={a.tabela!} onStatus={statusDe(a.id)} />
                  ) : (
                    <AbaSql
                      ref={(r) => void (r ? apis.current.set(a.id, r) : apis.current.delete(a.id))}
                      base={base.id}
                      esquema={esquema}
                      onStatus={statusDe(a.id)}
                      onEstruturaMudou={() => void lerLista(base)}
                    />
                  )}
                </div>
              ))}
            {!abas.length && (
              <div className="flex-1 flex items-center justify-center text-texto2 text-center px-4">
                {base ? 'Dê dois cliques numa tabela da lista, ou clique em Novo SQL.' : 'Clique em Abrir Base (F1).'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Barra de status (como a do MDBSYS) */}
      <div className="shrink-0 h-6 flex items-stretch bg-fundo2 border-t border-borda text-[11px] text-texto2 [&>span]:px-2 [&>span]:flex [&>span]:items-center [&>span]:border-r [&>span]:border-borda [&>span]:whitespace-nowrap">
        <span title={base?.url}>{base ? base.nome : 'Nenhuma base aberta'}</span>
        {st?.modificado && <span>Modificado: {st.modificado}</span>}
        {st?.registro && <span>Registro: {st.registro}</span>}
        {st?.indice !== undefined && <span>Index: {st.indice || '<Primary>'}</span>}
        {st?.filtrado && <span className="font-semibold text-amber-600">* FILTRADO *</span>}
        {st?.coluna && <span>{st.coluna}</span>}
        {st?.autoInc && <span>AutoInc: {st.autoInc}</span>}
        {st?.tamanho && <span>Tamanho: {st.tamanho}</span>}
      </div>

      {menu && <MenuContexto x={menu.x} y={menu.y} itens={menu.itens} onFechar={() => setMenu(null)} />}
      {dialogo}
    </div>
  );
};

const TrocarSenha: React.FC<{ onFechar: () => void }> = ({ onFechar }) => {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetir, setRepetir] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const ok = async () => {
    if (nova !== repetir) return avisar.alerta('A nova senha e a repetição não conferem.');
    setOcupado(true);
    try {
      await trocarSenha(atual, nova);
      avisar.sucesso('Senha alterada.');
      onFechar();
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo
      titulo="Trocar a minha senha"
      subtitulo="A senha de acesso ao DBISAM Studio (não o token das bases)."
      largura={440}
      onFechar={onFechar}
      onEnviar={ok}
      rodape={
        <>
          <Botao onClick={onFechar}>Cancelar</Botao>
          <Botao tom="primario" type="submit" ocupado={ocupado}>
            Trocar
          </Botao>
        </>
      }
    >
      <LinhaCampo rotulo="Senha atual:">
        <input type="password" value={atual} onChange={(e) => setAtual(e.target.value)} autoComplete="current-password" required className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Nova senha:">
        <input type="password" value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" minLength={8} required className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Repita a nova:">
        <input type="password" value={repetir} onChange={(e) => setRepetir(e.target.value)} autoComplete="new-password" minLength={8} required className={`${CAMPO} flex-1`} />
      </LinhaCampo>
    </Dialogo>
  );
};

