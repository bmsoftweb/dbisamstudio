/**
 * Editores de campo blob, do MDBSYS: memo (UFrmMemo + UFrmMemoFind) e imagem (UFrmGraphic).
 * O conteúdo vem pelo /blob da BMapi; gravar é de quem abriu (onGravar).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Eraser, FolderOpen, ImageOff, Save, Search, WrapText } from 'lucide-react';
import { Botao, Carregando, CAMPO, Dialogo } from './ui';
import { Toggle } from './Toggle';
import { avisar } from '../lib/avisos';
import { baixar, bytesParaBase64, escolherArquivo, milhar, tipoBlob } from '../lib/db';

const BotaoFerramenta: React.FC<{ titulo: string; icone: React.ElementType; onClick: () => void; ativo?: boolean; disabled?: boolean }> = ({
  titulo,
  icone: Icone,
  onClick,
  ativo,
  disabled,
}) => (
  <button
    type="button"
    title={titulo}
    onClick={onClick}
    disabled={disabled}
    className={`h-7 w-7 inline-flex items-center justify-center rounded cursor-pointer disabled:opacity-40 ${ativo ? 'bg-selecao' : 'hover:bg-fundo3'}`}
  >
    <Icone className="w-4 h-4" />
  </button>
);

const QUEBRA = 'dbisamstudio_memo_quebra';

export const MemoDialog: React.FC<{
  campo: string;
  ler: () => Promise<string>;
  somenteLeitura?: boolean;
  onGravar: (texto: string) => Promise<void>;
  onFechar: () => void;
}> = ({ campo, ler, somenteLeitura, onGravar, onFechar }) => {
  const [texto, setTexto] = useState<string | null>(null);
  const [quebra, setQuebra] = useState(() => localStorage.getItem(QUEBRA) === '1');
  const [procura, setProcura] = useState('');
  const [maiusculas, setMaiusculas] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ler()
      .then(setTexto)
      .catch((e) => {
        avisar.erro(e);
        onFechar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Próxima ocorrência depois da seleção; do início se doInicio (o DoFind do UFrmMemo) */
  const procurar = (doInicio = false) => {
    const t = area.current;
    if (!t || !procura) return;
    const conteudo = maiusculas ? t.value : t.value.toLowerCase();
    const alvo = maiusculas ? procura : procura.toLowerCase();
    let i = conteudo.indexOf(alvo, doInicio ? 0 : t.selectionEnd);
    if (i < 0 && !doInicio) i = conteudo.indexOf(alvo, 0);
    if (i < 0) return avisar.alerta('Texto não encontrado');
    t.focus();
    t.setSelectionRange(i, i + alvo.length);
  };

  const abrir = async () => {
    const f = await escolherArquivo('.txt,.xml,.json,.sql,.csv,*');
    if (f) setTexto(await f.text());
  };

  const ok = async () => {
    if (texto === null) return;
    setOcupado(true);
    try {
      await onGravar(texto);
      onFechar();
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialogo
      titulo={`Campo: ${campo}`}
      largura={860}
      altura={600}
      onFechar={onFechar}
      focar={false}
      rodape={
        <>
          <span className="mr-auto text-xs text-texto2">{texto !== null && `${milhar(texto.length)} caracteres`}</span>
          <Botao onClick={onFechar}>Cancelar</Botao>
          {!somenteLeitura && (
            <Botao tom="primario" onClick={ok} ocupado={ocupado} disabled={texto === null}>
              OK
            </Botao>
          )}
        </>
      }
    >
      <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-b border-borda bg-fundo2">
        <BotaoFerramenta titulo="Abrir arquivo" icone={FolderOpen} onClick={abrir} disabled={somenteLeitura} />
        <BotaoFerramenta titulo="Salvar em arquivo" icone={Save} onClick={() => baixar(`${campo}.txt`, texto ?? '')} />
        <BotaoFerramenta titulo="Limpar" icone={Eraser} onClick={() => setTexto('')} disabled={somenteLeitura} />
        <BotaoFerramenta
          titulo="Quebra de linha"
          icone={WrapText}
          ativo={quebra}
          onClick={() => {
            localStorage.setItem(QUEBRA, quebra ? '0' : '1');
            setQuebra(!quebra);
          }}
        />
        <span className="w-px h-5 mx-1 bg-borda2" />
        <input
          value={procura}
          onChange={(e) => setProcura(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              procurar();
            }
          }}
          placeholder="Procurar (Enter = próximo)"
          className={`${CAMPO} w-56`}
        />
        <BotaoFerramenta titulo="Procurar do início" icone={Search} onClick={() => procurar(true)} />
        <Toggle size="sm" checked={maiusculas} onChange={setMaiusculas} label={<span className="text-xs">Diferenciar maiúsculas</span>} />
      </div>
      {texto === null ? (
        <Carregando />
      ) : (
        <textarea
          ref={area}
          value={texto}
          readOnly={somenteLeitura}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'F3') {
              e.preventDefault();
              procurar();
            }
          }}
          spellCheck={false}
          wrap={quebra ? 'soft' : 'off'}
          className="flex-1 min-h-0 w-full resize-none p-2 font-mono text-xs bg-fundo text-texto outline-none"
        />
      )}
    </Dialogo>
  );
};

/** Imagem: o que veio do campo (Blob) ou um arquivo escolhido; null = sem imagem. */
interface Img {
  dados: Blob;
  url: string;
  largura: number;
  altura: number;
}

async function carregarImg(dados: Blob): Promise<Img> {
  const url = URL.createObjectURL(dados);
  const el = new Image();
  el.src = url;
  try {
    await el.decode();
  } catch {
    // não é imagem que o navegador mostre (ex.: blob qualquer): fica sem dimensões
  }
  return { dados, url, largura: el.naturalWidth, altura: el.naturalHeight };
}

export const ImagemDialog: React.FC<{
  campo: string;
  ler: () => Promise<Blob | null>;
  somenteLeitura?: boolean;
  /** base64 do arquivo novo, ou null para limpar o campo */
  onGravar: (base64: string | null) => Promise<void>;
  onFechar: () => void;
}> = ({ campo, ler, somenteLeitura, onGravar, onFechar }) => {
  const [img, setImg] = useState<Img | null | undefined>(undefined);
  const [mudou, setMudou] = useState(false);
  const [tipo, setTipo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const mostrar = async (b: Blob | null) => {
    if (!b) {
      setImg(null);
      setTipo('');
      return;
    }
    setTipo(tipoBlob(new Uint8Array(await b.slice(0, 8).arrayBuffer())));
    setImg(await carregarImg(b));
  };

  useEffect(() => {
    ler()
      .then(mostrar)
      .catch((e) => {
        avisar.erro(e);
        onFechar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => {
    if (img) URL.revokeObjectURL(img.url);
  }, [img]);

  const abrir = async () => {
    const f = await escolherArquivo('.jpg,.jpeg,.png,.gif,.bmp');
    if (!f) return;
    await mostrar(f);
    setMudou(true);
  };

  const ok = async () => {
    setOcupado(true);
    try {
      if (mudou) await onGravar(img ? bytesParaBase64(new Uint8Array(await img.dados.arrayBuffer())) : null);
      onFechar();
    } catch (e) {
      avisar.erro(e);
    } finally {
      setOcupado(false);
    }
  };

  const ext = { JPEG: 'jpg', PNG: 'png', GIF: 'gif', BMP: 'bmp', PDF: 'pdf' }[tipo] ?? 'bin';

  return (
    <Dialogo
      titulo={`Campo: ${campo}`}
      largura={720}
      altura={560}
      onFechar={onFechar}
      rodape={
        <>
          <span className="mr-auto text-xs text-texto2">
            {img === undefined
              ? ''
              : img
                ? `Tipo: ${tipo} / Tamanho: ${(img.dados.size / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kb${img.largura ? ` / Largura: ${img.largura} px - Altura: ${img.altura} px` : ''}`
                : 'Sem imagem'}
          </span>
          {!somenteLeitura && <Botao icone={FolderOpen} onClick={abrir}>Arquivo</Botao>}
          <Botao icone={Save} disabled={!img} onClick={() => img && baixar(`${campo}.${ext}`, img.dados)}>
            Salvar
          </Botao>
          {!somenteLeitura && (
            <Botao
              icone={ImageOff}
              disabled={!img}
              onClick={() => {
                setImg(null);
                setMudou(true);
              }}
            >
              Limpar
            </Botao>
          )}
          <Botao onClick={onFechar}>Cancelar</Botao>
          {!somenteLeitura && (
            <Botao tom="primario" onClick={ok} ocupado={ocupado}>
              OK
            </Botao>
          )}
        </>
      }
    >
      <div className="flex-1 min-h-0 flex items-center justify-center bg-fundo2 p-2">
        {img === undefined ? <Carregando /> : img && img.largura ? <img src={img.url} alt={campo} className="max-w-full max-h-full object-contain" /> : null}
      </div>
    </Dialogo>
  );
};
