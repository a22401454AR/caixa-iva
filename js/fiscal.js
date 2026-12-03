// Regras e cálculos fiscais e de caixa.
// Módulo sem dependências do browser: pode ser testado em Node (tests/fiscal.test.mjs).
// Todos os valores monetários estão em CÊNTIMOS (inteiros).

export const REGIONS = {
  'PT':    { name: 'Continente', rates: { RED: 6, INT: 13, NOR: 23, ISE: 0 } },
  'PT-AC': { name: 'Açores',     rates: { RED: 4, INT: 9,  NOR: 16, ISE: 0 } },
  'PT-MA': { name: 'Madeira',    rates: { RED: 4, INT: 12, NOR: 22, ISE: 0 } },
};
export const RATE_CODES = ['RED', 'INT', 'NOR', 'ISE'];
export const RATE_NAMES = { RED: 'Taxa reduzida', INT: 'Taxa intermédia', NOR: 'Taxa normal', ISE: 'Isento / não sujeito' };

export function rateOf(region, code) {
  return (REGIONS[region] || REGIONS.PT).rates[code];
}
export function rateLabel(code, rate) {
  return code === 'ISE' ? 'Isento' : `${String(rate).replace('.', ',')}%`;
}

export const PAY_METHODS = {
  transfer: 'Transferência bancária',
  direct_debit: 'Débito direto',
  card: 'TPA / Cartão',
  mbway: 'MB WAY',
  cash: 'Numerário / Caixa',
  cheque: 'Cheque',
  other: 'Outro',
};

export const SALES_METHODS = {
  cash: 'Numerário',
  card: 'TPA / Cartão',
  mbway: 'MB WAY',
  platforms: 'Plataformas (Uber Eats, Glovo, Bolt…)',
  other: 'Outros',
};

export const DOC_TYPES = {
  FT: 'Fatura',
  FS: 'Fatura simplificada',
  FR: 'Fatura-recibo',
  NC: 'Nota de crédito',
  ND: 'Nota de débito',
  OU: 'Outro (talão, recibo…)',
};

export const CATEGORIES = [
  { id: 'merc_alim', group: 'Mercadorias', name: 'Mercadorias – alimentação', pct: 100 },
  { id: 'merc_beb', group: 'Mercadorias', name: 'Mercadorias – bebidas', pct: 100 },
  { id: 'merc_outras', group: 'Mercadorias', name: 'Mercadorias – outras (descartáveis, embalagens)', pct: 100 },
  { id: 'fse_luz', group: 'Fornecimentos e serviços externos', name: 'Eletricidade', pct: 100 },
  { id: 'fse_agua', group: 'Fornecimentos e serviços externos', name: 'Água', pct: 100 },
  { id: 'fse_gas', group: 'Fornecimentos e serviços externos', name: 'Gás', pct: 100 },
  { id: 'fse_tel', group: 'Fornecimentos e serviços externos', name: 'Telecomunicações', pct: 100 },
  { id: 'fse_renda', group: 'Fornecimentos e serviços externos', name: 'Rendas e alugueres', pct: 100 },
  { id: 'fse_manut', group: 'Fornecimentos e serviços externos', name: 'Conservação e reparação', pct: 100 },
  { id: 'fse_limp', group: 'Fornecimentos e serviços externos', name: 'Limpeza, higiene e conforto', pct: 100 },
  { id: 'fse_plat', group: 'Fornecimentos e serviços externos', name: 'Comissões de plataformas de entrega', pct: 100 },
  { id: 'fse_hon', group: 'Fornecimentos e serviços externos', name: 'Honorários e serviços (contabilidade, etc.)', pct: 100 },
  { id: 'fse_pub', group: 'Fornecimentos e serviços externos', name: 'Publicidade', pct: 100 },
  { id: 'fse_seg', group: 'Fornecimentos e serviços externos', name: 'Seguros', pct: 100 },
  { id: 'fse_outros', group: 'Fornecimentos e serviços externos', name: 'Outros FSE', pct: 100 },
  { id: 'comb_gasoleo', group: 'Dedução parcial', name: 'Gasóleo / GPL / gás natural (viaturas)', pct: 50,
    basis: 'Art. 21.º, n.º 1, al. b) CIVA – dedução de 50% (100% em pesados/máquinas: ajustar a %)' },
  { id: 'comb_gasolina', group: 'Dedução excluída', name: 'Gasolina', pct: 0,
    basis: 'Art. 21.º, n.º 1, al. b) CIVA – IVA da gasolina não dedutível' },
  { id: 'viat_tur', group: 'Dedução excluída', name: 'Viaturas de turismo (aquisição, aluguer, manutenção, portagens)', pct: 0,
    basis: 'Art. 21.º, n.º 1, als. a) e c) CIVA' },
  { id: 'represent', group: 'Dedução excluída', name: 'Despesas de representação / receção', pct: 0,
    basis: 'Art. 21.º, n.º 1, als. d) e e) CIVA' },
  { id: 'desloc', group: 'Dedução excluída', name: 'Alojamento, refeições e deslocações', pct: 0,
    basis: 'Art. 21.º, n.º 1, als. c) e d) CIVA (salvo exceções do n.º 2)' },
  { id: 'invest', group: 'Investimento', name: 'Equipamento / investimento', pct: 100 },
  { id: 'outras', group: 'Outras', name: 'Outras despesas', pct: 100 },
];
export function categoryById(id) {
  return CATEGORIES.find(c => c.id === id) || null;
}

export const CONSUMIDOR_FINAL = '999999990';

// ---------------------------------------------------------------- dinheiro

const EUR = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });

export function fmtEUR(cents) {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return '—';
  return EUR.format(cents / 100);
}

/** Converte texto introduzido pelo utilizador ("1.234,56", "12,5", "1234.56") em cêntimos. Devolve null se vazio/inválido. */
export function toCents(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v).trim().replace(/\s|€/g, '');
  if (!s) return null;
  let neg = false;
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  else if (/^\d{1,3}\.\d{3}$/.test(s)) s = s.replace('.', ''); // "1.234" = mil duzentos e trinta e quatro
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return neg ? -c : c;
}

/** Cêntimos -> texto para um campo de input ("1234,56"). */
export function centsToInput(c) {
  if (c === null || c === undefined) return '';
  return (c / 100).toFixed(2).replace('.', ',');
}

export function vatFromBase(baseCents, rate) {
  return Math.round((baseCents || 0) * rate / 100);
}

// ---------------------------------------------------------------- datas

export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  if (!a || !b) return null;
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round(Math.abs(pa - pb) / 86400000);
}
function isoOf(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function lastDay(y, m) {
  return new Date(Date.UTC(+y, +m, 0)).getUTCDate();
}

// ---------------------------------------------------------------- períodos de IVA

/** Chave do período: mensal "2026-11", trimestral "2026-T4". */
export function periodKey(dateISO, regime) {
  const y = dateISO.slice(0, 4);
  const m = +dateISO.slice(5, 7);
  return regime === 'quarterly' ? `${y}-T${Math.ceil(m / 3)}` : `${y}-${String(m).padStart(2, '0')}`;
}
export function periodRange(key) {
  const [y, p] = key.split('-');
  if (p.startsWith('T')) {
    const q = +p.slice(1);
    const sm = (q - 1) * 3 + 1;
    return [isoOf(y, sm, 1), isoOf(y, sm + 2, lastDay(y, sm + 2))];
  }
  const m = +p;
  return [isoOf(y, m, 1), isoOf(y, m, lastDay(y, m))];
}
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function periodLabel(key) {
  const [y, p] = key.split('-');
  if (p.startsWith('T')) return `${p.slice(1)}.º trimestre de ${y}`;
  return `${MONTHS[+p - 1]} de ${y}`;
}
export function shiftPeriod(key, delta) {
  const [y, p] = key.split('-');
  if (p.startsWith('T')) {
    let idx = +y * 4 + (+p.slice(1) - 1) + delta;
    return `${Math.floor(idx / 4)}-T${(idx % 4) + 1}`;
  }
  let idx = +y * 12 + (+p - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}
export function inRange(iso, [start, end]) {
  return !!iso && iso >= start && iso <= end;
}

// ---------------------------------------------------------------- NIF

export function normalizeNif(v) {
  return String(v || '').toUpperCase().replace(/[\s.-]/g, '').replace(/^PT(?=\d{9}$)/, '');
}

/** Valida NIF português (9 dígitos, dígito de controlo módulo 11). */
export function validNIF(v) {
  const s = normalizeNif(v);
  if (!/^\d{9}$/.test(s)) return false;
  if (!('12356789'.includes(s[0]) || s.startsWith('45'))) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += +s[i] * (9 - i);
  const r = sum % 11;
  const check = r < 2 ? 0 : 11 - r;
  return check === +s[8];
}

/** Identificação fiscal estrangeira (ex.: IE1234567X, ES B12345678). */
export function isForeignVat(v) {
  const s = normalizeNif(v);
  return /^[A-Z]{2}[0-9A-Z]{2,14}$/.test(s);
}

// ---------------------------------------------------------------- QR Code AT (Portaria 195/2020)

function mergeLines(lines) {
  const map = new Map();
  for (const l of lines) {
    const k = `${l.region}|${l.code}|${l.rate}`;
    if (!map.has(k)) map.set(k, { ...l });
    else { const m = map.get(k); m.base += l.base; m.vat += l.vat; }
  }
  return [...map.values()];
}

/**
 * Lê o conteúdo do QR Code obrigatório das faturas portuguesas.
 * Campos: A NIF emitente · B NIF adquirente · C país · D tipo · E estado · F data (AAAAMMDD) · G nº doc · H ATCUD
 * I1..I8 / J1..J8 / K1..K8 espaço fiscal (PT / PT-AC / PT-MA) com bases e IVA por taxa · L não sujeito
 * N total de impostos · O total do documento · P retenção.
 */
export function parseQRAT(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const f = {};
  for (const part of raw.trim().split('*')) {
    const i = part.indexOf(':');
    if (i > 0) f[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  if (!f.A || !f.F || !f.O) return null;
  const n = v => (v == null || v === '' ? 0 : Math.round(parseFloat(v) * 100));
  const lines = [];
  let firstRegion = null;
  for (const p of ['I', 'J', 'K']) {
    const reg0 = f[p + '1'];
    if (!reg0 || reg0 === '0') continue;
    const region = REGIONS[reg0] ? reg0 : (p === 'J' ? 'PT-AC' : p === 'K' ? 'PT-MA' : 'PT');
    firstRegion = firstRegion || region;
    const add = (code, b, v) => {
      const base = n(f[p + b]);
      const vat = v ? n(f[p + v]) : 0;
      if (base || vat) lines.push({ code, rate: rateOf(region, code), base, vat, region });
    };
    add('ISE', '2', null);
    add('RED', '3', '4');
    add('INT', '5', '6');
    add('NOR', '7', '8');
  }
  if (f.L && n(f.L)) lines.push({ code: 'ISE', rate: 0, base: n(f.L), vat: 0, region: firstRegion || 'PT' });
  const d = f.F;
  const issueDate = /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null;
  return {
    supplierNif: normalizeNif(f.A),
    buyerNif: normalizeNif(f.B || ''),
    buyerCountry: f.C || '',
    docType: f.D || '',
    docStatus: f.E || '',
    issueDate,
    docNumber: f.G || '',
    atcud: f.H || '',
    region: firstRegion || 'PT',
    lines: mergeLines(lines),
    totalVat: n(f.N),
    total: n(f.O),
    withholding: n(f.P),
    raw,
  };
}

// ---------------------------------------------------------------- documentos de compra

export function docSign(doc) {
  return doc.docType === 'NC' ? -1 : 1;
}

export function docTotals(doc) {
  let base = 0, vat = 0;
  for (const l of doc.lines || []) { base += l.base || 0; vat += l.vat || 0; }
  return { base, vat, gross: doc.reverseCharge ? base : base + vat };
}

/** Dedutibilidade do IVA do documento (percentagem da categoria, salvo NIF do adquirente em falta/errado). */
export function docDeduction(doc, company) {
  const cat = categoryById(doc.categoryId);
  const hasOverride = doc.deductPct !== null && doc.deductPct !== undefined && doc.deductPct !== '';
  let pct = hasOverride ? Number(doc.deductPct) : (cat ? cat.pct : 100);
  let reason = pct < 100 ? (hasOverride ? `Dedução ajustada para ${pct}%` : (cat?.basis || `Dedução de ${pct}%`)) : '';
  const buyer = normalizeNif(doc.buyerNif);
  const companyNif = normalizeNif(company?.nif);
  if (!buyer || buyer === CONSUMIDOR_FINAL) {
    pct = 0;
    reason = 'Documento sem o NIF da empresa (consumidor final): IVA não dedutível (arts. 19.º, n.º 2, e 36.º CIVA)';
  } else if (companyNif && buyer !== companyNif) {
    pct = 0;
    reason = 'NIF do adquirente diferente do NIF da empresa: IVA não dedutível';
  }
  let supported = 0, deductible = 0;
  const lines = (doc.lines || []).map(l => {
    const d = Math.round((l.vat || 0) * pct / 100);
    supported += l.vat || 0;
    deductible += d;
    return { ...l, deductible: d };
  });
  return { pct, reason, lines, supported, deductible };
}

/** Validação do documento antes de confirmar. Erros bloqueiam a confirmação; avisos não. */
export function validateDoc(doc, company, today = todayISO()) {
  const errors = [], warnings = [];
  const E = (field, msg) => errors.push({ field, msg });
  const W = (field, msg) => warnings.push({ field, msg });
  const nif = normalizeNif(doc.supplierNif);
  if (!nif) E('supplierNif', 'Falta o NIF do fornecedor');
  else if (/^\d+$/.test(nif) && !validNIF(nif)) E('supplierNif', 'NIF do fornecedor inválido (dígito de controlo não confere)');
  else if (!/^\d+$/.test(nif) && !isForeignVat(nif)) E('supplierNif', 'Identificação fiscal do fornecedor inválida');
  if (!doc.supplierName) W('supplierName', 'Falta o nome do fornecedor');
  if (!doc.docType) E('docType', 'Escolha o tipo de documento');
  if (!doc.docNumber) E('docNumber', 'Falta o número do documento');
  if (!doc.issueDate) E('issueDate', 'Falta a data de emissão');
  else if (doc.issueDate > today) E('issueDate', 'A data de emissão está no futuro');
  if (doc.dueDate && doc.issueDate && doc.dueDate < doc.issueDate) E('dueDate', 'O vencimento é anterior à data de emissão');
  if (!doc.categoryId) E('categoryId', 'Escolha a categoria da despesa');
  const lines = (doc.lines || []).filter(l => l.base || l.vat);
  if (!lines.length) E('lines', 'Indique pelo menos uma base tributável');
  for (const l of lines) {
    if (l.code === 'ISE') {
      if (l.vat) E('lines', 'A linha isenta não pode ter IVA');
      continue;
    }
    const expected = vatFromBase(l.base, l.rate);
    const tol = Math.max(2, Math.round(Math.abs(l.base) * 0.0002));
    if (Math.abs(expected - l.vat) > tol) {
      W('lines', `O IVA a ${rateLabel(l.code, l.rate)} (${fmtEUR(l.vat)}) não corresponde à base (esperado ≈ ${fmtEUR(expected)})`);
    }
  }
  if (doc.total === null || doc.total === undefined) E('total', 'Falta o total do documento');
  else if (lines.length) {
    const t = docTotals(doc);
    const tol = Math.max(1, lines.length);
    if (Math.abs(t.gross - doc.total) > tol) {
      E('total', `Erro matemático: ${doc.reverseCharge ? 'Base' : 'Base + IVA'} = ${fmtEUR(t.gross)} mas o Total é ${fmtEUR(doc.total)}`);
    }
  }
  const buyer = normalizeNif(doc.buyerNif);
  if (!buyer || buyer === CONSUMIDOR_FINAL) W('buyerNif', 'O documento não tem o NIF da empresa: o IVA não é dedutível');
  else if (company?.nif && buyer !== normalizeNif(company.nif)) W('buyerNif', 'O NIF do adquirente é diferente do NIF da empresa: o IVA não é dedutível');
  if (doc.docStatus === 'A') E('docNumber', 'O QR Code indica que o documento está ANULADO');
  if (doc.reverseCharge && lines.some(l => l.code !== 'ISE' && !l.vat)) W('lines', 'Autoliquidação: calcule o IVA a liquidar sobre a base');
  return { errors, warnings };
}

// ---------------------------------------------------------------- pagamentos

export function docPayments(state, docId) {
  return state.payments.filter(p => p.docId === docId && !p.voided);
}
export function paidAmount(state, docId) {
  return docPayments(state, docId).reduce((s, p) => s + p.amount, 0);
}
/** 'unpaid' | 'partial' | 'paid' | 'nc' (nota de crédito) */
export function payStatus(state, doc) {
  if (doc.docType === 'NC') return 'nc';
  const paid = paidAmount(state, doc.id);
  if (paid <= 0) return 'unpaid';
  if (paid < (doc.total || 0)) return 'partial';
  return 'paid';
}
export function outstanding(state, doc) {
  if (doc.docType === 'NC') return 0;
  return Math.max(0, (doc.total || 0) - paidAmount(state, doc.id));
}
export function isOverdue(state, doc, today = todayISO()) {
  const st = payStatus(state, doc);
  return (st === 'unpaid' || st === 'partial') && !!doc.dueDate && doc.dueDate < today;
}

// ---------------------------------------------------------------- duplicados

export function normDocNo(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Procura potenciais duplicados (e-mail vs papel vs ficheiro). Devolve [{id, score, reasons}]. */
export function findDuplicates(doc, docs) {
  const out = [];
  const nif = normalizeNif(doc.supplierNif);
  const no = normDocNo(doc.docNumber);
  for (const o of docs) {
    if (o.id === doc.id || o.status === 'void') continue;
    if ((doc.notDup || []).includes(o.id) || (o.notDup || []).includes(doc.id)) continue;
    const reasons = [];
    let score = 0;
    if (doc.fileHashes?.length && o.fileHashes?.some(h => doc.fileHashes.includes(h))) { score = 1; reasons.push('mesmo ficheiro / imagem'); }
    if (doc.atcud && o.atcud && doc.atcud.trim() === o.atcud.trim()) { score = Math.max(score, 1); reasons.push('mesmo ATCUD'); }
    const sameNif = nif && nif === normalizeNif(o.supplierNif);
    const oNo = normDocNo(o.docNumber);
    if (sameNif && no && no === oNo) { score = Math.max(score, 0.9); reasons.push('mesmo fornecedor e mesmo nº de documento'); }
    const numbersDiffer = no && oNo && no !== oNo;
    if (sameNif && !numbersDiffer && doc.total != null && doc.total === o.total) {
      const dd = daysBetween(doc.issueDate, o.issueDate);
      if (dd === 0) { score = Math.max(score, 0.7); reasons.push('mesmo fornecedor, data e total'); }
      else if (dd !== null && dd <= 3) { score = Math.max(score, 0.5); reasons.push('mesmo fornecedor e total, datas próximas'); }
    }
    if (score >= 0.5) out.push({ id: o.id, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------- apuramento do IVA

export function docVatDate(doc) {
  return doc.vatDate || doc.issueDate;
}

function hasDataBefore(state, start) {
  return state.docs.some(d => d.status === 'confirmed' && (docVatDate(d) || '9999') < start) ||
    state.sales.some(s => s.start < start);
}

/**
 * Apuramento de um período: IVA liquidado (vendas + autoliquidação) – IVA dedutível – crédito transitado.
 * Só entram documentos CONFIRMADOS. balance > 0 = a pagar; balance < 0 = a recuperar / reportar.
 */
export function computeVat(state, key, depth = 0) {
  const company = state.company;
  const regime = key.includes('-T') ? 'quarterly' : 'monthly';
  const range = periodRange(key);
  const region = company.region || 'PT';
  const rows = new Map();
  const row = (code, rate) => {
    const k = `${code}|${rate}`;
    if (!rows.has(k)) rows.set(k, { code, rate, salesBase: 0, salesVat: 0, purchBase: 0, purchVat: 0, deductible: 0, rcVat: 0 });
    return rows.get(k);
  };
  for (const c of RATE_CODES) row(c, rateOf(region, c));

  const docs = state.docs.filter(d => d.status === 'confirmed' && docVatDate(d) && periodKey(docVatDate(d), regime) === key);
  for (const d of docs) {
    const sign = docSign(d);
    const ded = docDeduction(d, company);
    for (const l of ded.lines) {
      const r = row(l.code, l.rate);
      r.purchBase += sign * (l.base || 0);
      r.purchVat += sign * (l.vat || 0);
      r.deductible += sign * l.deductible;
      if (d.reverseCharge) r.rcVat += sign * (l.vat || 0);
    }
  }
  const sales = state.sales.filter(s => s.start >= range[0] && s.end <= range[1]);
  for (const s of sales) {
    for (const l of s.lines || []) {
      const r = row(l.code, l.rate);
      r.salesBase += l.base || 0;
      r.salesVat += l.vat || 0;
    }
  }
  const list = [...rows.values()].sort((a, b) => (a.code === 'ISE') - (b.code === 'ISE') || a.rate - b.rate);
  const sum = f => list.reduce((s, r) => s + r[f], 0);
  const totals = {
    salesBase: sum('salesBase'), salesVat: sum('salesVat'), purchBase: sum('purchBase'),
    purchVat: sum('purchVat'), deductible: sum('deductible'), rcVat: sum('rcVat'),
  };
  const output = totals.salesVat + totals.rcVat;

  let carry = 0, carryAuto = true;
  const ov = state.vatCarry?.[key];
  if (ov !== undefined && ov !== null) { carry = ov; carryAuto = false; }
  else if (depth < 36 && hasDataBefore(state, range[0])) {
    const prev = computeVat(state, shiftPeriod(key, -1), depth + 1);
    carry = prev.balance < 0 ? -prev.balance : 0;
  }
  const balance = output - totals.deductible - carry;
  return { key, regime, range, rows: list, totals, output, deductible: totals.deductible, carry, carryAuto, balance, docs, sales };
}

/** Alertas de controlo do período (e alguns globais). */
export function vatAlerts(state, key, today = todayISO()) {
  const company = state.company;
  const regime = key.includes('-T') ? 'quarterly' : 'monthly';
  const range = periodRange(key);
  const live = state.docs.filter(d => d.status !== 'void');
  const inPeriod = d => (docVatDate(d) && periodKey(docVatDate(d), regime) === key) || inRange(d.issueDate, range);
  const docLabel = d => `${d.supplierName || d.supplierNif || 'Sem fornecedor'} · ${d.docNumber || 's/ nº'} · ${fmtEUR(d.total)}`;
  const alerts = [];
  const push = (type, severity, title, items) => { if (items.length) alerts.push({ type, severity, title, items }); };

  push('MATH', 'error', 'Erros matemáticos (Base + IVA ≠ Total)',
    live.filter(d => inPeriod(d) && d.total != null && (d.lines || []).length &&
      Math.abs(docTotals(d).gross - d.total) > Math.max(1, d.lines.length))
      .map(d => ({ kind: 'doc', id: d.id, text: docLabel(d) })));

  push('PAID_MISSING', 'error', 'Pagamentos sem data ou sem meio de pagamento',
    state.payments.filter(p => !p.voided && (!p.date || !p.method))
      .map(p => ({ kind: 'doc', id: p.docId, text: `Pagamento de ${fmtEUR(p.amount)}` })));

  push('PENDING', 'warning', 'Documentos por rever / validar (não entram no apuramento)',
    live.filter(d => d.status === 'pending' && (!d.issueDate || inPeriod(d)))
      .map(d => ({ kind: 'doc', id: d.id, text: docLabel(d) })));

  const dupItems = [];
  for (const d of live.filter(inPeriod)) {
    const dups = findDuplicates(d, live);
    if (dups.length) dupItems.push({ kind: 'doc', id: d.id, text: `${docLabel(d)} — ${dups[0].reasons.join(', ')}` });
  }
  push('DUPLICATE', 'warning', 'Suspeitas de duplicação', dupItems);

  push('OUT_OF_PERIOD', 'warning', 'Documentos fora do período (data de emissão ≠ período de IVA imputado)',
    live.filter(d => d.status === 'confirmed' && d.issueDate && docVatDate(d) &&
      periodKey(d.issueDate, regime) !== periodKey(docVatDate(d), regime) &&
      (periodKey(d.issueDate, regime) === key || periodKey(docVatDate(d), regime) === key))
      .map(d => ({ kind: 'doc', id: d.id, text: `${docLabel(d)} — emitido ${fmtDate(d.issueDate)}, imputado a ${periodLabel(periodKey(docVatDate(d), regime))}` })));

  push('NIF', 'warning', 'IVA não dedutível por falta / erro do NIF da empresa no documento',
    live.filter(d => d.status === 'confirmed' && inPeriod(d) && (d.lines || []).some(l => l.vat) &&
      (() => { const b = normalizeNif(d.buyerNif); return !b || b === CONSUMIDOR_FINAL || (company.nif && b !== normalizeNif(company.nif)); })())
      .map(d => ({ kind: 'doc', id: d.id, text: docLabel(d) })));

  push('SALES_OVERLAP', 'warning', 'Vendas: registos sobrepostos ou que atravessam o período (risco de contar duas vezes)',
    state.sales.filter(s => (s.start <= range[1] && s.end >= range[0]) && (
      s.start < range[0] || s.end > range[1] ||
      state.sales.some(o => o.id !== s.id && o.start <= s.end && o.end >= s.start)))
      .map(s => ({ kind: 'sale', id: s.id, text: `Vendas de ${fmtDate(s.start)} a ${fmtDate(s.end)}` })));

  push('CASH_3000', 'error', 'Pagamentos em numerário ≥ 3.000 € (proibidos – art. 63.º-E LGT)',
    state.payments.filter(p => !p.voided && p.method === 'cash' && p.amount >= 300000 && inRange(p.date, range))
      .map(p => ({ kind: 'doc', id: p.docId, text: `${fmtDate(p.date)} · ${fmtEUR(p.amount)}` })));

  push('CASH_1000', 'warning', 'Faturas ≥ 1.000 € pagas em numerário (exigem meio que identifique o destinatário – art. 63.º-C LGT)',
    live.filter(d => d.total >= 100000 && docPayments(state, d.id).some(p => p.method === 'cash' && inRange(p.date, range)))
      .map(d => ({ kind: 'doc', id: d.id, text: docLabel(d) })));

  push('OVERDUE', 'info', 'Faturas vencidas por pagar (todas as datas)',
    live.filter(d => isOverdue(state, d, today))
      .map(d => ({ kind: 'doc', id: d.id, text: `${docLabel(d)} — venceu ${fmtDate(d.dueDate)}` })));

  return alerts;
}

// ---------------------------------------------------------------- fecho de caixa

/** Vendas do sistema (POS / SAF-T / registo manual) por meio de pagamento num dia. */
export function systemSalesByMethod(state, date) {
  const out = {};
  let found = false;
  for (const s of state.sales) {
    const day = s.methodsByDay?.[date];
    if (!day) continue;
    found = true;
    for (const [m, v] of Object.entries(day)) out[m] = (out[m] || 0) + (v || 0);
  }
  return found ? out : null;
}

export function cashPaymentsOnDate(state, date) {
  return state.payments.filter(p => !p.voided && p.method === 'cash' && p.date === date);
}

/**
 * Esperado = fundo inicial + vendas em numerário + entradas − saídas − depósitos − faturas pagas pela caixa.
 * Diferença = contado − esperado  (> 0 sobra; < 0 quebra).
 */
export function computeClosing(cl, state) {
  const system = systemSalesByMethod(state, cl.date);
  const paper = cl.paper || {};
  const cashSales = system && system.cash != null ? system.cash : (paper.cash || 0);
  const supplierPays = cl.includeSupplierCash === false ? [] : cashPaymentsOnDate(state, cl.date);
  const supplierCash = supplierPays.reduce((s, p) => s + p.amount, 0);
  const expected = (cl.float || 0) + cashSales + (cl.cashIn || 0) - (cl.cashOut || 0) - (cl.deposits || 0) - supplierCash;
  const counted = cl.counted;
  const diff = counted === null || counted === undefined ? null : counted - expected;
  const tol = state.company.cashTolerance || 0;
  let result = null;
  if (diff !== null) result = Math.abs(diff) <= tol ? 'balanced' : diff > 0 ? 'surplus' : 'shortage';
  const lines = Object.keys(SALES_METHODS).map(m => ({
    method: m,
    paper: paper[m] ?? null,
    system: system ? (system[m] ?? 0) : null,
    diff: system && paper[m] != null ? paper[m] - (system[m] ?? 0) : null,
  }));
  return { system, cashSales, cashSalesSource: system && system.cash != null ? 'sistema' : 'papel', supplierPays, supplierCash, expected, counted, diff, result, lines };
}

export const CLOSING_RESULT = { balanced: 'Sem diferença (quadra)', surplus: 'Sobra de caixa', shortage: 'Falha / quebra de caixa' };

export const DISCLAIMER = 'Esta aplicação é uma ferramenta de controlo interno e de pré-apuramento. Os valores apresentados não substituem a declaração periódica de IVA nem a validação pelo Contabilista Certificado, responsável pelo apuramento fiscal oficial junto da Autoridade Tributária.';
