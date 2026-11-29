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
  const pct = (n) => (n >= 0 ? '+' : '') + (n * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + '%';
  const cls = (n) => (n > 0.005 ? 'positivo' : n < -0.005 ? 'negativo' : '');
  let aperto = false; // dettaglio del netto aperto/chiuso

  function css() {
    if (document.getElementById('nettoCss')) return;
    const s = document.createElement('style');
    s.id = 'nettoCss';
    s.textContent = `
      #guadagnoWrap, #guadagnoTRWrap { display: none !important; }
      .movimento.netto-mov{background:rgba(201,162,75,0.10);border-color:var(--gold)}
      .movimento.netto-mov .m-label{color:var(--gold)}
      .netto-card{margin-top:8px;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:14px;cursor:pointer}
      .netto-card:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
      .netto-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .netto-top .k{font-size:13px;color:var(--muted)}
      .netto-top .num{display:flex;align-items:baseline;gap:10px}
      .netto-top .v{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:22px}
      .netto-top .p{font-family:'IBM Plex Mono',monospace;font-size:12px;color:var(--muted)}
      .positivo{color:var(--gain)} .negativo{color:var(--err)}
      .netto-chev{color:var(--muted);display:flex;transition:transform .25s ease}
      .netto-card.aperta .netto-chev{transform:rotate(90deg);color:var(--gold)}
      .netto-det{display:grid;grid-template-rows:0fr;transition:grid-template-rows .28s ease}
      .netto-card.aperta .netto-det{grid-template-rows:1fr}
      .netto-det-in{overflow:hidden}
      .netto-lista{list-style:none;margin:12px 0 0;padding:0;border-top:1px dashed var(--line)}
      .netto-riga{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-family:'IBM Plex Mono',monospace;font-size:12.5px}
      .netto-riga:last-child{border-bottom:none}
      .netto-riga span{color:var(--muted)}
      .netto-riga.sep{border-top:1px dashed var(--line);margin-top:4px}
      .netto-nota{margin-top:8px;font-size:11.5px;color:var(--muted);line-height:1.5}
      .alloc-leg{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 12px;margin-top:8px;font-family:'IBM Plex Mono',monospace;font-size:12px}
      .alloc-leg span{display:flex;align-items:center;gap:6px;color:var(--text)}
      .alloc-leg .dot{width:8px;height:8px;border-radius:50%;display:inline-block}
      .alloc-leg i{font-style:normal;color:var(--muted)}
      .conf-riga{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:16px}
      .conf-cella{min-width:0}
      .conf-cella .k{font-size:11px;color:var(--muted);white-space:nowrap}
      .conf-cella .v{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:17px;white-space:nowrap}
      .conf-cella .p{font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--muted)}
      .conf-spiega{margin-top:10px;font-size:11.5px;color:var(--muted);line-height:1.55}
      .conf-spiega p{margin:0 0 4px}
      .conf-spiega b{font-weight:500}
      @media (min-width:900px){.conf-cella .v{font-size:22px}}
      @media (prefers-reduced-motion:reduce){.netto-chev,.netto-det{transition:none}}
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

  function confBox() {
    let c = document.getElementById('confBox');
    if (c) return c;
    c = document.createElement('div');
    c.id = 'confBox';
    const chart = document.getElementById('chartWrap');
    chart.parentNode.insertBefore(c, chart);
    return c;
  }

  function leggiCache() {
    try { return JSON.parse(localStorage.getItem(LS_CACHE)); } catch (e) { return null; }
  }

  // Dati dell'ultima istantanea + guadagno "stile TR" (stessa formula della pagina)
  function datiAndamento() {
    const c = leggiCache();
    const a = c && c.andamento;
    if (!a || !a.length) return null;
    const u = a[a.length - 1];
    const v = Number(u.valorePortafoglio) || 0;
    const out = { v, data: u.data, titoli: Number(u.guadagno) || 0, titoliPct: Number(u.guadagnoPct) || 0, tr: null, trPct: null };
    const rie = c.riepilogo, extra = rie && rie.extraTR;
    if (extra && typeof extra.effetto === 'number') {
      const inv = Number(rie.totaleInvestito) || Number(u.totaleInvestito) || 0;
      const costoTR = inv - extra.effetto;
      out.tr = v - costoTR;
      out.trPct = costoTR !== 0 ? out.tr / costoTR : 0;
      out.effetto = extra.effetto;
    }
    return out;
  }

  function calcolaNetto(r, an) {
    const man = parseFloat(localStorage.getItem(LS_SALDO));
    const usaMan = !isNaN(man);
    const cassa = usaMan ? man : r.cassa;
    const diff = cassa - r.cassa;
    const netto = an.v + cassa - r.versato;
    return { usaMan, cassa, diff, netto, pct: r.versato ? netto / r.versato : 0, titoliPL: an.v - r.capitaleInTitoli };
  }

  function render() {
    css();
    const r = calcola();
    const an = datiAndamento();
    renderNetto(r, an);
    renderConfronto(r, an);
    renderAllocazione();
  }

  // ---- 1) card "Risultato netto" nella griglia dei movimenti, accanto alle Tasse pagate ----
  function renderNetto(r, an) {
    const grid = document.getElementById('movimentiGrid');
    const old = document.getElementById('nettoCard');
    if (old) old.remove();
    const vecchio = document.getElementById('nettoBox');
    if (vecchio) vecchio.remove();
    if (!grid) return;

    const card = document.createElement('div');
    card.id = 'nettoCard';
    card.className = 'movimento netto-mov' + (aperto ? ' aperta' : '');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-expanded', aperto ? 'true' : 'false');

    let valore = '—', classe = '', sub = '', dettaglio = '';
    if (!r) {
      sub = 'carica il CSV';
      dettaglio = '<div class="netto-nota">Carica l\'estratto CSV (anche quello completo) per calcolare il netto.</div>';
    } else if (!an) {
      sub = 'manca il valore portafoglio';
      dettaglio = '<div class="netto-nota">Aggiungi un valore in ANDAMENTO (valore attuale del portafoglio) per ottenere il netto.</div>';
    } else {
      const n = calcolaNetto(r, an);
      valore = sgn(n.netto); classe = cls(n.netto);
      sub = 'carte incluse · ' + pct(n.pct);
      const righe = [
        ['Totale versato (bonifici)', eur(r.versato), ''],
        ['Saldo cassa ' + (n.usaMan ? '(reale, inserito da te)' : '(da CSV)'), eur(n.cassa), ''],
        ['Valore portafoglio', eur(an.v), ''],
        ['Titoli (plus/minus, lordo)', sgn(n.titoliPL), cls(n.titoliPL), true],
        ['Dividendi + interessi', sgn(r.proventi), cls(r.proventi)],
        ['Commissioni', sgn(r.fee), cls(r.fee)],
        ['Tasse', sgn(r.tasse), cls(r.tasse)],
        ['Pagamenti con carta', sgn(r.carte), cls(r.carte)]
      ];
      if (Math.abs(n.diff) > 0.005) righe.push(['Altre differenze (non nel CSV)', sgn(n.diff), cls(n.diff)]);
      dettaglio = `<ul class="netto-lista">${righe.map(x => `<li class="netto-riga${x[3] ? ' sep' : ''}"><span>${x[0]}</span><b class="${x[2]}">${x[1]}</b></li>`).join('')}</ul>
        <div class="netto-nota">Netto = valore portafoglio + saldo cassa − versato · valore al ${an.data ? new Date(an.data).toLocaleDateString('it-IT') : '—'} · ${r.n} movimenti caricati da questo browser.</div>
        <button class="btn-mini" id="nettoSaldoBtn" type="button" style="margin-top:10px">${n.usaMan ? 'Modifica / rimuovi saldo reale' : 'Imposta saldo reale'}</button>`;
    }

    card.innerHTML = `
      <div class="m-top">
        <div>
          <div class="m-label">Risultato netto</div>
          <div class="m-valore ${classe}">${valore}</div>
          <div class="m-conteggio">${sub}</div>
        </div>
        <span class="m-chevron"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m9 6 6 6-6 6"/></svg></span>
      </div>
      <div class="dettagli-mov"><div class="dettagli-mov-inner">${dettaglio}</div></div>`;

    const toggle = () => { aperto = card.classList.toggle('aperta'); card.setAttribute('aria-expanded', aperto ? 'true' : 'false'); };
    card.addEventListener('click', (e) => { if (e.target.closest('#nettoSaldoBtn')) return; toggle(); });
    card.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); toggle(); } });
    grid.appendChild(card);

    const btn = document.getElementById('nettoSaldoBtn');
    if (btn) btn.addEventListener('click', () => {
      const att = localStorage.getItem(LS_SALDO) || '';
      const v = prompt('Saldo cassa reale su Trade Republic (€). Lascia vuoto per usare quello calcolato dal CSV.', att);
      if (v === null) return;
      const x = parseFloat(v.replace(',', '.'));
      try { if (v.trim() === '' || isNaN(x)) localStorage.removeItem(LS_SALDO); else localStorage.setItem(LS_SALDO, String(x)); } catch (err) {}
      render();
    });
  }

  // ---- ALLOCAZIONE: percentuale azioni / ETF sotto il nastro, riconciliata col totale investito ----
  function renderAllocazione() {
    const ribbon = document.getElementById('ribbon');
    if (!ribbon) return;
    let leg = document.getElementById('allocLegenda');
    const c = leggiCache();
    const rie = c && c.riepilogo;
    const tutte = (rie && rie.righe) || [];
    let az = 0, etf = 0, chiuse = 0;
    tutte.forEach(x => {
      const v = Number(x.investito) || 0;
      if (x.chiusa) chiuse += v;
      else if ((x.tipo || '').toUpperCase() === 'AZIONI') az += v;
      else etf += v;
    });
    // il totale della pagina è quello del server; se manca ripiego sulla somma delle righe
    const tot = Number(rie && rie.totaleInvestito) || (az + etf + chiuse);
    if (!tot) { if (leg) leg.remove(); return; }
    const resto = tot - az - etf; // quello che azioni + ETF non coprono
    if (!leg) {
      leg = document.createElement('div');
      leg.id = 'allocLegenda';
      leg.className = 'alloc-leg';
      ribbon.insertAdjacentElement('afterend', leg);
    }
    const p = (v) => (v / tot * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + '%';
    const voce = (col, nome, v) => `<span><span class="dot" style="background:${col}"></span>${nome} ${p(v)} <i>${eur(v)}</i></span>`;
    let h = voce('var(--gold)', 'Azioni', az) + voce('var(--gain)', 'ETF', etf);
    if (Math.abs(resto) > 0.005) {
      const nome = Math.abs(resto - chiuse) < 0.02 ? 'Pos. chiuse' : 'Altro';
      h += voce('var(--muted)', nome, resto);
    }
    leg.innerHTML = h;
  }

  // ---- 2) ANDAMENTO: tre valori su una riga + spiegazione delle differenze ----
  function renderConfronto(r, an) {
    const c = confBox();
    if (!an) { c.innerHTML = ''; return; }
    const n = r ? calcolaNetto(r, an) : null;

    const cella = (k, v, p) => `<div class="conf-cella"><div class="k">${k}</div><div class="v ${cls(v)}">${v === null ? '—' : sgn(v)}</div><div class="p">${p === null ? '&nbsp;' : pct(p)}</div></div>`;
    let h = '<div class="conf-riga">' +
      cella('Titoli', an.titoli, an.titoliPct) +
      cella('Stile Trade Republic', an.tr, an.trPct) +
      cella('Netto (carte incluse)', n ? n.netto : null, n ? n.pct : null) +
      '</div><div class="conf-spiega">';

    h += '<p><b>Titoli</b>: valore del portafoglio meno quanto hai investito nei titoli ancora in portafoglio.</p>';
    if (an.tr !== null) {
      const d1 = an.tr - an.titoli;
      h += `<p><b>Stile TR</b> = Titoli ${sgn(d1)}: effetto di tasse e proventi.</p>`;
      if (n) {
        const d2 = n.netto - an.tr;
        const altri = d2 - r.fee - r.carte;
        h += `<p><b>Netto</b> = Stile TR ${sgn(d2)}: commissioni ${sgn(r.fee)}, pagamenti con carta ${sgn(r.carte)}` +
             `, altri effetti ${sgn(altri)} (soprattutto utili già incassati con le vendite).</p>`;
      }
    } else if (n) {
      h += `<p><b>Netto</b> = Titoli ${sgn(n.netto - an.titoli)}: tasse, proventi, commissioni, carte e utili già incassati con le vendite.</p>`;
    }
    if (!n) h += '<p>Il netto compare dopo aver caricato il CSV.</p>';
    c.innerHTML = h + '</div>';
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
    const rib = document.getElementById('ribbon');
    if (rib) new MutationObserver(() => setTimeout(render, 50)).observe(rib, { childList: true });
    const grid = document.getElementById('movimentiGrid');
    if (grid) new MutationObserver(() => { if (!document.getElementById('nettoCard')) setTimeout(render, 30); }).observe(grid, { childList: true });
    const g = document.getElementById('guadagnoValore');
    if (g) new MutationObserver(() => setTimeout(render, 50)).observe(g, { childList: true, characterData: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
