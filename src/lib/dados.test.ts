import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatarData, formatarNumero, lerData, separador } from './dados';

test('formatos de data do Importar/Exportar TXT', () => {
  assert.equal(formatarData('2026-12-17', 'dd/mm/yyyy'), '17/12/2026');
  assert.equal(formatarData('2026-12-17 08:05:09', 'dd/mm/yyyy hh:nn:ss'), '17/12/2026 08:05:09');
  assert.equal(formatarData('08:05:09', 'hh:nn'), '08:05');
  assert.equal(lerData('17/12/2026', 'dd/mm/yyyy', 'data'), '2026-12-17');
  assert.equal(lerData('7/1/26 8:05:09', 'dd/mm/yy hh:nn:ss', 'datahora'), '2026-01-07 08:05:09');
  assert.equal(lerData('08:05:09', 'hh:nn:ss', 'hora'), '08:05:09');
  assert.throws(() => lerData('31/02/2026', 'dd/mm/yyyy', 'data'));
});

test('formato de número (FormatFloat)', () => {
  assert.equal(formatarNumero(1234.5, '0.######', '.'), '1234.5');
  assert.equal(formatarNumero(1234.5, '0.00', ','), '1234,50');
  assert.equal(formatarNumero(1234567.891, '#,##0.00', ','), '1.234.567,89');
  assert.equal(formatarNumero(-3, '0.######', '.'), '-3');
});

test('separador #9 = TAB', () => {
  assert.equal(separador('#9'), '\t');
  assert.equal(separador(';'), ';');
});
