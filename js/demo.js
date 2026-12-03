// Dados de exemplo (fictícios) para experimentar a aplicação.
import * as F from './fiscal.js';
import { randomId } from './capture.js';

function nif(prefix8) {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += +prefix8[i] * (9 - i);
  const r = sum % 11;
  return prefix8 + (r < 2 ? 0 : 11 - r);
}

export function buildDemo(state) {
  const today = F.todayISO();
  const d = n => F.addDays(today, -n);
  const company = { ...state.company };
  if (!company.nif) company.nif = nif('51234567');
  if (!company.name) company.name = 'Restaurante Exemplo, Lda';
  const region = company.region || 'PT';
  const R = code => F.rateOf(region, code);
  const L = (code, base, vat) => ({ code, rate: R(code), base, vat: vat ?? F.vatFromBase(base, R(code)) });

  const sup = {
    talho: { nif: nif('50987654'), name: 'Talho e Carnes Exemplo, Lda' },
    bebidas: { nif: nif('50765432'), name: 'Distribuidora de Bebidas Exemplo, SA' },
    hortic: { nif: nif('50654321'), name: 'Hortofrutícolas Exemplo, Lda' },
    luz: { nif: nif('50543210'), name: 'Energia Exemplo, SA' },
    limpeza: { nif: nif('50432109'), name: 'Higiene Profissional Exemplo, Lda' },
    bomba: { nif: nif('50321098'), name: 'Posto de Combustível Exemplo' },
  };

  const docs = [];
  const payments = [];
  const mk = (o) => {
    const lines = o.lines;
    const t = F.docTotals({ lines });
    const doc = {
      id: randomId(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      source: o.source || 'manual', status: o.status || 'confirmed',
      supplierNif: o.s.nif, supplierName: o.s.name, docType: o.type || 'FT', docNumber: o.no, atcud: o.atcud || '',
      issueDate: o.date, dueDate: o.due || '', vatDate: o.date, buyerNif: o.buyer ?? company.nif, region,
      categoryId: o.cat, deductPct: null, reverseCharge: false, lines, total: o.total ?? t.gross,
      notes: o.notes || '', fileIds: [], fileHashes: [], origin: {}, notDup: [],
    };
    docs.push(doc);
    if (o.paid) payments.push({ id: randomId(), docId: doc.id, date: o.paid.date, method: o.paid.method, amount: o.paid.amount ?? doc.total, reference: '', createdAt: new Date().toISOString() });
    return doc;
  };

  mk({ s: sup.talho, no: 'FT 2026/1841', atcud: 'JJ37M2K9-1841', date: d(20), due: d(-10), cat: 'merc_alim', lines: [L('RED', 84250)], paid: { date: d(5), method: 'transfer' } });
  mk({ s: sup.talho, no: 'FT 2026/1902', atcud: 'JJ37M2K9-1902', date: d(6), due: d(-24), cat: 'merc_alim', lines: [L('RED', 61230)] });
  mk({ s: sup.bebidas, no: 'FT A/5521', atcud: 'BX9K2LQ4-5521', date: d(14), due: d(1), cat: 'merc_beb', lines: [L('NOR', 45690), L('INT', 8800)] });
  mk({ s: sup.bebidas, no: 'FT A/5398', atcud: 'BX9K2LQ4-5398', date: d(40), due: d(10), cat: 'merc_beb', lines: [L('NOR', 38900)] });
  mk({ s: sup.hortic, no: 'FS 12/883', date: d(3), cat: 'merc_alim', type: 'FS', lines: [L('RED', 12740)], paid: { date: d(3), method: 'cash' } });
  mk({ s: sup.hortic, no: 'FS 12/884', date: d(1), cat: 'merc_alim', type: 'FS', lines: [L('RED', 9810)], paid: { date: d(1), method: 'cash' } });
  mk({ s: sup.luz, no: 'FT 2026/889123', date: d(12), due: d(-8), cat: 'fse_luz', lines: [L('NOR', 41210)], paid: { date: d(2), method: 'direct_debit' } });
  mk({ s: sup.limpeza, no: 'FT 77/310', date: d(9), due: d(-21), cat: 'fse_limp', lines: [L('NOR', 15990)], paid: { date: d(8), method: 'mbway', amount: 10000 } });
  mk({ s: sup.bomba, no: 'FS 3/44120', date: d(7), cat: 'comb_gasoleo', type: 'FS', lines: [L('NOR', 6504)], paid: { date: d(7), method: 'card' } });
  mk({ s: sup.bomba, no: 'FS 3/44188', date: d(4), cat: 'comb_gasoleo', type: 'FS', buyer: F.CONSUMIDOR_FINAL, lines: [L('NOR', 4065)], paid: { date: d(4), method: 'card' }, notes: 'Talão sem NIF da empresa' });
  // Documento por rever (como se tivesse chegado por foto sem QR legível)
  mk({ s: sup.talho, no: 'FT 2026/1902', date: d(6), cat: 'merc_alim', status: 'pending', source: 'photo', lines: [L('RED', 61230)], notes: 'Talão em papel entregue com a mercadoria' });

  // Vendas: um registo por dia nos últimos 10 dias, com meios de pagamento
  const sales = [];
  for (let i = 10; i >= 1; i--) {
    const day = d(i);
    const b13 = 98000 + ((i * 7919) % 31000);
    const b23 = 21000 + ((i * 3571) % 9000);
    const lines = [L('INT', b13), L('NOR', b23)];
    const total = lines.reduce((s, l) => s + l.base + l.vat, 0);
    const cash = Math.round(total * 0.28), mbway = Math.round(total * 0.07), platforms = Math.round(total * 0.1);
    sales.push({ id: randomId(), source: 'pos', start: day, end: day, lines, methodsByDay: { [day]: { cash, card: total - cash - mbway - platforms, mbway, platforms, other: 0 } }, notes: '', createdAt: new Date().toISOString() });
  }

  const day1 = d(1);
  const sys1 = sales.find(s => s.start === day1).methodsByDay[day1];
  const closings = [{
    id: randomId(), date: day1, shift: '', float: 15000,
    paper: { cash: sys1.cash, card: sys1.card, mbway: sys1.mbway, platforms: sys1.platforms, other: 0 },
    cashIn: 0, cashOut: 850, deposits: 0, includeSupplierCash: true,
    counted: null, justification: 'Diferença de troco no turno do jantar', status: 'closed', fileIds: [], createdAt: new Date().toISOString(),
  }];
  const tmp = { ...state, company, sales, payments, closings };
  const r = F.computeClosing(closings[0], tmp);
  closings[0].counted = r.expected - 740;

  const suppliers = {};
  for (const s of Object.values(sup)) suppliers[s.nif] = { name: s.name };

  return {
    ...state, company,
    docs: [...state.docs, ...docs],
    payments: [...state.payments, ...payments],
    sales: [...state.sales, ...sales],
    closings: [...state.closings, ...closings],
    suppliers: { ...suppliers, ...state.suppliers },
  };
}
