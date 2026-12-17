/** Helpers compartilhados: binários, CSV e arquivos (trazidos do mysqlStudio). */

export function base64ParaBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const r = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) r[i] = s.charCodeAt(i);
  return r;
}

export function bytesParaBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Formato de um blob pela assinatura dos primeiros bytes. */
export function tipoBlob(b: Uint8Array): 'JPEG' | 'PNG' | 'GIF' | 'BMP' | 'PDF' | 'Binário' {
  if (b.length < 4) return 'Binário';
  if (b[0] === 0xff && b[1] === 0xd8) return 'JPEG';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'PNG';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'GIF';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'BMP';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'PDF';
  return 'Binário';
}

export const milhar = (n: number | bigint | string) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// ==========================================================
// CSV no padrão BMsoft: ';', UTF-8 com BOM
// ==========================================================
export function celulaCsv(s: string): string {
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export const linhaCsv = (valores: string[]) => valores.map(celulaCsv).join(';') + '\r\n';

/** CSV com aspas duplas (e quebra de linha dentro delas); ignora o BOM e linhas vazias. */
export function lerCsv(s: string, sep = ';'): string[][] {
  const r: string[][] = [];
  let linha: string[] = [];
  let celula = '';
  let aspas = false;
  const fimCelula = () => {
    linha.push(celula);
    celula = '';
  };
  const fimLinha = () => {
    fimCelula();
    if (linha.length > 1 || linha[0] !== '') r.push(linha);
    linha = [];
  };
  for (let i = s.charCodeAt(0) === 0xfeff ? 1 : 0; i < s.length; i++) {
    const ch = s[i];
    if (aspas) {
      if (ch !== '"') celula += ch;
      else if (s[i + 1] === '"') {
        celula += '"';
        i++;
      } else aspas = false;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) fimCelula();
    else if (ch === '\n') fimLinha();
    else if (ch !== '\r') celula += ch;
  }
  if (celula.length > 0 || linha.length > 0) fimLinha();
  return r;
}

// ==========================================================
// Arquivos (o navegador no lugar dos diálogos Abrir/Salvar)
// ==========================================================
interface TipoArquivo {
  descricao: string;
  /** ex.: { 'application/sql': ['.sql'] } */
  aceita: Record<string, string[]>;
}

export const ARQ_SQL: TipoArquivo = { descricao: 'SQL', aceita: { 'application/sql': ['.sql'] } };
export const ARQ_CSV: TipoArquivo = { descricao: 'CSV', aceita: { 'text/csv': ['.csv'] } };

/** Onde o arquivo vai sendo gravado: direto no disco (Chrome/Edge) ou na memória, baixado no fim. */
export interface Gravador {
  escrever(parte: string | Uint8Array): Promise<void>;
  /** Fecha e, sem acesso direto ao disco, dispara o download */
  fechar(): Promise<void>;
  /** Desiste: não deixa arquivo pela metade */
  cancelar(): Promise<void>;
  nome: string;
}

type JanelaComArquivos = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle>;
};

/**
 * Escolhe onde salvar e devolve um gravador; null se o usuário cancelou. Com a File System Access API (Chrome,
 * Edge) grava direto no disco, sem limite de tamanho; nos outros navegadores junta na memória e baixa no fim.
 */
export async function criarArquivo(nomeSugerido: string, tipo: TipoArquivo): Promise<Gravador | null> {
  const w = window as JanelaComArquivos;
  if (w.showSaveFilePicker) {
    let handle: FileSystemFileHandle;
    try {
      handle = await w.showSaveFilePicker({ suggestedName: nomeSugerido, types: [{ description: tipo.descricao, accept: tipo.aceita }] });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      throw e;
    }
    const saida = await handle.createWritable();
    return {
      nome: handle.name,
      escrever: (parte) => saida.write(parte as FileSystemWriteChunkType),
      fechar: () => saida.close(),
      cancelar: () => saida.abort(),
    };
  }
  // ponytail: sem acesso ao disco o arquivo inteiro fica na memória até o fim; backup de GB pede Chrome ou Edge
  const partes: BlobPart[] = [];
  return {
    nome: nomeSugerido,
    escrever: async (parte) => {
      partes.push(parte as BlobPart);
    },
    fechar: async () => baixar(nomeSugerido, new Blob(partes)),
    cancelar: async () => {},
  };
}

/** Download de um conteúdo pronto. */
export function baixar(nome: string, conteudo: Blob | string) {
  const blob = typeof conteudo === 'string' ? new Blob([conteudo], { type: 'text/plain;charset=utf-8' }) : conteudo;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Diálogo Abrir: o arquivo escolhido, ou null se cancelou. extensoes: ex. '.sql,.txt' */
export function escolherArquivo(extensoes: string): Promise<File | null> {
  return new Promise((resolver) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensoes;
    input.onchange = () => resolver(input.files?.[0] ?? null);
    input.oncancel = () => resolver(null);
    input.click();
  });
}

/** Exporta linhas (já como texto) para CSV. */
export async function exportarCsv(nomeSugerido: string, titulos: string[], dados: Iterable<string[]>): Promise<boolean> {
  const g = await criarArquivo(nomeSugerido, ARQ_CSV);
  if (!g) return false;
  try {
    let lote = '﻿' + linhaCsv(titulos);
    for (const l of dados) {
      lote += linhaCsv(l);
      if (lote.length > 1_000_000) {
        await g.escrever(lote);
        lote = '';
      }
    }
    await g.escrever(lote);
    await g.fechar();
    return true;
  } catch (e) {
    await g.cancelar();
    throw e;
  }
}

