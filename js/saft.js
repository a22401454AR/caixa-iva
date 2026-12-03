// Leitura do ficheiro SAF-T (PT) de faturação: totais de vendas por taxa de IVA e por meio de pagamento/dia.
import { REGIONS, RATE_CODES } from './fiscal.js';

const MECH = { NU: 'cash', CC: 'card', CD: 'card', DE: 'mbway', MB: 'other', TB: 'other', CH: 'other', OU: 'other' };

function child(el, tag) {
  if (!el) return null;
  for (const c of el.children) if (c.localName === tag) return c;
  return null;
}
function txt(el, tag) {
  return child(el, tag)?.textContent?.trim() ?? '';
}
function all(el, tag) {
  return el ? [...el.getElementsByTagNameNS('*', tag)] : [];
}

export function parseSaft(xmlText, region = 'PT') {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('O ficheiro não é um XML válido.');
  const header = all(doc, 'Header')[0];
  if (!header) throw new Error('Não parece um ficheiro SAF-T (PT): falta o cabeçalho (Header).');
  const info = {
    nif: txt(header, 'TaxRegistrationNumber'),
    company: txt(header, 'CompanyName'),
    start: txt(header, 'StartDate'),
    end: txt(header, 'EndDate'),
    software: txt(header, 'ProductID'),
    cert: txt(header, 'SoftwareCertificateNumber'),
    version: txt(header, 'AuditFileVersion'),
  };
  const si = all(doc, 'SalesInvoices')[0];
  if (!si) throw new Error('O ficheiro não contém documentos de faturação (SalesInvoices).');

  const rates = (REGIONS[region] || REGIONS.PT).rates;
  const totals = new Map();
  const byDay = {};
  let nDocs = 0, nVoid = 0, nOther = 0, minDate = null, maxDate = null;

  for (const inv of all(si, 'Invoice')) {
    const status = txt(child(inv, 'DocumentStatus'), 'InvoiceStatus');
    const date = txt(inv, 'InvoiceDate');
    if (status === 'A') { nVoid++; continue; }
    nDocs++;
    if (!minDate || date < minDate) minDate = date;
    if (!maxDate || date > maxDate) maxDate = date;

    // Agrega por documento e taxa, e arredonda o IVA ao nível do documento.
    const perRate = new Map();
    for (const line of [...inv.children].filter(c => c.localName === 'Line')) {
      const credit = parseFloat(txt(line, 'CreditAmount') || '0');
      const debit = parseFloat(txt(line, 'DebitAmount') || '0');
      const base = credit - debit; // NC vêm a débito
      const tax = child(line, 'Tax');
      const taxType = txt(tax, 'TaxType');
      const pct = parseFloat(txt(tax, 'TaxPercentage') || '0');
      let code = txt(tax, 'TaxCode');
      if (taxType !== 'IVA' || pct === 0 || child(line, 'TaxExemptionReason')) code = 'ISE';
      else if (!RATE_CODES.includes(code) || code === 'ISE') code = Object.keys(rates).find(k => rates[k] === pct) || 'OUT';
      const k = `${code}|${code === 'ISE' ? 0 : pct}`;
      perRate.set(k, (perRate.get(k) || 0) + base);
    }
    for (const [k, base] of perRate) {
      const [code, rate] = k.split('|');
      const t = totals.get(k) || { code, rate: +rate, base: 0, vat: 0 };
      t.base += Math.round(base * 100);
      t.vat += Math.round(base * +rate);
      totals.set(k, t);
    }

    const dt = child(inv, 'DocumentTotals');
    const isNC = txt(inv, 'InvoiceType') === 'NC';
    for (const p of dt ? [...dt.children].filter(c => c.localName === 'Payment') : []) {
      const m = MECH[txt(p, 'PaymentMechanism')] || 'other';
      const amt = Math.round(parseFloat(txt(p, 'PaymentAmount') || '0') * 100) * (isNC ? -1 : 1);
      const d = txt(p, 'PaymentDate') || date;
      byDay[d] = byDay[d] || {};
      byDay[d][m] = (byDay[d][m] || 0) + amt;
    }
    if (!dt || ![...dt.children].some(c => c.localName === 'Payment')) nOther++;
  }
  if (!nDocs) throw new Error('O SAF-T não tem documentos de venda válidos.');

  return {
    info,
    start: info.start || minDate,
    end: info.end || maxDate,
    lines: [...totals.values()],
    methodsByDay: byDay,
    counts: { docs: nDocs, voided: nVoid, withoutPayment: nOther },
  };
}
