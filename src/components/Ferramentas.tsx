/**
 * Diálogos da barra do MDBSYS: Abrir Base (UFrmBase + UFrmCfgRem), Index (UFrmIndex), Filtro (UFrmFiltro),
 * Locate (UFrmLocate), Ir Para (UFrmGoto), Copiar (UFrmCopiar), Funções em lote (UFrmFunc) e Imp/Exp (UFrmImpExp).
 */
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Database, Download, Laptop, Pencil, Plus, Trash2, Wrench, XCircle } from 'lucide-react';
import { Abas, Botao, CAMPO, Carregando, Dialogo, LinhaCampo } from './ui';
import { Toggle } from './Toggle';
import {
  BaseBmapi, Conexao, Valor, basesDaBmapi, estrutura, excluirConexao, importarDaBmapi, listarConexoes, salvarConexao, sql, testarConexao,
} from '../lib/api';
import { carregarAte, type AbaApi } from '../lib/abas';
import { avisar, confirmar } from '../lib/avisos';
import { baixar, escolherArquivo, exportarCsv, milhar } from '../lib/db';
import { defsDaEstrutura, ehBlob, ehInteiro, ehNumero, q, sqlCriarTabela } from '../lib/dbisam';
import { dividir, formatarData, formatarNumero, inserirLinhas, lerData, separador } from '../lib/dados';

const rodapeOk = (onFechar: () => void, texto = 'OK', ocupado = false) => (
  <>
    <Botao onClick={onFechar}>Cancelar</Botao>
    <Botao tom="primario" type="submit" ocupado={ocupado}>
      {texto}
    </Botao>
  </>
);

// ==========================================================
// Abrir Base
// ==========================================================
export const AbrirBase: React.FC<{ atual: number | null; onAbrir: (c: Conexao) => void; onFechar: () => void }> = ({ atual, onAbrir, onFechar }) => {
  const [lista, setLista] = useState<Conexao[] | null>(null);
  const [sel, setSel] = useState<number | null>(atual);
  const [editando, setEditando] = useState<Partial<Conexao> | null>(null);
  const [importando, setImportando] = useState(false);

  const ler = () =>
    listarConexoes()
      .then((l) => {
        setLista(l);
        if (l.length && !l.some((c) => c.id === sel)) setSel(l[0].id);
        if (!l.length) setEditando({});
      })
      .catch(avisar.erro);
  useEffect(() => {
    void ler();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const escolhida = lista?.find((c) => c.id === sel);
  const ok = () => (escolhida ? onAbrir(escolhida) : avisar.alerta('Escolha a base'));

  const excluir = async () => {
    if (!escolhida) return;
    if (!(await confirmar({ titulo: 'Excluir base', mensagem: `Tirar a base "${escolhida.nome}" da lista? A base DBISAM não é apagada.`, confirmar: 'Excluir' }))) return;
    try {
      await excluirConexao(escolhida.id);
      await ler();
    } catch (e) {
      avisar.erro(e);
    }
  };

  return (
    <Dialogo
      titulo="Abrir Base"
      subtitulo="Bases DBISAM atendidas pela BMapi: cada uma é a URL da BMapi e o token (X-API-Key) da base."
      largura={560}
      altura={440}
      onFechar={onFechar}
      onEnviar={ok}
      focar={false}
      rodape={
        <>
          <Botao icone={Plus} onClick={() => setEditando({})}>
            Nova
          </Botao>
          <Botao icone={Download} onClick={() => setImportando(true)} className="mr-auto">
            Importar do BMapi
          </Botao>
          <Botao icone={Pencil} disabled={!escolhida} onClick={() => setEditando(escolhida!)}>
            Editar
          </Botao>
          <Botao icone={Trash2} disabled={!escolhida} onClick={excluir}>
            Excluir
          </Botao>
          {rodapeOk(onFechar, 'Abrir')}
        </>
      }
    >
      {!lista ? (
        <Carregando />
      ) : (
        <div className="flex-1 overflow-auto py-1">
          {lista.map((c) => (
            <div
              key={c.id}
              onClick={() => setSel(c.id)}
              onDoubleClick={() => onAbrir(c)}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs cursor-default ${c.id === sel ? 'bg-selecao' : 'hover:bg-selecao2'}`}
            >
              {c.local ? (
                <Laptop className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <Database className="w-4 h-4 text-realce shrink-0" />
              )}
              <span className="font-semibold">{c.nome}</span>
              {c.local && <span className="text-[10px] font-semibold uppercase text-emerald-600">local</span>}
              <span className="ml-auto text-texto2 truncate">{c.url}</span>
            </div>
          ))}
          {!lista.length && <div className="p-4 text-xs text-texto2">Nenhuma base cadastrada.</div>}
        </div>
      )}
      {editando && (
        <BaseForm
          conexao={editando}
          onSalvo={(c) => {
            setEditando(null);
            setSel(c.id);
            void ler();
          }}
          onFechar={() => setEditando(null)}
        />
      )}
      {importando && (
        <ImportarBmapi
          cadastradas={(lista ?? []).map((c) => c.nome.toLowerCase())}
          onImportado={(c) => {
            setSel(c.id);
            void ler();
          }}
          onFechar={() => setImportando(false)}
        />
      )}
    </Dialogo>
  );
};

/** URL e tipo (local ou pelo servidor) da última importação; a chave de administrador não fica guardada */
const IMPORTAR = 'dbisamstudio_importar';
const DESTE_COMPUTADOR = /^https?:\/\/(localhost|127\.|\[::1\])/i;

/** Importar do BMapi: lista as bases do config.ini da BMapi; dois cliques cria a conexão com o nome e o token dela */
const ImportarBmapi: React.FC<{ cadastradas: string[]; onImportado: (c: Conexao) => void; onFechar: () => void }> = ({ cadastradas, onImportado, onFechar }) => {
  const salvo = (() => {
    try {
      return JSON.parse(localStorage.getItem(IMPORTAR) || '{}') as { url?: string; local?: boolean };
    } catch {
      return {};
    }
  })();
  const [url, setUrl] = useState(salvo.url ?? 'http://localhost:9000');
  const [local, setLocal] = useState(salvo.local ?? DESTE_COMPUTADOR.test(salvo.url ?? 'http://localhost:9000'));
  const escolheuTipo = useRef(salvo.local !== undefined);
  const [chave, setChave] = useState('');
  const [bases, setBases] = useState<BaseBmapi[] | null>(null);
  const [criadas, setCriadas] = useState<string[]>([]);
  const [sel, setSel] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const lida = useRef({ url: '', chave: '', local: false });
  const ja = (nome: string) => cadastradas.includes(nome.toLowerCase()) || criadas.includes(nome.toLowerCase());

  const listar = async () => {
    setOcupado(true);
    try {
      const l = await basesDaBmapi(url, chave, local);
      lida.current = { url, chave, local };
      localStorage.setItem(IMPORTAR, JSON.stringify({ url, local }));
      setBases(l);
      setSel(0);
      if (!l.length) avisar.alerta('A BMapi não tem bases atendidas.');
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };

  const importar = async (b: BaseBmapi) => {
    if (ja(b.nome)) return avisar.alerta(`Já existe uma base com o nome ${b.nome}.`);
    setOcupado(true);
    try {
      // Com a URL, a chave e o tipo da lista mostrada (mesmo que os campos tenham sido mexidos depois)
      const { url: u, chave: k, local: l } = lida.current;
      const c = await importarDaBmapi(u, k, b.nome, l);
      setCriadas((x) => [...x, b.nome.toLowerCase()]);
      avisar.sucesso(`Base ${b.nome} importada.`);
      onImportado(c);
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialogo
      titulo="Importar do BMapi"
      subtitulo="Lista as bases do config.ini da BMapi (precisa da chave de administrador, adminKey). Dois cliques na base cria a conexão."
      largura={600}
      altura={520}
      onFechar={onFechar}
      onEnviar={listar}
      rodape={
        <>
          <Botao onClick={onFechar}>Fechar</Botao>
          <Botao tom="primario" type="submit" ocupado={ocupado}>
            Listar bases
          </Botao>
        </>
      }
    >
      <LinhaCampo rotulo="URL da BMapi:">
        <input
          value={url}
          required
          onChange={(e) => {
            setUrl(e.target.value);
            if (!escolheuTipo.current) setLocal(DESTE_COMPUTADOR.test(e.target.value.trim()));
          }}
          placeholder="http://localhost:9000"
          className={`${CAMPO} flex-1`}
        />
      </LinhaCampo>
      <LinhaCampo rotulo="Chave de administrador:" dica="adminKey da seção [config] do config.ini da BMapi">
        <input type="password" value={chave} required onChange={(e) => setChave(e.target.value)} autoComplete="off" className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Base local:">
        <Toggle
          checked={local}
          onChange={(v) => {
            escolheuTipo.current = true;
            setLocal(v);
          }}
        />
        <span className="text-xs text-texto2">
          {local ? 'O navegador acessa a BMapi direto; as conexões ficam salvas só neste navegador.' : 'O servidor do app acessa a BMapi (pela internet).'}
        </span>
      </LinhaCampo>
      <div className="flex-1 min-h-0 overflow-auto border-t border-borda py-1">
        {bases === null ? (
          <div className="p-4 text-xs text-texto2">Informe a chave de administrador e clique em Listar bases.</div>
        ) : (
          bases.map((b, k) => (
            <div
              key={b.nome}
              onClick={() => setSel(k)}
              onDoubleClick={() => void importar(b)}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs cursor-default ${k === sel ? 'bg-selecao' : 'hover:bg-selecao2'} ${ja(b.nome) ? 'text-texto2' : ''}`}
            >
              {lida.current.local ? <Laptop className="w-4 h-4 text-emerald-600 shrink-0" /> : <Database className="w-4 h-4 text-realce shrink-0" />}
              <span className="font-semibold">{b.nome}</span>
              {ja(b.nome) && <span className="text-[10px] font-semibold uppercase">já cadastrada</span>}
              <span className="ml-auto text-texto2">
                {b.gravacao ? 'leitura e gravação' : 'só leitura'} · até {milhar(b.maxRows)} linhas
              </span>
            </div>
          ))
        )}
      </div>
    </Dialogo>
  );
};

const BaseForm: React.FC<{ conexao: Partial<Conexao>; onSalvo: (c: Conexao) => void; onFechar: () => void }> = ({ conexao, onSalvo, onFechar }) => {
  const [nome, setNome] = useState(conexao.nome ?? '');
  const [url, setUrl] = useState(conexao.url ?? 'http://localhost:9000');
  const [token, setToken] = useState('');
  // O tipo (local ou pelo servidor) se escolhe ao criar; depois não muda. Na base nova ele segue a URL
  // (localhost = local, que o servidor do app na internet não alcança) até o usuário mexer no botão.
  const [local, setLocal] = useState(conexao.local ?? !conexao.id);
  const escolheuTipo = useRef(Boolean(conexao.id));
  const [ocupado, setOcupado] = useState(false);
  const dados = () => ({ id: conexao.id, nome, url, token: token || undefined, local });
  const testar = async () => {
    setOcupado(true);
    try {
      const r = await testarConexao(dados());
      avisar.sucesso(`Base acessível: ${milhar(r.tabelas)} tabelas.`);
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };
  const salvar = async () => {
    setOcupado(true);
    try {
      onSalvo(await salvarConexao(dados()));
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo
      titulo={conexao.id ? 'Editar Base' : 'Nova Base'}
      largura={520}
      onFechar={onFechar}
      onEnviar={salvar}
      rodape={
        <>
          <Botao onClick={testar} ocupado={ocupado} className="mr-auto">
            Testar
          </Botao>
          {rodapeOk(onFechar, 'Salvar', ocupado)}
        </>
      }
    >
      <LinhaCampo rotulo="Nome:">
        <input value={nome} required onChange={(e) => setNome(e.target.value)} placeholder="ex.: Peças" className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="URL da BMapi:">
        <input
          value={url}
          required
          onChange={(e) => {
            setUrl(e.target.value);
            if (!escolheuTipo.current) setLocal(/^https?:\/\/(localhost|127\.|\[::1\])/i.test(e.target.value.trim()));
          }}
          placeholder="http://servidor:9000" className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Base local:">
        <Toggle
          checked={local}
          onChange={(v) => {
            escolheuTipo.current = true;
            setLocal(v);
          }}
          disabled={Boolean(conexao.id)}
        />
        <span className="text-xs text-texto2">
          {local
            ? 'O navegador acessa a BMapi direto (deste computador ou da rede local). Fica salva só neste navegador.'
            : 'O servidor do app acessa a BMapi: ela precisa estar acessível pela internet.'}
        </span>
      </LinhaCampo>
      <LinhaCampo rotulo="Token (API Key):" dica="O apiKey da base no config.ini da BMapi">
        <input
          type="password"
          value={token}
          required={!conexao.id}
          onChange={(e) => setToken(e.target.value)}
          placeholder={conexao.id ? 'em branco = mantém o salvo' : ''}
          autoComplete="off"
          className={`${CAMPO} flex-1`}
        />
      </LinhaCampo>
    </Dialogo>
  );
};

// ==========================================================
// Index
// ==========================================================
export const EscolherIndice: React.FC<{ aba: AbaApi; onFechar: () => void }> = ({ aba, onFechar }) => {
  const t = aba.tabela!;
  const ixs = t.estrutura()?.indexes ?? [];
  const atual = t.indice();
  const [sel, setSel] = useState(Math.max(0, ixs.findIndex((i) => (atual === null ? i.primary : i.name === atual))));
  const ok = () => {
    const i = ixs[sel];
    if (!i) return avisar.alerta('Selecione um index');
    t.definirIndice(i.primary ? null : i.name);
    onFechar();
  };
  return (
    <Dialogo titulo="Index" subtitulo={`Ordem da tabela ${t.nome}`} largura={480} altura={400} onFechar={onFechar} onEnviar={ok} rodape={rodapeOk(onFechar)}>
      <div className="flex-1 overflow-auto py-1">
        {ixs.map((i, k) => (
          <div
            key={k}
            onClick={() => setSel(k)}
            onDoubleClick={() => {
              setSel(k);
              t.definirIndice(i.primary ? null : i.name);
              onFechar();
            }}
            className={`flex gap-4 px-3 py-1 text-xs cursor-default ${k === sel ? 'bg-selecao' : 'hover:bg-selecao2'}`}
          >
            <span className="font-semibold">{i.primary ? '<Primary>' : i.name}</span>
            <span className="text-texto2">{i.fields}</span>
          </div>
        ))}
        {!ixs.length && <div className="p-4 text-xs text-texto2">A tabela não tem índices.</div>}
      </div>
    </Dialogo>
  );
};

// ==========================================================
// Filtro
// ==========================================================
export const Filtro: React.FC<{ aba: AbaApi; onFechar: () => void }> = ({ aba, onFechar }) => {
  const t = aba.tabela!;
  const [texto, setTexto] = useState(t.filtro());
  const [ocupado, setOcupado] = useState(false);
  const ok = async () => {
    setOcupado(true);
    try {
      await t.definirFiltro(texto);
      onFechar();
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo
      titulo="Definir Filtro"
      subtitulo="Expressão como no WHERE do SQL. Ex.: Cidade = 'Curitiba' AND UPPER(Nome) LIKE 'JO%'"
      largura={620}
      onFechar={onFechar}
      onEnviar={ok}
      rodape={
        <>
          <Botao
            className="mr-auto"
            onClick={() => {
              setTexto('');
              t.definirFiltro('').then(onFechar, avisar.erro);
            }}
          >
            Limpar
          </Botao>
          {rodapeOk(onFechar, 'OK', ocupado)}
        </>
      }
    >
      <div className="p-3">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) void ok();
          }}
          rows={6}
          spellCheck={false}
          className="w-full p-2 font-mono text-xs bg-fundo2 border border-borda rounded resize-y"
          placeholder="Expressão (Ctrl+Enter aplica)"
        />
      </div>
    </Dialogo>
  );
};

// ==========================================================
// Locate
// ==========================================================
export const Localizar: React.FC<{ aba: AbaApi; onFechar: () => void }> = ({ aba, onFechar }) => {
  const cols = aba.colunas();
  const f = aba.foco();
  const [campo, setCampo] = useState(cols[f?.coluna ?? 0]?.name ?? '');
  const [valor, setValor] = useState('');
  const [semCaixa, setSemCaixa] = useState(true);
  const [parcial, setParcial] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  const ok = async () => {
    const c = cols.findIndex((x) => x.name === campo);
    if (c < 0) return;
    const norm = (s: string) => (semCaixa ? s.toLowerCase() : s);
    const alvo = norm(valor);
    const bate = (v: Valor) => {
      if (v === null || typeof v === 'object') return false;
      const s = norm(String(v));
      return parcial ? s.startsWith(alvo) : s === alvo;
    };
    setOcupado(true);
    try {
      // Do primeiro registro em diante, como o Locate; lê mais páginas até achar
      await carregarAte(aba, 0);
      let de = 0;
      for (;;) {
        const ls = aba.linhas();
        const i = ls.findIndex((l, k) => k >= de && bate(l[c]));
        if (i >= 0) {
          aba.focar(i, c);
          return onFechar();
        }
        de = ls.length;
        if (!aba.temMais() || !(await aba.carregarMais())) break;
      }
      avisar.alerta('Valor não encontrado');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialogo titulo="Locate" largura={460} onFechar={onFechar} onEnviar={ok} rodape={rodapeOk(onFechar, 'OK', ocupado)}>
      <LinhaCampo rotulo="Campo:">
        <select value={campo} onChange={(e) => setCampo(e.target.value)} required className={`${CAMPO} flex-1`}>
          {cols.map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
        </select>
      </LinhaCampo>
      <LinhaCampo rotulo="Valor:">
        <input value={valor} onChange={(e) => setValor(e.target.value)} required className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Case insensitive:">
        <Toggle checked={semCaixa} onChange={setSemCaixa} />
      </LinhaCampo>
      <LinhaCampo rotulo="Parcial:">
        <Toggle checked={parcial} onChange={setParcial} />
      </LinhaCampo>
    </Dialogo>
  );
};

// ==========================================================
// Ir Para
// ==========================================================
export const IrPara: React.FC<{ aba: AbaApi; onFechar: () => void }> = ({ aba, onFechar }) => {
  const [n, setN] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const ok = async () => {
    const alvo = Number(n);
    if (!alvo) return avisar.alerta('Informe o número do registro');
    setOcupado(true);
    try {
      const tem = await carregarAte(aba, alvo);
      aba.focar(Math.min(alvo, tem) - 1, aba.foco()?.coluna ?? 0);
      if (tem < alvo) avisar.alerta(`A tabela tem ${milhar(tem)} registro(s).`);
      onFechar();
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo titulo="Ir Para Registro" largura={380} onFechar={onFechar} onEnviar={ok} rodape={rodapeOk(onFechar, 'OK', ocupado)}>
      <LinhaCampo rotulo="Ir para registro número:" larguraRotulo={170}>
        <input value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} inputMode="numeric" required className={`${CAMPO} w-28 text-right`} />
      </LinhaCampo>
    </Dialogo>
  );
};

// ==========================================================
// Copiar Tabela
// ==========================================================
export const CopiarTabela: React.FC<{ base: number; tabelas: string[]; existentes: string[]; onFeito: () => void; onFechar: () => void }> = ({
  base,
  tabelas,
  existentes,
  onFeito,
  onFechar,
}) => {
  const [nome, setNome] = useState(tabelas.length === 1 ? `${tabelas[0]}_copia` : '');
  const [sufixo, setSufixo] = useState('_copia');
  const [ocupado, setOcupado] = useState(false);
  const ok = async () => {
    const pares = tabelas.map((t) => [t, tabelas.length === 1 ? nome.trim() : t + sufixo] as const);
    for (const [, d] of pares) {
      if (!/^[A-Za-z0-9_]+$/.test(d)) return avisar.alerta(`Nome inválido: ${d || '(vazio)'}`);
      if (existentes.some((e) => e.toLowerCase() === d.toLowerCase())) return avisar.alerta(`Já existe a tabela ${d}`);
    }
    setOcupado(true);
    try {
      for (const [o, d] of pares) {
        // Mesma estrutura (campos, primário, índices, opções) e os dados copiados pelo próprio DBISAM, blobs inclusive
        const defs = defsDaEstrutura(await estrutura(base, o));
        for (const c of sqlCriarTabela({ ...defs.tabela, nome: d }, defs.campos, defs.indices)) await sql(base, c);
        await sql(base, `INSERT INTO ${q(d)} SELECT * FROM ${q(o)}`);
      }
      avisar.sucesso(pares.length === 1 ? `Tabela copiada para ${pares[0][1]}.` : `${pares.length} tabelas copiadas.`);
      onFeito();
      onFechar();
    } catch (e) {
      avisar.erro(e);
      onFeito();
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Dialogo
      titulo="Copiar Tabela"
      subtitulo="A cópia é criada nesta mesma base (a BMapi não acessa outras pastas)."
      largura={480}
      onFechar={onFechar}
      onEnviar={ok}
      travado={ocupado}
      rodape={rodapeOk(onFechar, 'Copiar', ocupado)}
    >
      <LinhaCampo rotulo="Tabelas:">
        <span className="text-xs truncate">{tabelas.join(', ')}</span>
      </LinhaCampo>
      {tabelas.length === 1 ? (
        <LinhaCampo rotulo="Nome da tabela:">
          <input value={nome} onChange={(e) => setNome(e.target.value)} required className={`${CAMPO} flex-1`} />
        </LinhaCampo>
      ) : (
        <LinhaCampo rotulo="Sufixo do nome:">
          <input value={sufixo} onChange={(e) => setSufixo(e.target.value)} required className={`${CAMPO} flex-1`} />
        </LinhaCampo>
      )}
    </Dialogo>
  );
};

// ==========================================================
// Funções em lote (UFrmFunc): Reparar, Otimizar, Deletar, Esvaziar
// ==========================================================
export type TipoFuncao = 'reparar' | 'otimizar' | 'deletar' | 'esvaziar' | 'verificar';

const FUNCOES: Record<TipoFuncao, { titulo: string; botao: string; sql: (t: string, refazer: boolean) => string; perigo?: boolean }> = {
  reparar: { titulo: 'Reparar Tabela', botao: 'Reparar', sql: (t, r) => `REPAIR TABLE ${q(t)}${r ? ' FORCEINDEXREBUILD' : ''}` },
  otimizar: { titulo: 'Otimizar Tabela', botao: 'Otimizar', sql: (t) => `OPTIMIZE TABLE ${q(t)} NOBACKUP` },
  verificar: { titulo: 'Verificar Tabela', botao: 'Verificar', sql: (t) => `VERIFY TABLE ${q(t)}` },
  deletar: { titulo: 'Deletar Tabela', botao: 'Deletar', sql: (t) => `DROP TABLE ${q(t)}`, perigo: true },
  esvaziar: { titulo: 'Esvaziar Tabela', botao: 'Esvaziar', sql: (t) => `EMPTY TABLE ${q(t)}`, perigo: true },
};

export const Funcao: React.FC<{ base: number; tipo: TipoFuncao; tabelas: string[]; onFeito: () => void; onFechar: () => void }> = ({ base, tipo, tabelas, onFeito, onFechar }) => {
  const f = FUNCOES[tipo];
  const [refazer, setRefazer] = useState(false);
  const [estado, setEstado] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [rodando, setRodando] = useState<string | null>(null);
  const parar = useRef(false);

  const ok = async () => {
    if (
      f.perigo &&
      !(await confirmar({
        titulo: f.titulo,
        mensagem: `${f.botao} ${tabelas.length === 1 ? `a tabela ${tabelas[0]}` : `${tabelas.length} tabelas`}? ${tipo === 'deletar' ? 'Os arquivos da tabela são apagados' : 'Todos os registros são apagados'} e não há como desfazer.`,
        confirmar: f.botao,
      }))
    )
      return;
    parar.current = false;
    setEstado({});
    for (const t of tabelas) {
      if (parar.current) break;
      setRodando(t);
      try {
        await sql(base, f.sql(t, refazer));
        setEstado((e) => ({ ...e, [t]: { ok: true, msg: '' } }));
      } catch (e) {
        setEstado((x) => ({ ...x, [t]: { ok: false, msg: (e as Error).message } }));
      }
    }
    setRodando(null);
    onFeito();
  };

  const feitas = Object.keys(estado).length;
  return (
    <Dialogo
      titulo={f.titulo}
      largura={560}
      altura={480}
      onFechar={() => (rodando ? (parar.current = true) : onFechar())}
      onEnviar={ok}
      travado={Boolean(rodando)}
      rodape={
        <>
          {tipo === 'reparar' && (
            <span className="mr-auto">
              <Toggle checked={refazer} onChange={setRefazer} disabled={Boolean(rodando)} label={<span className="text-xs">Refazer Índices</span>} />
            </span>
          )}
          <span className="text-xs text-texto2">{rodando ? `${rodando}...` : feitas ? `${feitas} de ${tabelas.length}` : ''}</span>
          <Botao onClick={() => (rodando ? (parar.current = true) : onFechar())}>{rodando ? 'Cancelar' : 'Fechar'}</Botao>
          <Botao tom={f.perigo ? 'perigo' : 'primario'} type="submit" ocupado={Boolean(rodando)}>
            {f.botao}
          </Botao>
        </>
      }
    >
      <div className="h-1 bg-fundo3 shrink-0">
        <div className="h-full bg-realce transition-all" style={{ width: `${(feitas / tabelas.length) * 100}%` }} />
      </div>
      <div className="flex-1 overflow-auto py-1">
        {tabelas.map((t) => {
          const e = estado[t];
          return (
            <div key={t} className={`flex items-start gap-2 px-3 py-1 text-xs ${rodando === t ? 'bg-selecao' : ''}`}>
              {e ? e.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <XCircle className="w-4 h-4 text-rose-600 shrink-0" /> : <Wrench className="w-4 h-4 text-texto2 shrink-0" />}
              <span className="font-medium">{t}</span>
              {e?.msg && <span className="text-rose-600">{e.msg}</span>}
            </div>
          );
        })}
      </div>
    </Dialogo>
  );
};

// ==========================================================
// Importar / Exportar TXT e Excel (UFrmImpExp, UFrmExcel)
// ==========================================================
const FORMATO_PADRAO = { data: 'dd/mm/yyyy', hora: 'hh:nn:ss', dataHora: 'dd/mm/yyyy hh:nn:ss', verdadeiro: 'S', falso: 'N', numero: '0.######', sep: ',', enter: '|', decimal: '.' };
const FORMATO = 'dbisamstudio_impexp';

export const ImpExp: React.FC<{ aba: AbaApi; exportar: boolean; nome: string; base: number; onFeito: () => void; onFechar: () => void }> = ({
  aba,
  exportar,
  nome,
  base,
  onFeito,
  onFechar,
}) => {
  const cols = aba.colunas();
  const [fmt, setFmt] = useState(() => ({ ...FORMATO_PADRAO, ...JSON.parse(localStorage.getItem(FORMATO) || '{}') }));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [partes, setPartes] = useState(cols.map((_, i) => i + 1).join('\n'));
  const [colsTab, setColsTab] = useState(cols.filter((c) => !exportar || !ehBlob(c.type) || c.type === 'Memo').map((c) => c.name).join('\n'));
  const [aba2, setAba2] = useState(exportar ? 'exp' : 'imp');
  const [erros, setErros] = useState('');
  const [progresso, setProgresso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const set = (k: keyof typeof FORMATO_PADRAO, v: string) => setFmt({ ...fmt, [k]: v });

  const linhasDe = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

  /** Valor da tabela -> texto do arquivo (FieldToStr) */
  const paraTexto = (v: Valor, tipo: string): string => {
    if (v === null || typeof v === 'object') return '';
    const s = String(v);
    if (tipo === 'Boolean') return s === '1' ? fmt.verdadeiro : fmt.falso;
    if (ehInteiro(tipo)) return s;
    if (ehNumero(tipo)) return formatarNumero(Number(v), fmt.numero, fmt.decimal);
    if (tipo === 'Date') return formatarData(s, fmt.data);
    if (tipo === 'Time') return formatarData(s, fmt.hora);
    if (tipo === 'DateTime') return formatarData(s, fmt.dataHora);
    if (tipo === 'Memo') return s.replace(/\r\n|\r|\n/g, fmt.enter);
    return s;
  };

  /** Texto do arquivo -> valor (StrToField); '' = nulo */
  const paraValor = (s: string, tipo: string): Valor => {
    if (s === '') return null;
    if (tipo === 'Boolean') {
      if (s === fmt.verdadeiro) return '1';
      if (s === fmt.falso) return '0';
      throw new Error('Valor boleano inválido');
    }
    if (ehInteiro(tipo)) {
      if (!/^-?\d+$/.test(s.trim())) throw new Error(`Número inteiro inválido: ${s}`);
      return s.trim();
    }
    if (ehNumero(tipo)) {
      const n = s.trim().split(fmt.decimal).map((p) => p.replace(/[.,\s]/g, '')).join('.');
      if (!/^-?\d+(\.\d+)?$/.test(n)) throw new Error(`Número inválido: ${s}`);
      return n;
    }
    if (tipo === 'Date') return lerData(s, fmt.data, 'data');
    if (tipo === 'Time') return lerData(s, fmt.hora, 'hora');
    if (tipo === 'DateTime') return lerData(s, fmt.dataHora, 'datahora');
    if (tipo === 'Memo') return s.split(fmt.enter).join('\r\n');
    return s;
  };

  const todas = async () => {
    setProgresso('Lendo os registros...');
    await carregarAte(aba, Infinity);
    return aba.linhas();
  };

  const exportarTxt = async () => {
    const sep = separador(fmt.sep);
    const nomes = linhasDe(colsTab);
    const idx = nomes.map((n) => {
      const i = cols.findIndex((c) => c.name.toLowerCase() === n.toLowerCase());
      if (i < 0) throw new Error(`Coluna não existe: ${n}`);
      return i;
    });
    if (!idx.length) throw new Error('Colunas da tabela não especificadas');
    const ls = await todas();
    baixar(`${nome}.txt`, ls.map((l) => idx.map((i) => paraTexto(l[i], cols[i].type)).join(sep)).join('\r\n') + '\r\n');
    onFechar();
  };

  const importarTxt = async () => {
    if (!arquivo) throw new Error('Especifique o arquivo');
    const sep = separador(fmt.sep);
    const ps = linhasDe(partes).map((p) => Number(p));
    const nomes = linhasDe(colsTab);
    if (!ps.length) throw new Error('Colunas do arquivo não especificadas');
    if (!nomes.length) throw new Error('Colunas da tabela não especificadas');
    if (ps.length !== nomes.length) throw new Error('A quantidade de colunas do arquivo deve ser igual a da tabela');
    if (ps.some((p) => !Number.isInteger(p) || p < 1)) throw new Error('Colunas do arquivo: números a partir de 1');
    const destino = nomes.map((n) => {
      const c = cols.find((x) => x.name.toLowerCase() === n.toLowerCase());
      if (!c) throw new Error(`Coluna não existe: ${n}`);
      return c;
    });
    const texto = new TextDecoder(/[\x80-\xff]/.test(await arquivo.slice(0, 1).text()) ? 'windows-1252' : 'utf-8').decode(await arquivo.arrayBuffer());
    const linhasArq = texto.split(/\r?\n/);
    if (linhasArq[linhasArq.length - 1] === '') linhasArq.pop();
    const lista: string[] = [];
    const valores: Valor[][] = [];
    const origem: number[] = [];
    linhasArq.forEach((l, n) => {
      const partesL = dividir(l, sep);
      try {
        valores.push(destino.map((c, i) => paraValor(partesL[ps[i] - 1] ?? '', c.type)));
        origem.push(n);
      } catch (e) {
        lista.push(`Linha ${n + 1}: ${(e as Error).message}`);
      }
    });
    const errosIns = await inserirLinhas(base, nome, destino, valores, (k) => setProgresso(`Gravando ${milhar(k)} de ${milhar(valores.length)}...`));
    for (const e of errosIns) lista.push(`Linha ${origem[e.linha] + 1}: ${e.erro}`);
    lista.sort((a, b) => Number(/\d+/.exec(a)?.[0]) - Number(/\d+/.exec(b)?.[0]));
    onFeito();
    if (lista.length) {
      setErros(lista.join('\n'));
      setAba2('erros');
      avisar.alerta(`${milhar(valores.length - errosIns.length)} linha(s) importadas; ${lista.length} com erro.`);
    } else {
      avisar.sucesso(`${milhar(valores.length)} linha(s) importadas.`);
      onFechar();
    }
  };

  const ok = async () => {
    localStorage.setItem(FORMATO, JSON.stringify(fmt));
    setOcupado(true);
    try {
      await (exportar ? exportarTxt() : importarTxt());
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
      setProgresso('');
    }
  };

  const memo = 'w-full flex-1 min-h-0 p-2 font-mono text-xs bg-fundo2 border border-borda rounded resize-none';
  const fmtCampo = (rotulo: string, k: keyof typeof FORMATO_PADRAO, dica?: string) => (
    <LinhaCampo rotulo={rotulo} larguraRotulo={170} dica={dica}>
      <input value={fmt[k]} onChange={(e) => set(k, e.target.value)} className={`${CAMPO} w-48`} />
      {dica && <span className="text-xs text-texto2">{dica}</span>}
    </LinhaCampo>
  );

  return (
    <Dialogo
      titulo={exportar ? 'Exportar' : 'Importar'}
      subtitulo={`Tabela ${nome}`}
      largura={600}
      altura={520}
      onFechar={onFechar}
      onEnviar={ok}
      travado={ocupado}
      rodape={
        <>
          <span className="mr-auto text-xs text-texto2">{progresso}</span>
          {rodapeOk(onFechar, 'OK', ocupado)}
        </>
      }
    >
      <Abas
        abas={[
          exportar ? { id: 'exp', titulo: 'Exportar' } : { id: 'imp', titulo: 'Importar' },
          { id: 'fmt', titulo: 'Formatação' },
          ...(exportar ? [] : [{ id: 'erros', titulo: 'Erros' }]),
        ]}
        ativa={aba2}
        onTrocar={setAba2}
      />
      {aba2 === 'imp' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 p-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-32 text-texto2">Arquivo a importar:</span>
            <Botao onClick={async () => setArquivo(await escolherArquivo('.txt,.csv,*'))}>Escolher...</Botao>
            <span className="truncate">{arquivo?.name ?? 'nenhum'}</span>
          </div>
          <div className="flex-1 min-h-0 grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-texto2 min-h-0">
              Colunas do arquivo (número de cada coluna a importar):
              <textarea value={partes} onChange={(e) => setPartes(e.target.value)} className={memo} spellCheck={false} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-texto2 min-h-0">
              Colunas da tabela (que recebem os valores, na mesma ordem):
              <textarea value={colsTab} onChange={(e) => setColsTab(e.target.value)} className={memo} spellCheck={false} />
            </label>
          </div>
        </div>
      )}
      {aba2 === 'exp' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1 p-3 text-xs text-texto2">
          Colunas da tabela a exportar (o arquivo fica nesta ordem):
          <textarea value={colsTab} onChange={(e) => setColsTab(e.target.value)} className={memo} spellCheck={false} />
        </div>
      )}
      {aba2 === 'fmt' && (
        <div className="py-1">
          {fmtCampo('Data:', 'data')}
          {fmtCampo('Hora:', 'hora')}
          {fmtCampo('Data/Hora:', 'dataHora')}
          {fmtCampo('Boleano verdadeiro:', 'verdadeiro')}
          {fmtCampo('Boleano falso:', 'falso')}
          {fmtCampo('Decimal:', 'numero')}
          {fmtCampo('Separador das colunas:', 'sep', '#9 = TAB')}
          {fmtCampo('Separador de ENTER:', 'enter')}
          {fmtCampo('Separador de Decimal:', 'decimal')}
        </div>
      )}
      {aba2 === 'erros' && (
        <div className="flex-1 min-h-0 flex flex-col p-3">
          <textarea readOnly value={erros} className={memo} />
        </div>
      )}
    </Dialogo>
  );
};

/** Exportar para Excel (UFrmExcel): CSV com ";" e BOM, que o Excel abre direto */
export async function exportarExcel(aba: AbaApi, nome: string) {
  await carregarAte(aba, Infinity);
  const cols = aba.colunas();
  const texto = (v: Valor, tipo: string) => {
    if (v === null || typeof v === 'object') return '';
    if (tipo === 'Boolean') return v === '1' ? 'Sim' : 'Não';
    if (ehNumero(tipo) && !ehInteiro(tipo)) return String(v).replace('.', ',');
    if (tipo === 'Date' || tipo === 'DateTime') return formatarData(String(v), tipo === 'Date' ? 'dd/mm/yyyy' : 'dd/mm/yyyy hh:nn:ss');
    return String(v);
  };
  await exportarCsv(
    `${nome}.csv`,
    cols.map((c) => c.name),
    aba.linhas().map((l) => l.map((v, i) => texto(v, cols[i].type))),
  );
}
