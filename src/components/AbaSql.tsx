/**
 * Aba de SQL (UFrmSQL do MDBSYS): editor, Executar (F9), resultado na grade, registros afetados, tempo,
 * abrir/salvar arquivo, salvar o resultado em tabela e "despreparar" (fechar o resultado).
 * O erro do DBISAM traz linha e coluna: o cursor vai para lá.
 */
import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Eraser, FolderOpen, Play, Save, TableProperties, X } from 'lucide-react';
import { Grade, type GradeApi } from './Grade';
import { EditorSql, type EditorSqlApi, type EsquemaSql } from './EditorSql';
import { Barra, BotaoBarra, Divisor, SeparadorBarra, useTamanho } from './ui';
import { Conjunto, sql } from '../lib/api';
import type { AbaApi, StatusAba } from '../lib/abas';
import { avisar, pedirTexto } from '../lib/avisos';
import { baixar, escolherArquivo, milhar } from '../lib/db';
import { camposDoResultado, ehBlob, sqlCriarTabela, TABELA_NOVA } from '../lib/dbisam';
import { inserirLinhas } from '../lib/dados';
import { classeDado, colunasGrade } from './AbaTabela';

interface Props {
  base: number;
  esquema: EsquemaSql;
  inicial?: string;
  onStatus: (s: StatusAba) => void;
  /** Depois de comando que pode ter mudado a lista de tabelas */
  onEstruturaMudou: () => void;
}

/** "... at line 3, column 12" do EDBISAMEngineError -> posição (base 0) no texto */
function posicaoDoErro(texto: string, erro: string): number | null {
  const m = /line (\d+), column (\d+)/i.exec(erro);
  if (!m) return null;
  const linhas = texto.split('\n');
  const l = Math.min(Number(m[1]), linhas.length) - 1;
  let pos = 0;
  for (let i = 0; i < l; i++) pos += linhas[i].length + 1;
  return pos + Math.max(0, Math.min(Number(m[2]) - 1, linhas[l].length));
}

export const AbaSql = forwardRef<AbaApi, Props>(function AbaSql({ base, esquema, inicial, onStatus, onEstruturaMudou }, ref) {
  const editor = useRef<EditorSqlApi>(null);
  const grade = useRef<GradeApi>(null);
  const [res, setRes] = useState<Conjunto | null>(null);
  const [info, setInfo] = useState('');
  const [tempo, setTempo] = useState('');
  const [rodando, setRodando] = useState(false);
  const [altura, arrastar] = useTamanho(260, 80, -1);
  const atual = useRef(res);
  atual.current = res;

  const executar = async () => {
    const sel = editor.current?.selecao();
    const texto = sel?.texto.trim() ? sel.texto : (editor.current?.texto() ?? '');
    if (!texto.trim()) return;
    setRodando(true);
    setInfo('');
    setTempo('');
    try {
      const r = await sql(base, texto);
      setTempo(`Tempo de execução: ${(r.ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} seg.`);
      if (r.conjunto) {
        setRes(r.conjunto);
        setInfo(r.conjunto.truncado ? `Resultado cortado em ${milhar(r.conjunto.linhas.length)} linhas (limite maxRows da BMapi)` : '');
        onStatus({ registro: `${r.conjunto.linhas.length ? 1 : 0} de ${r.conjunto.linhas.length}` });
      } else {
        setInfo(`Registros afetados: ${milhar(r.afetadas ?? 0)}`);
        if (/^\s*(CREATE|DROP|ALTER|RENAME)\b/im.test(texto)) onEstruturaMudou();
      }
    } catch (e) {
      const msg = (e as Error).message;
      const pos = posicaoDoErro(texto, msg);
      if (pos !== null) {
        const ini = sel?.texto.trim() ? sel.de : 0;
        editor.current?.selecionar(ini + pos, ini + pos);
        editor.current?.focar();
      }
      avisar.erro(e);
    } finally {
      setRodando(false);
    }
  };

  const abrirArquivo = async () => {
    const f = await escolherArquivo('.sql,.txt');
    if (f) editor.current?.definirTexto(await f.text());
  };

  /** UFrmSaveResult: cria a tabela com as colunas do resultado e grava as linhas (blobs ficam vazios) */
  const salvarResultado = async () => {
    const r = atual.current;
    if (!r) return;
    const nome = await pedirTexto({
      titulo: 'Salvar Resultado de SQL',
      subtitulo: 'Cria uma tabela nesta base com as colunas e as linhas do resultado. Memos e blobs ficam vazios.',
      rotulo: 'Nome da tabela:',
      botao: 'Salvar',
      tom: 'normal',
      validar: (v) => (/^[A-Za-z0-9_]+$/.test(v) ? '' : 'Digite o nome da tabela (letras, números e _)'),
    });
    if (!nome) return;
    setRodando(true);
    try {
      for (const c of sqlCriarTabela({ ...TABELA_NOVA, nome }, camposDoResultado(r.colunas), [])) await sql(base, c);
      const cols = r.colunas.map((c) => ({ ...c, type: c.type === 'AutoInc' ? 'Integer' : c.type }));
      const ls = r.linhas.map((l) => l.map((v, k) => (ehBlob(r.colunas[k].type) ? null : v)));
      const erros = await inserirLinhas(base, nome, cols, ls);
      onEstruturaMudou();
      if (erros.length) avisar.alerta(`Tabela ${nome} criada; ${erros.length} linha(s) não gravadas. Primeira: ${erros[0].erro}`);
      else avisar.sucesso(`Tabela ${nome} criada com ${milhar(ls.length)} linha(s).`);
    } catch (e) {
      avisar.erro(e);
    } finally {
      setRodando(false);
    }
  };

  useImperativeHandle(
    ref,
    (): AbaApi => ({
      colunas: () => atual.current?.colunas ?? [],
      linhas: () => atual.current?.linhas ?? [],
      foco: () => {
        const f = grade.current?.foco();
        return f ? { linha: f.linha, coluna: f.coluna } : null;
      },
      focar: (l, c) => grade.current?.focar(l, c),
      temMais: () => false,
      carregarMais: async () => false,
    }),
    [],
  );

  const colunas = useMemo(() => colunasGrade(res?.colunas ?? []).map((c) => ({ ...c, editor: 'nenhum' as const })), [res]);
  const classe = useMemo(() => classeDado(res?.colunas ?? [], res?.linhas ?? [], new Set()), [res]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <Barra>
        <BotaoBarra icone={Play} titulo="Executar (F9)" texto onClick={executar} disabled={rodando} cor="text-emerald-600" />
        <SeparadorBarra />
        <BotaoBarra icone={FolderOpen} titulo="Abrir arquivo" onClick={abrirArquivo} />
        <BotaoBarra icone={Save} titulo="Salvar em arquivo" onClick={() => baixar('consulta.sql', editor.current?.texto() ?? '')} />
        <BotaoBarra icone={Eraser} titulo="Limpar SQL" onClick={() => editor.current?.definirTexto('')} />
        <SeparadorBarra />
        <BotaoBarra icone={TableProperties} titulo="Salvar resultado em tabela" onClick={salvarResultado} disabled={!res || rodando} />
        <BotaoBarra
          icone={X}
          titulo="Despreparar SQL: fecha o resultado"
          onClick={() => {
            setRes(null);
            onStatus({ registro: '' });
          }}
          disabled={!res}
        />
        <span className="ml-auto pr-2 text-xs text-texto2">{rodando ? 'Executando...' : [info, tempo].filter(Boolean).join('   ')}</span>
      </Barra>
      <div className="flex-1 min-h-0 flex flex-col">
        <EditorSql ref={editor} inicial={inicial} esquema={esquema} atalhos={{ F9: executar, 'Ctrl-Enter': executar }} className="flex-1 min-h-0" />
      </div>
      {res && (
        <>
          <Divisor aoArrastar={arrastar} />
          <div style={{ height: altura }} className="shrink-0 flex flex-col min-h-0">
            <Grade
              ref={grade}
              colunas={colunas}
              linhas={res.linhas}
              classeCelula={classe}
              ordenavel
              onFoco={(l, c) => {
                const col = res.colunas[c];
                onStatus({ registro: `${l + 1} de ${res.linhas.length}`, coluna: col ? `${col.name} | ${col.type}` : '' });
              }}
              vazio="Nenhum registro."
            />
          </div>
        </>
      )}
    </div>
  );
});

