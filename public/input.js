const onlineBase = "https://dbdi-wk-darts-invoer.mark-tijms.chatgpt.site";
const euro = new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR"});
const amsterdamDay = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam"}).format(new Date());
const safe = value => String(value ?? "").replace(/[&<>"']/g,char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const amounts = line => Array.from(line.matchAll(/€\s*([\d.]+[,.]\d{2})/g),match => match[1]);
const blankPick = () => ({type:"Match Specials",detail:"",for:"",against:"",round:"",session:"",result:"open",winner:false});
const blankTicket = () => ({date:"",stake:"",gross:"",external:"",picks:[blankPick()]});
const keyText = text => String(text).normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\d]/gu,"");
let codeMemo = "";

function apiBase() {
  const local = location.hostname === "127.0.0.1" || location.hostname === "localhost";
  return local && location.port === "8771" ? location.origin : onlineBase;
}
async function request(path,body) {
  const options = {cache:"no-store",signal:AbortSignal.timeout(8500)};
  if (body !== undefined) {
    options.method = "POST";
    options.headers = {"Content-Type":"application/json","X-Group-Code":codeMemo};
    options.body = JSON.stringify(body);
  }
  const reply = await fetch(apiBase() + path,options);
  let result;
  try { result = await reply.json(); } catch { throw new Error("De online opslag is tijdelijk niet bereikbaar."); }
  if (!reply.ok && !(reply.status === 409 && result.duplicate)) throw new Error(result.error || "Opslaan is niet gelukt.");
  return result;
}
export async function readOnlineInput() {
  return request("/api/state");
}
export function mergeOnlineInput(dashboard,online,localBalances) {
  if (online?.edition !== "2026/27" || !Array.isArray(online.tickets) || !Array.isArray(online.deposits)) return localBalances;
  const totals = {tickets:online.tickets.length,selections:0,won:0,lost:0,open:0};
  const players = dashboard.analytics.players;
  const roster = new Map((dashboard.rounds[0] || []).flatMap(match => match.players).map(name => [keyText(name),name]));
  dashboard.analytics.editions[online.edition] = {
    start:"2026-12-11",
    tickets:online.tickets.map(ticket => {
      totals[ticket.result]++;
      totals.selections += ticket.picks.length;
      const picks = ticket.picks.map(pick => {
        const adjusted = {...pick};
        for (const role of ["for","against"]) {
          if (!pick[role]) continue;
          adjusted[role] = roster.get(keyText(pick[role])) || pick[role];
          if (!Object.hasOwn(players,adjusted[role])) Object.defineProperty(players,adjusted[role],{value:"Onbekend land of gebied",enumerable:true,configurable:true});
        }
        return adjusted;
      });
      return {date:ticket.date,result:ticket.result,picks};
    })
  };
  dashboard.pool[online.edition] = totals;
  const flows = new Map();
  const add = (day,value) => flows.set(day,(flows.get(day) || 0) + value);
  online.deposits.forEach(deposit => add(deposit.date,deposit.amount));
  online.tickets.forEach(ticket => add(ticket.date,(ticket.payout || 0) - ticket.stake));
  let subtotal = 0;
  const series = [...flows].sort(([a],[b]) => a.localeCompare(b)).map(([day,amount]) => [day,subtotal += amount]);
  return {...localBalances,[online.edition]:series};
}

function cents(value) {
  const text = String(value).trim().replace(/\s/g,"");
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:[,.]\d{1,2})?$/.test(text)) return null;
  const normalized = text.includes(",") ? text.replaceAll(".","").replace(",",".") : (/^\d{1,3}(?:\.\d{3})+$/.test(text) ? text.replaceAll(".","") : text);
  const number = Number(normalized);
  return number > 0 && number <= 1000000 ? Math.round(number * 100) : null;
}
function dateFromText(text) {
  const found = text.match(/\b([0-3]?\d)\s+(december|januari)\b/i);
  if (!found) return "";
  const month = found[2].toLowerCase() === "december";
  return (month ? "2026-12-" : "2027-01-") + found[1].padStart(2,"0");
}
function matchNames(line,players) {
  const parts = line.split(/\s+(?:v|vs\.?|tegen)\s+/i);
  if (parts.length !== 2) return [];
  const find = value => players.find(name => keyText(name) === keyText(value)) || value.trim();
  return parts.map(find);
}
function parseBlock(lines,context,players) {
  const ticket = blankTicket();
  ticket.date = dateFromText(lines.join(" "));
  const headers = lines.find(line => /\b(single|double|treble|combo|combi|accumulator)\b/i.test(line) && amounts(line).length);
  const range = amounts(headers || "");
  ticket.stake = range[0] || "";
  const gross = lines.find(line => /je maakt kans op|mogelijke uitbetaling/i.test(line)) ||
    context.find(line => /je maakt kans op|mogelijke uitbetaling/i.test(line));
  ticket.gross = range[1] || amounts(gross || "")[0] || "";
  const id = lines.join("\n").match(/Bet\s*(?:Id|nummer)\s*[:.]?\s*([A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+){1,2})/i);
  ticket.external = id ? id[1].replace(/\s/g,"") : "";
  const recognized = [];
  for (const [i,line] of lines.entries()) {
    const pair = matchNames(line,players);
    if (!pair.length) continue;
    const market = lines[i-1] || "";
    const selection = lines[i-2] || "";
    const pick = blankPick();
    const isWinner = /^wedstrijd$/i.test(market) && pair.some(name => keyText(name) === keyText(selection));
    const chosen = pair.find(name => keyText(selection).includes(keyText(name)) ||
      (selection.includes(".") && keyText(selection).includes(keyText(name.split(" ").slice(1).join(" ")))));
    pick.for = chosen || (isWinner ? selection : "");
    pick.against = chosen ? pair.find(name => name !== chosen) : "";
    pick.winner = isWinner;
    pick.type = isWinner ? "Wedstrijd" : "Match Specials";
    pick.detail = isWinner ? "Wedstrijd zonder handicap" :
      [selection,/^match specials|^checkout specials$/i.test(market) ? "" : market].filter(Boolean).join(" · ").slice(0,140);
    if (!chosen && !isWinner) pick.detail = (pick.detail + " (" + pair.join(" – ") + ")").slice(0,140);
    const time = (lines[i+1] || "").match(/\b(\d{1,2})[:.]\d{2}\b/);
    if (time) pick.session = Number(time[1]) >= 18 ? "Avond" : "Middag";
    recognized.push(pick);
  }
  const expected = ({single:1,double:2,treble:3})[(headers || "").match(/\b(single|double|treble)\b/i)?.[1]?.toLowerCase()] || 1;
  while (recognized.length < expected) recognized.push(blankPick());
  ticket.picks = recognized;
  return ticket;
}
export function parseReceipt(text,players) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const starts = lines.map((line,index) => ({line,index})).filter(({line}) =>
    /\b(single|double|treble|combo|combi|accumulator)\b/i.test(line) && amounts(line).length);
  if (starts.length <= 1) return [parseBlock(lines,[],players)];
  return starts.map(({index},position) => parseBlock(lines.slice(index,starts[position+1]?.index),[],players));
}
async function imageHash(file) {
  const bytes = await file.arrayBuffer();
  const value = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return Array.from(value,byte => byte.toString(16).padStart(2,"0")).join("");
}
let tesseractLoad;
async function loadOcr() {
  if (globalThis.Tesseract) return globalThis.Tesseract;
  if (!tesseractLoad) tesseractLoad = new Promise((resolve,reject) => {
    const element = document.createElement("script");
    element.src = new URL("vendor/tesseract-6.0.1.min.js",location.href);
    element.onload = () => resolve(globalThis.Tesseract);
    element.onerror = () => { tesseractLoad = null; reject(new Error("Het leesprogramma kon niet starten.")); };
    document.head.append(element);
  });
  return tesseractLoad;
}
function cash(value) { return euro.format((value ?? 0) / 100); }
function option(value,label,current) {
  return '<option value="' + safe(value) + '"' + (current === value ? ' selected' : '') + '>' + safe(label) + '</option>';
}
function input(label,name,value,extra="") {
  return '<label>' + label + '<input name="' + name + '" value="' + safe(value) + '" ' + extra + '></label>';
}
function select(label,name,items,current) {
  return '<label>' + label + '<select name="' + name + '">' + items.map(([value,caption]) => option(value,caption,current)).join("") + '</select></label>';
}
function formPick(pick,i) {
  const label = name => "p" + i + "-" + name;
  return '<fieldset class="receipt-pick"><legend>Selectie ' + (i+1) + '</legend><div class="entry-fields">' +
    select("Type bet",label("type"),[["Wedstrijd","Wedstrijd"],["Match Specials","Match Specials"]],pick.type) +
    input("Selectie of speciale markt",label("detail"),pick.detail,'required maxlength="140" placeholder="Bijv. Wedstrijd zonder handicap"') +
    input("Ingezet op (optioneel)",label("for"),pick.for,'list="entry-players" maxlength="90"') +
    input("Ingezet tegen (optioneel)",label("against"),pick.against,'list="entry-players" maxlength="90"') +
    select("Ronde",label("round"),[["","Onbekend"],...["1e ronde","2e ronde","3e ronde","4e ronde","Kwartfinale","Halve finale","Finale"].map(x=>[x,x])],pick.round) +
    select("Dagdeel",label("session"),[["","Onbekend"],["Middag","Middag"],["Avond","Avond"]],pick.session) +
    select("Uitslag selectie",label("result"),[["open","Open"],["won","Gewonnen"],["lost","Verloren"]],pick.result) +
    '</div><div class="entry-pick-actions"><label class="entry-check"><input type="checkbox" name="' + label("winner") + '"' +
    (pick.winner ? ' checked' : '') + '> Wedstrijdwinnaar automatisch afrekenen</label>' +
    '<button class="text-button" type="button" data-remove-pick="' + i + '">Verwijder selectie</button></div></fieldset>';
}
function bindValues(form,ticket) {
  const values = new FormData(form);
  return {...ticket,date:values.get("date") || "",stake:values.get("stake") || "",gross:values.get("gross") || "",external:values.get("external") || "",
    picks:ticket.picks.map((_,i) => Object.fromEntries(Object.keys(blankPick()).map(field =>
      [field,field === "winner" ? values.has("p"+i+"-"+field) : values.get("p"+i+"-"+field)])))};
}
function normalizedTicket(ticket,players) {
  const stake = cents(ticket.stake), gross = cents(ticket.gross);
  if (stake === null || gross === null || gross < stake) throw new Error("Controleer de inleg en de mogelijke uitbetaling.");
  const byName = new Map(players.map(name => [keyText(name),name]));
  return {...ticket,stake,gross,picks:ticket.picks.map(pick => {
    const result = {...pick};
    for (const role of ["for","against"]) {
      if (!pick[role]?.trim()) { result[role] = ""; continue; }
      const match = byName.get(keyText(pick[role]));
      if (players.length && !match) throw new Error("Kies bij „Ingezet op” of „Ingezet tegen” een speler uit de lijst, of maak het veld leeg.");
      if (match) result[role] = match;
    }
    return result;
  })};
}
function totalsMarkup(online) {
  const metrics = [["Beginsaldo",0],["Gestort",online?.totalDeposits],["Ingezet",online?.invested],["Beschikbaar saldo",online?.balance]];
  return metrics.map(([label,amount],index) => '<div class="metric"><div><strong>' +
    (index && !online ? "—" : cash(amount)) + '</strong><small>' + label + '</small></div></div>').join("");
}
function exportFacts(online, table) {
  const flag = status => ({won:"Ja",lost:"Nee"})[status] || "";
  const decimal = value => value == null ? "" : (value/100).toFixed(2).replace(".",",");
  let sub = 105;
  const rows = table === "FactBets" ?
    [["BetID","SubBetID","BetVoor","BetTegen","Datum","Dagdeel","Ronde","Type Bet Categorie","Type Bet Categorie Detail","BetWon","BetWonCategorie","SubBetWon"],
      ...online.tickets.flatMap(ticket => ticket.picks.map(pick =>
        [ticket.id,++sub,pick.for,pick.against,ticket.date,pick.session,pick.round,pick.type,pick.detail,flag(ticket.result),
          ticket.picks.some(item => item.result === "open") ? "" : ticket.picks.filter(item => item.result === "won").length + "/" + ticket.picks.length,flag(pick.result)]))] :
    [["BetID","Inleg","Te winnen bedrag","Uitbetaald bedrag"],...online.tickets.map(ticket =>
      [ticket.id,decimal(ticket.stake),decimal(ticket.gross),decimal(ticket.payout)])];
  const quote = value => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
  };
  const url = URL.createObjectURL(new Blob(["\uFEFF",rows.map(row => row.map(quote).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const item = document.createElement("a");
  item.href = url;
  item.download = table + "-2026-27.csv";
  item.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

export function mountInput(root,players,onSaved,seed) {
  let online = seed;
  let revision = 0;
  let pending = null;
  let queue = [];
  let active = 0;
  let working = false;
  let depositId = "";
  root.innerHTML = '<div class="entry-layout"><section class="card entry-top"><div class="block-head"><h2>Inleg en bijstorten</h2></div>' +
    '<div class="entry-metrics" aria-label="Saldo">' + totalsMarkup(online) + '</div>' +
    '<p class="fine">Registreer het geld dat de groep inlegt. Een storting werkt het beschikbare saldo bij.</p>' +
    '<form id="entry-deposit" class="entry-fields">' + input("Datum","date",amsterdamDay(),'type="date" required') +
    input("Bedrag (€)","amount","",'inputmode="decimal" required placeholder="0,00"') +
    '<button type="submit" class="entry-primary">Storting vastleggen</button></form><p data-deposit-notice class="entry-notice" role="status"></p>' +
    '<div data-deposits></div></section><section class="card entry-code">' + input("Groepscode","entry-group",codeMemo,
    'type="password" id="entry-group" autocomplete="off" placeholder="Vul de code van de groep in"') + '</section>' +
    '<section class="card"><h2>Screenshot toevoegen</h2><p class="fine">Selecteer screenshots van geplaatste tickets. Controleer de uitgelezen gegevens vóór opslag.</p>' +
    '<div class="entry-upload"><label>Afbeeldingen<input type="file" id="entry-file" multiple accept="image/png,image/jpeg,image/webp,image/bmp"></label>' +
    '<button type="button" class="text-button" id="entry-manual">Ticket handmatig invoeren</button></div>' +
    '<p class="entry-notice" data-receipt-notice role="status"></p><div id="entry-review"></div><div class="entry-actions" data-facts hidden>' +
    '<button class="text-button" type="button" data-export="FactBets">FactBets exporteren</button>' +
    '<button class="text-button" type="button" data-export="FactSaldo">FactSaldo exporteren</button></div></section></div>' +
    '<datalist id="entry-players">' + players.map(name => '<option value="' + safe(name) + '"></option>').join("") + '</datalist>';
  const review = root.querySelector("#entry-review");
  const receiptNotice = root.querySelector("[data-receipt-notice]");
  const depositNotice = root.querySelector("[data-deposit-notice]");
  const files = root.querySelector("#entry-file");
  const say = (element, text, kind="") => { element.textContent=text; element.dataset.kind=kind; };

  function showOnline() {
    root.querySelector(".entry-metrics").innerHTML = totalsMarkup(online);
    root.querySelector("[data-facts]").hidden = !online?.tickets.length;
    const latest = online?.deposits?.slice(-5).reverse() || [];
    root.querySelector("[data-deposits]").innerHTML = latest.length ? '<h3>Laatste stortingen</h3><ul class="entry-deposits">' +
      latest.map(item => '<li><time datetime="' + safe(item.date) + '">' + safe(item.date.split("-").reverse().join("-")) +
      '</time><strong>' + cash(item.amount) + '</strong></li>').join("") + '</ul>' : "";
  }
  async function refreshEntry() {
    online = await readOnlineInput();
    showOnline();
    onSaved(online);
  }
  function showReview() {
    pending = null;
    if (!queue.length) { review.innerHTML = ""; return; }
    const item = queue[active];
    const ticket = item.ticket;
    review.innerHTML = '<form id="entry-ticket"><h3>Controleer ticket ' + (active+1) + ' van ' + queue.length + '</h3>' +
      '<div class="entry-fields">' + input("Wedstrijddatum","date",ticket.date,'type="date" min="2026-12-11" max="2027-01-03" required') +
      input("Inleg (€)","stake",ticket.stake,'inputmode="decimal" required') + input("Mogelijke uitbetaling (€)","gross",ticket.gross,'inputmode="decimal" required') +
      input("TOTO-ticketnummer (optioneel)","external",ticket.external,'maxlength="40"') + '</div>' +
      ticket.picks.map(formPick).join("") + '<button type="button" class="text-button" data-add-pick>Voeg selectie toe</button>' +
      (item.text ? '<details class="entry-reading"><summary>Uitgelezen tekst bekijken</summary><pre>' + safe(item.text) + '</pre></details>' : '') +
      '<div class="entry-actions"><button type="submit" class="entry-primary">Controleer invoer en dubbelen</button>' +
      '<button type="button" class="text-button" data-skip-ticket>' + (queue.length > 1 ? "Sla dit ticket over" : "Verwijder concept") +
      '</button></div><div id="entry-confirm"></div></form>';
  }
  function next() {
    queue.splice(active,1);
    active = Math.min(active,Math.max(0,queue.length-1));
    showReview();
  }
  function requireCode() {
    if (!codeMemo.trim()) {
      root.querySelector("#entry-group").focus();
      throw new Error("Vul eerst de groepscode in.");
    }
  }
  async function extract(selected) {
    if (!selected.length || working) return;
    if (queue.length) {
      say(receiptNotice,"Rond de huidige tickets eerst af of verwijder de concepten.","error");
      return;
    }
    const valid = selected.filter(file => /^image\/(png|jpeg|webp|bmp)$/.test(file.type) && file.size <= 12000000);
    if (!valid.length || valid.length !== selected.length || selected.length > 12) {
      say(receiptNotice,"Kies maximaal twaalf PNG-, JPEG-, WebP- of BMP-bestanden van maximaal 12 MB per bestand.","error");
      return;
    }
    working = true;
    const workerOptions = {
      workerPath:new URL("vendor/tesseract-6.0.1.worker.min.js",location.href).href,
      logger:event => { if (event.status === "recognizing text") say(receiptNotice,"Screenshot lezen · " + Math.round(100*event.progress) + "%"); }
    };
    let engine;
    let unreadable = 0;
    try {
      say(receiptNotice,"Leesprogramma starten…");
      const library = await loadOcr();
      engine = await library.createWorker("eng",1,workerOptions);
    } catch { /* The same files remain available for corrected manual entry. */ }
    try {
      for (const file of valid) {
        const hash = await imageHash(file);
        let text = "";
        try { if (engine) text = (await engine.recognize(file)).data.text; } catch { /* Show an editable blank ticket. */ }
        if (!text.trim()) unreadable++;
        parseReceipt(text,players).forEach((ticket,index) => queue.push({ticket:{...ticket,imageKey:hash+":"+index},text}));
      }
      active = 0;
      showReview();
      say(receiptNotice,unreadable ? "Een of meer screenshots konden niet automatisch worden gelezen. Vul de velden zelf in." :
        queue.length + (queue.length === 1 ? " ticket klaar voor controle." : " tickets klaar voor controle."),unreadable ? "error" : "success");
    } catch {
      say(receiptNotice,"De afbeelding kon niet worden verwerkt. Probeer opnieuw of voer het ticket handmatig in.","error");
    } finally {
      if (engine) await engine.terminate();
      working = false;
      files.value = "";
    }
  }

  root.addEventListener("input",event => {
    if (event.target.id === "entry-group") codeMemo = event.target.value.trim();
    if (event.target.closest("#entry-ticket") || event.target.id === "entry-group") {
      revision++;
      pending = null;
      const area = root.querySelector("#entry-confirm");
      if (area) area.innerHTML = "";
    }
    if (event.target.closest("#entry-deposit")) depositId = "";
  });
  root.addEventListener("change",event => {
    if (event.target === files) extract([...files.files]);
  });
  root.addEventListener("online-input",event => {
    online = event.detail;
    showOnline();
  });
  root.addEventListener("submit",async event => {
    if (!["entry-deposit","entry-ticket"].includes(event.target.id)) return;
    event.preventDefault();
    const form = event.target;
    const isDeposit = form.id === "entry-deposit";
    const notice = isDeposit ? depositNotice : receiptNotice;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      requireCode();
      if (isDeposit) {
        const data = new FormData(form);
        const amount = cents(data.get("amount"));
        if (amount === null) throw new Error("Vul een geldig stortingsbedrag in.");
        depositId ||= crypto.randomUUID();
        await request("/api/deposits",{id:depositId,date:data.get("date"),amount});
        depositId = "";
        form.elements.amount.value = "";
        say(notice,"Storting vastgelegd.","success");
        try { await refreshEntry(); } catch { say(notice,"Storting vastgelegd. Ververs de pagina om het saldo te laden.","success"); }
      } else {
        const stamp = revision;
        const item = queue[active];
        item.ticket = bindValues(form,item.ticket);
        const ticket = normalizedTicket(item.ticket,players);
        const answer = await request("/api/check",{ticket});
        if (stamp !== revision || queue[active] !== item) return;
        pending = {ticket,mode:answer.duplicate ? "settle" : "new"};
        const other = answer.duplicate;
        say(notice,other ? "Dit lijkt op bestaand ticket " + other.id + ". Er wordt geen tweede ticket toegevoegd." :
          "Inhoud gecontroleerd. De controle heeft geen bestaand ticket gevonden.","success");
        const confirm = review.querySelector("#entry-confirm");
        confirm.innerHTML = other && !other.canUpdate ? "" :
          '<button class="entry-primary" type="button" data-save-ticket>' + (other ? "Uitslagen bij bestaand ticket opslaan" : "Ticket opslaan") + '</button>';
        if (other && !other.canUpdate) pending = null;
      }
    } catch (error) {
      say(notice,error.message || "De invoer kon niet worden verwerkt.","error");
    } finally { button.disabled = false; }
  });
  root.addEventListener("click",async event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.export && online?.tickets.length) {
      exportFacts(online,button.dataset.export);
      return;
    }
    if (button.id === "entry-manual") {
      if (queue.length || working) return;
      queue.push({ticket:blankTicket()});
      active = 0;
      showReview();
      return;
    }
    if (button.hasAttribute("data-skip-ticket")) { next(); return; }
    if (button.hasAttribute("data-add-pick") || button.hasAttribute("data-remove-pick")) {
      const current = queue[active];
      current.ticket = bindValues(review.querySelector("form"),current.ticket);
      if (button.hasAttribute("data-add-pick") && current.ticket.picks.length < 20) current.ticket.picks.push(blankPick());
      if (button.hasAttribute("data-remove-pick") && current.ticket.picks.length > 1) current.ticket.picks.splice(Number(button.dataset.removePick),1);
      showReview();
      return;
    }
    if (!button.hasAttribute("data-save-ticket") || !pending) return;
    button.disabled = true;
    try {
      requireCode();
      const saved = await request("/api/tickets",pending);
      if (!saved.saved) {
        say(receiptNotice,"Dit ticket is intussen toegevoegd. Er is geen tweede regel opgeslagen.","error");
        return;
      }
      say(receiptNotice,(saved.updated ? "Uitslagen bijgewerkt bij ticket " : "Ticket opgeslagen als ") + saved.id + ".","success");
      next();
      try { await refreshEntry(); } catch { say(receiptNotice,"Ticket opgeslagen. Ververs de pagina om de cijfers te laden.","success"); }
    } catch (error) {
      say(receiptNotice,error.message || "Het ticket kon niet worden opgeslagen.","error");
    } finally { button.disabled = false; }
  });
  showOnline();
  if (!online) refreshEntry().catch(() => say(depositNotice,"De online opslag is momenteel niet bereikbaar.","error"));
}
