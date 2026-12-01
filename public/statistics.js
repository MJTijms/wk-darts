const nl = new Intl.NumberFormat("nl-NL");
const euros = new Intl.NumberFormat("nl-NL", { style:"currency", currency:"EUR" });
const dates = new Intl.DateTimeFormat("nl-NL", { day:"numeric", month:"short", timeZone:"UTC" });
const compare = new Intl.Collator("nl-NL", { numeric:true });
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const scope = { edition:"all", session:"all", round:"all", type:"all", detail:"all", player:"all" };
const fields = [["edition","Editie"], ["session","Dagdeel"], ["round","Ronde"], ["type","Type bet"], ["detail","Detailtype"], ["player","Speler"]];
const subpages = [["statistieken","Saldo en dagresultaten"],["statistieken-type","Type bet"],["statistieken-speler","Spelers"]];
let region = "all";
let opponentOf = "";
let comboCount = 0;
let inspectedDay = "";
const dateKey = (date, start) => Math.round((Date.parse(date) - Date.parse(start)) / 86400000) + 1;
const blank = () => ({ won:0, lost:0, open:0 });
const total = item => item.won + item.lost + item.open;
const sumResults = items => {
  const sums = blank();
  for (const item of items) sums[item.result]++;
  return sums;
};

function ordered(values) {
  return [...new Set(values.filter(Boolean))].sort(compare.compare);
}
function pickMatches(pick) {
  return ["session","round","type","detail"].every(key => scope[key] === "all" || pick[key] === scope[key]) &&
    (scope.player === "all" || [pick.for, pick.against].includes(scope.player));
}
function selectedTickets(editions) {
  return Object.entries(editions).filter(([edition]) => scope.edition === "all" || scope.edition === edition)
    .flatMap(([edition, info]) => info.tickets.map(ticket =>
      ({ ...ticket, edition, day:dateKey(ticket.date, info.start), size:ticket.picks.length,
        hits:ticket.picks.some(pick => pick.result === "open") ? null : ticket.picks.filter(pick => pick.result === "won").length,
        picks:ticket.picks.filter(pickMatches) })))
    .filter(ticket => ticket.picks.length);
}
function groups(items, key) {
  const result = new Map();
  for (const item of items) {
    const name = key(item);
    if (!name) continue;
    if (!result.has(name)) result.set(name, { name, ...blank() });
    result.get(name)[item.result]++;
  }
  return [...result.values()].sort((a,b) => total(b) - total(a) || compare.compare(a.name,b.name));
}
function field(key, label, options) {
  return '<label class="filter-field">' + label + '<select id="filter-' + key + '" data-filter="' + key + '">' +
    '<option value="all">' + ({player:"Alle spelers", edition:"Alle edities"}[key] || "Alles") + '</option>' +
    options.map(value => '<option' + (value === scope[key] ? ' selected' : '') + ' value="' + esc(value) + '">' + esc(value) + '</option>').join("") + '</select></label>';
}
function filters(editions) {
  const active = Object.values(editions).flatMap(value => value.tickets.flatMap(ticket => ticket.picks));
  const options = { edition:Object.keys(editions).sort(compare.compare).reverse(),
    player:ordered(active.flatMap(pick => [pick.for, pick.against])),
    detail:ordered(active.filter(pick => scope.type === "all" || pick.type === scope.type).map(pick => pick.detail)) };
  for (const key of ["session","round","type"]) options[key] = ordered(active.map(pick => pick[key]));
  for (const [key] of fields) if (scope[key] !== "all" && !options[key].includes(scope[key])) scope[key] = "all";
  return '<section class="card statistics-filters" aria-label="Dashboardfilters"><div class="block-head"><h2>Filters</h2>' +
    '<button class="text-button" type="button" data-reset>Wis filters</button></div><div class="filter-grid">' +
    fields.map(([key,label]) => field(key,label,options[key])).join("") + '</div></section>';
}
function heading(title, description = "") {
  return '<div class="block-head"><div><h2>' + title + '</h2>' + (description ? '<p class="fine">' + description + '</p>' : '') + '</div></div>';
}
function figureLabel(row, unit = "") {
  return row.won + " goed, " + row.lost + " fout" + (row.open ? ", " + row.open + " open" : "") + (unit ? " · " + unit : "");
}
function legend({ open = false, first = "Goed", second = "Fout" } = {}) {
  return '<p class="stat-legend"><span>' + first + '</span><span>' + second + '</span>' +
    (open ? '<span class="legend-open">Open</span>' : '') + '</p>';
}
function kpis(tickets, selections, page) {
  const ticketCounts = sumResults(tickets);
  const pickCounts = sumResults(selections);
  const cards = page === "statistieken" ?
    [[total(ticketCounts),"Tickets"],[ticketCounts.won,"Gewonnen tickets"],[ticketCounts.lost,"Verloren tickets"],[ticketCounts.open,"Open tickets"]] :
    [[total(pickCounts),"Selecties"],[pickCounts.won,"Goede selecties"],[pickCounts.lost,"Foute selecties"],[pickCounts.open,"Open selecties"]];
  return '<div class="stats analytics-kpis" aria-label="Cijfers na filtering">' + cards.map(([value,label],index) =>
    '<div class="metric"><div><strong>' + nl.format(value) +
    (page === "statistieken-type" && index === 1 ? ' <span class="kpi-rate">' + percent(pickCounts.won,pickCounts.won + pickCounts.lost) + '</span>' : '') +
    '</strong><small>' + label + '</small></div></div>').join("") + '</div>';
}
function daily(tickets) {
  const allEditions = new Set(tickets.map(ticket => ticket.edition)).size > 1;
  const days = new Map();
  for (const ticket of tickets) {
    if (ticket.result === "open") continue;
    const key = allEditions ? ticket.day : ticket.date;
    const day = days.get(key) || { key, date:ticket.date, ...blank() };
    day[ticket.result]++;
    days.set(key, day);
  }
  const rows = [...days.values()].sort((a,b) => a.key < b.key ? -1 : 1);
  const title = heading("Goede en foute bets per dag", allEditions ? "Dezelfde toernooidagen worden bij elkaar opgeteld." : "De wedstrijddatum van de eerste selectie bepaalt de dag van het ticket.");
  if (!rows.length) return '<section class="card">' + title + '<p class="fine">Geen afgehandelde tickets voor deze filters.</p></section>';
  const max = Math.max(...rows.map(total));
  const interval = Math.max(1, Math.ceil(max / 4));
  const gridValues = Array.from({ length:Math.ceil(max / interval) + 1 }, (_, index) => index * interval).reverse();
  const top = gridValues[0];
  const label = row => allEditions ? "Dag " + row.key : dates.format(new Date(row.date));
  const chosen = rows.find(row => String(row.key) === inspectedDay);
  return '<section class="card daily-chart">' + title + legend() + '<div class="daily-scroll"><div class="daily-plot" style="--days:' + rows.length + '">' +
    '<div class="daily-grid" aria-hidden="true">' + gridValues.map(value => '<span>' + value + '</span>').join("") + '</div>' +
    rows.map(row => '<button class="daily-bar" type="button" data-day="' + esc(row.key) + '" aria-pressed="' + (row === chosen) +
      '" aria-label="' + esc(label(row) + ' · ' + figureLabel(row)) + '" title="' + esc(label(row) + ' · ' + figureLabel(row)) + '">' +
      '<span class="daily-stack"><span class="bar-won" style="--part:' + row.won / top + '"></span><span class="bar-lost" style="--part:' + row.lost / top +
      '"></span></span><span class="daily-label">' + esc(label(row)) + '</span></button>').join("") + '</div></div>' +
    '<p class="fine day-detail" role="status">' + (chosen ? esc(label(chosen) + ' · ' + figureLabel(chosen) + ' · ' + total(chosen) + ' tickets') : "Klik op een staaf om de aantallen van die dag te zien.") + '</p></section>';
}

function balancePanels(balances) {
  const visible = scope.edition === "all" ? Object.keys(balances || {}).sort(compare.compare) : [scope.edition];
  const available = visible.filter(edition => balances?.[edition]?.length);
  return '<section class="card balance-card">' + heading("Saldoverloop", "Het saldo geldt voor de hele editie. De andere filters werken door in de bet- en spelersgrafieken.") +
    (available.length ? available.map(edition => {
      const points = balances[edition];
      const historical = edition === "2025/26";
      const hasStart = historical && points[0][0] === 0;
      const formatLabel = value => historical ? (value === 0 ? "Beginsaldo" : "Ticket " + value) : dates.format(new Date(value));
      const count = nl.format(points.length - Number(hasStart));
      return '<div class="balance-series"><div class="block-head"><div><h3>' + edition + '</h3><p class="fine">' +
        (historical ? (hasStart ? "Beginsaldo " + euros.format(points[0][1] / 100) + " · " : "") + count + " tickets in volgorde" :
          "Beschikbaar saldo, met stortingen, inleg en uitbetalingen") +
        '</p></div><strong class="balance-end">' + euros.format(points.at(-1)[1] / 100) + '</strong></div>' +
        '<canvas class="balance-plot" data-balance="' + edition + '" aria-hidden="true"></canvas>' +
        '<details class="balance-details"><summary>Bekijk saldowaarden</summary><table><thead><tr><th scope="col">' + (historical ? "Volgnr." : "Datum") +
        '</th><th scope="col">Saldo</th></tr></thead><tbody>' +
        points.map(([label, amount]) => '<tr><th scope="row">' + esc(formatLabel(label)) + '</th><td>' + euros.format(amount / 100) + '</td></tr>').join("") +
        '</tbody></table></details></div>';
    }).join("") : '<p class="fine">Voor de gekozen editie zijn nog geen saldogegevens beschikbaar.</p>') +
    (balances && available.includes("2025/26") ? '<p class="fine">Het historische saldo is op ticketvolgorde vastgelegd. De betregistratie levert de datums voor het dagdiagram.</p>' : '') +
    (scope.edition === "all" && balances && !available.includes("2026/27") ? '<p class="fine">2026/27 heeft nog geen saldogegevens.</p>' : '') + '</section>';
}
let resizeObserver;
function drawBalances(root, balances) {
  resizeObserver?.disconnect();
  const charts = [...root.querySelectorAll("canvas[data-balance]")];
  const eurosWhole = new Intl.NumberFormat("nl-NL", { style:"currency", currency:"EUR", maximumFractionDigits:0 });
  function draw(canvas) {
    const points = balances[canvas.dataset.balance];
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale,scale);
    const amounts = points.map(([,value]) => value / 100);
    const min = Math.min(0,...amounts);
    const max = Math.max(min + 1,...amounts);
    const span = max - min;
    const left = width < 400 ? 72 : 80;
    const right = width - 18;
    const top = 13;
    const bottom = height - 31;
    const x = index => left + (right-left) * (points.length === 1 ? .5 : index / (points.length - 1));
    const y = value => bottom - (bottom-top) * (value - min) / span;
    ctx.font = "12px Segoe UI, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#52645a";
    ctx.strokeStyle = "#dce1d7";
    ctx.textAlign = "right";
    for (let index = 0; index <= 4; index++) {
      const value = min + span * index / 4;
      ctx.fillText(eurosWhole.format(value),left-8,y(value));
      ctx.beginPath();
      ctx.moveTo(left,y(value));
      ctx.lineTo(right,y(value));
      ctx.stroke();
    }
    const labelIndex = [...new Set([0, ...[1,2,3,4].map(i => Math.round(i*(points.length-1)/4))])];
    labelIndex.forEach((value,i) => {
      if (width < 490 && i !== 0 && i !== labelIndex.length - 1) return;
      ctx.textAlign = i === 0 ? "left" : i === labelIndex.length - 1 ? "right" : "center";
      const label = points[value][0];
      ctx.fillText(typeof label === "number" ? (label === 0 ? "Start" : "#" + label) : dates.format(new Date(label)),x(value),bottom+18);
    });
    ctx.beginPath();
    for (const [index,value] of amounts.entries()) {
      if (index === 0) ctx.moveTo(x(index),y(value));
      else ctx.lineTo(x(index),y(value));
    }
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#406750";
    ctx.stroke();
    ctx.fillStyle = "#406750";
    ctx.beginPath();
    ctx.arc(x(points.length-1),y(amounts.at(-1)),3.6,0,Math.PI*2);
    ctx.fill();
  }
  if (!charts.length) return;
  resizeObserver = new ResizeObserver(items => items.forEach(item => draw(item.target)));
  charts.forEach(canvas => {
    draw(canvas);
    resizeObserver.observe(canvas);
  });
}

function statRows(rows, attributes, { scale, resultLabels = ["goed", "fout"], showRate = false } = {}) {
  if (!rows.length) return '<p class="fine">Geen resultaten voor deze filters.</p>';
  const max = scale || Math.max(1,...rows.map(total));
  return '<ul class="analytic-bars">' + rows.map(row => {
    const text = row.name + " · " + row.won + " " + resultLabels[0] + ", " + row.lost + " " + resultLabels[1] + (row.open ? ", " + row.open + " open" : "");
    const decided = row.won + row.lost;
    const rate = percent(row.won,decided);
    const label = ' aria-label="' + esc(text + (showRate && decided ? " · " + rate + " succes" : "")) + '"';
    const body = '<span>' + esc(row.name) + '</span><strong>' + row.won + ' · ' + row.lost + (row.open ? ' · ' + row.open : '') +
    (showRate ? ' <small class="row-rate" title="Succespercentage">' + rate + '</small>' : '') +
    '</strong><span class="stat-track" aria-hidden="true">' +
    '<span class="bar-won" style="width:' + 100 * row.won/max + '%"></span><span class="bar-lost" style="width:' + 100 * row.lost/max +
    '%"></span><span class="bar-open" style="width:' + 100 * row.open/max + '%"></span></span>';
    return attributes ? '<li><button type="button" ' + attributes(row) + label + '>' + body + '</button></li>' :
      '<li><div class="bar-row" role="img"' + label + '>' + body + '</div></li>';
  }).join("") + '</ul>';
}
const percent = (part, count) => count ? Math.round(100 * part / count) + "%" : "—";
const comboLabel = size => size === 1 ? "Single" : size + "-combo";

function ticketPanels(tickets) {
  const rows = groups(tickets, ticket => ticket.size).sort((a,b) => a.name - b.name);
  if (!rows.length) return '<section class="card">' + heading("Succespercentage per tickettype") + '<p class="fine">Geen tickets voor deze filters.</p></section>';
  if (!rows.some(row => row.name === comboCount)) comboCount = 0;
  const rates = rows.map(row => {
    const decided = row.won + row.lost;
    const rate = percent(row.won, decided);
    return '<li><button type="button" data-combo="' + row.name + '" aria-pressed="' + (row.name === comboCount) + '"' +
      ' aria-label="' + comboLabel(row.name) + ' · ' + (decided ? rate + ' gewonnen, ' + row.won + ' van ' + decided : 'geen afgehandelde tickets') +
      (row.open ? ', ' + row.open + ' open' : '') + '"><span>' + comboLabel(row.name) + '</span><strong>' +
      row.won + ' / ' + decided + (row.open ? ' · ' + row.open + ' open' : '') + ' <small class="row-rate">' + rate + '</small></strong>' +
      '<span class="stat-track" aria-hidden="true"><span class="bar-won" style="width:' + (decided ? 100 * row.won / decided : 0) +
      '%"></span><span class="bar-lost" style="width:' + (decided ? 100 * row.lost / decided : 0) + '%"></span></span></button></li>';
  }).join("");
  const sizes = comboCount ? [comboCount] : rows.map(row => row.name);
  const selected = tickets.filter(ticket => (!comboCount || ticket.size === comboCount) && ticket.result !== "open");
  const histograms = sizes.map(size => {
    const histogram = Array.from({ length:size + 1 }, (_, hits) => ({ name:hits + "/" + size, ...blank() }));
    for (const ticket of selected) if (ticket.size === size && ticket.hits !== null) histogram[ticket.hits][ticket.result]++;
    return [size,histogram];
  });
  const scale = Math.max(1,...histograms.flatMap(([,histogram]) => histogram.map(total)));
  const breakdown = histograms.map(([size,histogram]) => '<div>' + (comboCount ? '' : '<h3>' + comboLabel(size) + '</h3>') +
    statRows(histogram,null,{scale, resultLabels:["gewonnen","verloren"], showRate:true}) + '</div>').join("");
  const missing = selected.filter(ticket => ticket.hits === null).length;
  return '<section class="card stat-chart">' + heading("Succespercentage per tickettype", "Gewonnen als percentage van de afgehandelde tickets. Kies een type om de verdeling te filteren.") +
    legend({first:"Gewonnen",second:"Verloren"}) + '<ul class="analytic-bars combo-rates">' + rates + '</ul></section>' +
    '<section class="card stat-chart combo-detail" aria-live="polite">' +
    '<div class="combo-heading">' + heading("Gewonnen en verloren · " + (comboCount ? comboLabel(comboCount) : "Alle tickettypes"),
      "Aantal tickets per aantal goede selecties op het volledige ticket.") +
    (comboCount ? '<button class="text-button" type="button" data-clear-combo>Toon alle tickettypes</button>' : '') + '</div>' +
    legend({first:"Gewonnen",second:"Verloren"}) + '<div class="' + (comboCount ? '' : 'combo-breakdown') + '">' + breakdown + '</div>' +
    (missing ? '<p class="fine">' + missing + ' afgehandelde ' + (missing === 1 ? 'ticket wacht' : 'tickets wachten') + ' nog op de uitslag van een selectie.</p>' : '') + '</section>';
}
function typePanels(tickets, picks) {
  const rows = groups(picks, pick => pick.type);
  const detail = groups(picks, pick => pick.detail);
  const sessions = groups(picks, pick => pick.session);
  const attributes = field => row => 'data-pick-filter="' + field + '" data-value="' + esc(row.name) + '" aria-pressed="' + (scope[field] === row.name) + '"';
  const groupLegend = legend({open:picks.some(pick => pick.result === "open")});
  return '<div class="analytics-stack">' + ticketPanels(tickets) + '<div class="analytics-split type-dimensions"><section class="card stat-chart">' +
    heading("Selecties per type bet", "Klik op een bettype om het hele dashboard erop te filteren.") +
    groupLegend + statRows(rows,attributes("type"),{showRate:true}) + '</section>' +
    '<section class="card stat-chart">' + heading("Selecties per dagdeel", "Klik op een dagdeel om het hele dashboard erop te filteren.") +
    groupLegend + statRows(sessions,attributes("session"),{showRate:true}) + '</section></div>' +
    '<section class="card stat-chart detail-type">' + heading("Selecties per detailtype") + groupLegend +
    statRows(detail,attributes("detail"),{showRate:true}) + '</section></div>';
}
function playersPanels(picks, players) {
  const roles = [["for","Ingezet op"],["against","Ingezet tegen"]];
  const regions = Object.fromEntries(roles.map(([role]) => [role,groups(picks,pick => players[pick[role]])]));
  const scale = Math.max(1,...Object.values(regions).flat().map(total));
  const areaCharts = roles.map(([role,label]) =>
    '<section class="card stat-chart">' + heading(label + " per land of gebied") +
    legend({open:regions[role].some(row => row.open)}) +
    statRows(regions[role],row => 'data-region="' + esc(row.name) + '" data-role="' + role +
      '" aria-pressed="' + (region === row.name && !opponentOf) + '"',{scale}) + '</section>').join("");

  const participants = new Map();
  for (const pick of picks) {
    if (opponentOf && (!pick.for || !pick.against || pick.for === pick.against || ![pick.for,pick.against].includes(opponentOf))) continue;
    for (const [role] of roles) {
      const name = pick[role];
      if (!name || (opponentOf ? name === opponentOf : region !== "all" && players[name] !== region)) continue;
      if (!participants.has(name)) participants.set(name,{name, for:blank(), against:blank(), combined:blank()});
      const row = participants.get(name);
      row[role][pick.result]++;
      row.combined[pick.result]++;
    }
  }
  const rows = [...participants.values()].sort((a,b) => total(b.combined) - total(a.combined) || compare.compare(a.name,b.name));
  const columns = [...roles,["combined","Totaal"]];
  const areaCaption = region === "all" ? "Alle landen en gebieden" : esc(region);
  const subtitle = opponentOf ? "Directe tegenstanders binnen de actieve filters." : areaCaption + " · Klik op een speler voor de onderlinge cijfers.";
  const clear = opponentOf ? '<button class="text-button" type="button" data-clear-opponent>Terug naar spelerslijst</button>' :
    region !== "all" ? '<button class="text-button" type="button" data-clear-region>Toon alle landen</button>' : "";
  const cell = (counts, result) => '<td class="player-count">' + (total(counts) ?
    '<strong>' + nl.format(counts[result]) + '</strong> <small>(' + percent(counts[result],total(counts)) + ')</small>' : '—') + '</td>';
  const table = '<div class="player-table" tabindex="0" aria-label="Spelersstatistieken"><table><colgroup><col></colgroup>' +
    columns.map(() => '<colgroup span="2"></colgroup>').join("") + '<thead><tr><th scope="col" rowspan="2">' +
    (opponentOf ? "Tegenstander" : "Speler") + '</th>' + columns.map(([,label]) => '<th scope="colgroup" colspan="2">' + label + '</th>').join("") +
    '</tr><tr>' + columns.map(() => '<th scope="col">Goed</th><th scope="col">Fout</th>').join("") + '</tr></thead><tbody>' +
    rows.map(row => '<tr><th scope="row"><button class="text-button" type="button" data-opponent="' + esc(row.name) + '">' + esc(row.name) + '</button></th>' +
      columns.map(([key]) => cell(row[key],"won") + cell(row[key],"lost")).join("") + '</tr>').join("") + '</tbody></table></div>';
  return '<div class="analytics-stack"><div class="analytics-split region-charts">' + areaCharts + '</div><section class="card">' +
    '<div class="block-head"><div><h2>' + (opponentOf ? "Head-to-head · " + esc(opponentOf) : "Statistieken per speler") + '</h2><p class="fine">' + subtitle +
    '</p></div>' + clear + '</div>' + (rows.length ? table + '<p class="fine">Percentages zijn berekend over alle selecties binnen dezelfde kolomgroep, inclusief eventuele open selecties.</p>' :
      '<p class="fine">' + (opponentOf ? "Geen directe tegenstanders gevonden voor deze filters." : "Geen spelers gevonden voor deze filters.") + '</p>') + '</section></div>';
}

export function mountStatistics(root, analytics, balances, page) {
  const { editions = {}, players = {} } = analytics || {};
  function display(focus = "") {
    const filterMarkup = filters(editions);
    const tickets = selectedTickets(editions);
    const picks = tickets.flatMap(ticket => ticket.picks);
    const menu = '<nav class="analytics-nav rounds" aria-label="Statistiekpagina’s">' + subpages.map(([key,label]) =>
      '<a href="#' + key + '"' + (page === key ? ' aria-current="page"' : '') + '>' + label + '</a>').join("") + '</nav>';
    const dashboards = page === "statistieken" ?
      '<div class="analytics-stack">' + balancePanels(balances) + daily(tickets) + '</div>' :
      page === "statistieken-type" ? typePanels(tickets,picks) : playersPanels(picks,players);
    root.innerHTML = menu + filterMarkup + kpis(tickets,picks,page) + dashboards;
    drawBalances(root,balances);
    if (focus) root.querySelector(focus)?.focus({ preventScroll:true });
  }
  root.addEventListener("change", event => {
    const key = event.target.dataset.filter;
    if (!key) return;
    scope[key] = event.target.value;
    if (key === "type") scope.detail = "all";
    if (key === "edition") inspectedDay = "";
    display("#" + event.target.id);
  });
  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const item = button.dataset;
    const css = value => CSS.escape(value);
    if (button.hasAttribute("data-reset")) {
      for (const key of Object.keys(scope)) scope[key] = "all";
      region = "all";
      opponentOf = "";
      comboCount = 0;
      inspectedDay = "";
      display("[data-reset]");
    } else if (item.combo) {
      const clicked = Number(item.combo);
      comboCount = comboCount === clicked ? 0 : clicked;
      display('[data-combo="' + clicked + '"]');
    } else if (button.hasAttribute("data-clear-combo")) {
      const previous = comboCount;
      comboCount = 0;
      display('[data-combo="' + previous + '"]');
    } else if (item.opponent) {
      opponentOf = item.opponent;
      display("[data-clear-opponent]");
    } else if (button.hasAttribute("data-clear-opponent")) {
      const previous = opponentOf;
      opponentOf = "";
      display('[data-opponent="' + css(previous) + '"]');
    } else if (button.hasAttribute("data-clear-region")) {
      const previous = region;
      region = "all";
      display('[data-region="' + css(previous) + '"]');
    } else if (item.region) {
      region = item.region === region && !opponentOf ? "all" : item.region;
      opponentOf = "";
      display('[data-region="' + css(item.region) + '"][data-role="' + item.role + '"]');
    } else if (item.day) {
      inspectedDay = item.day === inspectedDay ? "" : item.day;
      const previousScroll = root.querySelector(".daily-scroll").scrollLeft;
      display('[data-day="' + css(item.day) + '"]');
      root.querySelector(".daily-scroll").scrollLeft = previousScroll;
    } else if (item.pickFilter) {
      scope[item.pickFilter] = scope[item.pickFilter] === item.value ? "all" : item.value;
      if (item.pickFilter === "type") scope.detail = "all";
      if (item.pickFilter === "player") display("#filter-player");
      else display('[data-pick-filter="' + item.pickFilter + '"][data-value="' + css(item.value) + '"]');
    }
  });
  display();
}
