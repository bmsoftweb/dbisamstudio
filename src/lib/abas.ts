/** O que as abas de dados (tabela e SQL) oferecem à janela principal: os diálogos Locate, Coluna, Ir Para, Imp/Exp... */
import type { Coluna, Estrutura, Valor } from './api';

export interface StatusAba {
  registro: string;
  indice?: string;
  filtrado?: boolean;
  /** "Nome | String [30]" */
  coluna?: string;
  modificado?: string;
  autoInc?: string;
  tamanho?: string;
}

export interface AbaApi {
  colunas(): Coluna[];
  linhas(): Valor[][];
  foco(): { linha: number; coluna: number } | null;
  focar(linha: number, coluna?: number): void;
  /** Há linhas ainda não lidas (tabela paginada) */
  temMais(): boolean;
  /** Lê a próxima página; false se não havia mais */
  carregarMais(): Promise<boolean>;
  /** Registros antes da primeira linha carregada (depois do Último); doComeco volta a ler do primeiro */
  inicio?(): number;
  doComeco?(): Promise<void>;
  /** Só na aba de tabela */
  tabela?: AbaTabelaApi;
}

export interface AbaTabelaApi {
  nome: string;
  estrutura(): Estrutura | null;
  /** null = índice primário (o padrão do TDBISAMTable) */
  indice(): string | null;
  definirIndice(nome: string | null): void;
  filtro(): string;
  definirFiltro(filtro: string): Promise<void>;
  recarregar(): Promise<void>;
}

/** Lê páginas do primeiro registro até ter n linhas (ou acabar); devolve quantas há. */
export async function carregarAte(aba: AbaApi, n: number): Promise<number> {
  if ((aba.inicio?.() ?? 0) > 0) await aba.doComeco!();
  while (aba.linhas().length < n && aba.temMais()) if (!(await aba.carregarMais())) break;
  return aba.linhas().length;
}
