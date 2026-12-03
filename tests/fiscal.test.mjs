import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/fiscal.js';

const COMPANY = { name: 'R', nif: '512345678', region: 'PT', regime: 'quarterly', cashTolerance: 0 };
const st = (o = {}) => ({ company: COMPANY, docs: [], payments: [], sales: [], closings: [], suppliers: {}, vatCarry: {}, ...o });

test('NIF: dígito de controlo', () => {
  assert.equal(F.validNIF('999999990'), true);
  assert.equal(F.validNIF('512345678'), true);
  assert.equal(F.validNIF('512345679'), false);
  assert.equal(F.validNIF('PT 512 345 678'), true);
  assert.equal(F.validNIF('12345'), false);
});

test('toCents aceita formatos portugueses', () => {
  assert.equal(F.toCents('1.234,56'), 123456);
  assert.equal(F.toCents('12,5'), 1250);
  assert.equal(F.toCents('1234.56'), 123456);
  assert.equal(F.toCents('1.234'), 123400);
  assert.equal(F.toCents('€ 7,10'), 710);
  assert.equal(F.toCents(''), null);
  assert.equal(F.toCents('abc'), null);
});

test('QR Code AT: continente, várias taxas', () => {
  const raw = 'A:509999999*B:512345678*C:PT*D:FT*E:N*F:20261115*G:FT A/1234*H:JJ37M2K9-1234*I1:PT*I2:5.00*I3:100.00*I4:6.00*I5:50.00*I6:6.50*I7:200.00*I8:46.00*N:58.50*O:413.50*Q:ab1C*R:9999';
  const q = F.parseQRAT(raw);
  assert.equal(q.supplierNif, '509999999');
  assert.equal(q.buyerNif, '512345678');
  assert.equal(q.issueDate, '2026-11-15');
  assert.equal(q.docNumber, 'FT A/1234');
  assert.equal(q.total, 41350);
  const by = Object.fromEntries(q.lines.map(l => [l.code, l]));
  assert.deepEqual([by.RED.rate, by.RED.base, by.RED.vat], [6, 10000, 600]);
  assert.deepEqual([by.INT.rate, by.INT.base, by.INT.vat], [13, 5000, 650]);
  assert.deepEqual([by.NOR.rate, by.NOR.base, by.NOR.vat], [23, 20000, 4600]);
  assert.equal(by.ISE.base, 500);
  const doc = { ...q, categoryId: 'merc_alim', lines: q.lines };
  assert.equal(F.validateDoc(doc, COMPANY, '2026-11-29').errors.length, 0);
});

test('QR Code AT: Madeira usa 22%', () => {
  const q = F.parseQRAT('A:509999999*B:999999990*C:PT*D:FS*E:N*F:20261101*G:FS 1/9*H:0*I1:0*K1:PT-MA*K7:10.00*K8:2.20*N:2.20*O:12.20*Q:x*R:1');
  assert.equal(q.region, 'PT-MA');
  assert.equal(q.lines[0].rate, 22);
});

test('Validação: erro matemático e NIF sem dedução', () => {
  const doc = { supplierNif: '509999999', supplierName: 'X', docType: 'FT', docNumber: '1', issueDate: '2026-11-01', categoryId: 'merc_alim',
    buyerNif: '999999990', lines: [{ code: 'NOR', rate: 23, base: 10000, vat: 2300 }], total: 12400 };
  const v = F.validateDoc(doc, COMPANY, '2026-11-29');
  assert.ok(v.errors.some(e => e.field === 'total'));
  assert.ok(v.warnings.some(w => w.field === 'buyerNif'));
  assert.equal(F.docDeduction(doc, COMPANY).deductible, 0);
});

test('Dedutibilidade: gasóleo 50%, gasolina 0%, ajuste manual', () => {
  const base = { buyerNif: COMPANY.nif, lines: [{ code: 'NOR', rate: 23, base: 10000, vat: 2300 }] };
  assert.equal(F.docDeduction({ ...base, categoryId: 'comb_gasoleo' }, COMPANY).deductible, 1150);
  assert.equal(F.docDeduction({ ...base, categoryId: 'comb_gasolina' }, COMPANY).deductible, 0);
  assert.equal(F.docDeduction({ ...base, categoryId: 'comb_gasoleo', deductPct: 100 }, COMPANY).deductible, 2300);
});

test('Duplicados: mesmo NIF + nº; NIF+data+total; números diferentes não', () => {
  const a = { id: 'a', supplierNif: '509999999', docNumber: 'FT A/1', issueDate: '2026-11-01', total: 1000, status: 'confirmed' };
  assert.equal(F.findDuplicates({ ...a, id: 'b', docNumber: 'FTA-1' }, [a])[0].score, 0.9);
  assert.equal(F.findDuplicates({ ...a, id: 'b', docNumber: '' }, [a])[0].score, 0.7);
  assert.equal(F.findDuplicates({ ...a, id: 'b', docNumber: 'FT A/2' }, [a]).length, 0);
  assert.equal(F.findDuplicates({ ...a, id: 'b', docNumber: 'FT A/2', notDup: ['a'] }, [a]).length, 0);
});

test('Pagamentos: parcial e pago', () => {
  const d = { id: 'd', total: 10000 };
  const s = st({ docs: [d], payments: [{ docId: 'd', amount: 4000, date: '2026-11-02', method: 'cash' }] });
  assert.equal(F.payStatus(s, d), 'partial');
  assert.equal(F.outstanding(s, d), 6000);
  s.payments.push({ docId: 'd', amount: 6000, date: '2026-11-03', method: 'transfer' });
  assert.equal(F.payStatus(s, d), 'paid');
});

test('Períodos', () => {
  assert.equal(F.periodKey('2026-11-15', 'quarterly'), '2026-T4');
  assert.deepEqual(F.periodRange('2026-T1'), ['2026-01-01', '2026-03-31']);
  assert.deepEqual(F.periodRange('2028-02'), ['2028-02-01', '2028-02-29']);
  assert.equal(F.shiftPeriod('2026-T1', -1), '2025-T4');
  assert.equal(F.shiftPeriod('2026-01', -1), '2025-12');
});

test('Apuramento: liquidado − dedutível, NC, autoliquidação e crédito transitado', () => {
  const mk = (id, date, lines, extra = {}) => ({ id, status: 'confirmed', issueDate: date, vatDate: date, buyerNif: COMPANY.nif, categoryId: 'merc_alim', docType: 'FT', lines, total: 0, ...extra });
  const s = st({
    docs: [
      mk('1', '2026-10-05', [{ code: 'RED', rate: 6, base: 100000, vat: 6000 }]),
      mk('2', '2026-10-06', [{ code: 'RED', rate: 6, base: 10000, vat: 600 }], { docType: 'NC' }),
      mk('3', '2026-10-07', [{ code: 'NOR', rate: 23, base: 10000, vat: 2300 }], { reverseCharge: true, categoryId: 'fse_pub' }),
      mk('4', '2026-10-08', [{ code: 'NOR', rate: 23, base: 10000, vat: 2300 }], { status: 'pending' }),
      mk('5', '2026-07-08', [{ code: 'NOR', rate: 23, base: 100000, vat: 23000 }]),
    ],
    sales: [{ id: 's', start: '2026-10-01', end: '2026-10-31', lines: [{ code: 'INT', rate: 13, base: 200000, vat: 26000 }] }],
  });
  assert.equal(F.computeVat(s, '2026-T3').balance, -23000);
  const v = F.computeVat(s, '2026-T4');
  assert.equal(v.output, 26000 + 2300);
  assert.equal(v.deductible, 6000 - 600 + 2300);
  assert.equal(v.carry, 23000);
  assert.equal(v.balance, 28300 - 7700 - 23000);
  s.vatCarry['2026-T4'] = 0;
  assert.equal(F.computeVat(s, '2026-T4').balance, 28300 - 7700);
});

test('Fecho de caixa: esperado, quebra e sobra', () => {
  const s = st({
    sales: [{ id: 's', start: '2026-11-10', end: '2026-11-10', lines: [], methodsByDay: { '2026-11-10': { cash: 50000, card: 80000 } } }],
    payments: [{ docId: 'x', amount: 3000, date: '2026-11-10', method: 'cash' }],
  });
  const cl = { date: '2026-11-10', float: 15000, paper: { cash: 50000, card: 79000 }, cashIn: 0, cashOut: 500, deposits: 20000, counted: 41000 };
  const r = F.computeClosing(cl, s);
  assert.equal(r.expected, 15000 + 50000 - 500 - 20000 - 3000);
  assert.equal(r.diff, 41000 - 41500);
  assert.equal(r.result, 'shortage');
  assert.equal(r.lines.find(l => l.method === 'card').diff, -1000);
  assert.equal(F.computeClosing({ ...cl, counted: 41500 }, s).result, 'balanced');
  assert.equal(F.computeClosing({ ...cl, counted: 42000 }, s).result, 'surplus');
});
