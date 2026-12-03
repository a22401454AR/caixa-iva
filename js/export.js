// Exportação para Excel (SheetJS) e CSV, para envio ao Contabilista Certificado.
import * as F from './fiscal.js';

const eur = c => (c === null || c === undefined ? null : Math.round(c) / 100);
const MONEY = '#,##0.00 [$€-816]';

function sheet(rows, widths, moneyCols = []) {
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map(w => ({ wch: w }));
  const range = window.XLSX.utils.decode_range(ws['!ref']);
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (const c of moneyCols) {
      const cell = ws[window.XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === 'n') cell.z = MONEY;
    }
  }
  return ws;
}

function docRow(state, d) {
  const company = state.company;
  const ded = F.docDeduction(d, company);
  const by = code => (d.lines || []).filter(l => l.code === code).reduce((a, l) => ({ base: a.base + l.base, vat: a.vat + l.vat }), { base: 0, vat: 0 });
  const r = by('RED'), i = by('INT'), n = by('NOR'), e = by('ISE');
  const t = F.docTotals(d);
  const pays = F.docPayments(state, d.id);
  const st = F.payStatus(state, d);
  const sign = F.docSign(d);
  return [
    { pending: 'Por rever', confirmed: 'Confirmado', void: 'Anulado' }[d.status],
    { photo: 'Papel (foto)', pdf: 'Digital (PDF)', image: 'Digital (imagem)', manual: 'Manual' }[d.source] || d.source,
    d.supplierName || '', d.supplierNif || '', F.DOC_TYPES[d.docType] || d.docType || '', d.docNumber || '', d.atcud || '',
    F.fmtDate(d.issueDate), d.dueDate ? F.fmtDate(d.dueDate) : '',
    F.docVatDate(d) ? F.periodLabel(F.periodKey(F.docVatDate(d), company.regime)) : '',
    F.categoryById(d.categoryId)?.name || '',
    eur(sign * r.base), eur(sign * r.vat), eur(sign * i.base), eur(sign * i.vat), eur(sign * n.base), eur(sign * n.vat), eur(sign * e.base),
    eur(sign * t.base), eur(sign * t.vat), eur(sign * ded.deductible), ded.pct, ded.reason,
    d.reverseCharge ? 'Sim' : '', eur(sign * (d.total || 0)),
    { unpaid: 'Por pagar', partial: 'Pago parcialmente', paid: 'Pago', nc: 'Nota de crédito' }[st],
    eur(F.paidAmount(state, d.id)), eur(F.outstanding(state, d)),
    pays.map(p => F.fmtDate(p.date)).join('; '), pays.map(p => F.PAY_METHODS[p.method] || p.method).join('; '),
    d.notes || '',
  ];
}

const DOC_HEAD = (region) => {
  const r = F.REGIONS[region || 'PT'].rates;
  return ['Estado', 'Origem', 'Fornecedor', 'NIF fornecedor', 'Tipo', 'Nº documento', 'ATCUD', 'Data emissão', 'Vencimento', 'Período IVA',
    'Categoria', `Base ${r.RED}%`, `IVA ${r.RED}%`, `Base ${r.INT}%`, `IVA ${r.INT}%`, `Base ${r.NOR}%`, `IVA ${r.NOR}%`, 'Base isenta',
    'Total base', 'IVA suportado', 'IVA dedutível', '% dedução', 'Motivo (não) dedução', 'Autoliquidação', 'Total documento',
    'Estado pagamento', 'Pago', 'Em dívida', 'Data(s) pagamento', 'Meio(s) pagamento', 'Notas'];
};
const DOC_WIDTHS = [11, 14, 28, 12, 18, 16, 16, 12, 12, 20, 30, 11, 11, 11, 11, 11, 11, 11, 12, 12, 12, 9, 40, 8, 13, 16, 11, 11, 18, 22, 30];
const DOC_MONEY = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24, 26, 27];

export function exportExcel(state, key) {
  const XLSX = window.XLSX;
  const c = state.company;
  const v = F.computeVat(state, key);
  const range = v.range;
  const wb = XLSX.utils.book_new();

  const resumo = [
    [`Resumo de IVA – ${F.periodLabel(key)} (${F.fmtDate(range[0])} a ${F.fmtDate(range[1])})`],
    [`Empresa: ${c.name || '—'}  ·  NIF ${c.nif || '—'}  ·  Regime ${c.regime === 'monthly' ? 'mensal' : 'trimestral'}  ·  ${F.REGIONS[c.region || 'PT'].name}`],
    [],
    ['Taxa', 'Base vendas', 'IVA liquidado', 'Base compras', 'IVA suportado', 'IVA dedutível', 'IVA autoliquidado'],
    ...v.rows.map(r => [F.rateLabel(r.code, r.rate), eur(r.salesBase), eur(r.salesVat), eur(r.purchBase), eur(r.purchVat), eur(r.deductible), eur(r.rcVat)]),
    ['Total', eur(v.totals.salesBase), eur(v.totals.salesVat), eur(v.totals.purchBase), eur(v.totals.purchVat), eur(v.totals.deductible), eur(v.totals.rcVat)],
    [],
    ['IVA liquidado total (vendas + autoliquidação)', eur(v.output)],
    ['IVA dedutível total', eur(v.deductible)],
    ['Crédito transitado do período anterior', eur(v.carry)],
    [v.balance >= 0 ? 'SALDO: IVA a pagar ao Estado' : 'SALDO: IVA a recuperar / crédito a reportar', eur(Math.abs(v.balance))],
    [],
    ['Alertas de controlo'],
    ...F.vatAlerts(state, key).map(a => [a.title, a.items.length]),
    [],
    [F.DISCLAIMER],
  ];
  XLSX.utils.book_append_sheet(wb, sheet(resumo, [48, 15, 15, 15, 15, 15, 16], [1, 2, 3, 4, 5, 6]), 'Resumo IVA');

  const regime = c.regime;
  const docs = state.docs
    .filter(d => (F.docVatDate(d) && F.periodKey(F.docVatDate(d), regime) === key) || F.inRange(d.issueDate, range))
    .sort((a, b) => (a.issueDate || '').localeCompare(b.issueDate || ''));
  XLSX.utils.book_append_sheet(wb, sheet([DOC_HEAD(c.region), ...docs.map(d => docRow(state, d))], DOC_WIDTHS, DOC_MONEY), 'Compras do período');

  const open = state.docs.filter(d => d.status !== 'void' && ['unpaid', 'partial'].includes(F.payStatus(state, d)))
    .sort((a, b) => (a.dueDate || a.issueDate || '').localeCompare(b.dueDate || b.issueDate || ''));
  XLSX.utils.book_append_sheet(wb, sheet([DOC_HEAD(c.region), ...open.map(d => docRow(state, d))], DOC_WIDTHS, DOC_MONEY), 'Por pagar (todas)');

  const docById = Object.fromEntries(state.docs.map(d => [d.id, d]));
  const pays = state.payments.filter(p => F.inRange(p.date, range)).sort((a, b) => a.date.localeCompare(b.date));
  XLSX.utils.book_append_sheet(wb, sheet([
    ['Data pagamento', 'Meio de pagamento', 'Valor', 'Fornecedor', 'NIF', 'Documento', 'Referência', 'Estado'],
    ...pays.map(p => { const d = docById[p.docId] || {}; return [F.fmtDate(p.date), F.PAY_METHODS[p.method] || p.method || 'EM FALTA', eur(p.amount), d.supplierName || '', d.supplierNif || '', d.docNumber || '', p.reference || '', p.voided ? 'Anulado' : '']; }),
  ], [14, 24, 12, 28, 12, 18, 18, 10], [2]), 'Pagamentos');

  const sales = state.sales.filter(s => s.start <= range[1] && s.end >= range[0]).sort((a, b) => a.start.localeCompare(b.start));
  const salesRows = [['Início', 'Fim', 'Origem', 'Taxa', 'Base', 'IVA liquidado', 'Total']];
  for (const s of sales) for (const l of s.lines) salesRows.push([F.fmtDate(s.start), F.fmtDate(s.end), { manual: 'Manual', pos: 'Resumo POS', saft: 'SAF-T' }[s.source] || s.source, F.rateLabel(l.code, l.rate), eur(l.base), eur(l.vat), eur(l.base + l.vat)]);
  XLSX.utils.book_append_sheet(wb, sheet(salesRows, [12, 12, 12, 9, 13, 13, 13], [4, 5, 6]), 'Vendas');

  const cls = state.closings.filter(cl => F.inRange(cl.date, range)).sort((a, b) => a.date.localeCompare(b.date));
  XLSX.utils.book_append_sheet(wb, sheet([
    ['Data', 'Turno', 'Fundo inicial', 'Vendas numerário', 'Entradas', 'Saídas', 'Depósitos', 'Faturas pagas pela caixa', 'Esperado', 'Contado', 'Diferença', 'Resultado', 'Justificação', 'Estado'],
    ...cls.map(cl => { const r = F.computeClosing(cl, state); return [F.fmtDate(cl.date), cl.shift || '', eur(cl.float), eur(r.cashSales), eur(cl.cashIn), eur(cl.cashOut), eur(cl.deposits), eur(r.supplierCash), eur(r.expected), eur(r.counted), eur(r.diff), F.CLOSING_RESULT[r.result] || '', cl.justification || '', cl.status === 'closed' ? 'Fechado' : 'Rascunho']; }),
  ], [12, 10, 13, 15, 11, 11, 11, 18, 12, 12, 12, 24, 40, 10], [2, 3, 4, 5, 6, 7, 8, 9, 10]), 'Fechos de caixa');

  XLSX.utils.book_append_sheet(wb, sheet([['Aviso legal'], [F.DISCLAIMER], [], [`Gerado em ${new Date().toLocaleString('pt-PT')}`]], [120]), 'Aviso');

  XLSX.writeFile(wb, `IVA_${key}_${(c.name || 'restaurante').replace(/[^\w-]+/g, '_')}.xlsx`);
}

export function comprasCSV(state, docs) {
  const rows = [DOC_HEAD(state.company.region), ...docs.map(d => docRow(state, d))];
  const cell = v => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
}
