/* netto.js — "Risultato netto" per la pagina Portafoglio · TradeRepublic
 *
 * Risultato netto = valore attuale portafoglio + saldo cassa − totale versato
 * Comprende già commissioni, tasse, spese con carta, dividendi e interessi.
 *
 * Funziona leggendo il CSV all'upload (nel browser) e tenendo i movimenti in
 * localStorage, deduplicati per transaction_id: puoi caricare estratti
 * sovrapposti senza contare due volte nulla.
 * Il valore del portafoglio è l'ultimo "valore" inserito in ANDAMENTO.
 */
(function () {
  const LS_TX = 'tr_netto_tx';
  const LS_CACHE = 'tr_cache_riepilogo';
  const LS_SALDO = 'tr_netto_saldo'; // saldo cassa reale inserito a mano (opzionale)

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); f = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  const num = (s) => { const n = parseFloat(s); return isNaN(n) ? 0 : n; };

  function importaCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return 0;
    const h = rows[0];
    const ix = (n) => h.indexOf(n);
    const iId = ix('transaction_id'), iT = ix('type'), iA = ix('amount'),
          iF = ix('fee'), iTax = ix('tax'), iD = ix('date');
    if ([iId, iT, iA, iF, iTax].some(i => i < 0)) return 0;
    const store = leggiStore();
    let nuovi = 0;
    rows.slice(1).forEach(r => {
      const id = r[iId];
      if (!id) return;
      if (!(id in store)) nuovi++;
      store[id] = [r[iT], num(r[iA]), num(r[iF]), num(r[iTax]), r[iD] || ''];
    });
    try { localStorage.setItem(LS_TX, JSON.stringify(store)); } catch (e) {}
    return nuovi;
  }

  function leggiStore() {
    try { return JSON.parse(localStorage.getItem(LS_TX)) || {}; } catch (e) { return {}; }
  }

  // ---------- calcolo ----------
  function calcola() {
    const tx = Object.values(leggiStore());
    if (!tx.length) return null;
    const r = { versato: 0, titoli: 0, proventi: 0, carte: 0, fee: 0, tasse: 0, cassa: 0, n: tx.length };
    tx.forEach(([tipo, amount, fee, tax]) => {
      r.cassa += amount + fee + tax;
      r.fee += fee;
      r.tasse += tax;
      if (tipo.startsWith('TRANSFER')) r.versato += amount;
      else if (tipo === 'BUY' || tipo === 'SELL') r.titoli += amount;
      else if (tipo === 'DIVIDEND' || tipo === 'INTEREST_PAYMENT') r.proventi += amount;
      else if (tipo.startsWith('CARD_TRANSACTION')) r.carte += amount;
    });
    r.capitaleInTitoli = -r.titoli; // costo netto di quanto è ancora "dentro" ai titoli
    return r;
  }

  function valorePortafoglio() {
    try {
      const c = JSON.parse(localStorage.getItem(LS_CACHE));
      const a = c && c.andamento;
      if (a && a.length) return { v: Number(a[a.length - 1].valorePortafoglio), data: a[a.length - 1].data };
    } catch (e) {}
    return null;
  }

  // ---------- UI ----------
  const eur = (n) => (Number(n) || 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
  const sgn = (n) => (n > 0 ? '+' : '') + eur(n);
  const cls = (n) => (n > 0.005 ? 'positivo' : n < -0.005 ? 'negativo' : '');

  function css() {
    if (document.getElementById('nettoCss')) return;
    const s = document.createElement('style');
    s.id = 'nettoCss';
    s.textContent = `
      .netto-box{margin-top:28px}
      .netto-hero{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;padding:14px;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius)}
      .netto-hero .k{font-size:13px;color:var(--muted)}
      .netto-hero .v{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:26px}
      .netto-hero .v.positivo,.netto-riga b.positivo{color:var(--gain)}
      .netto-hero .v.negativo,.netto-riga b.negativo{color:var(--err)}
      .netto-hero .sub2{width:100%;font-family:'IBM Plex Mono',monospace;font-size:11.5px;color:var(--muted)}
      .netto-lista{list-style:none;margin:10px 0 0;padding:0}
      .netto-riga{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-family:'IBM Plex Mono',monospace;font-size:12.5px}
      .netto-riga:last-child{border-bottom:none}
      .netto-riga span{color:var(--muted)}
      .netto-riga.sep{border-top:1px dashed var(--line);margin-top:4px}
      .netto-nota{margin-top:8px;font-size:11.5px;color:var(--muted);line-height:1.5}
    `;
    document.head.appendChild(s);
  }

  function box() {
    let b = document.getElementById('nettoBox');
    if (b) return b;
    b = document.createElement('div');
    b.id = 'nettoBox';
    b.className = 'netto-box';
    const anchor = document.querySelector('.andamento-wrap');
    anchor.parentNode.insertBefore(b, anchor);
    return b;
  }

  function render() {
    css();
    const r = calcola();
    const b = box();
    if (!r) {
      b.innerHTML = '<div class="ribbon-label"><span>RISULTATO NETTO</span></div>' +
        '<div class="vuoto" style="margin-top:8px">Carica l\'estratto CSV (anche quello completo) per calcolare il netto.</div>';
      return;
    }
    const pv = valorePortafoglio();
    const man = parseFloat(localStorage.getItem(LS_SALDO));
    const usaMan = !isNaN(man);
    const cassa = usaMan ? man : r.cassa;
    const diff = cassa - r.cassa; // movimenti non presenti nel CSV
    const righeBase =
      `<li class="netto-riga"><span>Totale versato (bonifici)</span><b>${eur(r.versato)}</b></li>` +
      `<li class="netto-riga"><span>Saldo cassa ${usaMan ? '(reale, inserito da te)' : '(da CSV)'}</span><b>${eur(cassa)}</b></li>`;
    const btnSaldo = `<button class="btn-mini" id="nettoSaldoBtn" type="button" style="margin-top:10px">${usaMan ? 'Modifica / rimuovi saldo reale' : 'Imposta saldo reale'}</button>`;

    if (!pv) {
      b.innerHTML = `<div class="ribbon-label"><span>RISULTATO NETTO</span></div>
        <ul class="netto-lista">${righeBase}</ul>
        <div class="netto-nota">Aggiungi un valore in ANDAMENTO (valore totale attuale del portafoglio) per ottenere il netto.</div>${btnSaldo}`;
      collegaBtn();
      return;
    }

    const netto = pv.v + cassa - r.versato;
    const nettoPct = r.versato ? netto / r.versato : 0;
    const titoliPL = pv.v - r.capitaleInTitoli;          // plus/minus titoli (realizzate + latenti) al lordo costi

    b.innerHTML = `
      <div class="ribbon-label"><span>RISULTATO NETTO</span></div>
      <div class="netto-hero">
        <span class="k">Guadagno / perdita netta (carte incluse)</span>
        <span class="v ${cls(netto)}">${sgn(netto)}</span>
        <span class="sub2">${(nettoPct >= 0 ? '+' : '') + (nettoPct * 100).toLocaleString('it-IT', { maximumFractionDigits: 2 })}% sul versato · valore portafoglio al ${pv.data ? new Date(pv.data).toLocaleDateString('it-IT') : '—'}</span>
      </div>
      <ul class="netto-lista">
        ${righeBase}
        <li class="netto-riga"><span>Valore portafoglio</span><b>${eur(pv.v)}</b></li>
        <li class="netto-riga sep"><span>Titoli (plus/minus, lordo)</span><b class="${cls(titoliPL)}">${sgn(titoliPL)}</b></li>
        <li class="netto-riga"><span>Dividendi + interessi</span><b class="${cls(r.proventi)}">${sgn(r.proventi)}</b></li>
        <li class="netto-riga"><span>Commissioni</span><b class="${cls(r.fee)}">${sgn(r.fee)}</b></li>
        <li class="netto-riga"><span>Tasse</span><b class="${cls(r.tasse)}">${sgn(r.tasse)}</b></li>
        <li class="netto-riga"><span>Pagamenti con carta</span><b class="${cls(r.carte)}">${sgn(r.carte)}</b></li>
        ${Math.abs(diff) > 0.005 ? `<li class="netto-riga"><span>Altre differenze (non nel CSV)</span><b class="${cls(diff)}">${sgn(diff)}</b></li>` : ''}
        
      </ul>
      <div class="netto-nota">Netto = valore portafoglio + saldo cassa − versato. Basato su ${r.n} movimenti caricati da questo browser.</div>${btnSaldo}`;
    collegaBtn();
  }

  function collegaBtn() {
    const bt = document.getElementById('nettoSaldoBtn');
    if (!bt) return;
    bt.addEventListener('click', () => {
      const att = localStorage.getItem(LS_SALDO) || '';
      const v = prompt('Saldo cassa reale su Trade Republic (€). Lascia vuoto per usare quello calcolato dal CSV.', att);
      if (v === null) return;
      const n = parseFloat(v.replace(',', '.'));
      try {
        if (v.trim() === '' || isNaN(n)) localStorage.removeItem(LS_SALDO);
        else localStorage.setItem(LS_SALDO, String(n));
      } catch (e) {}
      render();
    });
  }

  // ---------- aggancio alla pagina ----------
  function init() {
    render();

    const fi = document.getElementById('fileInput');
    if (fi) fi.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try { importaCSV(await f.text()); } catch (err) {}
      render();
    });

    // il valore del portafoglio cambia quando la pagina aggiorna ANDAMENTO
    const g = document.getElementById('guadagnoValore');
    if (g) new MutationObserver(() => setTimeout(render, 50)).observe(g, { childList: true, characterData: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
