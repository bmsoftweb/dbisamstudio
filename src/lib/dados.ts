/**
 * Gravação de linhas em lote e os formatos do Importar/Exportar TXT (UFrmImpExp do MDBSYS).
 */
import { sql, type Coluna, type Valor } from './api';
import { ehBlob, literalOuParam, q } from './dbisam';

/**
 * INSERT de cada linha (um por requisição, 4 ao mesmo tempo): com um script de vários INSERT, um erro no meio
 * deixaria gravadas as linhas antes dele sem dizer quais. Valores null ficam de fora (vale o DEFAULT); blob que não
 * é memo não vai (o conteúdo não vem nos resultados).
 */
export async function inserirLinhas(
  base: number,
  tabela: string,
  cols: Coluna[],
  linhas: Valor[][],
  aoProgresso?: (feitas: number) => void,
  cancelado?: () => boolean,
): Promise<{ linha: number; erro: string }[]> {
  const erros: { linha: number; erro: string }[] = [];
  let proxima = 0;
  let feitas = 0;
  const trabalhar = async () => {
    while (proxima < linhas.length && !cancelado?.()) {
      const n = proxima++;
      const linha = linhas[n];
      const i = cols.map((_, k) => k).filter((k) => linha[k] !== null && linha[k] !== undefined && (!ehBlob(cols[k].type) || cols[k].type === 'Memo'));
      const params: Record<string, unknown> = {};
      try {
        if (i.length)
          await sql(base, `INSERT INTO ${q(tabela)} (${i.map((k) => q(cols[k].name)).join(', ')}) VALUES (${i.map((k) => literalOuParam(linha[k], cols[k].type, params)).join(', ')})`, params);
      } catch (e) {
        erros.push({ linha: n, erro: (e as Error).message });
      }
      aoProgresso?.(++feitas);
    }
  };
  await Promise.all([trabalhar(), trabalhar(), trabalhar(), trabalhar()]);
  return erros.sort((a, b) => a.linha - b.linha);
}

// ==========================================================
// Formatos (as máscaras do Delphi: dd/mm/yyyy, hh:nn:ss, 0.######)
// ==========================================================
const p2 = (n: number) => String(n).padStart(2, '0');

/** FormatDateTime com as partes yyyy, yy, mm, dd, hh, nn, ss. iso: aaaa-mm-dd[ hh:nn:ss] ou hh:nn:ss */
export function formatarData(iso: string, mascara: string): string {
  const m = /^(?:(\d{4})-(\d{2})-(\d{2}))?[ T]?(?:(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso);
  if (!m) return iso;
  const [, a = '0000', me = '00', d = '00', h = '00', n = '00', s = '00'] = m;
  return mascara.replace(/yyyy|yy|mm|dd|hh|nn|ss/gi, (t) => {
    switch (t.toLowerCase()) {
      case 'yyyy': return a;
      case 'yy': return a.slice(2);
      case 'mm': return me;
      case 'dd': return d;
      case 'hh': return h;
      case 'nn': return n;
      default: return s;
    }
  });
}

/** O inverso de formatarData: o texto na máscara para aaaa-mm-dd hh:nn:ss (só as partes que a máscara tem). */
export function lerData(texto: string, mascara: string, partes: 'data' | 'hora' | 'datahora'): string {
  const ordem: string[] = [];
  const re = new RegExp(
    '^' +
      mascara.replace(/yyyy|yy|mm|dd|hh|nn|ss|[.*+?^${}()|[\]\\]/gi, (t) => {
        if (/^[.*+?^${}()|[\]\\]$/.test(t)) return '\\' + t;
        ordem.push(t.toLowerCase());
        return t.length === 4 ? '(\\d{4})' : '(\\d{1,2})';
      }) +
      '$',
  );
  const m = re.exec(texto.trim());
  if (!m) throw new Error(`"${texto}" não está no formato ${mascara}`);
  const v: Record<string, number> = { yyyy: 0, mm: 1, dd: 1, hh: 0, nn: 0, ss: 0 };
  ordem.forEach((t, i) => (v[t === 'yy' ? 'yyyy' : t] = Number(m[i + 1]) + (t === 'yy' ? 2000 : 0)));
  const dt = new Date(v.yyyy, v.mm - 1, v.dd);
  if (partes !== 'hora' && (dt.getMonth() !== v.mm - 1 || dt.getDate() !== v.dd)) throw new Error(`Data inválida: ${texto}`);
  if (v.hh > 23 || v.nn > 59 || v.ss > 59) throw new Error(`Hora inválida: ${texto}`);
  const data = `${String(v.yyyy).padStart(4, '0')}-${p2(v.mm)}-${p2(v.dd)}`;
  const hora = `${p2(v.hh)}:${p2(v.nn)}:${p2(v.ss)}`;
  return partes === 'data' ? data : partes === 'hora' ? hora : `${data} ${hora}`;
}

/** FormatFloat de máscaras simples: "0.00", "0.######", "#,##0.00"; decimal = separador decimal da saída. */
export function formatarNumero(n: number, mascara: string, decimal: string): string {
  const [int, dec = ''] = mascara.split('.');
  const min = (dec.match(/0/g) ?? []).length;
  let [i, d = ''] = n.toFixed(dec.length).split('.');
  while (d.length > min && d.endsWith('0')) d = d.slice(0, -1);
  if (int.includes(',')) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, decimal === '.' ? ',' : '.');
  return d ? i + decimal + d : i;
}

/** Colunas da linha do arquivo (o TLinha): separador simples, sem aspas. */
export const dividir = (linha: string, sep: string) => linha.split(sep);

/** "#9" = TAB (código ASCII), senão o próprio texto */
export function separador(s: string): string {
  if (/^#\d+$/.test(s)) return String.fromCharCode(Number(s.slice(1)));
  if (!s) throw new Error('Separador especificado inválido');
  return s;
}
