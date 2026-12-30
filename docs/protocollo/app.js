'use strict';
/* ProtocolloTralci — Gestione Protocollo & Archivio Documenti
 * Ecosistema Come Tralci - Novara
 */

const DB_KEY = 'protocollo_tralci_db_v1';
const ATT_IDB_NAME = 'protocollo_tralci_attachments';
const ATT_IDB_STORE = 'files';

const DEFAULT_TIPI = [
  'Utenza',
  'Privacy',
  'Fattura',
  'Bar',
  'Contratto',
  'Assicurazione',
  'Verbale',
  'Ricevuta',
  'Banca',
  'Altro'
];

const DEFAULT_UTENZE = [
  'Luce / Energia elettrica',
  'Gas',
  'Acqua',
  'Internet / Telefono',
  'Rifiuti (TARI)',
  'Affitto / Condominio',
  'Altro'
];

const DIREZIONI = ['Entrata', 'Uscita', 'Interno'];

const DEFAULT_DB = {
  version: '0.1.0',
  settings: {
    ente: 'Come Tralci - Novara',
    prefissoProtocollo: '',
    cifreProgressivo: 4,
    tipiDocumento: [...DEFAULT_TIPI],
    tipiUtenza: [...DEFAULT_UTENZE]
  },
  documents: []
};

let DB = loadDb();
let UI = {
  view: 'registro',
  q: '',
  anno: String(new Date().getFullYear()),
  tipo: '',
  utenza: '',
  statoCartaceo: ''
};

// ---------------------------------------------------------------- Utilità
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dataIt = d => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : (d || ''));
const euro = n => (n === '' || n === null || n === undefined || Number.isNaN(Number(n)))
  ? '—'
  : '€ ' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9));
const fmtBytes = b => {
  if (!b && b !== 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
};

function toast(msg, type = 'ok') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

// ---------------------------------------------------------------- DB in memoria (nessun salvataggio locale)
function loadDb() {
  // Rimuove eventuali dati di segreteria salvati in precedenza in locale
  try { localStorage.removeItem(DB_KEY); } catch (_) {}
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase(ATT_IDB_NAME);
    }
  } catch (_) {}
  return structuredClone(DEFAULT_DB);
}

function saveDb() {
  DB.lastModified = new Date().toISOString();
  // Nessuna persistenza locale in localStorage: i dati restano solo in RAM nella sessione corrente
}

// ---------------------------------------------------------------- Allegati solo in memoria (RAM)
const memoryAttachments = new Map();

async function idbPutFile(id, file) {
  memoryAttachments.set(id, { id, name: file.name, type: file.type, size: file.size, blob: file });
}

async function idbGetFile(id) {
  return memoryAttachments.get(id) || null;
}

async function idbDeleteFile(id) {
  memoryAttachments.delete(id);
}

// ---------------------------------------------------------------- Protocollo automatico
function getNextProtocol(anno) {
  const y = Number(anno) || new Date().getFullYear();
  const maxProg = DB.documents
    .filter(d => Number(d.anno) === y)
    .reduce((max, d) => Math.max(max, Number(d.progressivo) || 0), 0);
  const progressivo = maxProg + 1;
  const digits = Math.max(3, Math.min(6, Number(DB.settings.cifreProgressivo) || 4));
  const prefix = (DB.settings.prefissoProtocollo || '').trim();
  const numStr = String(progressivo).padStart(digits, '0');
  const numeroProtocollo = prefix ? `${prefix}${y}/${numStr}` : `${y}/${numStr}`;
  return { anno: y, progressivo, numeroProtocollo };
}

function getAvailableYears() {
  const years = new Set([new Date().getFullYear()]);
  DB.documents.forEach(d => {
    if (d.anno) years.add(Number(d.anno));
  });
  return [...years].sort((a, b) => b - a);
}

// ---------------------------------------------------------------- Modale universale
let currentDlgSubmit = null;

function openDialog({ title, body, actions, onSubmit }) {
  $('#dlg-title').textContent = title;
  $('#dlg-body').innerHTML = body;
  $('#dlg-actions').innerHTML = actions || '<span class="spacer"></span><button type="button" class="btn" data-close>Chiudi</button>';
  currentDlgSubmit = onSubmit || null;
  const dlg = $('#dlg');
  if (!dlg.open) dlg.showModal();
}

function closeDialog() {
  const dlg = $('#dlg');
  if (dlg.open) dlg.close();
  currentDlgSubmit = null;
}

// ---------------------------------------------------------------- Viste
function render() {
  $$('#main-nav .nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === UI.view);
  });
  const root = $('#app-root');
  if (UI.view === 'dashboard') root.innerHTML = viewDashboard();
  else if (UI.view === 'impostazioni') root.innerHTML = viewSettings();
  else root.innerHTML = viewRegistro();
}

function getFilteredDocs() {
  const q = UI.q.trim().toLowerCase();
  return [...DB.documents]
    .filter(d => {
      if (UI.anno && String(d.anno) !== UI.anno) return false;
      if (UI.tipo && d.tipo !== UI.tipo) return false;
      if (UI.utenza && d.tipoUtenza !== UI.utenza) return false;
      if (UI.statoCartaceo === 'da_numerare' && !(d.haCartaceo && !d.protocolloSuCartaceo)) return false;
      if (UI.statoCartaceo === 'da_archiviare' && !(d.haCartaceo && !d.archiviatoSegreteria)) return false;
      if (UI.statoCartaceo === 'archiviati' && !(d.haCartaceo && d.archiviatoSegreteria)) return false;
      if (UI.statoCartaceo === 'solo_digitale' && d.haCartaceo) return false;
      if (q) {
        const hay = [
          d.numeroProtocollo,
          d.tipo,
          d.tipoUtenza,
          d.mittente,
          d.oggetto,
          d.riferimento,
          d.faldone,
          d.note
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.anno !== a.anno) return b.anno - a.anno;
      return (b.progressivo || 0) - (a.progressivo || 0);
    });
}

function paperStatusBadges(d) {
  if (!d.haCartaceo) {
    return '<span class="badge info">Solo digitale</span>';
  }
  const parts = [];
  if (d.protocolloSuCartaceo) {
    parts.push('<span class="badge ok" title="Numero protocollo scritto sull\'originale cartaceo">✓ Prot. su carta</span>');
  } else {
    parts.push('<span class="badge warn" title="Manca il numero di protocollo sull\'originale cartaceo">⚠ Da numerare</span>');
  }
  if (d.archiviatoSegreteria) {
    parts.push(`<span class="badge ok" title="Inserito in archivio segreteria${d.faldone ? ': ' + esc(d.faldone) : ''}">✓ In segreteria</span>`);
  } else {
    parts.push('<span class="badge danger" title="Originale cartaceo non ancora inserito in segreteria">📁 Da archiviare</span>');
  }
  return parts.join(' ');
}

function viewRegistro() {
  const years = getAvailableYears();
  const docs = getFilteredDocs();
  const yearDocs = UI.anno ? DB.documents.filter(d => String(d.anno) === UI.anno) : DB.documents;
  const daNumerare = yearDocs.filter(d => d.haCartaceo && !d.protocolloSuCartaceo).length;
  const daArchiviare = yearDocs.filter(d => d.haCartaceo && !d.archiviatoSegreteria).length;
  const totAllegati = yearDocs.reduce((s, d) => s + (Array.isArray(d.attachments) ? d.attachments.length : 0), 0);

  return `
    <div class="toolbar">
      <h2>📋 Registro Protocollo Documenti</h2>
      <span class="spacer"></span>
      <button type="button" class="btn" data-act="export-csv">⬇️ Esporta CSV</button>
      <button type="button" class="btn primary" data-act="doc-new">➕ Nuovo documento / Protocollo</button>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="k">Documenti protocollati</div>
        <div class="v">${yearDocs.length}</div>
        <div class="sub">${UI.anno ? `Anno ${UI.anno}` : 'Tutti gli anni'}</div>
      </div>
      <div class="stat">
        <div class="k">Da numerare su cartaceo</div>
        <div class="v ${daNumerare ? 'warn' : 'ok'}">${daNumerare}</div>
        <div class="sub">${daNumerare ? 'Riportare il n. protocollo sul foglio' : 'Tutto allineato'}</div>
      </div>
      <div class="stat">
        <div class="k">Da inserire in segreteria</div>
        <div class="v ${daArchiviare ? 'danger' : 'ok'}">${daArchiviare}</div>
        <div class="sub">${daArchiviare ? 'Originali da riporre in faldone' : 'Archivio in ordine'}</div>
      </div>
      <div class="stat">
        <div class="k">File allegati</div>
        <div class="v">${totAllegati}</div>
        <div class="sub">In memoria (nessun dato salvato in locale)</div>
      </div>
    </div>

    <div class="card">
      <div class="filters">
        <input type="search" id="f-q" value="${esc(UI.q)}" placeholder="Cerca per protocollo, oggetto, fornitore, faldone…">
        <select id="f-anno">
          <option value="">Tutti gli anni</option>
          ${years.map(y => `<option value="${y}" ${String(y) === UI.anno ? 'selected' : ''}>Anno ${y}</option>`).join('')}
        </select>
        <select id="f-tipo">
          <option value="">Tutti i tipi</option>
          ${DB.settings.tipiDocumento.map(t => `<option value="${esc(t)}" ${t === UI.tipo ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
        <select id="f-utenza">
          <option value="">Tutte le utenze</option>
          ${DB.settings.tipiUtenza.map(u => `<option value="${esc(u)}" ${u === UI.utenza ? 'selected' : ''}>${esc(u)}</option>`).join('')}
        </select>
        <select id="f-stato">
          <option value="">Stato cartaceo (tutti)</option>
          <option value="da_numerare" ${UI.statoCartaceo === 'da_numerare' ? 'selected' : ''}>⚠ Da numerare</option>
          <option value="da_archiviare" ${UI.statoCartaceo === 'da_archiviare' ? 'selected' : ''}>📁 Da archiviare in segreteria</option>
          <option value="archiviati" ${UI.statoCartaceo === 'archiviati' ? 'selected' : ''}>✓ Archiviati in segreteria</option>
          <option value="solo_digitale" ${UI.statoCartaceo === 'solo_digitale' ? 'selected' : ''}>Solo digitale</option>
        </select>
      </div>
    </div>

    <div class="card card-table">
      <table class="tbl">
        <thead>
          <tr>
            <th>Protocollo</th>
            <th>Data</th>
            <th>Tipo / Utenza</th>
            <th>Oggetto &amp; Mittente</th>
            <th class="num">Importo</th>
            <th>Allegati</th>
            <th>Cartaceo &amp; Segreteria</th>
            <th>Azioni</th>
          </tr>
        </thead>
        <tbody>
          ${docs.length ? docs.map(d => `
            <tr>
              <td>
                <span class="proto-num">${esc(d.numeroProtocollo)}</span>
                <div class="muted small" style="margin-top:2px;">${esc(d.direzione || 'Entrata')}</div>
              </td>
              <td>
                <div><b>${dataIt(d.dataProtocollo)}</b></div>
                ${d.dataDocumento && d.dataDocumento !== d.dataProtocollo ? `<div class="muted small">Doc: ${dataIt(d.dataDocumento)}</div>` : ''}
              </td>
              <td>
                <span class="badge">${esc(d.tipo)}</span>
                ${d.tipoUtenza ? `<div class="muted small" style="margin-top:3px;">${esc(d.tipoUtenza)}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:700;">${esc(d.oggetto || '(Senza oggetto)')}</div>
                <div class="muted small">
                  ${d.mittente ? esc(d.mittente) : ''}
                  ${d.riferimento ? ` · Rif: ${esc(d.riferimento)}` : ''}
                  ${d.faldone ? ` · <b>${esc(d.faldone)}</b>` : ''}
                </div>
              </td>
              <td class="num"><b>${d.importo ? euro(d.importo) : '—'}</b></td>
              <td>
                ${Array.isArray(d.attachments) && d.attachments.length
                  ? `<span class="badge ok">📎 ${d.attachments.length}</span>`
                  : '<span class="muted small">—</span>'}
              </td>
              <td>${paperStatusBadges(d)}</td>
              <td>
                <div class="actions-cell">
                  <button type="button" class="btn small" data-act="doc-label" data-id="${d.id}" title="Stampa etichetta protocollo per originale cartaceo">🏷️</button>
                  <button type="button" class="btn small" data-act="doc-edit" data-id="${d.id}" title="Apri / Modifica">✏️</button>
                </div>
              </td>
            </tr>
          `).join('') : `
            <tr>
              <td colspan="8" class="empty">
                Nessun documento trovato.<br>
                <button type="button" class="btn primary" style="margin-top:12px;" data-act="doc-new">➕ Registra il primo documento</button>
              </td>
            </tr>
          `}
        </tbody>
      </table>
    </div>
  `;
}

function viewDashboard() {
  const year = UI.anno || String(new Date().getFullYear());
  const docs = DB.documents.filter(d => !UI.anno || String(d.anno) === year);

  const byTipo = {};
  const byUtenza = {};
  let totImporto = 0;

  docs.forEach(d => {
    byTipo[d.tipo] = (byTipo[d.tipo] || 0) + 1;
    if (d.tipoUtenza) byUtenza[d.tipoUtenza] = (byUtenza[d.tipoUtenza] || 0) + 1;
    if (d.importo) totImporto += Number(d.importo) || 0;
  });

  const tipoRows = Object.entries(byTipo).sort((a, b) => b[1] - a[1]);
  const utenzaRows = Object.entries(byUtenza).sort((a, b) => b[1] - a[1]);
  const maxTipo = Math.max(1, ...tipoRows.map(x => x[1]));
  const maxUtenza = Math.max(1, ...utenzaRows.map(x => x[1]));

  return `
    <div class="toolbar">
      <h2>📊 Riepilogo Archivio ${UI.anno ? `· ${UI.anno}` : ''}</h2>
      <span class="spacer"></span>
      <button type="button" class="btn primary" data-act="doc-new">➕ Nuovo documento</button>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="k">Totale documenti</div>
        <div class="v">${docs.length}</div>
      </div>
      <div class="stat">
        <div class="k">Originali cartacei</div>
        <div class="v">${docs.filter(d => d.haCartaceo).length}</div>
        <div class="sub">${docs.filter(d => d.haCartaceo && d.archiviatoSegreteria).length} già inseriti in segreteria</div>
      </div>
      <div class="stat">
        <div class="k">Totale importi registrati</div>
        <div class="v ok">${euro(totImporto)}</div>
        <div class="sub">Fatture, utenze e spese con importo</div>
      </div>
    </div>

    <div class="grid2">
      <div class="card">
        <h3 style="margin-top:0;">Per tipologia documento</h3>
        ${tipoRows.length ? tipoRows.map(([k, v]) => `
          <div class="bar-row">
            <div class="bar-label">${esc(k)}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / maxTipo) * 100)}%"></div></div>
            <div class="bar-val">${v}</div>
          </div>
        `).join('') : '<div class="muted small">Nessun dato disponibile.</div>'}
      </div>

      <div class="card">
        <h3 style="margin-top:0;">Per tipologia di utenza</h3>
        ${utenzaRows.length ? utenzaRows.map(([k, v]) => `
          <div class="bar-row">
            <div class="bar-label">${esc(k)}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / maxUtenza) * 100)}%"></div></div>
            <div class="bar-val">${v}</div>
          </div>
        `).join('') : '<div class="muted small">Nessuna utenza registrata.</div>'}
      </div>
    </div>
  `;
}

function viewSettings() {
  return `
    <div class="toolbar">
      <h2>⚙️ Impostazioni &amp; Backup</h2>
    </div>

    <div class="card">
      <h3 style="margin-top:0;">Configurazione Protocollo</h3>
      <form id="settings-form" style="display:flex;flex-direction:column;gap:12px;">
        <div class="grid3">
          <label class="field">Nome ente / associazione
            <input name="ente" value="${esc(DB.settings.ente || '')}">
          </label>
          <label class="field">Prefisso protocollo (opzionale)
            <input name="prefissoProtocollo" value="${esc(DB.settings.prefissoProtocollo || '')}" placeholder="es. CTN-">
          </label>
          <label class="field">Cifre progressivo
            <input type="number" min="3" max="6" name="cifreProgressivo" value="${esc(DB.settings.cifreProgressivo || 4)}">
          </label>
        </div>
        <div class="grid2">
          <label class="field">Tipologie documento (una per riga)
            <textarea name="tipiDocumento" rows="6">${esc(DB.settings.tipiDocumento.join('\n'))}</textarea>
          </label>
          <label class="field">Tipologie utenza (una per riga)
            <textarea name="tipiUtenza" rows="6">${esc(DB.settings.tipiUtenza.join('\n'))}</textarea>
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="btn primary">💾 Salva impostazioni</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h3 style="margin-top:0;">Backup e Ripristino Registro (JSON)</h3>
      <p class="muted small" style="margin-top:-6px;">
        Per sicurezza, nessun dato di segreteria o allegato viene memorizzato localmente sul dispositivo (né localStorage né IndexedDB).
        Esporta il file JSON per conservare o trasferire il registro.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn primary" data-act="backup-export">⬇️ Scarica backup JSON</button>
        <label class="btn" style="cursor:pointer;">
          ⬆️ Importa backup JSON
          <input type="file" id="backup-import" accept=".json,application/json" style="display:none;">
        </label>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------- Dialog Documento
function openDocDialog(docId = null) {
  const existing = docId ? DB.documents.find(d => d.id === docId) : null;
  const isNew = !existing;
  const next = isNew ? getNextProtocol(new Date().getFullYear()) : null;
  const d = existing || {
    id: uid(),
    anno: next.anno,
    progressivo: next.progressivo,
    numeroProtocollo: next.numeroProtocollo,
    dataProtocollo: today(),
    dataDocumento: today(),
    direzione: 'Entrata',
    tipo: 'Utenza',
    tipoUtenza: '',
    mittente: '',
    oggetto: '',
    riferimento: '',
    importo: '',
    scadenza: '',
    haCartaceo: false,
    protocolloSuCartaceo: false,
    archiviatoSegreteria: false,
    faldone: '',
    note: '',
    attachments: []
  };

  let pendingFiles = [];

  openDialog({
    title: isNew ? `Nuovo protocollo — ${d.numeroProtocollo}` : `Protocollo ${d.numeroProtocollo}`,
    body: `
      <div class="grid3">
        <label class="field">Nr. Protocollo *
          <input name="numeroProtocollo" value="${esc(d.numeroProtocollo)}" required>
        </label>
        <label class="field">Data protocollo *
          <input type="date" name="dataProtocollo" value="${esc(d.dataProtocollo)}" required>
        </label>
        <label class="field">Direzione
          <select name="direzione">
            ${DIREZIONI.map(x => `<option value="${x}" ${x === d.direzione ? 'selected' : ''}>${x}</option>`).join('')}
          </select>
        </label>
      </div>

      <div class="grid3">
        <label class="field">Tipo documento *
          <select name="tipo" id="dlg-doc-tipo" required>
            ${DB.settings.tipiDocumento.map(t => `<option value="${esc(t)}" ${t === d.tipo ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </label>
        <label class="field" id="dlg-utenza-wrap">Tipo di utenza
          <select name="tipoUtenza" id="dlg-doc-utenza">
            <option value="">— Nessuna / N.D. —</option>
            ${DB.settings.tipiUtenza.map(u => `<option value="${esc(u)}" ${u === d.tipoUtenza ? 'selected' : ''}>${esc(u)}</option>`).join('')}
          </select>
        </label>
        <label class="field">Data documento
          <input type="date" name="dataDocumento" value="${esc(d.dataDocumento || '')}">
        </label>
      </div>

      <label class="field">Oggetto / Descrizione *
        <input name="oggetto" value="${esc(d.oggetto || '')}" placeholder="es. Bolletta luce ottobre-novembre, Informativa privacy socio…" required>
      </label>

      <div class="grid3">
        <label class="field">Mittente / Fornitore
          <input name="mittente" value="${esc(d.mittente || '')}" placeholder="es. Enel, Comune, Fornitore bar…">
        </label>
        <label class="field">Riferimento / N. fattura
          <input name="riferimento" value="${esc(d.riferimento || '')}">
        </label>
        <label class="field">Importo (€)
          <input type="number" step="0.01" name="importo" value="${esc(d.importo ?? '')}" placeholder="0.00">
        </label>
      </div>

      <div class="grid2">
        <label class="field">Scadenza (opzionale)
          <input type="date" name="scadenza" value="${esc(d.scadenza || '')}">
        </label>
        <label class="field">Note
          <input name="note" value="${esc(d.note || '')}" placeholder="Note aggiuntive…">
        </label>
      </div>

      <div class="paper-box">
        <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#334155;">Originale cartaceo &amp; Segreteria</div>
        <label class="check-row">
          <input type="checkbox" name="haCartaceo" id="dlg-ha-cartaceo" ${d.haCartaceo ? 'checked' : ''}>
          <span>Esiste l'originale cartaceo</span>
        </label>
        <div id="dlg-paper-details" style="display:${d.haCartaceo ? 'flex' : 'none'};flex-direction:column;gap:8px;padding-left:24px;">
          <label class="check-row">
            <input type="checkbox" name="protocolloSuCartaceo" ${d.protocolloSuCartaceo ? 'checked' : ''}>
            <span>Nr. protocollo <b>${esc(d.numeroProtocollo)}</b> riportato sull'originale cartaceo</span>
          </label>
          <label class="check-row">
            <input type="checkbox" name="archiviatoSegreteria" ${d.archiviatoSegreteria ? 'checked' : ''}>
            <span>Originale inserito in archivio segreteria</span>
          </label>
          <label class="field">Posizione / Faldone segreteria
            <input name="faldone" value="${esc(d.faldone || '')}" placeholder="es. Faldone Utenze 2026, Raccoglitore Privacy…">
          </label>
        </div>
      </div>

      <div>
        <div class="field-label">Allegati (PDF, immagini, documenti)</div>
        <div class="file-dropzone" id="dlg-dropzone" role="button" tabindex="0" aria-label="Trascina qui i file o clicca per selezionarli">
          <input type="file" id="dlg-files" multiple style="display:none;">
          <span class="file-dropzone-icon">📎</span>
          <div class="file-dropzone-text">
            <strong>Trascina qui i file</strong> oppure <span class="file-dropzone-link">sfoglia dal dispositivo</span>
          </div>
          <div class="file-dropzone-hint">PDF, immagini o documenti (selezione multipla)</div>
        </div>
        <div class="att-list" id="dlg-att-list">
          ${renderAttachmentRows(d.id, d.attachments || [])}
        </div>
      </div>
    `,
    actions: `
      ${isNew ? '' : `<button type="button" class="btn danger" data-act="doc-delete" data-id="${d.id}">Elimina</button>`}
      ${isNew ? '' : `<button type="button" class="btn" data-act="doc-label" data-id="${d.id}">🏷️ Etichetta</button>`}
      <span class="spacer"></span>
      <button type="button" class="btn" data-close>Annulla</button>
      <button type="submit" class="btn primary">💾 ${isNew ? 'Protocolla documento' : 'Salva modifiche'}</button>
    `,
    onSubmit: async (form) => {
      const fd = new FormData(form);
      const dataProtocollo = String(fd.get('dataProtocollo') || today());
      const anno = Number(dataProtocollo.slice(0, 4)) || d.anno;
      const attachments = [...(d.attachments || [])];

      for (const file of pendingFiles) {
        const attId = uid();
        await idbPutFile(attId, file);
        attachments.push({
          id: attId,
          name: file.name,
          type: file.type || 'application/octet-stream',
          size: file.size,
          uploadedAt: new Date().toISOString()
        });
      }

      const record = {
        ...d,
        anno,
        numeroProtocollo: String(fd.get('numeroProtocollo') || d.numeroProtocollo).trim(),
        dataProtocollo,
        dataDocumento: String(fd.get('dataDocumento') || '').trim(),
        direzione: String(fd.get('direzione') || 'Entrata'),
        tipo: String(fd.get('tipo') || 'Altro'),
        tipoUtenza: String(fd.get('tipoUtenza') || '').trim(),
        mittente: String(fd.get('mittente') || '').trim(),
        oggetto: String(fd.get('oggetto') || '').trim(),
        riferimento: String(fd.get('riferimento') || '').trim(),
        importo: fd.get('importo') ? Number(fd.get('importo')) : '',
        scadenza: String(fd.get('scadenza') || '').trim(),
        haCartaceo: fd.get('haCartaceo') === 'on',
        protocolloSuCartaceo: fd.get('haCartaceo') === 'on' && fd.get('protocolloSuCartaceo') === 'on',
        archiviatoSegreteria: fd.get('haCartaceo') === 'on' && fd.get('archiviatoSegreteria') === 'on',
        faldone: String(fd.get('faldone') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        attachments,
        updatedAt: new Date().toISOString()
      };

      if (isNew) {
        record.createdAt = new Date().toISOString();
        DB.documents.push(record);
      } else {
        const idx = DB.documents.findIndex(x => x.id === d.id);
        if (idx !== -1) DB.documents[idx] = record;
      }

      saveDb();
      closeDialog();
      toast(isNew ? `Protocollato come ${record.numeroProtocollo}` : 'Documento aggiornato');
      render();
    }
  });

  // Toggle dettagli cartaceo
  const haCart = $('#dlg-ha-cartaceo');
  const paperDet = $('#dlg-paper-details');
  haCart?.addEventListener('change', () => {
    paperDet.style.display = haCart.checked ? 'flex' : 'none';
  });

  // Evidenzia campo tipo utenza se Tipo === 'Utenza'
  const tipoSel = $('#dlg-doc-tipo');
  const utWrap = $('#dlg-utenza-wrap');
  const syncUtenzaVis = () => {
    utWrap.style.opacity = tipoSel.value === 'Utenza' ? '1' : '0.7';
  };
  tipoSel?.addEventListener('change', syncUtenzaVis);
  syncUtenzaVis();

  // Gestione file in ingresso (click + drag & drop)
  const fileInput = $('#dlg-files');
  const dropzone = $('#dlg-dropzone');
  const attListEl = $('#dlg-att-list');

  const renderPendingAndSaved = () => {
    const extra = pendingFiles.map((f, idx) => `
      <div class="att-item">
        <span class="att-meta">📄 <b>${esc(f.name)}</b> <span class="muted small">(${fmtBytes(f.size)} · da salvare)</span></span>
        <button type="button" class="btn small danger" data-remove-pending="${idx}" title="Rimuovi file in coda">✕</button>
      </div>
    `).join('');
    attListEl.innerHTML = renderAttachmentRows(d.id, d.attachments || []) + extra;
    attListEl.querySelectorAll('[data-remove-pending]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.getAttribute('data-remove-pending'));
        pendingFiles.splice(i, 1);
        renderPendingAndSaved();
      });
    });
  };

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    pendingFiles = [...pendingFiles, ...incoming];
    renderPendingAndSaved();
  };

  fileInput?.addEventListener('change', e => {
    addFiles(e.target.files);
    fileInput.value = '';
  });

  if (dropzone && fileInput) {
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach(ev => {
      dropzone.addEventListener(ev, e => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      dropzone.addEventListener(ev, e => {
        e.preventDefault();
        e.stopPropagation();
        if (ev === 'dragleave' && dropzone.contains(e.relatedTarget)) return;
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', e => {
      addFiles(e.dataTransfer?.files);
    });
  }
}

function renderAttachmentRows(docId, list) {
  if (!list.length) return '';
  return list.map(a => `
    <div class="att-item">
      <span class="att-meta">📎 <b>${esc(a.name)}</b> <span class="muted small">(${fmtBytes(a.size)})</span></span>
      <span style="display:flex;gap:4px;">
        <button type="button" class="btn small" data-act="att-open" data-id="${a.id}">Apri</button>
        <button type="button" class="btn small danger" data-act="att-del" data-doc="${docId}" data-id="${a.id}">✕</button>
      </span>
    </div>
  `).join('');
}

async function openAttachment(attId) {
  const rec = await idbGetFile(attId);
  if (!rec || !rec.blob) {
    toast('File allegato non trovato su questo dispositivo', 'err');
    return;
  }
  const url = URL.createObjectURL(rec.blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function deleteAttachment(docId, attId) {
  if (!confirm('Rimuovere questo allegato dal documento?')) return;
  const doc = DB.documents.find(d => d.id === docId);
  if (!doc) return;
  doc.attachments = (doc.attachments || []).filter(a => a.id !== attId);
  await idbDeleteFile(attId);
  saveDb();
  toast('Allegato rimosso');
  openDocDialog(docId);
}

function printProtocolLabel(docId) {
  const d = DB.documents.find(x => x.id === docId);
  if (!d) return;
  const html = `<!doctype html>
  <html lang="it"><head><meta charset="utf-8">
  <title>Etichetta Protocollo ${esc(d.numeroProtocollo)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; color: #0f172a; }
    .label {
      width: 340px; border: 2px solid #0b545d; border-radius: 10px; padding: 14px 16px;
    }
    .ente { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #0b545d; font-weight: 800; }
    .num { font-family: ui-monospace, monospace; font-size: 26px; font-weight: 900; margin: 6px 0 4px; color: #073b42; }
    .row { font-size: 12.5px; margin: 3px 0; }
    .checks { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #94a3b8; font-size: 12px; }
    @media print { button { display: none; } body { margin: 8mm; } }
  </style></head>
  <body>
    <div class="label">
      <div class="ente">${esc(DB.settings.ente || 'Come Tralci - Novara')}</div>
      <div class="num">PROT. ${esc(d.numeroProtocollo)}</div>
      <div class="row"><b>Data:</b> ${dataIt(d.dataProtocollo)} · <b>${esc(d.direzione)}</b></div>
      <div class="row"><b>Tipo:</b> ${esc(d.tipo)}${d.tipoUtenza ? ` (${esc(d.tipoUtenza)})` : ''}</div>
      <div class="row"><b>Oggetto:</b> ${esc(d.oggetto)}</div>
      ${d.mittente ? `<div class="row"><b>Mittente:</b> ${esc(d.mittente)}</div>` : ''}
      ${d.faldone ? `<div class="row"><b>Faldone:</b> ${esc(d.faldone)}</div>` : ''}
      <div class="checks">
        <div>${d.protocolloSuCartaceo ? '☑' : '☐'} Riportato su originale cartaceo</div>
        <div>${d.archiviatoSegreteria ? '☑' : '☐'} Inserito in archivio segreteria</div>
      </div>
    </div>
    <p style="margin-top:14px;"><button onclick="window.print()">🖨️ Stampa etichetta</button></p>
  </body></html>`;
  const win = window.open('', '_blank', 'width=460,height=340');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}

function exportCsv() {
  const rows = getFilteredDocs();
  const cols = [
    'Protocollo', 'Data Protocollo', 'Data Documento', 'Direzione', 'Tipo', 'Tipo Utenza',
    'Mittente', 'Oggetto', 'Riferimento', 'Importo', 'Scadenza',
    'Ha Cartaceo', 'Prot. su Cartaceo', 'In Segreteria', 'Faldone', 'N. Allegati', 'Note'
  ];
  const csvEsc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.map(csvEsc).join(';')];
  rows.forEach(d => {
    lines.push([
      d.numeroProtocollo, dataIt(d.dataProtocollo), dataIt(d.dataDocumento), d.direzione,
      d.tipo, d.tipoUtenza, d.mittente, d.oggetto, d.riferimento,
      d.importo, dataIt(d.scadenza),
      d.haCartaceo ? 'Sì' : 'No',
      d.protocolloSuCartaceo ? 'Sì' : 'No',
      d.archiviatoSegreteria ? 'Sì' : 'No',
      d.faldone,
      (d.attachments || []).length,
      d.note
    ].map(csvEsc).join(';'));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `protocollo-tralci-${UI.anno || 'tutti'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('CSV esportato');
}

function exportBackupJson() {
  const blob = new Blob([JSON.stringify(DB, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `protocollo-tralci-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup JSON scaricato');
}

// ---------------------------------------------------------------- Event listeners
document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-view]');
  if (nav) {
    UI.view = nav.dataset.view;
    render();
    return;
  }

  if (e.target.closest('[data-close]') || e.target.id === 'dlg-close') {
    closeDialog();
    return;
  }

  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;

  if (act === 'doc-new') openDocDialog(null);
  else if (act === 'doc-edit') openDocDialog(btn.dataset.id);
  else if (act === 'doc-label') printProtocolLabel(btn.dataset.id);
  else if (act === 'doc-delete') {
    const id = btn.dataset.id;
    const d = DB.documents.find(x => x.id === id);
    if (!d || !confirm(`Eliminare definitivamente il protocollo ${d.numeroProtocollo}?`)) return;
    for (const a of (d.attachments || [])) await idbDeleteFile(a.id);
    DB.documents = DB.documents.filter(x => x.id !== id);
    saveDb();
    closeDialog();
    toast('Documento eliminato');
    render();
  } else if (act === 'att-open') openAttachment(btn.dataset.id);
  else if (act === 'att-del') deleteAttachment(btn.dataset.doc, btn.dataset.id);
  else if (act === 'export-csv') exportCsv();
  else if (act === 'backup-export') exportBackupJson();
});

document.addEventListener('input', e => {
  if (e.target.id === 'f-q') {
    UI.q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const inp = $('#f-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  }
});

document.addEventListener('change', async e => {
  if (e.target.id === 'f-anno') { UI.anno = e.target.value; render(); }
  else if (e.target.id === 'f-tipo') { UI.tipo = e.target.value; render(); }
  else if (e.target.id === 'f-utenza') { UI.utenza = e.target.value; render(); }
  else if (e.target.id === 'f-stato') { UI.statoCartaceo = e.target.value; render(); }
  else if (e.target.id === 'backup-import') {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      if (!Array.isArray(parsed.documents)) throw new Error('File JSON non valido');
      DB = { ...DEFAULT_DB, ...parsed, settings: { ...DEFAULT_DB.settings, ...(parsed.settings || {}) } };
      saveDb();
      toast(`Backup importato (${DB.documents.length} documenti)`);
      render();
    } catch (err) {
      toast('Errore importazione: ' + err.message, 'err');
    }
  }
});

document.addEventListener('submit', async e => {
  if (e.target.id === 'dlg-form' && currentDlgSubmit) {
    e.preventDefault();
    try {
      await currentDlgSubmit(e.target);
    } catch (err) {
      toast('Errore: ' + err.message, 'err');
    }
  } else if (e.target.id === 'settings-form') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const parseLines = s => [...new Set(String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
    DB.settings.ente = String(fd.get('ente') || '').trim();
    DB.settings.prefissoProtocollo = String(fd.get('prefissoProtocollo') || '').trim();
    DB.settings.cifreProgressivo = Math.max(3, Math.min(6, Number(fd.get('cifreProgressivo')) || 4));
    const tipi = parseLines(fd.get('tipiDocumento'));
    const utenze = parseLines(fd.get('tipiUtenza'));
    if (tipi.length) DB.settings.tipiDocumento = tipi;
    if (utenze.length) DB.settings.tipiUtenza = utenze;
    saveDb();
    toast('Impostazioni salvate');
    render();
  }
});

const IS_EMBEDDED = new URLSearchParams(window.location.search).get('embedded') === '1';
if (IS_EMBEDDED) {
  document.body.classList.add('embedded');
}

// Service Worker (solo in modalità standalone; quando è integrato in GestioneTralci usa il SW del genitore)
if (!IS_EMBEDDED && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

render();
