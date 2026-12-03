// Caixa & IVA – interface (vanilla JS, sem build).
import * as F from './fiscal.js';
import * as DB from './db.js';
import { processFile, processPhoto, randomId } from './capture.js';
import { parseSaft } from './saft.js';
import { exportExcel, comprasCSV } from './export.js';
import { buildDemo } from './demo.js';

let state;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = F.fmtEUR;
const fd = F.fmtDate;
const today = () => F.todayISO();
const view = () => $('#view');

async function save() {
  try { await DB.saveState(state); } catch (e) { toast('Erro ao gravar: ' + e.message, true); }
}

// ------------------------------------------------------------------ utilitários de UI

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3500);
}

function openModal(html, onMount) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="overlay"><div class="sheet" role="dialog">${html}</div></div>`;
  const ov = $('.overlay', root);
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeModal(); });
  onMount?.($('.sheet', root));
}
function closeModal() { $('#modalRoot').innerHTML = ''; }

function busy(on, msg = 'A processar…') {
  let b = $('#busy');
  if (on) {
    if (!b) { b = document.createElement('div'); b.id = 'busy'; document.body.appendChild(b); }
    b.innerHTML = `<div class="busy-box"><div class="spinner"></div><div>${esc(msg)}</div></div>`;
  } else b?.remove();
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const moneyInput = (attrs, cents, ph = '0,00') =>
  `<input inputmode="decimal" autocomplete="off" class="money" ${attrs} value="${esc(F.centsToInput(cents))}" placeholder="${ph}">`;

function payChips(name, selected) {
  return `<div class="chips" data-chipgroup="${name}">${Object.entries(F.PAY_METHODS).map(([k, v]) =>
    `<button type="button" class="chip ${selected === k ? 'on' : ''}" data-chip="${k}">${esc(v)}</button>`).join('')}</div>`;
}
function bindChips(root, name, onChange) {
  const g = $(`[data-chipgroup="${name}"]`, root);
  g?.addEventListener('click', e => {
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    $$('.chip', g).forEach(c => c.classList.toggle('on', c === b));
    onChange(b.dataset.chip);
  });
}

function categoryOptions(selected) {
  const groups = {};
  for (const c of F.CATEGORIES) (groups[c.group] = groups[c.group] || []).push(c);
  return `<option value="">— escolher —</option>` + Object.entries(groups).map(([g, cs]) =>
    `<optgroup label="${esc(g)}">${cs.map(c => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}${c.pct < 100 ? ` (${c.pct}%)` : ''}</option>`).join('')}</optgroup>`).join('');
}

function payBadge(doc) {
  const st = F.payStatus(state, doc);
  if (st === 'nc') return `<span class="badge">Nota de crédito</span>`;
  if (st === 'paid') {
    const last = F.docPayments(state, doc.id).sort((a, b) => b.date.localeCompare(a.date))[0];
    return `<span class="badge ok">Pago ${last ? fd(last.date).slice(0, 5) + ' · ' + esc(F.PAY_METHODS[last.method] || '') : ''}</span>`;
  }
  let extra = '';
  if (doc.dueDate) {
    const n = F.daysBetween(today(), doc.dueDate);
    if (doc.dueDate < today()) extra = ` <span class="badge err">Vencida há ${n} d</span>`;
    else if (n <= 7) extra = ` <span class="badge warn">Vence ${n === 0 ? 'hoje' : `em ${n} d`}</span>`;
  }
  return (st === 'partial' ? `<span class="badge warn">Parcial · falta ${fmt(F.outstanding(state, doc))}</span>` : `<span class="badge">Por pagar</span>`) + extra;
}

const currentPeriod = () => F.periodKey(today(), state.company.regime);

// ------------------------------------------------------------------ router

const routes = [
  [/^\/inicio$/, viewHome, 'Início', 'inicio'],
  [/^\/compras$/, viewCompras, 'Compras e despesas', 'compras'],
  [/^\/compra\/(.+)$/, viewCompra, 'Documento de compra', 'compras', true],
  [/^\/vendas$/, viewVendas, 'Vendas', 'vendas'],
  [/^\/venda\/(.+)$/, viewVenda, 'Registo de vendas', 'vendas', true],
  [/^\/iva$/, viewIva, 'Apuramento do IVA', 'iva'],
  [/^\/caixa$/, viewCaixa, 'Fechos de caixa', 'caixa'],
  [/^\/caixa\/(.+)$/, viewFecho, 'Fecho de caixa', 'caixa', true],
  [/^\/mais$/, viewMais, 'Empresa, exportação e dados', 'mais'],
  [/^\/relatorio$/, viewRelatorio, 'Relatório', 'iva', true],
];

function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/inicio';
  const [path, qs] = h.split('?');
  return { path, params: new URLSearchParams(qs || '') };
}

async function render() {
  const { path, params } = parseHash();
  closeModal();
  for (const [re, fn, title, tab, back] of routes) {
    const m = path.match(re);
    if (!m) continue;
    $('#title').textContent = title;
    $('#btnBack').hidden = !back;
    $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
    document.body.classList.toggle('print-route', path === '/relatorio');
    view().innerHTML = '';
    try { await fn(m, params); } catch (e) { console.error(e); view().innerHTML = `<div class="card error">Ocorreu um erro: ${esc(e.message)}</div>`; }
    window.scrollTo(0, 0);
    return;
  }
  location.hash = '#/inicio';
}

function go(hash) {
  if (location.hash === hash) render(); else location.hash = hash;
}

// ------------------------------------------------------------------ captura

function openCaptureSheet() {
  openModal(`
    <h2>Adicionar</h2>
    <div class="action-list">
      <button data-act="camera"><span class="ai">📷</span><span><b>Fotografar fatura / talão</b><small>Lê o QR Code AT automaticamente</small></span></button>
      <button data-act="import"><span class="ai">📎</span><span><b>Importar PDF ou imagem</b><small>Faturas recebidas por e-mail, WhatsApp, ficheiros…</small></span></button>
      <button data-act="manual"><span class="ai">⌨️</span><span><b>Introduzir manualmente</b><small>Despesa sem documento digital</small></span></button>
      <button data-act="sales"><span class="ai">🧾</span><span><b>Registar vendas</b><small>Resumo do POS ou importação SAF-T</small></span></button>
      <button data-act="closing"><span class="ai">💶</span><span><b>Fecho de caixa</b><small>Conferência do dia</small></span></button>
    </div>
    <button class="btn ghost full" data-close>Cancelar</button>`, sheet => {
    sheet.addEventListener('click', e => {
      const a = e.target.closest('[data-act]')?.dataset.act;
      if (!a) return;
      closeModal();
      if (a === 'camera') $('#fileCamera').click();
      if (a === 'import') $('#fileImport').click();
      if (a === 'manual') go('#/compra/novo');
      if (a === 'sales') go('#/venda/novo');
      if (a === 'closing') go('#/caixa/novo');
    });
  });
}

function newDoc(source) {
  return {
    id: randomId(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    source, status: 'pending', supplierNif: '', supplierName: '', docType: 'FT', docNumber: '', atcud: '',
    issueDate: '', dueDate: '', vatDate: '', buyerNif: state.company.nif || '', region: state.company.region || 'PT',
    categoryId: '', deductPct: null, reverseCharge: false, lines: [], total: null, notes: '',
    fileIds: [], fileHashes: [], origin: {}, notDup: [], qrRaw: '',
  };
}

function applyQR(doc, qr) {
  doc.qrRaw = qr.raw;
  doc.supplierNif = qr.supplierNif; doc.origin.supplierNif = 'qr';
  doc.buyerNif = qr.buyerNif; doc.origin.buyerNif = 'qr';
  if (F.DOC_TYPES[qr.docType]) { doc.docType = qr.docType; doc.origin.docType = 'qr'; }
  doc.docNumber = qr.docNumber; doc.origin.docNumber = 'qr';
  doc.atcud = qr.atcud; doc.origin.atcud = 'qr';
  if (qr.issueDate) { doc.issueDate = qr.issueDate; doc.vatDate = qr.issueDate; doc.origin.issueDate = 'qr'; }
  doc.region = qr.region;
  doc.lines = qr.lines.map(l => ({ code: l.code, rate: l.rate, base: l.base, vat: l.vat, vatManual: true }));
  doc.origin.lines = 'qr';
  doc.total = qr.total; doc.origin.total = 'qr';
  doc.docStatus = qr.docStatus;
  const known = state.suppliers[qr.supplierNif];
  if (known) {
    doc.supplierName = known.name; doc.origin.supplierName = 'memória';
    if (known.categoryId) { doc.categoryId = known.categoryId; doc.origin.categoryId = 'memória'; }
    if (known.termsDays && doc.issueDate) { doc.dueDate = F.addDays(doc.issueDate, known.termsDays); doc.origin.dueDate = 'memória'; }
  }
}

async function handleFiles(files, source) {
  if (!files?.length) return;
  const created = [];
  let withQR = 0;
  busy(true, files.length > 1 ? `A processar ${files.length} documentos…` : 'A ler o documento e o QR Code…');
  try {
    for (const file of files) {
      try {
        const { file: rec, qrRaw } = await processFile(file);
        await DB.putFile(rec);
        const doc = newDoc(source === 'camera' ? 'photo' : rec.type === 'pdf' ? 'pdf' : 'image');
        doc.fileIds.push(rec.id);
        doc.fileHashes.push(rec.hash);
        const qr = F.parseQRAT(qrRaw);
        if (qr) { applyQR(doc, qr); withQR++; }
        state.docs.push(doc);
        created.push(doc);
      } catch (e) {
        console.error(e);
        toast(`Não foi possível ler ${file.name}: ${e.message}`, true);
      }
    }
    await save();
  } finally { busy(false); }
  if (created.length === 1) {
    go(`#/compra/${created[0].id}`);
    toast(withQR ? 'QR Code AT lido: confira os dados e confirme.' : 'Sem QR Code legível: preencha os campos a partir da imagem.');
  } else if (created.length > 1) {
    go('#/compras?f=rever');
    toast(`${created.length} documentos adicionados (${withQR} com QR lido). Reveja cada um.`);
  }
}

// ------------------------------------------------------------------ INÍCIO

function viewHome() {
  const live = state.docs.filter(d => d.status !== 'void');
  const pending = live.filter(d => d.status === 'pending');
  const open = live.filter(d => ['unpaid', 'partial'].includes(F.payStatus(state, d)));
  const overdue = open.filter(d => d.dueDate && d.dueDate < today());
  const soon = open.filter(d => d.dueDate && d.dueDate >= today() && d.dueDate <= F.addDays(today(), 7));
  const sum = arr => arr.reduce((s, d) => s + F.outstanding(state, d), 0);
  const key = currentPeriod();
  const v = F.computeVat(state, key);
  const nAlerts = F.vatAlerts(state, key).filter(a => a.severity !== 'info').reduce((s, a) => s + a.items.length, 0);
  const lastCl = [...state.closings].sort((a, b) => b.date.localeCompare(a.date))[0];
  const lastR = lastCl ? F.computeClosing(lastCl, state) : null;
  const setup = !state.company.nif;

  view().innerHTML = `
    ${setup ? `<a class="card notice" href="#/mais"><b>Configure a empresa</b><br>Indique o NIF do restaurante e o regime de IVA: é necessário para verificar a dedutibilidade das faturas. Ou carregue dados de exemplo para experimentar.</a>` : ''}
    <div class="grid2">
      <a class="card stat ${pending.length ? 'warn' : ''}" href="#/compras?f=rever"><small>Por rever</small><b>${pending.length}</b><span>documentos</span></a>
      <a class="card stat ${overdue.length ? 'err' : ''}" href="#/compras?f=vencidas"><small>Vencidas</small><b>${fmt(sum(overdue))}</b><span>${overdue.length} faturas</span></a>
      <a class="card stat" href="#/compras?f=porpagar"><small>Vence em 7 dias</small><b>${fmt(sum(soon))}</b><span>${soon.length} faturas</span></a>
      <a class="card stat" href="#/compras?f=porpagar"><small>Total por pagar</small><b>${fmt(sum(open))}</b><span>${open.length} faturas</span></a>
    </div>
    <a class="card iva-card ${v.balance >= 0 ? 'pay' : 'credit'}" href="#/iva">
      <small>IVA estimado · ${esc(F.periodLabel(key))}</small>
      <b>${fmt(Math.abs(v.balance))}</b>
      <span>${v.balance >= 0 ? 'a pagar ao Estado' : 'a recuperar / crédito a reportar'}${nAlerts ? ` · <span class="badge warn">${nAlerts} alertas</span>` : ''}</span>
    </a>
    <a class="card" href="#/caixa">
      <small class="muted">Último fecho de caixa</small><br>
      ${lastCl ? `<b>${fd(lastCl.date)}</b> ${closingBadge(lastR)} ${lastR.diff ? `<span class="muted">(${fmt(lastR.diff)})</span>` : ''}` : '<span class="muted">Ainda não há fechos registados</span>'}
    </a>
    <div class="quick">
      <button class="btn primary" id="qCam">📷 Fotografar fatura</button>
      <button class="btn" id="qImp">📎 Importar PDF</button>
      <a class="btn" href="#/caixa/novo">💶 Fechar caixa</a>
      <a class="btn" href="#/venda/novo">🧾 Registar vendas</a>
    </div>`;
  $('#qCam').onclick = () => $('#fileCamera').click();
  $('#qImp').onclick = () => $('#fileImport').click();
}

function closingBadge(r) {
  if (!r || !r.result) return '<span class="badge">Por contar</span>';
  return `<span class="badge ${r.result === 'balanced' ? 'ok' : r.result === 'surplus' ? 'info' : 'err'}">${F.CLOSING_RESULT[r.result]}</span>`;
}

// ------------------------------------------------------------------ COMPRAS (lista)

let selectMode = false;
const selected = new Set();

function periodOptions(sel, withAll = true) {
  const opts = [];
  if (withAll) opts.push(['all', 'Todas as datas']);
  const m0 = F.periodKey(today(), 'monthly');
  const q0 = F.periodKey(today(), 'quarterly');
  for (let i = 0; i < 4; i++) { const k = F.shiftPeriod(q0, -i); opts.push([k, F.periodLabel(k)]); }
  for (let i = 0; i < 12; i++) { const k = F.shiftPeriod(m0, -i); opts.push([k, F.periodLabel(k)]); }
  return opts.map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

function filterDocs(params) {
  const f = params.get('f') || 'todos', p = params.get('p') || 'all', m = params.get('m') || '', t = params.get('t') || '', c = params.get('c') || '', q = (params.get('q') || '').toLowerCase();
  const range = p === 'all' ? null : F.periodRange(p);
  const dupIds = new Set(state.docs.filter(d => d.status !== 'void' && F.findDuplicates(d, state.docs).length).map(d => d.id));
  const docs = state.docs.filter(d => {
    if (f === 'anulados') { if (d.status !== 'void') return false; } else if (d.status === 'void') return false;
    const st = F.payStatus(state, d);
    if (f === 'rever' && d.status !== 'pending') return false;
    if (f === 'porpagar' && !['unpaid', 'partial'].includes(st)) return false;
    if (f === 'vencidas' && !F.isOverdue(state, d)) return false;
    if (f === 'pagas' && st !== 'paid') return false;
    if (f === 'duplicados' && !dupIds.has(d.id)) return false;
    if (range && !F.inRange(d.issueDate, range)) return false;
    if (m && !F.docPayments(state, d.id).some(pp => pp.method === m)) return false;
    if (t && !(d.lines || []).some(l => l.code === t && (l.base || l.vat))) return false;
    if (c && d.categoryId !== c) return false;
    if (q && !`${d.supplierName} ${d.supplierNif} ${d.docNumber}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (b.issueDate || b.createdAt).localeCompare(a.issueDate || a.createdAt));
  return { docs, f, p, m, t, c, q, range, dupIds };
}

function viewCompras(_m, params) {
  const { docs, f, p, m, t, c, q, range, dupIds } = filterDocs(params);
  const setParam = (k, v) => { const ps = new URLSearchParams(params); if (v) ps.set(k, v); else ps.delete(k); go('#/compras?' + ps.toString()); };
  const totalOpen = docs.reduce((s, d) => s + F.outstanding(state, d), 0);
  const paidInPeriod = state.payments.filter(pp => !pp.voided && (!range || F.inRange(pp.date, range)) && (!m || pp.method === m)).reduce((s, pp) => s + pp.amount, 0);
  const counts = {
    rever: state.docs.filter(d => d.status === 'pending').length,
    vencidas: state.docs.filter(d => d.status !== 'void' && F.isOverdue(state, d)).length,
    duplicados: dupIds.size,
  };
  const chip = (k, label) => `<button class="chip ${f === k ? 'on' : ''}" data-f="${k}">${label}${counts[k] ? ` <b>${counts[k]}</b>` : ''}</button>`;
  const region = state.company.region || 'PT';

  view().innerHTML = `
    <div class="chips scroll">${chip('todos', 'Todos')}${chip('rever', 'Por rever')}${chip('porpagar', 'Por pagar')}${chip('vencidas', 'Vencidas')}${chip('pagas', 'Pagas')}${chip('duplicados', 'Duplicados?')}${chip('anulados', 'Anulados')}</div>
    <div class="filters">
      <select id="fp">${periodOptions(p)}</select>
      <select id="fm"><option value="">Meio de pagamento</option>${Object.entries(F.PAY_METHODS).map(([k, v]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <select id="ft"><option value="">Taxa de IVA</option>${F.RATE_CODES.map(k => `<option value="${k}" ${k === t ? 'selected' : ''}>${F.rateLabel(k, F.rateOf(region, k))}</option>`).join('')}</select>
      <select id="fc">${categoryOptions(c).replace('— escolher —', 'Categoria')}</select>
      <input id="fq" type="search" placeholder="Pesquisar fornecedor, NIF ou nº" value="${esc(q)}">
    </div>
    <div class="list-head"><span>${docs.length} documento(s)</span>
      <span><button class="link" id="btnCsv">Exportar CSV</button> · <button class="link" id="btnSel">${selectMode ? 'Cancelar seleção' : 'Selecionar para pagar'}</button></span></div>
    <div class="list">${docs.map(d => {
      const st = F.payStatus(state, d);
      const canPay = ['unpaid', 'partial'].includes(st) && d.status !== 'void';
      return `<div class="row" data-id="${d.id}">
        ${selectMode ? `<input type="checkbox" class="sel" data-sel="${d.id}" ${canPay ? '' : 'disabled'} ${selected.has(d.id) ? 'checked' : ''}>` : ''}
        <div class="row-main">
          <div class="row-top"><b>${esc(d.supplierName || d.supplierNif || 'Sem fornecedor')}</b><b class="amt">${d.docType === 'NC' ? '−' : ''}${fmt(d.total)}</b></div>
          <div class="row-sub">${esc(d.docType || '')} ${esc(d.docNumber || 's/ nº')} · ${fd(d.issueDate)} · ${{ photo: '📷 papel', pdf: '📎 PDF', image: '📎 imagem', manual: '⌨️ manual' }[d.source] || ''}</div>
          <div class="row-badges">${d.status === 'pending' ? '<span class="badge warn">Por rever</span>' : d.status === 'void' ? '<span class="badge">Anulado</span>' : ''}${dupIds.has(d.id) ? '<span class="badge err">Duplicado?</span>' : ''}${d.status !== 'void' ? payBadge(d) : ''}</div>
        </div>
        ${canPay && !selectMode ? `<button class="btn small" data-pay="${d.id}">Pagar</button>` : ''}
      </div>`;
    }).join('') || '<div class="empty">Sem documentos para os filtros escolhidos.</div>'}</div>
    <div class="footer-totals">
      ${selectMode ? `<button class="btn primary full" id="btnPaySel" ${selected.size ? '' : 'disabled'}>Marcar ${selected.size} como pagas · ${fmt([...selected].reduce((s, id) => s + F.outstanding(state, state.docs.find(d => d.id === id)), 0))}</button>` :
        `<div><small>Total por pagar</small><b>${fmt(totalOpen)}</b></div><div><small>Total pago ${range ? 'no período' : '(sempre)'}</small><b>${fmt(paidInPeriod)}</b></div>`}
    </div>`;

  $$('[data-f]').forEach(b => b.onclick = () => setParam('f', b.dataset.f === 'todos' ? '' : b.dataset.f));
  $('#fp').onchange = e => setParam('p', e.target.value === 'all' ? '' : e.target.value);
  $('#fm').onchange = e => setParam('m', e.target.value);
  $('#ft').onchange = e => setParam('t', e.target.value);
  $('#fc').onchange = e => setParam('c', e.target.value);
  $('#fq').onchange = e => setParam('q', e.target.value.trim());
  $('#btnSel').onclick = () => { selectMode = !selectMode; selected.clear(); render(); };
  $('#btnCsv').onclick = () => download(`compras_${today()}.csv`, comprasCSV(state, docs), 'text/csv;charset=utf-8');
  $('.list').addEventListener('click', e => {
    const pay = e.target.closest('[data-pay]');
    if (pay) { e.stopPropagation(); payModal([pay.dataset.pay]); return; }
    const sel = e.target.closest('[data-sel]');
    if (sel) { sel.checked ? selected.add(sel.dataset.sel) : selected.delete(sel.dataset.sel); render(); return; }
    const row = e.target.closest('.row');
    if (row && !selectMode) go(`#/compra/${row.dataset.id}`);
  });
  $('#btnPaySel')?.addEventListener('click', () => payModal([...selected]));
}

function lastMethodFor(doc) {
  return state.suppliers[F.normalizeNif(doc.supplierNif)]?.lastMethod || '';
}

function payModal(ids) {
  const docs = ids.map(id => state.docs.find(d => d.id === id)).filter(Boolean);
  const single = docs.length === 1 ? docs[0] : null;
  const due = docs.reduce((s, d) => s + F.outstanding(state, d), 0);
  let method = single ? lastMethodFor(single) : '';
  openModal(`
    <h2>Registar pagamento</h2>
    <p class="muted">${single ? `${esc(single.supplierName || single.supplierNif)} · ${esc(single.docNumber)}` : `${docs.length} faturas`} · em dívida <b>${fmt(due)}</b></p>
    <label>Data de pagamento *<input type="date" id="pDate" value="${today()}" max="${today()}"></label>
    <label>Meio de pagamento *</label>${payChips('pm', method)}
    ${single ? `<label>Valor pago${moneyInput('id="pAmt"', due)}</label><small class="muted">Valor inferior ao total = pagamento parcial.</small>` : ''}
    <label>Referência (opcional)<input id="pRef" placeholder="nº cheque, referência da transferência…"></label>
    <div id="pWarn"></div>
    <div class="btns"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="pOk">Confirmar pagamento</button></div>`, sheet => {
    const warn = () => {
      const amt = single ? F.toCents($('#pAmt', sheet).value) : due;
      $('#pWarn', sheet).innerHTML = method === 'cash' && amt >= 300000 ? '<div class="msg err">Pagamentos em numerário de valor igual ou superior a 3.000 € são proibidos (art. 63.º-E LGT).</div>' :
        method === 'cash' && docs.some(d => d.total >= 100000) ? '<div class="msg warn">Faturas ≥ 1.000 € devem ser pagas por meio que identifique o destinatário (art. 63.º-C LGT).</div>' : '';
    };
    bindChips(sheet, 'pm', v => { method = v; warn(); });
    $('#pAmt', sheet)?.addEventListener('input', warn);
    warn();
    $('#pOk', sheet).onclick = async () => {
      const date = $('#pDate', sheet).value;
      if (!date) return toast('Indique a data de pagamento.', true);
      if (!method) return toast('Escolha o meio de pagamento.', true);
      const ref = $('#pRef', sheet).value.trim();
      for (const d of docs) {
        let amount = F.outstanding(state, d);
        if (single) {
          amount = F.toCents($('#pAmt', sheet).value);
          if (!amount || amount <= 0) return toast('Indique o valor pago.', true);
          if (amount > F.outstanding(state, d)) return toast('O valor pago é superior ao valor em dívida.', true);
        }
        if (amount <= 0) continue;
        state.payments.push({ id: randomId(), docId: d.id, date, method, amount, reference: ref, createdAt: new Date().toISOString() });
        rememberSupplier(d, { lastMethod: method });
      }
      await save();
      closeModal();
      selectMode = false; selected.clear();
      toast('Pagamento registado.');
      render();
    };
  });
}

function rememberSupplier(doc, extra = {}) {
  const nif = F.normalizeNif(doc.supplierNif);
  if (!nif) return;
  const cur = state.suppliers[nif] || {};
  state.suppliers[nif] = { ...cur, name: doc.supplierName || cur.name || '', ...extra };
}

// ------------------------------------------------------------------ COMPRA (revisão / edição)

const fileUrls = new Map();
async function fileUrl(id, which = 'preview') {
  const k = id + which;
  if (fileUrls.has(k)) return fileUrls.get(k);
  const rec = await DB.getFile(id);
  if (!rec) return null;
  const blob = which === 'original' ? rec.original : rec.preview;
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  fileUrls.set(k, u);
  return u;
}

async function viewCompra(m) {
  const id = m[1];
  let isNew = false;
  let draft;
  if (id === 'novo') { draft = newDoc('manual'); isNew = true; }
  else {
    const doc = state.docs.find(d => d.id === id);
    if (!doc) { view().innerHTML = '<div class="empty">Documento não encontrado.</div>'; return; }
    draft = structuredClone(doc);
  }
  draft.origin = draft.origin || {};
  const region = () => draft.region || state.company.region || 'PT';
  const lineOf = code => {
    let l = draft.lines.find(x => x.code === code);
    if (!l) { l = { code, rate: F.rateOf(region(), code), base: 0, vat: 0 }; draft.lines.push(l); }
    return l;
  };
  F.RATE_CODES.forEach(lineOf);
  const pay = { mode: 'none', date: today(), method: lastMethodFor(draft), amount: null };

  const thumbs = await Promise.all((draft.fileIds || []).map(async fid => ({ fid, url: await fileUrl(fid), rec: await DB.getFile(fid) })));
  const orig = o => o ? `<span class="origin ${o === 'qr' ? 'qr' : ''}">${o === 'qr' ? 'QR' : o === 'memória' ? 'sugerido' : ''}</span>` : '';
  const field = (f, label, input) => `<div class="field" data-field="${f}"><label>${label} ${orig(draft.origin[f])}</label>${input}<div class="fmsg"></div></div>`;
  const supplierList = Object.entries(state.suppliers).map(([n, s]) => `<option value="${esc(s.name)}">${n}</option>`).join('');
  const existingPays = F.docPayments(state, draft.id);
  const statusBanner = draft.status === 'confirmed' ? '<div class="banner ok">✓ Documento confirmado</div>' :
    draft.status === 'void' ? `<div class="banner">Documento anulado${draft.voidReason ? ': ' + esc(draft.voidReason) : ''}</div>` :
      isNew ? '' : '<div class="banner warn">Por rever – confira os campos assinalados e confirme</div>';
  const qrBanner = draft.fileIds.length ? (draft.qrRaw ? '<div class="msg ok">✓ Dados fiscais lidos do QR Code AT. São fiáveis, mas confira o fornecedor, a categoria e o vencimento.</div>' :
    '<div class="msg warn">⚠ Não foi possível ler o QR Code. Preencha os campos a partir da imagem. A app não adivinha valores: os campos vazios ficam assinalados.</div>') : '';

  view().innerHTML = `
    ${statusBanner}
    <div class="thumbs">${thumbs.map(t => `<button class="thumb" data-view="${t.fid}">${t.url ? `<img src="${t.url}" alt="">` : 'ficheiro'}${t.rec?.type === 'pdf' ? '<span>PDF</span>' : ''}</button>`).join('')}
      <button class="thumb add" id="addPage">＋<small>foto / ficheiro</small></button></div>
    ${qrBanner}
    <div id="dupBox"></div>
    <form id="docForm" autocomplete="off">
      <fieldset><legend>Fornecedor</legend>
        ${field('supplierNif', 'NIF do fornecedor *', `<input data-f="supplierNif" inputmode="numeric" value="${esc(draft.supplierNif)}" placeholder="9 dígitos (ou IVA UE, ex.: IE1234567X)">`)}
        ${field('supplierName', 'Nome', `<input data-f="supplierName" list="supList" value="${esc(draft.supplierName)}"><datalist id="supList">${supplierList}</datalist>`)}
      </fieldset>
      <fieldset><legend>Documento</legend>
        <div class="grid2">
          ${field('docType', 'Tipo *', `<select data-f="docType">${Object.entries(F.DOC_TYPES).map(([k, v]) => `<option value="${k}" ${k === draft.docType ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}
          ${field('docNumber', 'Nº do documento *', `<input data-f="docNumber" value="${esc(draft.docNumber)}" placeholder="FT 2026/123">`)}
          ${field('issueDate', 'Data de emissão *', `<input type="date" data-f="issueDate" value="${esc(draft.issueDate)}" max="${today()}">`)}
          ${field('dueDate', 'Data de vencimento', `<input type="date" data-f="dueDate" value="${esc(draft.dueDate)}">`)}
          ${field('atcud', 'ATCUD', `<input data-f="atcud" value="${esc(draft.atcud)}">`)}
          ${field('buyerNif', 'NIF do adquirente (no documento)', `<input data-f="buyerNif" inputmode="numeric" value="${esc(draft.buyerNif)}">`)}
        </div>
      </fieldset>
      <fieldset><legend>Classificação fiscal</legend>
        ${field('categoryId', 'Categoria *', `<select data-f="categoryId">${categoryOptions(draft.categoryId)}</select>`)}
        <div class="grid2">
          ${field('deductPct', '% de dedução do IVA', `<input data-f="deductPct" inputmode="numeric" value="${draft.deductPct ?? ''}" placeholder="">`)}
          ${field('vatDate', 'Período de IVA (data de imputação)', `<input type="date" data-f="vatDate" value="${esc(draft.vatDate || draft.issueDate)}">`)}
          ${field('region', 'Espaço fiscal', `<select data-f="region">${Object.entries(F.REGIONS).map(([k, r]) => `<option value="${k}" ${k === region() ? 'selected' : ''}>${r.name}</option>`).join('')}</select>`)}
          <div class="field"><label class="check"><input type="checkbox" data-f="reverseCharge" ${draft.reverseCharge ? 'checked' : ''}> Autoliquidação (fornecedor UE / construção)</label></div>
        </div>
      </fieldset>
      <fieldset><legend>Valores por taxa de IVA ${orig(draft.origin.lines)}</legend>
        <div class="field" data-field="lines">
        <table class="lines"><thead><tr><th>Taxa</th><th>Base (sem IVA)</th><th>IVA</th></tr></thead><tbody>
          ${F.RATE_CODES.map(code => { const l = lineOf(code); return `<tr><td class="rl" data-rl="${code}">${F.rateLabel(code, l.rate)}</td>
            <td>${moneyInput(`data-line="${code}" data-part="base"`, l.base || null)}</td>
            <td>${code === 'ISE' ? '<span class="muted">—</span>' : moneyInput(`data-line="${code}" data-part="vat"`, l.vat || null)}</td></tr>`; }).join('')}
          <tr class="tot"><td>Soma</td><td id="sumBase"></td><td id="sumVat"></td></tr>
        </tbody></table><div class="fmsg"></div></div>
        ${field('total', 'Total do documento *', `<div class="inline">${moneyInput('data-f="total" data-money', draft.total)}<button type="button" class="btn small" id="useSum">= soma</button></div>`)}
        <div id="checkBox"></div>
        <div id="dedBox" class="ded"></div>
      </fieldset>
      ${draft.docType === 'NC' ? '' : `<fieldset id="payFs"><legend>Pagamento</legend>
        <div id="payInfo"></div>
        ${existingPays.length ? `<ul class="pays">${existingPays.map(p => `<li>${fd(p.date)} · ${esc(F.PAY_METHODS[p.method] || p.method)} · <b>${fmt(p.amount)}</b>${p.reference ? ` · ${esc(p.reference)}` : ''} <button type="button" class="link" data-voidpay="${p.id}">anular</button></li>`).join('')}</ul>` : ''}
        <div class="seg" id="paySeg"><button type="button" data-pm="none" class="on">${existingPays.length ? 'Sem novo pagamento' : 'Por pagar'}</button><button type="button" data-pm="paid">Pago</button><button type="button" data-pm="partial">Pago parcialmente</button></div>
        <div id="payFields" hidden>
          <label>Data de pagamento *<input type="date" id="payDate" value="${pay.date}" max="${today()}"></label>
          <label>Meio de pagamento *</label>${payChips('dm', pay.method)}
          <label id="payAmtL">Valor pago${moneyInput('id="payAmt"', null)}</label>
        </div>
      </fieldset>`}
      <fieldset><legend>Notas</legend><textarea data-f="notes" rows="2" placeholder="Observações">${esc(draft.notes)}</textarea></fieldset>
      <div id="valBox"></div>
      <div class="btns sticky">
        ${draft.status === 'void' ? '' : `<button type="button" class="btn primary" id="btnConfirm">${draft.status === 'confirmed' ? 'Guardar alterações' : 'Confirmar documento'}</button>`}
        ${draft.status === 'pending' || isNew ? '<button type="button" class="btn" id="btnDraft">Guardar para rever depois</button>' : ''}
        ${!isNew && draft.status === 'pending' && !existingPays.length ? '<button type="button" class="btn ghost danger" id="btnDelete">Eliminar</button>' : ''}
        ${draft.status === 'confirmed' ? '<button type="button" class="btn ghost danger" id="btnVoid">Anular documento</button>' : ''}
        ${draft.status === 'void' ? '<button type="button" class="btn" id="btnRestore">Repor como por rever</button>' : ''}
      </div>
    </form>`;

  const form = $('#docForm');

  function derived() {
    const lines = draft.lines.filter(l => l.base || l.vat);
    const docForCalc = { ...draft, lines };
    const t = F.docTotals(docForCalc);
    $('#sumBase').textContent = fmt(t.base);
    $('#sumVat').textContent = fmt(t.vat);
    const cat = F.categoryById(draft.categoryId);
    $('[data-f="deductPct"]').placeholder = cat ? `${cat.pct}% (categoria)` : '100%';
    // Verificação Base + IVA = Total
    let chk = '';
    if (draft.total != null && lines.length) {
      const ok = Math.abs(t.gross - draft.total) <= Math.max(1, lines.length);
      chk = ok ? `<div class="msg ok">✓ ${draft.reverseCharge ? 'Base' : 'Base + IVA'} = Total (${fmt(t.gross)})</div>` :
        `<div class="msg err">✗ ${draft.reverseCharge ? 'Base' : 'Base + IVA'} = ${fmt(t.gross)} ≠ Total ${fmt(draft.total)} (diferença ${fmt(draft.total - t.gross)})</div>`;
    }
    $('#checkBox').innerHTML = chk;
    $('#useSum').hidden = !lines.length || draft.origin.total === 'qr';
    // Dedutibilidade
    const ded = F.docDeduction(docForCalc, state.company);
    $('#dedBox').innerHTML = lines.length ? `<div><small>IVA suportado</small><b>${fmt(ded.supported)}</b></div><div><small>IVA dedutível (${ded.pct}%)</small><b>${fmt(ded.deductible)}</b></div>${ded.reason ? `<p class="muted">${esc(ded.reason)}</p>` : ''}${draft.reverseCharge ? '<p class="muted">Autoliquidação: o IVA entra como liquidado e como dedutível no apuramento.</p>' : ''}` : '';
    // Validação
    const v = F.validateDoc(docForCalc, state.company, today());
    $$('.field', form).forEach(el => { el.classList.remove('f-err', 'f-warn'); const m = $('.fmsg', el); if (m) m.textContent = ''; });
    for (const [list, cls] of [[v.warnings, 'f-warn'], [v.errors, 'f-err']]) {
      for (const it of list) {
        const el = $(`[data-field="${it.field}"]`, form);
        if (!el) continue;
        el.classList.remove('f-warn');
        el.classList.add(cls);
        const m = $('.fmsg', el);
        if (m) m.textContent = m.textContent ? m.textContent + ' · ' + it.msg : it.msg;
      }
    }
    $('#valBox').innerHTML = v.errors.length ? `<div class="msg err"><b>${v.errors.length} problema(s) a corrigir antes de confirmar.</b></div>` : '';
    // Duplicados
    const dups = F.findDuplicates(draft, state.docs);
    $('#dupBox').innerHTML = dups.map(dp => {
      const o = state.docs.find(d => d.id === dp.id);
      return `<div class="msg err dup"><b>Possível duplicado (${Math.round(dp.score * 100)}%)</b> de ${esc(o.supplierName || o.supplierNif)} · ${esc(o.docNumber || 's/ nº')} · ${fd(o.issueDate)} · ${fmt(o.total)} (${o.status === 'pending' ? 'por rever' : 'confirmado'})<br><small>${esc(dp.reasons.join(', '))}</small>
        <div class="btns"><a class="btn small" href="#/compra/${o.id}">Ver</a>${isNew ? '' : `<button type="button" class="btn small" data-merge="${o.id}">É duplicado: juntar imagens e eliminar este</button>`}<button type="button" class="btn small ghost" data-notdup="${o.id}">Não é duplicado</button></div></div>`;
    }).join('');
    // Pagamento
    if ($('#payInfo')) {
      const paid = F.paidAmount(state, draft.id);
      const due = Math.max(0, (draft.total || 0) - paid);
      $('#payInfo').innerHTML = `<div class="ded"><div><small>Total</small><b>${fmt(draft.total)}</b></div><div><small>Pago</small><b>${fmt(paid)}</b></div><div><small>Em dívida</small><b>${fmt(due)}</b></div></div>`;
      if (pay.mode === 'paid') $('#payAmt').value = F.centsToInput(due);
    }
  }

  let autosaveTimer;
  function autosave() {
    if (isNew || draft.status !== 'pending') return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      const i = state.docs.findIndex(d => d.id === draft.id);
      if (i >= 0) { state.docs[i] = cleanDoc(draft); await save(); }
    }, 600);
  }

  form.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.f) {
      const f = el.dataset.f;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.money !== undefined) v = F.toCents(v);
      if (f === 'supplierNif' || f === 'buyerNif') v = F.normalizeNif(v);
      if (f === 'deductPct') { v = v === '' ? null : Math.max(0, Math.min(100, +String(v).replace(',', '.') || 0)); }
      const prevIssue = draft.issueDate;
      draft[f] = v;
      draft.origin[f] = 'manual';
      if (f === 'supplierNif') {
        const known = state.suppliers[v];
        if (known && !draft.supplierName) { draft.supplierName = known.name; $('[data-f="supplierName"]').value = known.name; }
        if (known?.categoryId && !draft.categoryId) { draft.categoryId = known.categoryId; $('[data-f="categoryId"]').value = known.categoryId; }
      }
      if (f === 'supplierName') {
        const hit = Object.entries(state.suppliers).find(([, s]) => s.name === v);
        if (hit && !draft.supplierNif) { draft.supplierNif = hit[0]; $('[data-f="supplierNif"]').value = hit[0]; }
      }
      if (f === 'issueDate' && (!draft.vatDate || draft.vatDate === prevIssue)) { draft.vatDate = v; $('[data-f="vatDate"]').value = v; }
      if (f === 'region') {
        for (const l of draft.lines) {
          l.rate = F.rateOf(v, l.code);
          $(`[data-rl="${l.code}"]`).textContent = F.rateLabel(l.code, l.rate);
        }
      }
    }
    if (el.dataset.line) {
      const l = lineOf(el.dataset.line);
      const val = F.toCents(el.value) ?? 0;
      if (el.dataset.part === 'base') {
        l.base = val;
        if (!l.vatManual && l.code !== 'ISE') {
          l.vat = F.vatFromBase(val, l.rate);
          const vi = $(`[data-line="${l.code}"][data-part="vat"]`);
          if (vi) vi.value = l.vat ? F.centsToInput(l.vat) : '';
        }
      } else { l.vat = val; l.vatManual = el.value.trim() !== ''; }
      draft.origin.lines = 'manual';
    }
    derived();
    autosave();
  });
  form.addEventListener('change', e => { if (e.target.dataset.f === 'categoryId' || e.target.dataset.f === 'docType' || e.target.type === 'checkbox') { form.dispatchEvent(new Event('input')); } });

  $('#useSum').onclick = () => {
    const t = F.docTotals({ ...draft, lines: draft.lines.filter(l => l.base || l.vat) });
    draft.total = t.gross; draft.origin.total = 'manual';
    $('[data-f="total"]').value = F.centsToInput(t.gross);
    derived(); autosave();
  };

  // Pagamento
  const seg = $('#paySeg');
  if (seg) {
    seg.addEventListener('click', e => {
      const b = e.target.closest('[data-pm]');
      if (!b) return;
      pay.mode = b.dataset.pm;
      $$('[data-pm]', seg).forEach(x => x.classList.toggle('on', x === b));
      $('#payFields').hidden = pay.mode === 'none';
      $('#payAmt').readOnly = pay.mode === 'paid';
      if (pay.mode === 'partial') $('#payAmt').value = '';
      derived();
    });
    bindChips(form, 'dm', v => { pay.method = v; });
  }
  $$('[data-voidpay]').forEach(b => b.onclick = async () => {
    if (!confirm('Anular este pagamento?')) return;
    const p = state.payments.find(x => x.id === b.dataset.voidpay);
    p.voided = true; p.voidedAt = new Date().toISOString();
    await save(); toast('Pagamento anulado.'); render();
  });

  // Duplicados
  $('#dupBox').addEventListener('click', async e => {
    const nd = e.target.closest('[data-notdup]');
    if (nd) { draft.notDup = [...(draft.notDup || []), nd.dataset.notdup]; derived(); autosave(); if (draft.status === 'confirmed') persistDraft(); return; }
    const mg = e.target.closest('[data-merge]');
    if (mg) {
      if (F.docPayments(state, draft.id).length) return toast('Este documento tem pagamentos: anule-os primeiro.', true);
      if (!confirm('Juntar as imagens deste documento ao outro e eliminar este?')) return;
      const other = state.docs.find(d => d.id === mg.dataset.merge);
      other.fileIds = [...new Set([...(other.fileIds || []), ...(draft.fileIds || [])])];
      other.fileHashes = [...new Set([...(other.fileHashes || []), ...(draft.fileHashes || [])])];
      state.docs = state.docs.filter(d => d.id !== draft.id);
      await save(); toast('Documentos juntos.'); go(`#/compra/${other.id}`);
    }
  });

  // Imagens
  $$('[data-view]').forEach(b => b.onclick = () => viewFile(b.dataset.view));
  $('#addPage').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*,application/pdf';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      busy(true, 'A processar…');
      try {
        const { file: rec, qrRaw } = await processFile(file);
        await DB.putFile(rec);
        draft.fileIds.push(rec.id); draft.fileHashes.push(rec.hash);
        const qr = F.parseQRAT(qrRaw);
        if (qr && !draft.qrRaw && confirm('Foi lido um QR Code AT nesta imagem. Preencher os campos com os dados do QR?')) applyQR(draft, qr);
        if (isNew) { state.docs.push(cleanDoc(draft)); } else persistDraftSync();
        await save();
      } finally { busy(false); }
      go(`#/compra/${draft.id}`);
    };
    inp.click();
  };

  function persistDraftSync() {
    const i = state.docs.findIndex(d => d.id === draft.id);
    if (i >= 0) state.docs[i] = cleanDoc(draft); else state.docs.push(cleanDoc(draft));
  }
  async function persistDraft() { persistDraftSync(); await save(); }

  function readPayment() {
    if (pay.mode === 'none' || !$('#payFs')) return { ok: true, payment: null };
    if (!pay.date) pay.date = $('#payDate').value;
    const date = $('#payDate').value;
    if (!date) return { ok: false, msg: 'Indique a data de pagamento.' };
    if (!pay.method) return { ok: false, msg: 'Escolha o meio de pagamento.' };
    const due = Math.max(0, (draft.total || 0) - F.paidAmount(state, draft.id));
    const amount = pay.mode === 'paid' ? due : F.toCents($('#payAmt').value);
    if (!amount || amount <= 0) return { ok: false, msg: pay.mode === 'paid' ? 'Indique primeiro o total do documento.' : 'Indique o valor pago.' };
    if (amount > due) return { ok: false, msg: 'O valor pago é superior ao valor em dívida.' };
    if (pay.method === 'cash' && amount >= 300000) return { ok: false, msg: 'Pagamentos em numerário ≥ 3.000 € não são permitidos (art. 63.º-E LGT).' };
    return { ok: true, payment: { id: randomId(), docId: draft.id, date, method: pay.method, amount, reference: '', createdAt: new Date().toISOString() } };
  }

  async function finish(status) {
    const pr = readPayment();
    if (!pr.ok) { toast(pr.msg, true); $('#payFs')?.scrollIntoView({ behavior: 'smooth' }); return; }
    if (status === 'confirmed') {
      const v = F.validateDoc({ ...draft, lines: draft.lines.filter(l => l.base || l.vat) }, state.company, today());
      if (v.errors.length) {
        toast(v.errors[0].msg, true);
        $('.f-err')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const dups = F.findDuplicates(draft, state.docs).filter(d => d.score >= 0.9);
      if (dups.length && !confirm('Este documento parece estar repetido. Confirmar mesmo assim?')) return;
      draft.confirmedAt = draft.confirmedAt || new Date().toISOString();
    }
    draft.status = status;
    draft.updatedAt = new Date().toISOString();
    persistDraftSync();
    if (pr.payment) state.payments.push(pr.payment);
    rememberSupplier(draft, { categoryId: draft.categoryId || undefined, ...(pr.payment ? { lastMethod: pr.payment.method } : {}),
      ...(draft.dueDate && draft.issueDate && draft.dueDate > draft.issueDate ? { termsDays: F.daysBetween(draft.issueDate, draft.dueDate) } : {}) });
    await save();
    if (status === 'confirmed') {
      const next = state.docs.find(d => d.status === 'pending' && d.id !== draft.id);
      toast(next ? 'Confirmado. A abrir o próximo documento por rever…' : 'Documento confirmado.');
      go(next ? `#/compra/${next.id}` : '#/compras');
    } else { toast('Guardado como “por rever”.'); go('#/compras?f=rever'); }
  }

  $('#btnConfirm')?.addEventListener('click', () => finish('confirmed'));
  $('#btnDraft')?.addEventListener('click', () => finish('pending'));
  $('#btnDelete')?.addEventListener('click', async () => {
    if (!confirm('Eliminar este documento (ainda não confirmado)?')) return;
    for (const fid of draft.fileIds) await DB.deleteFile(fid);
    state.docs = state.docs.filter(d => d.id !== draft.id);
    await save(); toast('Documento eliminado.'); go('#/compras');
  });
  $('#btnVoid')?.addEventListener('click', async () => {
    const reason = prompt('Motivo da anulação (o documento fica no histórico, mas deixa de contar):');
    if (reason === null) return;
    draft.status = 'void'; draft.voidReason = reason; draft.voidedAt = new Date().toISOString();
    await persistDraft();
    if (F.docPayments(state, draft.id).length) toast('Atenção: o documento tem pagamentos registados. Anule-os se não forem válidos.', true);
    else toast('Documento anulado.');
    go('#/compras');
  });
  $('#btnRestore')?.addEventListener('click', async () => { draft.status = 'pending'; await persistDraft(); render(); });

  derived();
}

function cleanDoc(d) {
  const c = structuredClone(d);
  c.lines = (c.lines || []).filter(l => l.base || l.vat).map(({ code, rate, base, vat, vatManual }) => ({ code, rate, base: base || 0, vat: vat || 0, vatManual: !!vatManual }));
  return c;
}

async function viewFile(fid) {
  const rec = await DB.getFile(fid);
  const url = await fileUrl(fid);
  const orig = rec?.type === 'pdf' ? await fileUrl(fid, 'original') : null;
  openModal(`<div class="viewer"><div class="viewer-img" id="vimg">${url ? `<img src="${url}" alt="">` : 'Sem pré-visualização'}</div>
    <div class="btns"><button class="btn" id="zoom">🔍 Ampliar / reduzir</button>${orig ? `<a class="btn" href="${orig}" target="_blank" rel="noopener">Abrir PDF original</a>` : ''}<button class="btn primary" data-close>Fechar</button></div></div>`, sheet => {
    sheet.classList.add('wide');
    $('#zoom', sheet).onclick = () => $('#vimg', sheet).classList.toggle('zoomed');
  });
}

// ------------------------------------------------------------------ VENDAS

function viewVendas() {
  const list = [...state.sales].sort((a, b) => b.start.localeCompare(a.start));
  view().innerHTML = `
    <div class="btns"><a class="btn primary" href="#/venda/novo">＋ Registar vendas</a><button class="btn" id="btnSaft">Importar SAF-T (PT)</button></div>
    <p class="muted">Registe o resumo diário/mensal do POS por taxa de IVA, ou importe o ficheiro SAF-T de faturação exportado pelo software certificado. Registos diários com meios de pagamento alimentam o fecho de caixa.</p>
    <div class="list">${list.map(s => {
      const b = s.lines.reduce((a, l) => a + l.base, 0), v = s.lines.reduce((a, l) => a + l.vat, 0);
      return `<a class="row" href="#/venda/${s.id}"><div class="row-main">
        <div class="row-top"><b>${s.start === s.end ? fd(s.start) : `${fd(s.start)} a ${fd(s.end)}`}</b><b class="amt">${fmt(b + v)}</b></div>
        <div class="row-sub">${{ manual: 'Manual', pos: 'Resumo POS', saft: 'SAF-T' }[s.source] || s.source} · base ${fmt(b)} · IVA ${fmt(v)}</div>
        <div class="row-badges">${s.lines.filter(l => l.base).map(l => `<span class="badge">${F.rateLabel(l.code, l.rate)}: ${fmt(l.vat)}</span>`).join('')}</div></div></a>`;
    }).join('') || '<div class="empty">Ainda não há vendas registadas.</div>'}</div>`;
  $('#btnSaft').onclick = () => $('#fileSaft').click();
}

async function handleSaft(file) {
  busy(true, 'A ler o SAF-T…');
  let r;
  try { r = parseSaft(await file.text(), state.company.region); }
  catch (e) { busy(false); return toast(e.message, true); }
  busy(false);
  const nifWarn = state.company.nif && r.info.nif && F.normalizeNif(r.info.nif) !== F.normalizeNif(state.company.nif);
  const b = r.lines.reduce((a, l) => a + l.base, 0), v = r.lines.reduce((a, l) => a + l.vat, 0);
  const overlap = state.sales.filter(s => s.start <= r.end && s.end >= r.start);
  openModal(`
    <h2>Importar SAF-T</h2>
    <p><b>${esc(r.info.company)}</b> · NIF ${esc(r.info.nif)}<br>Período ${fd(r.start)} a ${fd(r.end)} · ${r.counts.docs} documentos (${r.counts.voided} anulados ignorados)<br><small class="muted">Software: ${esc(r.info.software)} · Cert. ${esc(r.info.cert)} · versão ${esc(r.info.version)}</small></p>
    ${nifWarn ? '<div class="msg err">O NIF do SAF-T não é o NIF da empresa configurada.</div>' : ''}
    ${overlap.length ? `<div class="msg warn">Já existem ${overlap.length} registo(s) de vendas neste período. Para não contar as vendas duas vezes, escolha substituí-los.</div>` : ''}
    <table class="lines"><thead><tr><th>Taxa</th><th>Base</th><th>IVA</th></tr></thead><tbody>
      ${r.lines.map(l => `<tr><td>${F.rateLabel(l.code, l.rate)}</td><td>${fmt(l.base)}</td><td>${fmt(l.vat)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${fmt(b)}</td><td>${fmt(v)}</td></tr></tbody></table>
    <p class="muted small">IVA calculado por documento e por taxa a partir das linhas; pode diferir em cêntimos do mapa do software. Meios de pagamento encontrados para ${Object.keys(r.methodsByDay).length} dia(s).</p>
    ${overlap.length ? '<label class="check"><input type="checkbox" id="sReplace" checked> Substituir os registos de vendas sobrepostos</label>' : ''}
    <div class="btns"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="sOk">Importar</button></div>`, sheet => {
    $('#sOk', sheet).onclick = async () => {
      if (overlap.length && $('#sReplace', sheet)?.checked) state.sales = state.sales.filter(s => !overlap.includes(s));
      state.sales.push({ id: randomId(), source: 'saft', start: r.start, end: r.end, lines: r.lines, methodsByDay: r.methodsByDay, saftInfo: { ...r.info, counts: r.counts }, notes: file.name, createdAt: new Date().toISOString() });
      await save(); closeModal(); toast('SAF-T importado.'); go('#/vendas');
    };
  });
}

function viewVenda(m) {
  const id = m[1];
  const isNew = id === 'novo';
  const region = state.company.region || 'PT';
  const s = isNew ? { id: randomId(), source: 'manual', start: today(), end: today(), lines: [], methodsByDay: {}, notes: '' } : structuredClone(state.sales.find(x => x.id === id));
  if (!s) { view().innerHTML = '<div class="empty">Registo não encontrado.</div>'; return; }
  const ro = s.source === 'saft';
  const lineOf = code => s.lines.find(l => l.code === code) || (() => { const l = { code, rate: F.rateOf(region, code), base: 0, vat: 0 }; s.lines.push(l); return l; })();
  F.RATE_CODES.forEach(lineOf);
  const methods = () => s.methodsByDay?.[s.start] || {};

  view().innerHTML = `
    ${ro ? `<div class="msg ok">Importado de SAF-T: ${esc(s.saftInfo?.software || '')} · ${s.saftInfo?.counts?.docs ?? ''} documentos. Os valores não são editáveis; para corrigir, elimine e importe de novo.</div>` : ''}
    <form id="sForm">
      <fieldset><legend>Período</legend><div class="grid2">
        <label>Data de início<input type="date" id="sStart" value="${s.start}" ${ro ? 'disabled' : ''}></label>
        <label>Data de fim<input type="date" id="sEnd" value="${s.end}" ${ro ? 'disabled' : ''}></label>
        <label>Origem<select id="sSrc" ${ro ? 'disabled' : ''}><option value="manual" ${s.source === 'manual' ? 'selected' : ''}>Manual</option><option value="pos" ${s.source === 'pos' ? 'selected' : ''}>Resumo do POS</option>${ro ? '<option selected>SAF-T</option>' : ''}</select></label>
      </div></fieldset>
      <fieldset><legend>Vendas por taxa de IVA</legend>
        <table class="lines"><thead><tr><th>Taxa</th><th>Base</th><th>IVA liquidado</th><th>Total</th></tr></thead><tbody>
        ${s.lines.map(l => `<tr><td>${F.rateLabel(l.code, l.rate)}</td><td>${moneyInput(`data-l="${l.code}|${l.rate}" data-p="base" ${ro ? 'disabled' : ''}`, l.base || null)}</td><td>${l.code === 'ISE' ? '—' : moneyInput(`data-l="${l.code}|${l.rate}" data-p="vat" ${ro ? 'disabled' : ''}`, l.vat || null)}</td><td data-tot="${l.code}|${l.rate}"></td></tr>`).join('')}
        <tr class="tot"><td>Total</td><td id="tB"></td><td id="tV"></td><td id="tT"></td></tr></tbody></table>
        <small class="muted">O IVA é calculado a partir da base; se o mapa do POS indicar outro valor (arredondamentos), escreva o valor do mapa.</small>
      </fieldset>
      <fieldset id="mFs"><legend>Vendas por meio de pagamento (para o fecho de caixa)</legend>
        <div id="mBody"></div>
      </fieldset>
      <fieldset><legend>Notas</legend><textarea id="sNotes" rows="2">${esc(s.notes)}</textarea></fieldset>
      <div id="sMsg"></div>
      <div class="btns sticky">${ro ? '' : '<button type="button" class="btn primary" id="sSave">Guardar</button>'}${isNew ? '' : '<button type="button" class="btn ghost danger" id="sDel">Eliminar</button>'}</div>
    </form>`;

  const renderMethods = () => {
    const single = s.start === s.end;
    if (ro) {
      const days = Object.keys(s.methodsByDay || {}).sort();
      $('#mBody').innerHTML = days.length ? `<table class="lines"><thead><tr><th>Dia</th>${Object.values(F.SALES_METHODS).map(v => `<th>${esc(v.split(' (')[0])}</th>`).join('')}</tr></thead><tbody>${days.map(d => `<tr><td>${fd(d).slice(0, 5)}</td>${Object.keys(F.SALES_METHODS).map(k => `<td>${fmt(s.methodsByDay[d][k] || 0)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="muted">O SAF-T não indica meios de pagamento.</p>';
      return;
    }
    $('#mBody').innerHTML = single ? `<div class="grid2">${Object.entries(F.SALES_METHODS).map(([k, v]) => `<label>${esc(v)}${moneyInput(`data-m="${k}"`, methods()[k] ?? null)}</label>`).join('')}</div><div id="mChk"></div>` :
      '<p class="muted">Disponível apenas para registos de um único dia (data de início = data de fim).</p>';
  };
  const recalc = () => {
    let B = 0, V = 0;
    for (const l of s.lines) { B += l.base || 0; V += l.vat || 0; const c = $(`[data-tot="${l.code}|${l.rate}"]`); if (c) c.textContent = fmt((l.base || 0) + (l.vat || 0)); }
    $('#tB').textContent = fmt(B); $('#tV').textContent = fmt(V); $('#tT').textContent = fmt(B + V);
    const mc = $('#mChk');
    if (mc) {
      const mt = Object.values(methods()).reduce((a, x) => a + (x || 0), 0);
      mc.innerHTML = mt ? (Math.abs(mt - (B + V)) <= 1 ? `<div class="msg ok">✓ Soma dos meios de pagamento = total de vendas</div>` : `<div class="msg warn">Soma dos meios de pagamento (${fmt(mt)}) ≠ total de vendas (${fmt(B + V)})</div>`) : '';
    }
  };
  renderMethods(); recalc();

  $('#sForm').addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.l) {
      const [code, rate] = el.dataset.l.split('|');
      const l = s.lines.find(x => x.code === code && x.rate === +rate);
      const v = F.toCents(el.value) ?? 0;
      if (el.dataset.p === 'base') {
        l.base = v;
        if (!l.vatManual && code !== 'ISE') { l.vat = F.vatFromBase(v, l.rate); const vi = $(`[data-l="${el.dataset.l}"][data-p="vat"]`); if (vi) vi.value = l.vat ? F.centsToInput(l.vat) : ''; }
      } else { l.vat = v; l.vatManual = el.value.trim() !== ''; }
    }
    if (el.dataset.m) { s.methodsByDay = { [s.start]: { ...methods(), [el.dataset.m]: F.toCents(el.value) ?? 0 } }; }
    if (el.id === 'sStart' || el.id === 'sEnd') {
      const prev = methods();
      s.start = $('#sStart').value; s.end = $('#sEnd').value;
      s.methodsByDay = s.start === s.end && Object.keys(prev).length ? { [s.start]: prev } : (s.start === s.end ? {} : {});
      renderMethods();
    }
    recalc();
  });
  $('#sSave')?.addEventListener('click', async () => {
    s.source = $('#sSrc').value; s.notes = $('#sNotes').value;
    if (!s.start || !s.end || s.end < s.start) return toast('Verifique as datas do período.', true);
    s.lines = s.lines.filter(l => l.base || l.vat).map(({ code, rate, base, vat }) => ({ code, rate, base, vat }));
    if (!s.lines.length) return toast('Indique pelo menos uma base de vendas.', true);
    const bad = s.lines.find(l => l.code !== 'ISE' && Math.abs(F.vatFromBase(l.base, l.rate) - l.vat) > Math.max(2, Math.round(l.base * 0.0002)));
    if (bad && !confirm(`O IVA a ${F.rateLabel(bad.code, bad.rate)} não corresponde à base. Guardar mesmo assim?`)) return;
    const overl = state.sales.filter(o => o.id !== s.id && o.start <= s.end && o.end >= s.start);
    if (overl.length && !confirm(`Já existem ${overl.length} registo(s) de vendas que se sobrepõem a estas datas. As vendas podem ficar contadas duas vezes. Guardar mesmo assim?`)) return;
    const i = state.sales.findIndex(x => x.id === s.id);
    if (i >= 0) state.sales[i] = s; else state.sales.push({ ...s, createdAt: new Date().toISOString() });
    await save(); toast('Vendas guardadas.'); go('#/vendas');
  });
  $('#sDel')?.addEventListener('click', async () => {
    if (!confirm('Eliminar este registo de vendas?')) return;
    state.sales = state.sales.filter(x => x.id !== s.id);
    await save(); toast('Registo eliminado.'); go('#/vendas');
  });
}

// ------------------------------------------------------------------ IVA

function viewIva(_m, params) {
  const key = params.get('p') || currentPeriod();
  const v = F.computeVat(state, key);
  const alerts = F.vatAlerts(state, key);
  const regimeTxt = state.company.regime === 'monthly' ? 'mensal' : 'trimestral';
  view().innerHTML = `
    <div class="period-nav"><a class="btn small" href="#/iva?p=${F.shiftPeriod(key, -1)}">‹</a><div><b>${esc(F.periodLabel(key))}</b><small>${fd(v.range[0])} a ${fd(v.range[1])} · regime ${regimeTxt}</small></div><a class="btn small" href="#/iva?p=${F.shiftPeriod(key, 1)}">›</a></div>
    <div class="card iva-card big ${v.balance >= 0 ? 'pay' : 'credit'}">
      <small>${v.balance >= 0 ? 'IVA a pagar ao Estado' : 'IVA a recuperar / crédito a reportar'}</small>
      <b>${fmt(Math.abs(v.balance))}</b>
      <span>Liquidado ${fmt(v.output)} − Dedutível ${fmt(v.deductible)}${v.carry ? ` − Crédito anterior ${fmt(v.carry)}` : ''}</span>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Vendas</th><th>Base</th><th>IVA liquidado</th></tr></thead>
      <tbody>${v.rows.map(r => `<tr><td>${F.rateLabel(r.code, r.rate)}</td><td>${fmt(r.salesBase)}</td><td>${fmt(r.salesVat + r.rcVat)}${r.rcVat ? '<sup>*</sup>' : ''}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${fmt(v.totals.salesBase)}</td><td>${fmt(v.output)}</td></tr></tbody>
    </table></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Compras</th><th>Base</th><th>IVA suportado</th><th>IVA dedutível</th></tr></thead>
      <tbody>${v.rows.map(r => `<tr><td>${F.rateLabel(r.code, r.rate)}</td><td>${fmt(r.purchBase)}</td><td>${fmt(r.purchVat)}</td><td>${fmt(r.deductible)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${fmt(v.totals.purchBase)}</td><td>${fmt(v.totals.purchVat)}</td><td>${fmt(v.totals.deductible)}</td></tr></tbody>
    </table></div>
    ${v.totals.rcVat ? `<p class="muted small">* Inclui ${fmt(v.totals.rcVat)} de IVA autoliquidado (também incluído no dedutível, na proporção aplicável).</p>` : ''}
    <div class="card">
      <label>Crédito de IVA transitado do período anterior ${v.carryAuto ? '<span class="origin">automático</span>' : '<span class="origin">manual</span>'}
        <div class="inline">${moneyInput('id="carry"', v.carry)}<button class="btn small" id="carrySave">Guardar</button>${v.carryAuto ? '' : '<button class="btn small ghost" id="carryAuto">Automático</button>'}</div></label>
      <small class="muted">Calculado a partir do saldo credor do período anterior registado na app. Ajuste se o valor declarado à AT for outro (ex.: reembolso pedido).</small>
    </div>
    <h3>Alertas de controlo</h3>
    ${alerts.length ? alerts.map(a => `<details class="alert ${a.severity}" ${a.severity === 'error' ? 'open' : ''}><summary><span>${esc(a.title)}</span><b>${a.items.length}</b></summary>
      <ul>${a.items.slice(0, 50).map(it => `<li><a href="#/${it.kind === 'sale' ? 'venda' : 'compra'}/${it.id}">${esc(it.text)}</a></li>`).join('')}</ul></details>`).join('') : '<div class="msg ok">✓ Sem alertas para este período.</div>'}
    <div class="btns"><button class="btn primary" id="xls">Exportar Excel para o contabilista</button><a class="btn" href="#/relatorio?p=${key}">Relatório PDF / imprimir</a></div>
    <p class="disclaimer">${esc(F.DISCLAIMER)}</p>`;
  $('#xls').onclick = () => { try { exportExcel(state, key); } catch (e) { toast('Erro na exportação: ' + e.message, true); } };
  $('#carrySave').onclick = async () => { state.vatCarry[key] = F.toCents($('#carry').value) ?? 0; await save(); render(); };
  $('#carryAuto')?.addEventListener('click', async () => { delete state.vatCarry[key]; await save(); render(); });
}

function viewRelatorio(_m, params) {
  const key = params.get('p') || currentPeriod();
  const v = F.computeVat(state, key);
  const c = state.company;
  const alerts = F.vatAlerts(state, key);
  const docs = state.docs.filter(d => d.status === 'confirmed' && F.periodKey(F.docVatDate(d), c.regime) === key).sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const pays = state.payments.filter(p => !p.voided && F.inRange(p.date, v.range));
  const byMethod = {};
  for (const p of pays) byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
  const cls = state.closings.filter(cl => F.inRange(cl.date, v.range)).sort((a, b) => a.date.localeCompare(b.date));
  view().innerHTML = `
    <div class="report">
      <div class="no-print btns"><button class="btn primary" onclick="window.print()">Imprimir / guardar PDF</button><a class="btn" href="#/iva?p=${key}">Voltar</a></div>
      <h1>Controlo de IVA – ${esc(F.periodLabel(key))}</h1>
      <p>${esc(c.name || '')} · NIF ${esc(c.nif || '—')} · Regime ${c.regime === 'monthly' ? 'mensal' : 'trimestral'} · Período ${fd(v.range[0])} a ${fd(v.range[1])}<br>Gerado em ${new Date().toLocaleString('pt-PT')}</p>
      <h2>1. Apuramento por taxa</h2>
      <table><thead><tr><th>Taxa</th><th>Base vendas</th><th>IVA liquidado</th><th>Base compras</th><th>IVA suportado</th><th>IVA dedutível</th></tr></thead><tbody>
      ${v.rows.map(r => `<tr><td>${F.rateLabel(r.code, r.rate)}</td><td>${fmt(r.salesBase)}</td><td>${fmt(r.salesVat + r.rcVat)}</td><td>${fmt(r.purchBase)}</td><td>${fmt(r.purchVat)}</td><td>${fmt(r.deductible)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td>${fmt(v.totals.salesBase)}</td><td>${fmt(v.output)}</td><td>${fmt(v.totals.purchBase)}</td><td>${fmt(v.totals.purchVat)}</td><td>${fmt(v.totals.deductible)}</td></tr></tbody></table>
      <table class="summary"><tbody>
        <tr><td>IVA liquidado total</td><td>${fmt(v.output)}</td></tr><tr><td>IVA dedutível total</td><td>${fmt(v.deductible)}</td></tr>
        <tr><td>Crédito transitado do período anterior</td><td>${fmt(v.carry)}</td></tr>
        <tr class="tot"><td>${v.balance >= 0 ? 'IVA a pagar ao Estado' : 'IVA a recuperar / crédito a reportar'}</td><td>${fmt(Math.abs(v.balance))}</td></tr></tbody></table>
      <h2>2. Alertas de controlo</h2>
      ${alerts.length ? `<ul>${alerts.map(a => `<li>${esc(a.title)}: <b>${a.items.length}</b></li>`).join('')}</ul>` : '<p>Sem alertas.</p>'}
      <h2>3. Compras confirmadas imputadas ao período (${docs.length})</h2>
      <table class="small"><thead><tr><th>Data</th><th>Fornecedor</th><th>NIF</th><th>Documento</th><th>Base</th><th>IVA</th><th>Dedutível</th><th>Total</th><th>Pagamento</th></tr></thead><tbody>
      ${docs.map(d => { const t = F.docTotals(d); const ded = F.docDeduction(d, c); const s = F.docSign(d); const ps = F.docPayments(state, d.id); const st = F.payStatus(state, d);
        return `<tr><td>${fd(d.issueDate)}</td><td>${esc(d.supplierName)}</td><td>${esc(d.supplierNif)}</td><td>${esc(d.docType)} ${esc(d.docNumber)}</td><td>${fmt(s * t.base)}</td><td>${fmt(s * t.vat)}</td><td>${fmt(s * ded.deductible)}</td><td>${fmt(s * d.total)}</td><td>${{ unpaid: 'Por pagar', partial: 'Parcial', paid: 'Pago', nc: 'NC' }[st]}${ps.length ? ' · ' + ps.map(p => `${fd(p.date)} ${esc(F.PAY_METHODS[p.method])}`).join('; ') : ''}</td></tr>`; }).join('')}
      </tbody></table>
      <h2>4. Pagamentos a fornecedores no período</h2>
      <table class="summary"><tbody>${Object.entries(byMethod).map(([k, x]) => `<tr><td>${esc(F.PAY_METHODS[k])}</td><td>${fmt(x)}</td></tr>`).join('')}<tr class="tot"><td>Total pago</td><td>${fmt(pays.reduce((a, p) => a + p.amount, 0))}</td></tr></tbody></table>
      <h2>5. Fechos de caixa</h2>
      <table class="small"><thead><tr><th>Data</th><th>Esperado</th><th>Contado</th><th>Diferença</th><th>Resultado</th><th>Justificação</th></tr></thead><tbody>
      ${cls.map(cl => { const r = F.computeClosing(cl, state); return `<tr><td>${fd(cl.date)} ${esc(cl.shift || '')}</td><td>${fmt(r.expected)}</td><td>${fmt(r.counted)}</td><td>${fmt(r.diff)}</td><td>${F.CLOSING_RESULT[r.result] || '—'}</td><td>${esc(cl.justification || '')}</td></tr>`; }).join('')}
      </tbody></table>
      <p class="muted small">O acerto de caixa é um controlo operacional e não altera o apuramento do IVA.</p>
      <p class="disclaimer">${esc(F.DISCLAIMER)}</p>
    </div>`;
}

// ------------------------------------------------------------------ CAIXA

function viewCaixa() {
  const list = [...state.closings].sort((a, b) => b.date.localeCompare(a.date));
  const month = today().slice(0, 7);
  const rs = list.filter(c => c.date.startsWith(month)).map(c => F.computeClosing(c, state));
  const sur = rs.filter(r => r.result === 'surplus').reduce((a, r) => a + r.diff, 0);
  const sho = rs.filter(r => r.result === 'shortage').reduce((a, r) => a + r.diff, 0);
  view().innerHTML = `
    <div class="btns"><a class="btn primary" href="#/caixa/novo">＋ Novo fecho de caixa</a></div>
    <div class="grid3">
      <div class="card stat"><small>Fechos este mês</small><b>${rs.length}</b></div>
      <div class="card stat"><small>Sobras</small><b>${fmt(sur)}</b></div>
      <div class="card stat ${sho ? 'err' : ''}"><small>Quebras</small><b>${fmt(sho)}</b></div>
    </div>
    <div class="list">${list.map(c => {
      const r = F.computeClosing(c, state);
      return `<a class="row" href="#/caixa/${c.id}"><div class="row-main">
        <div class="row-top"><b>${fd(c.date)}${c.shift ? ' · ' + esc(c.shift) : ''}</b><b class="amt">${r.diff == null ? '' : (r.diff > 0 ? '+' : '') + fmt(r.diff)}</b></div>
        <div class="row-sub">Esperado ${fmt(r.expected)} · Contado ${fmt(r.counted)}</div>
        <div class="row-badges">${closingBadge(r)}${c.status !== 'closed' ? '<span class="badge warn">Rascunho</span>' : ''}${r.result && r.result !== 'balanced' && !c.justification ? '<span class="badge err">Sem justificação</span>' : ''}</div></div></a>`;
    }).join('') || '<div class="empty">Ainda não há fechos de caixa.</div>'}</div>
    <p class="muted small">O acerto de caixa é um controlo operacional, separado do apuramento do IVA.</p>`;
}

const DENOMS = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

function viewFecho(m) {
  const id = m[1];
  const isNew = id === 'novo';
  const prev = [...state.closings].sort((a, b) => b.date.localeCompare(a.date))[0];
  const cl = isNew ? { id: randomId(), date: today(), shift: '', float: prev?.float ?? null, paper: {}, cashIn: null, cashOut: null, deposits: null, includeSupplierCash: true, counted: null, justification: '', status: 'draft', fileIds: [] }
    : structuredClone(state.closings.find(c => c.id === id));
  if (!cl) { view().innerHTML = '<div class="empty">Fecho não encontrado.</div>'; return; }

  view().innerHTML = `
    <form id="cForm">
      <fieldset><legend>Dia</legend><div class="grid2">
        <label>Data<input type="date" id="cDate" value="${cl.date}" max="${today()}"></label>
        <label>Turno (opcional)<input id="cShift" value="${esc(cl.shift)}" placeholder="almoço, jantar…"></label></div>
        <div class="thumbs" id="cThumbs"></div>
      </fieldset>
      <fieldset><legend>Caixa</legend>
        <label>Fundo de maneio inicial${moneyInput('data-c="float"', cl.float)}</label>
      </fieldset>
      <fieldset><legend>Vendas por meio de pagamento</legend>
        <table class="lines"><thead><tr><th>Meio</th><th>Papel</th><th>Sistema</th><th>Dif.</th></tr></thead><tbody id="cLines"></tbody></table>
        <small class="muted" id="sysNote"></small>
      </fieldset>
      <fieldset><legend>Movimentos de caixa</legend><div class="grid2">
        <label>Entradas de caixa (reforço de trocos…)${moneyInput('data-c="cashIn"', cl.cashIn)}</label>
        <label>Saídas de caixa (outros pequenos pagamentos)${moneyInput('data-c="cashOut"', cl.cashOut)}</label>
        <label>Depósitos no banco${moneyInput('data-c="deposits"', cl.deposits)}</label></div>
        <div id="supPays"></div>
      </fieldset>
      <fieldset><legend>Contagem</legend>
        <label>Total contado na caixa *<div class="inline">${moneyInput('data-c="counted"', cl.counted)}<button type="button" class="btn small" id="cCount">Contar notas e moedas</button></div></label>
      </fieldset>
      <div id="cResult"></div>
      <fieldset><legend>Justificação</legend><textarea id="cJust" rows="2" placeholder="Obrigatória quando há diferença">${esc(cl.justification)}</textarea></fieldset>
      <div class="btns sticky"><button type="button" class="btn primary" id="cClose">Fechar caixa</button><button type="button" class="btn" id="cDraft">Guardar rascunho</button>${isNew ? '' : '<button type="button" class="btn ghost danger" id="cDel">Eliminar</button>'}</div>
    </form>`;

  const renderThumbs = async () => {
    const items = await Promise.all((cl.fileIds || []).map(async fid => `<button type="button" class="thumb" data-view="${fid}"><img src="${await fileUrl(fid)}" alt=""></button>`));
    $('#cThumbs').innerHTML = items.join('') + '<button type="button" class="thumb add" id="cPhoto">📷<small>foto do fecho em papel</small></button>';
    $$('#cThumbs [data-view]').forEach(b => b.onclick = () => viewFile(b.dataset.view));
    $('#cPhoto').onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
      inp.onchange = async () => { if (!inp.files[0]) return; const rec = await processPhoto(inp.files[0]); await DB.putFile(rec); cl.fileIds.push(rec.id); renderThumbs(); toast('Foto anexada. Transcreva os valores da folha nos campos.'); };
      inp.click();
    };
  };
  renderThumbs();

  const recalc = () => {
    const r = F.computeClosing(cl, state);
    $('#cLines').innerHTML = r.lines.map(l => `<tr><td>${esc(F.SALES_METHODS[l.method].split(' (')[0])}</td><td>${moneyInput(`data-paper="${l.method}"`, cl.paper[l.method] ?? null)}</td><td>${l.system == null ? '—' : fmt(l.system)}</td><td class="${l.diff ? 'neg' : ''}">${l.diff == null ? '' : fmt(l.diff)}</td></tr>`).join('');
    $('#sysNote').textContent = r.system ? 'Sistema = vendas registadas para este dia (POS / SAF-T / registo diário).' : 'Não há vendas do sistema para este dia: o esperado usa o valor em numerário do papel. Registe as vendas diárias para cruzar.';
    $('#supPays').innerHTML = F.cashPaymentsOnDate(state, cl.date).length ? `<label class="check"><input type="checkbox" id="cInclSup" ${cl.includeSupplierCash !== false ? 'checked' : ''}> Descontar faturas pagas em numerário neste dia (${fmt(F.cashPaymentsOnDate(state, cl.date).reduce((a, p) => a + p.amount, 0))})</label>
      <ul class="pays">${F.cashPaymentsOnDate(state, cl.date).map(p => { const d = state.docs.find(x => x.id === p.docId); return `<li>${esc(d?.supplierName || '')} ${esc(d?.docNumber || '')} · ${fmt(p.amount)}</li>`; }).join('')}</ul>` : '<small class="muted">Sem faturas pagas em numerário neste dia.</small>';
    $('#cInclSup')?.addEventListener('change', e => { cl.includeSupplierCash = e.target.checked; recalcResult(); });
    recalcResult();
  };
  const recalcResult = () => {
    const r = F.computeClosing(cl, state);
    $('#cResult').innerHTML = `<div class="card closing ${r.result || ''}">
      <div class="calc"><span>Fundo inicial</span><b>${fmt(cl.float || 0)}</b><span>+ Vendas em numerário (${r.cashSalesSource})</span><b>${fmt(r.cashSales)}</b>
      <span>+ Entradas</span><b>${fmt(cl.cashIn || 0)}</b><span>− Saídas</span><b>${fmt(cl.cashOut || 0)}</b><span>− Depósitos</span><b>${fmt(cl.deposits || 0)}</b>
      <span>− Faturas pagas pela caixa</span><b>${fmt(r.supplierCash)}</b><span class="tot">= Valor esperado</span><b class="tot">${fmt(r.expected)}</b>
      <span>Valor contado</span><b>${fmt(r.counted)}</b><span class="tot">Diferença (contado − esperado)</span><b class="tot">${r.diff == null ? '—' : fmt(r.diff)}</b></div>
      ${r.result ? `<div class="result">${closingBadge(r)}</div>` : ''}</div>`;
  };
  recalc();

  $('#cForm').addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.c) { cl[el.dataset.c] = F.toCents(el.value); recalcResult(); }
    if (el.dataset.paper) { cl.paper[el.dataset.paper] = F.toCents(el.value); const r = F.computeClosing(cl, state); const row = el.closest('tr'); const l = r.lines.find(x => x.method === el.dataset.paper); row.lastElementChild.textContent = l.diff == null ? '' : fmt(l.diff); row.lastElementChild.className = l.diff ? 'neg' : ''; recalcResult(); }
    if (el.id === 'cDate') { cl.date = el.value; recalc(); }
    if (el.id === 'cShift') cl.shift = el.value;
    if (el.id === 'cJust') cl.justification = el.value;
  });

  $('#cCount').onclick = () => {
    const counts = cl.coins || {};
    openModal(`<h2>Contagem de notas e moedas</h2>
      <div class="denoms">${DENOMS.map(d => `<label><span>${d >= 100 ? (d / 100) + ' €' : d + ' cênt.'}</span><input type="number" min="0" inputmode="numeric" data-d="${d}" value="${counts[d] || ''}"></label>`).join('')}</div>
      <div class="msg ok" id="dTot"></div>
      <div class="btns"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="dOk">Usar este total</button></div>`, sheet => {
      const tot = () => $$('[data-d]', sheet).reduce((a, i) => a + (+i.value || 0) * +i.dataset.d, 0);
      const upd = () => { $('#dTot', sheet).textContent = 'Total contado: ' + fmt(tot()); };
      sheet.addEventListener('input', upd); upd();
      $('#dOk', sheet).onclick = () => {
        cl.coins = Object.fromEntries($$('[data-d]', sheet).filter(i => +i.value).map(i => [i.dataset.d, +i.value]));
        cl.counted = tot();
        $('[data-c="counted"]').value = F.centsToInput(cl.counted);
        closeModal(); recalcResult();
      };
    });
  };

  const persist = async status => {
    const r = F.computeClosing(cl, state);
    if (status === 'closed') {
      if (!cl.date) return toast('Indique a data.', true);
      if (cl.counted == null) return toast('Indique o total contado.', true);
      if (r.result !== 'balanced' && !cl.justification.trim()) { $('#cJust').focus(); return toast('Há diferença de caixa: escreva a justificação.', true); }
      const dup = state.closings.find(o => o.id !== cl.id && o.date === cl.date && (o.shift || '') === (cl.shift || ''));
      if (dup && !confirm('Já existe um fecho para este dia/turno. Guardar outro?')) return;
    }
    cl.status = status;
    cl.updatedAt = new Date().toISOString();
    const i = state.closings.findIndex(c => c.id === cl.id);
    if (i >= 0) state.closings[i] = cl; else state.closings.push({ ...cl, createdAt: new Date().toISOString() });
    await save();
    toast(status === 'closed' ? `Caixa fechada: ${F.CLOSING_RESULT[r.result]}.` : 'Rascunho guardado.');
    go('#/caixa');
  };
  $('#cClose').onclick = () => persist('closed');
  $('#cDraft').onclick = () => persist('draft');
  $('#cDel')?.addEventListener('click', async () => {
    if (!confirm('Eliminar este fecho de caixa?')) return;
    state.closings = state.closings.filter(c => c.id !== cl.id);
    await save(); go('#/caixa');
  });
}

// ------------------------------------------------------------------ MAIS

function viewMais() {
  const c = state.company;
  view().innerHTML = `
    <form id="coForm" class="card">
      <h3>Empresa</h3>
      <label>Nome<input id="coName" value="${esc(c.name)}"></label>
      <label>NIF do restaurante<input id="coNif" inputmode="numeric" value="${esc(c.nif)}"><small id="coNifMsg"></small></label>
      <div class="grid2">
        <label>Regime de IVA<select id="coReg"><option value="quarterly" ${c.regime === 'quarterly' ? 'selected' : ''}>Trimestral</option><option value="monthly" ${c.regime === 'monthly' ? 'selected' : ''}>Mensal</option></select></label>
        <label>Espaço fiscal<select id="coRegion">${Object.entries(F.REGIONS).map(([k, r]) => `<option value="${k}" ${k === c.region ? 'selected' : ''}>${r.name} (${r.rates.RED}/${r.rates.INT}/${r.rates.NOR}%)</option>`).join('')}</select></label>
        <label>Tolerância no fecho de caixa${moneyInput('id="coTol"', c.cashTolerance || 0)}</label>
      </div>
      <small class="muted">Regime mensal: volume de negócios do ano anterior ≥ 650.000 €; caso contrário, trimestral (art. 41.º CIVA).</small>
      <button type="button" class="btn primary" id="coSave">Guardar</button>
    </form>
    <div class="card"><h3>Exportar</h3>
      <label>Período<select id="xPer">${periodOptions(currentPeriod(), false)}</select></label>
      <div class="btns"><button class="btn primary" id="xXls">Excel completo (IVA, compras, pagamentos, vendas, caixa)</button><button class="btn" id="xPdf">Relatório PDF</button></div>
    </div>
    <div class="card"><h3>Cópia de segurança</h3>
      <p class="muted small">Os dados ficam guardados apenas neste dispositivo e neste browser. Faça cópias regularmente. A cópia também serve para passar os dados do telemóvel para o computador.</p>
      <label class="check"><input type="checkbox" id="bImgs" checked> Incluir imagens e PDFs</label>
      <div class="btns"><button class="btn" id="bExp">Exportar cópia (.json)</button><button class="btn" id="bImp">Restaurar cópia</button></div>
    </div>
    <div class="card"><h3>Dados</h3>
      <div class="btns"><button class="btn" id="dDemo">Carregar dados de exemplo</button><button class="btn ghost danger" id="dReset">Apagar todos os dados</button></div>
    </div>
    <div class="card"><h3>Sobre esta versão (protótipo – Fase 1)</h3>
      <ul class="small">
        <li>Captura por foto/PDF com leitura do <b>QR Code AT</b>. Sem QR, os campos são preenchidos à mão e ficam assinalados (ainda sem OCR de texto).</li>
        <li>Receção automática por e-mail, consulta de NIF online, importação e-Fatura, sincronização entre dispositivos e Open Banking: <b>fases seguintes</b>.</li>
        <li>Partilhar para a app: por agora, guarde o PDF e use “Importar PDF”.</li>
      </ul>
      <p class="disclaimer">${esc(F.DISCLAIMER)}</p>
    </div>`;

  const nifMsg = () => { const v = $('#coNif').value; $('#coNifMsg').textContent = v ? (F.validNIF(v) ? '✓ NIF válido' : '✗ NIF inválido') : ''; $('#coNifMsg').className = F.validNIF(v) ? 'ok-t' : 'err-t'; };
  $('#coNif').oninput = nifMsg; nifMsg();
  $('#coSave').onclick = async () => {
    const nif = F.normalizeNif($('#coNif').value);
    if (nif && !F.validNIF(nif)) return toast('O NIF indicado não é válido.', true);
    state.company = { ...c, name: $('#coName').value.trim(), nif, regime: $('#coReg').value, region: $('#coRegion').value, cashTolerance: F.toCents($('#coTol').value) || 0 };
    await save(); toast('Dados da empresa guardados.');
  };
  $('#xXls').onclick = () => { try { exportExcel(state, $('#xPer').value); } catch (e) { toast('Erro: ' + e.message, true); } };
  $('#xPdf').onclick = () => go(`#/relatorio?p=${$('#xPer').value}`);
  $('#bExp').onclick = async () => {
    busy(true, 'A preparar a cópia…');
    try {
      const out = { app: 'caixa-iva-restaurante', exportedAt: new Date().toISOString(), state, files: [] };
      if ($('#bImgs').checked) {
        for (const f of await DB.allFiles()) {
          out.files.push({ ...f, preview: f.preview ? await blobToDataURL(f.preview) : null, original: f.original ? await blobToDataURL(f.original) : null });
        }
      }
      download(`copia_caixa_iva_${today()}.json`, JSON.stringify(out), 'application/json');
    } finally { busy(false); }
  };
  $('#bImp').onclick = () => $('#fileBackup').click();
  $('#dDemo').onclick = async () => {
    if (!confirm('Adicionar dados de exemplo (fictícios) aos dados existentes?')) return;
    state = buildDemo(state); await save(); toast('Dados de exemplo carregados.'); go('#/inicio');
  };
  $('#dReset').onclick = async () => {
    if (!confirm('Apagar TODOS os dados deste dispositivo? Esta ação não pode ser desfeita.')) return;
    if (prompt('Escreva APAGAR para confirmar') !== 'APAGAR') return;
    await DB.clearAll(); state = DB.emptyState(); await save(); toast('Dados apagados.'); go('#/inicio');
  };
}

function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}

async function restoreBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Ficheiro de cópia inválido.', true); }
  if (data?.app !== 'caixa-iva-restaurante' || !data.state) return toast('Este ficheiro não é uma cópia desta aplicação.', true);
  if (!confirm(`Restaurar a cópia de ${new Date(data.exportedAt).toLocaleString('pt-PT')}? Os dados atuais deste dispositivo serão substituídos.`)) return;
  busy(true, 'A restaurar…');
  try {
    await DB.clearAll();
    for (const f of data.files || []) {
      await DB.putFile({ ...f, preview: f.preview ? await (await fetch(f.preview)).blob() : null, original: f.original ? await (await fetch(f.original)).blob() : null });
    }
    state = { ...DB.emptyState(), ...data.state };
    await save();
  } finally { busy(false); }
  toast('Cópia restaurada.');
  go('#/inicio');
}

// ------------------------------------------------------------------ arranque

async function init() {
  state = await DB.loadState();
  DB.requestPersistence();
  $('#btnBack').onclick = () => history.length > 1 ? history.back() : go('#/inicio');
  $('#tabAdd').onclick = e => { e.preventDefault(); openCaptureSheet(); };
  $('#fileCamera').onchange = e => { handleFiles([...e.target.files], 'camera'); e.target.value = ''; };
  $('#fileImport').onchange = e => { handleFiles([...e.target.files], 'import'); e.target.value = ''; };
  $('#fileSaft').onchange = e => { if (e.target.files[0]) handleSaft(e.target.files[0]); e.target.value = ''; };
  $('#fileBackup').onchange = e => { if (e.target.files[0]) restoreBackup(e.target.files[0]); e.target.value = ''; };
  window.addEventListener('hashchange', render);
  if (!location.hash) history.replaceState(null, '', '#/inicio');
  render();
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();
