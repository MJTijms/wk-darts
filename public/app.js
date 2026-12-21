import { mountStatistics } from "./statistics.js";
import { mountInput, readOnlineInput, mergeOnlineInput } from "./input.js";
import { balancePanels, currentEdition, mountBalanceCharts, unmountBalanceCharts } from "./balance-chart.js";
const names = ["Ronde 1", "Ronde 2", "Ronde 3", "Achtste finales", "Kwartfinales", "Halve finales", "Finale"];
const view = document.querySelector("#view");
const notice = document.querySelector("#notification");
const refreshButton = document.querySelector("#refresh");
const nav = [...document.querySelectorAll("nav a")];
const dateLabel = new Intl.DateTimeFormat("nl-NL", { weekday:"long", day:"numeric", month:"long", timeZone:"Europe/Amsterdam" });
const shortDate = new Intl.DateTimeFormat("nl-NL", { weekday:"short", day:"numeric", month:"short", timeZone:"Europe/Amsterdam" });
const timeLabel = new Intl.DateTimeFormat("nl-NL", { hour:"2-digit", minute:"2-digit", timeZone:"Europe/Amsterdam" });
const number = new Intl.NumberFormat("nl-NL");
const searchKey = value => String(value).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
let data;
let balances;
let cloudInput;
let localBalances;
let route;
let season = "2026/27";
let scheduleRound = "all";
let scheduleState = "all";
let bracketRound = "0";
let query = "";

function section(title, content, edition = "2026/27") {
  return '<section class="page-heading"><p class="kicker">Alexandra Palace · ' + edition + '</p><h1>' + title + '</h1><p>' + content + '</p></section>';
}
function metric(icon, value, label) {
  return '<div class="metric"><span class="metric-icon" aria-hidden="true">' + icon + '</span><div><strong>' + escape(value) + '</strong><small>' + label + '</small></div></div>';
}
function groupLabel(session) {
  return session.rounds.map(([round, count]) => names[round - 1] + " · " + count + (count === 1 ? " partij" : " partijen")).join(" / ");
}
const played = match => Boolean(match.score || match.walkover);
function poolPanel() {
  const snapshot = data.pool[season];
  const options = Object.keys(data.pool).sort().reverse().map(key => '<option' + (key === season ? ' selected' : '') + '>' + escape(key) + '</option>').join("");
  const heading = '<div class="block-head"><h2>Pouleoverzicht</h2><select id="season" aria-label="Poule-editie">' + options + '</select></div>';
  if (!snapshot?.tickets) return heading + '<p class="fine">Voor deze editie zijn nog geen tickets ingevoerd.</p>';
  const decided = snapshot.won + snapshot.lost;
  const share = decided ? Math.round(100 * snapshot.won / decided) : 0;
  return heading + '<div class="pool-summary"><div><strong>' + number.format(snapshot.tickets) + '</strong><small>Tickets</small></div><div><strong>' +
    number.format(snapshot.selections) + '</strong><small>Selecties</small></div></div>' +
    (decided ? '<div class="bar" role="meter" aria-label="Gewonnen tickets" aria-valuenow="' + share + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + share +
      '%"></span></div><p class="fine">' + number.format(snapshot.won) + ' gewonnen · ' + number.format(snapshot.lost) + ' verloren' + (snapshot.open ? ' · ' + number.format(snapshot.open) + ' open' : '') + '</p>' :
      '<p class="fine">' + number.format(snapshot.open) + ' open</p>');
}
function overview() {
  const now = new Date();
  const upcoming = data.sessions.filter(session => new Date(session.starts) >= now || (now-new Date(session.starts)<5*3600000 && session.matches.some(m=>!played(m))));
  const recent = [...data.sessions].reverse().filter(session => session.matches.some(played)).slice(0, 3);
  const sessions = (upcoming.length ? upcoming : recent).slice(0, 3);
  const results = data.rounds.flat().filter(match => match.winner).length;
  return '<section class="hero"><div class="hero-copy"><p class="kicker">De dartspoule van DBDI</p><h1>WK Darts<span>2026/27</span></h1>' +
    '<p>11 december – 3 januari · Alexandra Palace, Londen</p><a class="action" href="#programma">Bekijk het speelprogramma <b aria-hidden="true">→</b></a></div>' +
    '<div class="hero-art"><img src="assets/hero.webp" alt="Cartoon van Dennis die zijn laatste pijl in de trippel 20 gooit" width="1440" height="960"></div></section>' +
    '<div class="stats" aria-label="Toernooicijfers">' + metric("◎", data.rounds[0].length * 2, "Spelers") + metric("▤", data.sessions.length, "Speelsessies") +
    metric("✓", results + " / " + data.rounds.flat().length, "Wedstrijden beslist") + '</div>' +
    balancePanels(balances,currentEdition,{home:true}) +
    '<div class="grid"><section class="card"><div class="block-head"><h2>' + (upcoming.length ? "Eerstvolgende sessies" : "Laatste sessies met uitslagen") +
    '</h2><a class="more" href="#programma">Alle sessies →</a></div>' + (sessions.length ? sessions.map(session =>
      '<div class="line-item"><div><strong>' + shortDate.format(new Date(session.starts)) + '</strong><small>' + groupLabel(session) +
      '</small></div><span class="time">' + timeLabel.format(new Date(session.starts)) + '</span></div>').join("") :
      '<p class="fine">Bekijk alle officiële sessietijden in het speelprogramma.</p>') + '</section><section class="card"><div id="pool-panel">' + poolPanel() +
      '</div><a class="more archive-link" href="#statistieken">Bekijk de poulestatistieken →</a></section></div>';
}
function sessionCard(session) {
  const start = new Date(session.starts);
  const resultCount = session.matches.filter(played).length;
  return '<article class="card session"><div><p class="kicker">' + timeLabel.format(start) + ' uur · Nederlandse tijd</p><h2>' + dateLabel.format(start) +
    '</h2><p class="fine">' + groupLabel(session) + '</p></div><div>' +
    (session.matches.length ? session.matches.map(match => '<div class="line-item fixture"><span>' + escape(match.players[0]) +
      '</span><strong aria-label="' + (match.score ? "Sets" : match.walkover ? "Walkover" : "Gepland") + '">' + (match.score ? match.score.join(" – ") : match.walkover ? "W/O" : "–") +
      '</strong><span>' + escape(match.players[1]) + '</span></div>').join("") : '<span class="pill">Wedstrijden volgen</span>') +
    (resultCount ? '<p class="fine">' + resultCount + ' ' + (resultCount === 1 ? 'uitslag' : 'uitslagen') + '</p>' : '') + '</div></article>';
}
function programResults() {
  const sessions = data.sessions.filter(session => {
    if (scheduleRound !== "all" && !session.rounds.some(([round]) => round === Number(scheduleRound))) return false;
    if (scheduleState === "all") return true;
    if (scheduleState === "results") return session.matches.some(played);
    return new Date(session.starts) >= new Date() || session.matches.some(m => !played(m));
  });
  return sessions.length ? sessions.map(sessionCard).join("") : '<p class="card muted">Geen sessies voor deze selectie.</p>';
}
function program() {
  return section("Speelprogramma", "Alle sessies in Nederlandse tijd. Spelers en setscores verschijnen zodra ze in het dagprogramma zijn gepubliceerd.") +
    '<div class="controls"><label>Ronde<select id="schedule-round"><option value="all">Alle rondes</option>' +
    names.map((name, index) => '<option value="' + (index + 1) + '">' + name + '</option>').join("") +
    '</select></label><label>Weergave<select id="schedule-state"><option value="all">Alle sessies</option><option value="upcoming">Komende sessies</option>' +
    '<option value="results">Met uitslagen</option></select></label></div><div id="program-results" class="sessions" aria-live="polite">' +
    programResults() + '</div>';
}
function renderMatch(match, round, depth) {
  const stride = 2 ** depth;
  const slot = (match.number - .5) * stride - .5;
  const next = round + 1 < names.length ? ' data-next="match-' + (round + 1) + '-' + Math.ceil(match.number / 2) + '"' : "";
  const connector = depth ? '<span aria-hidden="true" class="bracket-merge" style="--arm:' + (stride / 4) + '"></span>' : "";
  return '<article class="match" id="match-' + round + '-' + match.number + '"' + next + ' style="--slot:' + slot + '">' + connector +
    '<p class="match-code">PARTIJ ' + String(match.number).padStart(2, "0") + '</p>' + match.players.map((name, index) => {
    return '<div class="player' + (match.winner && name === match.winner ? ' winner' : '') + (!name ? ' pending' : '') +
      '"><span' + (!name ? ' aria-label="Speler volgt"' : '') + '>' + escape(name || "—") + '</span>' + (match.score ? '<strong>' + match.score[index] + '</strong>' :
      match.walkover && name === match.winner ? '<strong aria-label="Walkover">W/O</strong>' : '') + '</div>';
  }).join("") + '</article>';
}
function renderBracket() {
  const start = Number(bracketRound);
  const selected = data.rounds.slice(start);
  const columns = selected.map((matches, depth) =>
    '<section class="round-column"><h2>' + names[start + depth] + ' <span class="pill">' + matches.length + '</span></h2>' +
    '<div class="round-matches">' + matches.map(match => renderMatch(match, start + depth, depth)).join("") + '</div></section>').join("");
  return '<div class="bracket" tabindex="0" aria-label="Doorstroomschema, verticaal en horizontaal te scrollen"><div class="bracket-board" style="--slots:' +
    selected[0].length + '">' + columns + '</div></div>';
}
function updateBracketSearch(reveal = false) {
  const board = document.querySelector(".bracket");
  const needle = searchKey(query);
  const matches = [...board.querySelectorAll(".match")];
  const hits = needle ? matches.filter(match =>
    [...match.querySelectorAll(".player:not(.pending) > span")].some(player => searchKey(player.textContent).includes(needle))) : [];
  for (const match of matches) match.classList.remove("search-hit", "search-route");
  for (const hit of hits) {
    hit.classList.add("search-hit");
    let node = document.getElementById(hit.dataset.next);
    while (node && !node.classList.contains("search-route")) {
      node.classList.add("search-route");
      node = document.getElementById(node.dataset.next);
    }
  }
  document.querySelector("#search-result").textContent = needle ?
    (hits.length ? hits.length + (hits.length === 1 ? " partij gevonden." : " partijen gevonden.") : "Geen speler gevonden in deze rondes.") : "";
  if (reveal && hits.length) {
    const box = board.getBoundingClientRect();
    const hit = hits[0].getBoundingClientRect();
    board.scrollTo({
      top:board.scrollTop + hit.top - box.top - 64,
      left:board.scrollLeft + hit.left - box.left - 10
    });
  }
}
function bracket() {
  const winner = data.rounds.at(-1)[0].winner;
  const tabs = names.map((name, index) => {
    const value = String(index);
    return '<button type="button" data-round="' + value + '" aria-pressed="' + (value === bracketRound) + '">' + name + '</button>';
  }).join("");
  return section("Afvalschema", "Kies een ronde om vanaf daar de route naar de finale te volgen.") +
    (winner ? '<p class="card champion">Wereldkampioen <strong>' + escape(winner) + '</strong></p>' : '') +
    '<div class="controls"><label>Zoek een speler<input id="player-search" type="search" placeholder="Spelersnaam" value="' + escape(query) + '"></label>' +
    '<span class="fine" id="search-result" role="status"></span></div>' +
    '<div class="rounds" aria-label="Beginronde kiezen">' + tabs + '</div><p class="fine bracket-hint">Scroll horizontaal en verticaal om het schema te volgen.</p>' +
    '<div id="bracket-results">' + renderBracket() + '</div>';
}
function render() {
  const anchor = location.hash.slice(1);
  const pages = ["programma", "afvalschema", "statistieken", "statistieken-type", "statistieken-speler", "invoer"];
  if (anchor !== "inhoud" || !route) route = pages.includes(anchor) ? anchor : "overzicht";
  const isStats = route.startsWith("statistieken");
  for (const link of nav) {
    if (link.hash === (isStats ? "#statistieken" : "#" + route)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (!data) return;
  unmountBalanceCharts();
  document.title = ({ overzicht:"Overzicht", programma:"Speelprogramma", afvalschema:"Afvalschema", statistieken:"Saldo en dagresultaten",
    "statistieken-type":"Statistieken per bettype", "statistieken-speler":"Spelersstatistieken", invoer:"Invoer" }[route]) + " · DBDI WK Darts";
  if (route === "invoer") {
    if (view.querySelector("#input-dashboard")) return;
    view.innerHTML = section("Invoer", "Registreer de inleg van de groep en voeg geplaatste tickets toe.") + '<div id="input-dashboard"></div>';
    const root = view.querySelector("#input-dashboard");
    if (!cloudAvailable()) {
      root.innerHTML = '<p class="card">Open de <a href="https://mjtijms.github.io/wk-darts/#invoer">online invoerpagina</a> om samen gegevens toe te voegen.</p>';
      return;
    }
    async function openEntry() {
      root.innerHTML = '<p class="card">Spelers en bettypes laden…</p>';
      try {
        const reply = await fetch("data/entry-catalog.json",{cache:"no-store"});
        if (!reply.ok) throw new Error("Onbeschikbare invoerlijst");
        const catalog = await reply.json();
        if (!catalog.players?.length || !catalog.markets?.length) throw new Error("Onvolledige invoerlijst");
        if (root.isConnected) mountInput(root,catalog,updateOnline,cloudInput);
      } catch {
        root.innerHTML = '<div class="card"><p>De spelerslijst en bettypes konden niet worden geladen.</p><button class="entry-primary" type="button">Probeer opnieuw</button></div>';
        root.querySelector("button").addEventListener("click",openEntry);
      }
    }
    void openEntry();
    return;
  }
  const oldBoard = route === "afvalschema" ? view.querySelector(".bracket") : null;
  const offset = oldBoard ? [oldBoard.scrollLeft, oldBoard.scrollTop] : null;
  view.innerHTML = isStats ?
    '<section class="page-heading"><p class="kicker">DBDI · WK Darts</p><h1>Statistieken</h1></section><div id="statistics-dashboard"></div>' :
    ({ overzicht:overview, programma:program, afvalschema:bracket }[route])();
  if (isStats) mountStatistics(view.querySelector("#statistics-dashboard"), data.analytics, balances, route);
  if (route === "overzicht") mountBalanceCharts(view,balances);
  if (route === "programma") {
    document.querySelector("#schedule-round").value = scheduleRound;
    document.querySelector("#schedule-state").value = scheduleState;
  }
  if (route === "afvalschema") {
    updateBracketSearch();
    if (offset) view.querySelector(".bracket").scrollTo(...offset);
  }
}
function message(string) {
  notice.textContent = string;
  notice.hidden = !string;
}
function cloudAvailable() {
  return !document.querySelector("#snapshot") &&
    (location.origin === "https://mjtijms.github.io" || (location.hostname === "127.0.0.1" && location.port === "8771"));
}
function availableBalances() {
  const historical = data.historicalBalance?.length ? {"2025/26":data.historicalBalance} : {};
  return {...historical,...localBalances};
}
function updateOnline(online) {
  const same = JSON.stringify(cloudInput) === JSON.stringify(online);
  cloudInput = online;
  if (!data || same) return;
  balances = mergeOnlineInput(data,online,availableBalances());
  if (route === "invoer") {
    view.querySelector("#input-dashboard")?.dispatchEvent(new CustomEvent("online-input",{detail:online}));
  } else render();
}
async function syncOnline() {
  if (!cloudAvailable()) return;
  try { updateOnline(await readOnlineInput()); }
  catch { /* The public dashboard also works with the last exported data. */ }
}
const liveProgram = "https://dbdi-wk-darts-invoer.mark-tijms.chatgpt.site/api/program";
const canUpdate = () => ["overzicht","programma","afvalschema"].includes(route);
let refreshingScores;
function preservesResults(before,after) {
  return after.rounds?.length===7 && after.rounds.flat().length===127 && after.sessions?.length===before.sessions.length &&
    before.rounds.every((round,i)=>round.every((m,j)=>!m.winner || m.winner===after.rounds[i]?.[j]?.winner));
}
async function syncProgram(interactive=false) {
  if (!data || !cloudAvailable()) return;
  if (refreshingScores) return refreshingScores;
  refreshingScores=(async()=>{
    try {
      const response=await fetch(liveProgram,{cache:"no-store",signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw Error();
      const next=await response.json();
      if(!next.confirmed || !preservesResults(data,next)) throw Error();
      const changed=JSON.stringify(data.rounds)!==JSON.stringify(next.rounds) ||
        JSON.stringify(data.sessions)!==JSON.stringify(next.sessions);
      data.rounds=next.rounds;
      data.sessions=next.sessions;
      data.status.scores=next.warnings.length?"incomplete":"checked";
      if(changed && canUpdate()) render();
      if(canUpdate()) message(next.warnings.length ? "Enkele uitslagen wachten op bevestiging." :
        interactive ? "Uitslagen gecontroleerd om "+timeLabel.format(new Date(next.checkedAt))+"." : "");
    } catch {
      if(canUpdate()) message("Live uitslagen tijdelijk niet bereikbaar. De laatst bevestigde standen blijven zichtbaar.");
    }
  })().finally(()=>{refreshingScores=null});
  return refreshingScores;
}

async function refresh(interactive = false) {
  refreshButton.disabled = true;
  try {
    const snapshot = document.querySelector("#snapshot");
    const response = snapshot ? null : await fetch("data/dashboard.json", { cache:"no-store" });
    if (response && !response.ok) throw new Error("Dashboardgegevens niet beschikbaar");
    const fresh = snapshot ? JSON.parse(snapshot.textContent) : await response.json();
    if (fresh.rounds?.length !== 7 || !fresh.sessions?.length || !fresh.pool) throw new Error("Dashboardgegevens onvolledig");
    if(data && !preservesResults(data,fresh)) {
      fresh.rounds=data.rounds;
      fresh.sessions=data.sessions;
    }
    data = fresh;
    const balanceSnapshot = document.querySelector("#balance-snapshot");
    if (balanceSnapshot) localBalances = JSON.parse(balanceSnapshot.textContent);
    if (!snapshot && ["127.0.0.1", "localhost"].includes(location.hostname)) {
      try {
        const reply = await fetch("data/local-balance.json", { cache:"no-store" });
        if (reply.ok) localBalances = await reply.json();
      } catch {
        // Keep the most recent local balance if the Excel source is briefly unavailable.
      }
    }
    const storedBalances = availableBalances();
    balances = cloudInput ? mergeOnlineInput(data,cloudInput,storedBalances) : storedBalances;
    render();
    void syncOnline();
    let status = interactive ? "Dashboardgegevens opgehaald." : "";
    if (data.status?.scores === "incomplete") status = "De uitslagen of het programma zijn nog onvolledig. Alleen bevestigde standen zijn verwerkt.";
    if (data.status?.scores === "last-known") status = "De uitslagenbron was niet bereikbaar of leverde onvolledige gegevens. Je ziet de laatst bevestigde gegevens.";
    if (data.status?.pool === "last-known") status += " De poulegegevens komen uit de laatst leesbare export.";
    message(cloudAvailable() && canUpdate() ? '' : status.trim());
    await syncProgram(interactive);
  } catch {
    if (!data) view.innerHTML = '<p class="card">Het dashboard kon de gegevens niet laden. Gebruik Verversen om opnieuw te proberen.</p>';
    else message("Verversen is niet gelukt. Je ziet de laatst geladen gegevens.");
  } finally {
    refreshButton.disabled = false;
  }
}
document.addEventListener("change", event => {
  const { id, value } = event.target;
  if (id === "season") {
    season = value;
    document.querySelector("#pool-panel").innerHTML = poolPanel();
    document.querySelector("#season").focus();
  }
  if (id === "schedule-round" || id === "schedule-state") {
    if (id === "schedule-round") scheduleRound = value;
    if (id === "schedule-state") scheduleState = value;
    document.querySelector("#program-results").innerHTML = programResults();
  }
});
document.addEventListener("input", event => {
  if (event.target.id !== "player-search") return;
  query = event.target.value;
  updateBracketSearch(Boolean(query.trim()));
});
document.addEventListener("click", event => {
  const button = event.target.closest("button[data-round]");
  if (!button) return;
  bracketRound = button.dataset.round;
  view.querySelectorAll("[data-round]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
  document.querySelector("#bracket-results").innerHTML = renderBracket();
  updateBracketSearch(Boolean(query.trim()));
});
window.addEventListener("hashchange", render);
refreshButton.addEventListener("click", () => refresh(true));
function refreshVisible() {
  if(!document.hidden && !refreshButton.disabled && canUpdate()) void syncProgram();
}
setInterval(refreshVisible,60000);
document.addEventListener("visibilitychange",refreshVisible);
window.addEventListener("hashchange",refreshVisible);
if (cloudAvailable()) setInterval(() => { if (!document.hidden) void syncOnline(); },30000);
render();
refresh();
