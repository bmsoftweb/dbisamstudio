/**
 * Criar / Alterar Tabela (UFrmDesign do MDBSYS) com os diálogos de campo (UFrmDsnField), índice (UFrmDsnIndex),
 * seleção de campos do índice (UFrmDsnSelFld) e localizar campo (UFrmDsnFindFld).
 * No fim vira CREATE TABLE / ALTER TABLE (dbisam.ts), executados pela BMapi um a um.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, AsteriskSquare, CaseUpper, Code2, FileText, KeyRound, ListPlus, Minus, Pencil, Plus, Search, ShieldCheck, Shrink, SquareDashed } from 'lucide-react';
import { Abas, Botao, CAMPO, Carregando, Dialogo, LinhaCampo } from './ui';
import { Toggle } from './Toggle';
import { estrutura, sql } from '../lib/api';
import { avisar, confirmar } from '../lib/avisos';
import {
  campoNovo,
  defsDaEstrutura,
  LISTA_TIPOS,
  rotuloTipo,
  sqlAlterarTabela,
  sqlCriarTabela,
  TABELA_NOVA,
  temTamanho,
  type CampoDef,
  type Compressao,
  type IndiceDef,
  type TabelaDef,
} from '../lib/dbisam';

const soDigitos = (s: string) => s.replace(/\D/g, '');
const inteiro = (s: string) => Number(soDigitos(s) || 0);

interface Props {
  base: number;
  /** Tabela a alterar; sem ela, Nova Tabela */
  tabela?: string;
  onFechar: () => void;
  /** Depois de criar/alterar: recarregar a lista e as abas da tabela */
  onFeito: (nome: string) => void;
}

const Icone: React.FC<{ icone: React.ElementType; titulo: string }> = ({ icone: I, titulo }) => (
  <span title={titulo}>
    <I className="w-3.5 h-3.5 text-texto2" />
  </span>
);

export const Design: React.FC<Props> = ({ base, tabela, onFechar, onFeito }) => {
  const [antes, setAntes] = useState<ReturnType<typeof defsDaEstrutura> | null>(null);
  const [t, setT] = useState<TabelaDef>(TABELA_NOVA);
  const [campos, setCampos] = useState<CampoDef[]>([]);
  const [indices, setIndices] = useState<IndiceDef[]>([]);
  const [selC, setSelC] = useState(-1);
  const [selI, setSelI] = useState(-1);
  const [aba, setAba] = useState('campos');
  const [dialogo, setDialogo] = useState<React.ReactNode>(null);
  const [ocupado, setOcupado] = useState(false);
  const [semDetalhes, setSemDetalhes] = useState(false);
  const listaC = useRef<HTMLDivElement>(null);
  // Os diálogos ficam no estado com as funções do momento em que abriram: as listas atuais vêm destes refs
  const refC = useRef(campos);
  refC.current = campos;
  const refI = useRef(indices);
  refI.current = indices;
  const listaI = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tabela) return;
    estrutura(base, tabela)
      .then((e) => {
        const d = defsDaEstrutura(e);
        setAntes(d);
        setT(d.tabela);
        setCampos(d.campos);
        setIndices(d.indices);
        setSelC(d.campos.length ? 0 : -1);
        setSelI(d.indices.length ? 0 : -1);
        // BMapi sem as propriedades extras do /structure: descrição, padrão etc. não vêm
        setSemDetalhes(e.fields.length > 0 && e.fields[0].description === undefined);
      })
      .catch((e) => {
        avisar.erro(e);
        onFechar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ==========================================================
  // Campos
  // ==========================================================
  const editarCampo = (modo: 'add' | 'ins' | 'mod') => {
    const atual = modo === 'mod' ? campos[selC] : undefined;
    if (modo !== 'add' && selC < 0) return;
    setDialogo(
      <CampoDialog
        campo={atual}
        nomesEmUso={() => refC.current.filter((c) => c !== atual).map((c) => c.nome.toLowerCase())}
        onOk={(c) => {
          const cs = refC.current;
          if (atual) {
            const n = [...cs];
            n[selC] = { ...c, orig: atual.orig, mexido: true };
            setCampos(n);
            setDialogo(null);
          } else {
            const i = modo === 'ins' ? selC : cs.length;
            refC.current = [...cs.slice(0, i), c, ...cs.slice(i)];
            setCampos(refC.current);
            setSelC(i);
            // Adicionar continua abrindo o diálogo até cancelar (o goto Vol do Delphi)
            if (modo === 'add') setTimeout(() => editarCampo('add'));
            else setDialogo(null);
          }
        }}
        onFechar={() => {
          setDialogo(null);
          listaC.current?.focus();
        }}
      />,
    );
  };

  const excluirCampo = async () => {
    if (selC < 0) return;
    if (!(await confirmar({ titulo: 'Remover campo', mensagem: `Remover o campo ${campos[selC].nome} da estrutura?`, confirmar: 'Remover' }))) return;
    setCampos(campos.filter((_, i) => i !== selC));
    setSelC(Math.min(selC, campos.length - 2));
  };

  const mover = <T,>(lista: T[], set: (l: T[]) => void, sel: number, setSel: (n: number) => void, d: number) => {
    const j = sel + d;
    if (sel < 0 || j < 0 || j >= lista.length) return;
    const n = [...lista];
    [n[sel], n[j]] = [n[j], n[sel]];
    set(n);
    setSel(j);
  };

  // ==========================================================
  // Índices
  // ==========================================================
  const editarIndice = (modo: 'add' | 'ins' | 'mod') => {
    const atual = modo === 'mod' ? indices[selI] : undefined;
    if (modo !== 'add' && selI < 0) return;
    setDialogo(
      <IndiceDialog
        indice={atual}
        campos={refC.current.map((c) => c.nome)}
        temPrimario={refI.current.some((i) => i.primario && i !== atual)}
        onOk={(ix) => {
          const xs = refI.current;
          if (atual) {
            const n = [...xs];
            n[selI] = { ...ix, orig: atual.orig, mexido: true };
            setIndices(n);
            setDialogo(null);
          } else {
            const i = modo === 'ins' ? selI : xs.length;
            refI.current = [...xs.slice(0, i), ix, ...xs.slice(i)];
            setIndices(refI.current);
            setSelI(i);
            if (modo === 'add') setTimeout(() => editarIndice('add'));
            else setDialogo(null);
          }
        }}
        onFechar={() => {
          setDialogo(null);
          listaI.current?.focus();
        }}
      />,
    );
  };

  const excluirIndice = async () => {
    if (selI < 0) return;
    if (!(await confirmar({ titulo: 'Remover índice', mensagem: `Remover o índice ${indices[selI].primario ? 'primário' : indices[selI].nome} da estrutura?`, confirmar: 'Remover' }))) return;
    setIndices(indices.filter((_, i) => i !== selI));
    setSelI(Math.min(selI, indices.length - 2));
  };

  const teclas = (e: React.KeyboardEvent, ed: (m: 'add' | 'ins' | 'mod') => void, del: () => void, mov: (d: number) => void, sel: number, setSel: (n: number) => void, n: number) => {
    const k = e.key;
    if (k === '+' || k === '=') ed('add');
    else if (k === 'Insert') ed('ins');
    else if (k === 'Enter') ed('mod');
    else if (k === 'Delete') void del();
    else if (k === 'ArrowUp' && e.ctrlKey) mov(-1);
    else if (k === 'ArrowDown' && e.ctrlKey) mov(1);
    else if (k === 'ArrowUp') setSel(Math.max(0, sel - 1));
    else if (k === 'ArrowDown') setSel(Math.min(n - 1, sel + 1));
    else if (k === 'F3' && aba === 'campos') localizarCampo();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const localizarCampo = () =>
    setDialogo(
      <ListaFiltrada
        titulo="Localizar Campo"
        itens={campos.map((c) => c.nome)}
        onOk={(nome) => {
          setSelC(campos.findIndex((c) => c.nome === nome));
          setDialogo(null);
          listaC.current?.focus();
        }}
        onFechar={() => setDialogo(null)}
      />,
    );

  // ==========================================================
  // OK
  // ==========================================================
  const comandos = (): string[] => (antes ? sqlAlterarTabela(antes, t, campos, indices) : sqlCriarTabela(t, campos, indices));

  const verSql = () => {
    try {
      const c = comandos();
      setDialogo(
        <Dialogo titulo="SQL que será executado" largura={820} onFechar={() => setDialogo(null)} rodape={<Botao onClick={() => setDialogo(null)}>Fechar</Botao>}>
          <pre className="p-3 text-xs font-mono whitespace-pre-wrap select-text">{c.length ? c.join(';\n\n') + ';' : '(nada mudou)'}</pre>
        </Dialogo>,
      );
    } catch (e) {
      avisar.erro(e);
    }
  };

  const ok = async () => {
    let cmds: string[];
    try {
      cmds = comandos();
    } catch (e) {
      return avisar.erro(e);
    }
    if (!cmds.length) return onFechar();
    if (antes && !(await confirmar({ titulo: 'Alterar Tabela', mensagem: `Reestruturar a tabela ${t.nome}? A tabela fica bloqueada enquanto o DBISAM refaz o arquivo (sem backup).`, confirmar: 'Alterar', tom: 'normal' }))) return;
    setOcupado(true);
    let feitos = 0;
    try {
      for (const c of cmds) {
        await sql(base, c);
        feitos++;
      }
      avisar.sucesso(antes ? `Tabela ${t.nome} alterada.` : `Tabela ${t.nome} criada.`);
      onFeito(t.nome);
      onFechar();
    } catch (e) {
      avisar.erro(feitos ? `${(e as Error).message}\n(${feitos} de ${cmds.length} comandos já executados: confira a estrutura)` : e);
      if (feitos) onFeito(t.nome);
    } finally {
      setOcupado(false);
    }
  };

  const linhaTab = (rotulo: string, el: React.ReactNode) => <LinhaCampo rotulo={rotulo} larguraRotulo={110}>{el}</LinhaCampo>;
  const num = (k: keyof TabelaDef) => (
    <input value={String(t[k])} onChange={(e) => setT({ ...t, [k]: inteiro(e.target.value) })} inputMode="numeric" className={`${CAMPO} w-28 text-right`} />
  );

  if (tabela && !antes) return <Dialogo titulo="Alterar Tabela" onFechar={onFechar}><Carregando /></Dialogo>;

  const cab = 'sticky top-0 bg-fundo2 text-[10px] font-semibold uppercase text-texto2 text-left px-2 py-1 border-b border-borda';
  const cel = 'px-2 py-1 border-b border-borda whitespace-nowrap';

  return (
    <Dialogo
      titulo={antes ? 'Alterar Tabela' : 'Criar Nova Tabela'}
      subtitulo={semDetalhes ? 'A BMapi desta base não informa descrição, padrão, mín/máx, maiúsculas e compressão: ao modificar um campo, informe-os de novo (os campos não modificados ficam como estão).' : undefined}
      largura={980}
      altura={680}
      travado={ocupado}
      focar={!antes}
      onFechar={onFechar}
      rodape={
        <>
          <Botao icone={Code2} onClick={verSql} className="mr-auto">
            Ver SQL
          </Botao>
          <Botao onClick={onFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao tom="primario" onClick={ok} ocupado={ocupado}>
            OK
          </Botao>
        </>
      }
    >
      <div className="shrink-0 grid grid-cols-2">
        <div>
          {linhaTab('Nome da Tabela:', <input value={t.nome} required disabled={Boolean(antes)} onChange={(e) => setT({ ...t, nome: e.target.value })} className={`${CAMPO} flex-1`} />)}
          {linhaTab('Descrição:', <input value={t.descricao} onChange={(e) => setT({ ...t, descricao: e.target.value })} className={`${CAMPO} flex-1`} />)}
          {linhaTab(
            'Versão:',
            <>
              {num('versaoMaior')}
              <span>.</span>
              {num('versaoMenor')}
            </>,
          )}
          {linhaTab('Local (código):', <>{num('localeId')}<span className="text-xs text-texto2">1046 = Portuguese (Brazil), 0 = ANSI Standard</span></>)}
        </div>
        <div className="border-l border-borda">
          {linhaTab('Index Page Size:', num('paginaIndice'))}
          {linhaTab('BLOB Size:', num('blocoBlob'))}
          {linhaTab('Auto Inc:', num('autoInc'))}
          {linhaTab(
            'Senha:',
            <input
              type="password"
              value={t.senha}
              onChange={(e) => setT({ ...t, senha: e.target.value })}
              placeholder={antes ? 'em branco = não muda' : 'sem criptografia'}
              autoComplete="new-password"
              className={`${CAMPO} flex-1`}
            />,
          )}
        </div>
      </div>
      <Abas
        abas={[
          { id: 'campos', titulo: `Campos (${campos.length})` },
          { id: 'indices', titulo: `Índices (${indices.length})` },
        ]}
        ativa={aba}
        onTrocar={setAba}
      />
      {aba === 'campos' ? (
        <>
          <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-b border-borda">
            <Botao icone={Plus} onClick={() => editarCampo('add')} title="Adicionar no fim (+)">Adicionar</Botao>
            <Botao icone={ListPlus} onClick={() => editarCampo('ins')} disabled={selC < 0} title="Inserir antes do selecionado (Insert)">Inserir</Botao>
            <Botao icone={Pencil} onClick={() => editarCampo('mod')} disabled={selC < 0} title="Modificar (Enter ou duplo clique)">Modificar</Botao>
            <Botao icone={Minus} onClick={excluirCampo} disabled={selC < 0} title="Remover (Delete)">Remover</Botao>
            <Botao icone={ArrowUp} onClick={() => mover(campos, setCampos, selC, setSelC, -1)} disabled={selC <= 0} title="Subir (Ctrl+↑)" />
            <Botao icone={ArrowDown} onClick={() => mover(campos, setCampos, selC, setSelC, 1)} disabled={selC < 0 || selC >= campos.length - 1} title="Descer (Ctrl+↓)" />
            <Botao icone={Search} onClick={localizarCampo} disabled={!campos.length} title="Localizar campo (F3)" />
          </div>
          <div
            ref={listaC}
            tabIndex={0}
            onKeyDown={(e) => teclas(e, editarCampo, excluirCampo, (d) => mover(campos, setCampos, selC, setSelC, d), selC, setSelC, campos.length)}
            className="flex-1 min-h-0 overflow-auto outline-none"
          >
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className={`${cab} w-10 text-right`}>#</th>
                  <th className={cab}>Nome</th>
                  <th className={cab}>Tipo</th>
                  <th className={`${cab} text-right`}>Tamanho</th>
                  <th className={cab}>Propriedades</th>
                  <th className={cab}>Descrição</th>
                </tr>
              </thead>
              <tbody>
                {campos.map((c, i) => (
                  <tr
                    key={i}
                    onClick={() => setSelC(i)}
                    onDoubleClick={() => editarCampo('mod')}
                    ref={(el) => {
                      if (i === selC) el?.scrollIntoView({ block: 'nearest' });
                    }}
                    className={`cursor-default ${i === selC ? 'bg-selecao' : i % 2 ? 'bg-fundo2/50' : ''}`}
                  >
                    <td className={`${cel} text-right text-texto2`}>{i + 1}</td>
                    <td className={`${cel} font-medium`}>
                      {c.nome}
                      {!c.orig && <span className="ml-1 text-emerald-600">(novo)</span>}
                      {c.mexido && <span className="ml-1 text-amber-600">(alterado)</span>}
                    </td>
                    <td className={cel}>{rotuloTipo(c.tipo)}</td>
                    <td className={`${cel} text-right`}>{temTamanho(c.tipo) ? c.tamanho : ''}</td>
                    <td className={cel}>
                      <span className="inline-flex gap-1">
                        {c.requerido && <Icone icone={AsteriskSquare} titulo="Requerido" />}
                        {c.caixa && <Icone icone={CaseUpper} titulo={c.caixa === 'UPPER' ? 'Maiúsculas' : 'Minúsculas'} />}
                        {c.compressao > 0 && <Icone icone={Shrink} titulo={`Compressão ${c.compressao}`} />}
                        {c.padrao !== '' && <Icone icone={FileText} titulo={`Padrão: ${c.padrao}`} />}
                        {(c.minimo !== '' || c.maximo !== '') && <Icone icone={ShieldCheck} titulo={`Mín: ${c.minimo} / Máx: ${c.maximo}`} />}
                      </span>
                    </td>
                    <td className={`${cel} text-texto2`}>{c.descricao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-b border-borda">
            <Botao icone={Plus} onClick={() => editarIndice('add')} title="Adicionar no fim (+)">Adicionar</Botao>
            <Botao icone={ListPlus} onClick={() => editarIndice('ins')} disabled={selI < 0} title="Inserir antes do selecionado (Insert)">Inserir</Botao>
            <Botao icone={Pencil} onClick={() => editarIndice('mod')} disabled={selI < 0} title="Modificar (Enter ou duplo clique)">Modificar</Botao>
            <Botao icone={Minus} onClick={excluirIndice} disabled={selI < 0} title="Remover (Delete)">Remover</Botao>
            <Botao icone={ArrowUp} onClick={() => mover(indices, setIndices, selI, setSelI, -1)} disabled={selI <= 0} title="Subir (Ctrl+↑)" />
            <Botao icone={ArrowDown} onClick={() => mover(indices, setIndices, selI, setSelI, 1)} disabled={selI < 0 || selI >= indices.length - 1} title="Descer (Ctrl+↓)" />
          </div>
          <div
            ref={listaI}
            tabIndex={0}
            onKeyDown={(e) => teclas(e, editarIndice, excluirIndice, (d) => mover(indices, setIndices, selI, setSelI, d), selI, setSelI, indices.length)}
            className="flex-1 min-h-0 overflow-auto outline-none"
          >
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className={`${cab} w-10 text-right`}>#</th>
                  <th className={cab}>Nome</th>
                  <th className={cab}>Propriedades</th>
                  <th className={cab}>Campos</th>
                  <th className={cab}>Descending</th>
                </tr>
              </thead>
              <tbody>
                {indices.map((x, i) => (
                  <tr key={i} onClick={() => setSelI(i)} onDoubleClick={() => editarIndice('mod')} className={`cursor-default ${i === selI ? 'bg-selecao' : i % 2 ? 'bg-fundo2/50' : ''}`}>
                    <td className={`${cel} text-right text-texto2`}>{i + 1}</td>
                    <td className={`${cel} font-medium`}>
                      {x.primario ? '<Primary>' : x.nome}
                      {!x.orig && <span className="ml-1 text-emerald-600">(novo)</span>}
                      {x.mexido && <span className="ml-1 text-amber-600">(alterado)</span>}
                    </td>
                    <td className={cel}>
                      <span className="inline-flex gap-1">
                        {x.primario && <Icone icone={KeyRound} titulo="Primário" />}
                        {x.unico && <Icone icone={SquareDashed} titulo="Único" />}
                        {x.semCaixa && <Icone icone={CaseUpper} titulo="Case insensitive" />}
                        {x.compressao !== 'NONE' && <Icone icone={Shrink} titulo={`Compressão ${x.compressao}`} />}
                      </span>
                    </td>
                    <td className={cel}>{x.campos}</td>
                    <td className={cel}>{x.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="shrink-0 px-3 py-1 border-t border-borda text-xs text-texto2">{aba === 'campos' ? `Campos: ${campos.length}` : `Índices: ${indices.length}`}</div>
      {dialogo}
    </Dialogo>
  );
};

// ==========================================================
// Campo (UFrmDsnField)
// ==========================================================
const CampoDialog: React.FC<{ campo?: CampoDef; nomesEmUso: () => string[]; onOk: (c: CampoDef) => void; onFechar: () => void }> = ({ campo, nomesEmUso, onOk, onFechar }) => {
  const [c, setC] = useState<CampoDef>(campo ?? campoNovo());
  const set = (p: Partial<CampoDef>) => setC({ ...c, ...p });
  const ok = () => {
    const nome = c.nome.trim();
    if (!nome) return avisar.alerta('Digite o nome');
    if (nomesEmUso().includes(nome.toLowerCase())) return avisar.alerta(`Já existe o campo ${nome}`);
    if (temTamanho(c.tipo) && c.tipo !== 'BCD' && c.tamanho <= 0) return avisar.alerta('Informe o tamanho');
    onOk({ ...c, nome, tamanho: temTamanho(c.tipo) ? c.tamanho : 0 });
  };
  return (
    <Dialogo
      titulo={campo ? 'Modificar Campo' : 'Novo Campo'}
      largura={520}
      onFechar={onFechar}
      onEnviar={ok}
      rodape={
        <>
          <Botao onClick={onFechar}>Cancelar</Botao>
          <Botao tom="primario" type="submit">
            OK
          </Botao>
        </>
      }
    >
      <LinhaCampo rotulo="Nome:">
        <input value={c.nome} required onChange={(e) => set({ nome: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Tipo:">
        <select value={c.tipo} required onChange={(e) => set({ tipo: e.target.value })} className={`${CAMPO} flex-1`}>
          {LISTA_TIPOS.map((x) => (
            <option key={x} value={x}>
              {rotuloTipo(x)}
            </option>
          ))}
        </select>
      </LinhaCampo>
      <LinhaCampo rotulo={c.tipo === 'BCD' ? 'Casas decimais:' : 'Tamanho:'}>
        <input
          value={temTamanho(c.tipo) ? String(c.tamanho) : ''}
          disabled={!temTamanho(c.tipo)}
          onChange={(e) => set({ tamanho: inteiro(e.target.value) })}
          inputMode="numeric"
          className={`${CAMPO} w-24 text-right`}
        />
      </LinhaCampo>
      <LinhaCampo rotulo="Requerido:">
        <Toggle checked={c.requerido} onChange={(v) => set({ requerido: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo="Descrição:">
        <input value={c.descricao} maxLength={50} onChange={(e) => set({ descricao: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Valor padrão:" dica="Datas em aaaa-mm-dd; aceita CURRENT_DATE, CURRENT_TIME, CURRENT_TIMESTAMP, CURRENT_GUID">
        <input value={c.padrao} onChange={(e) => set({ padrao: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Valor mínimo:">
        <input value={c.minimo} onChange={(e) => set({ minimo: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Valor máximo:">
        <input value={c.maximo} onChange={(e) => set({ maximo: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Caracteres:">
        <select value={c.caixa} onChange={(e) => set({ caixa: e.target.value as CampoDef['caixa'] })} className={`${CAMPO} flex-1`}>
          <option value="">Sem mudança</option>
          <option value="UPPER">Maiúsculas</option>
          <option value="LOWER">Minúsculas</option>
        </select>
      </LinhaCampo>
      <LinhaCampo rotulo="Compressão:" dica="Só para BLOB, Memo e Graphic (0 = nenhuma, 9 = máxima)">
        <select value={c.compressao} onChange={(e) => set({ compressao: Number(e.target.value) })} className={`${CAMPO} w-24`}>
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i} value={i}>
              {i}
            </option>
          ))}
        </select>
      </LinhaCampo>
    </Dialogo>
  );
};

// ==========================================================
// Índice (UFrmDsnIndex + UFrmDsnSelFld)
// ==========================================================
const IndiceDialog: React.FC<{ indice?: IndiceDef; campos: string[]; temPrimario: boolean; onOk: (i: IndiceDef) => void; onFechar: () => void }> = ({
  indice,
  campos,
  temPrimario,
  onOk,
  onFechar,
}) => {
  const [x, setX] = useState<IndiceDef>(indice ?? { nome: '', campos: '', desc: '', primario: !temPrimario, unico: false, semCaixa: false, compressao: 'NONE' });
  const [escolher, setEscolher] = useState<'campos' | 'desc' | null>(null);
  const set = (p: Partial<IndiceDef>) => setX({ ...x, ...p });
  const ok = () => {
    if (!x.primario && !x.nome.trim()) return avisar.alerta('Digite o nome do índice');
    if (!x.campos) return avisar.alerta('Escolha os campos do índice');
    if (x.primario && temPrimario) return avisar.alerta('A tabela já tem índice primário');
    onOk({ ...x, nome: x.primario ? '' : x.nome.trim() });
  };
  const campoComBotao = (k: 'campos' | 'desc') => (
    <>
      <input value={x[k]} onChange={(e) => set({ [k]: e.target.value })} required={k === 'campos'} placeholder="campos separados por ;" className={`${CAMPO} flex-1`} />
      <Botao onClick={() => setEscolher(k)}>...</Botao>
    </>
  );
  return (
    <Dialogo
      titulo={indice ? 'Modificar Índice' : 'Novo Índice'}
      largura={560}
      onFechar={onFechar}
      onEnviar={ok}
      rodape={
        <>
          <Botao onClick={onFechar}>Cancelar</Botao>
          <Botao tom="primario" type="submit">
            OK
          </Botao>
        </>
      }
    >
      <LinhaCampo rotulo="Primário:">
        <Toggle checked={x.primario} onChange={(v) => set({ primario: v })} disabled={temPrimario && !x.primario} />
      </LinhaCampo>
      <LinhaCampo rotulo="Nome:">
        <input value={x.primario ? '<Primary>' : x.nome} disabled={x.primario} required onChange={(e) => set({ nome: e.target.value })} className={`${CAMPO} flex-1`} />
      </LinhaCampo>
      <LinhaCampo rotulo="Campos:">{campoComBotao('campos')}</LinhaCampo>
      <LinhaCampo rotulo="Descending:">{campoComBotao('desc')}</LinhaCampo>
      <LinhaCampo rotulo="Único:">
        <Toggle checked={x.unico || x.primario} disabled={x.primario} onChange={(v) => set({ unico: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo="Case insensitive:">
        <Toggle checked={x.semCaixa} onChange={(v) => set({ semCaixa: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo="Compressão:">
        <select value={x.compressao} onChange={(e) => set({ compressao: e.target.value as Compressao })} className={`${CAMPO} w-40`}>
          <option value="NONE">Nenhuma</option>
          <option value="DUPBYTE">Duplicate Byte</option>
          <option value="TRAILBYTE">Trailing Byte</option>
          <option value="FULL">Full</option>
        </select>
      </LinhaCampo>
      {escolher && (
        <SelecionarCampos
          campos={campos}
          marcados={x[escolher]}
          onOk={(v) => {
            set({ [escolher]: v });
            setEscolher(null);
          }}
          onFechar={() => setEscolher(null)}
        />
      )}
    </Dialogo>
  );
};

/** UFrmDsnSelFld: marca os campos; a ordem segue a da tabela */
const SelecionarCampos: React.FC<{ campos: string[]; marcados: string; onOk: (v: string) => void; onFechar: () => void }> = ({ campos, marcados, onOk, onFechar }) => {
  const [sel, setSel] = useState(() => new Set(marcados.split(';').filter(Boolean).map((s) => s.toLowerCase())));
  return (
    <Dialogo
      titulo="Selecionar Campos"
      largura={360}
      altura={480}
      onFechar={onFechar}
      onEnviar={() => onOk(campos.filter((c) => sel.has(c.toLowerCase())).join(';'))}
      rodape={
        <>
          <Botao onClick={onFechar}>Cancelar</Botao>
          <Botao tom="primario" type="submit">
            OK
          </Botao>
        </>
      }
    >
      <div className="flex-1 overflow-auto py-1">
        {campos.map((c) => (
          <div key={c} className="px-3 py-0.5">
            <Toggle
              size="sm"
              checked={sel.has(c.toLowerCase())}
              onChange={(v) => {
                const n = new Set(sel);
                if (v) n.add(c.toLowerCase());
                else n.delete(c.toLowerCase());
                setSel(n);
              }}
              label={<span className="text-xs">{c}</span>}
            />
          </div>
        ))}
      </div>
    </Dialogo>
  );
};

/** Lista com filtro digitado (UFrmColuna, UFrmDsnFindFld): ↓ vai do filtro para a lista, Enter escolhe */
export const ListaFiltrada: React.FC<{ titulo: string; itens: string[]; inicial?: string; onOk: (item: string) => void; onFechar: () => void }> = ({
  titulo,
  itens,
  inicial,
  onOk,
  onFechar,
}) => {
  const [filtro, setFiltro] = useState('');
  const visiveis = useMemo(() => itens.filter((i) => i.toLowerCase().includes(filtro.toLowerCase())), [itens, filtro]);
  const [sel, setSel] = useState(() => Math.max(0, inicial ? itens.indexOf(inicial) : 0));
  const lista = useRef<HTMLDivElement>(null);
  const escolhido = visiveis[Math.min(sel, visiveis.length - 1)];
  const ok = () => (escolhido ? onOk(escolhido) : avisar.alerta('Selecione um item'));
  return (
    <Dialogo
      titulo={titulo}
      largura={380}
      altura={500}
      onFechar={onFechar}
      onEnviar={ok}
      rodape={
        <>
          <Botao onClick={onFechar}>Cancelar</Botao>
          <Botao tom="primario" type="submit">
            OK
          </Botao>
        </>
      }
    >
      <div className="p-2 border-b border-borda">
        <input
          value={filtro}
          onChange={(e) => {
            setFiltro(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              lista.current?.focus();
            }
          }}
          placeholder="Filtrar..."
          className={`${CAMPO} w-full`}
        />
      </div>
      <div
        ref={lista}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setSel(Math.min(visiveis.length - 1, sel + 1));
          else if (e.key === 'ArrowUp') setSel(Math.max(0, sel - 1));
          else return;
          e.preventDefault();
        }}
        className="flex-1 min-h-0 overflow-auto outline-none py-1"
      >
        {visiveis.map((i, k) => (
          <div
            key={i}
            ref={(el) => {
              if (k === sel) el?.scrollIntoView({ block: 'nearest' });
            }}
            onClick={() => setSel(k)}
            onDoubleClick={() => onOk(i)}
            className={`px-3 py-0.5 text-xs cursor-default ${k === sel ? 'bg-selecao' : 'hover:bg-selecao2'}`}
          >
            {i}
          </div>
        ))}
      </div>
    </Dialogo>
  );
};
