import { currentEdition, onlineBalance } from "./balance-chart.js";

const onlineBase = "https://dbdi-wk-darts-invoer.mark-tijms.chatgpt.site";
const euro = new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR"});
const setHandicapMarket = "Wedstrijd met sethandicap";
const lineMarkets = new Set(["Aantal 180's - Over","Aantal 180's - Under","Totaal aantal sets over","180's Match Bet Handicap"]);
const checkoutMarket = "Checkouts 100+ per wedstrijd";
const matchScore = "Correct Score (Sets)";
function scoresFor(pick) {
  const target = pick.detail === matchScore ? [3,3,4,4,5,6,7][["1e ronde","2e ronde","3e ronde","4e ronde","Kwartfinale","Halve finale","Finale"].indexOf(pick.round)] : 3;
  return Array.from({length:target || 0},(_,i)=>[target+"-"+i,i+"-"+target]).flat();
}
const scoreMarket = "Set 2 Correct Score";
const countMarkets = new Set(["Aantal 180's - Over","Aantal 180's - Under"]);
const session180Market = "Aantal 180 op hele avond";
const amsterdamDay = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam"}).format(new Date());
const safe = value => String(value ?? "").replace(/[&<>"']/g,char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const amounts = line => Array.from(line.matchAll(/€\s*([\d.]+[,.]\d{2})/g),match => match[1]);
const blankPick = () => ({detail:"",for:"",against:"",round:"",session:"",result:"open",source:""});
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
  if (online?.edition !== currentEdition || !Array.isArray(online.tickets) || !Array.isArray(online.deposits)) return localBalances;
  const totals = {tickets:online.tickets.length,selections:0,won:0,lost:0,open:0};
  const players = dashboard.analytics.players;
  const roster = new Map(Object.keys(players).map(name => [keyText(name),name]));
  dashboard.analytics.editions[online.edition] = {
    start:"2026-12-11",
    tickets:online.tickets.map(ticket => {
      totals[ticket.result]++;
      totals.selections += ticket.picks.length;
      const picks = ticket.picks.map(pick => {
        const adjusted = {...pick};
        for (const role of ["for","against"]) {
          if (!pick[role]) continue;
          if (pick[role] === "Sessie Bet") { adjusted[role] = ""; continue; }
          adjusted[role] = roster.get(keyText(pick[role])) || pick[role];
          if (!Object.hasOwn(players,adjusted[role])) Object.defineProperty(players,adjusted[role],{value:"Onbekend land of gebied",enumerable:true,configurable:true});
        }
        return adjusted;
      });
      return {depositId:ticket.depositId,date:ticket.date,result:ticket.result,picks};
    })
  };
  dashboard.pool[online.edition] = totals;
  return {...localBalances,[online.edition]:onlineBalance(online)};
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
function nameAliases(name) {
  const [first, ...others] = name.split(/\s+/);
  const family = others.join(" ");
  return [name,family,first[0] + " " + family].filter(value => keyText(value).length >= 4).map(keyText);
}
function recognizedPlayer(value,players) {
  const key = keyText(value);
  const exact = players.find(name => keyText(name) === key);
  if (exact) return exact;
  const matches = players.filter(name => nameAliases(name).includes(key));
  return matches.length === 1 ? matches[0] : "";
}
function matchNames(line,players) {
  const parts = line.replace(/^\s*\(|\)\s*$/g,"").split(/\s+(?:v|vs\.?|tegen)\s+/i);
  if (parts.length !== 2) return [];
  const match = parts.map(value => recognizedPlayer(value,players));
  return match[0] && match[1] && match[0] !== match[1] ? match : [];
}
function mentionedPlayer(text,players) {
  const padded = " " + text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\d]+/gu," ").trim() + " ";
  const tokens = padded.trim().split(" ");
  const hits = new Set();
  for (let first=0; first<tokens.length; first++) {
    for (let size=1; size<=5 && first+size<=tokens.length; size++) {
      const name = recognizedPlayer(tokens.slice(first,first+size).join(" "),players);
      if (name) hits.add(name);
    }
  }
  return hits.size === 1 ? [...hits][0] : "";
}
function classify(selection,market,catalog) {
  const text = (selection + " " + market).toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
  const exact = catalog.markets.find(entry => [selection,market,text].some(value => keyText(value) === keyText(entry.detail)));
  if (exact) return exact.detail;
  const both = /beide spelers|both players/.test(text);
  const rules = [
    [/elke set.*elke wedstr|elke wedstr.*elke set/, "180 in elke set van elke wedstrijd"],
    [/(alle spelers|each player).*checkout|alle spelers.*uitgooi/, "Alle spelers checkout 100+"],
    [/\d+.*checkout.*100.*(?:per|elke|iedere) wedstr/, checkoutMarket],
    [/(hele avond|hele sessie).*180|180.*(hele avond|hele sessie)|meeste 180.*(?:van|in) de sessie/, session180Market],
    [/\b2 of meer bullseye uitgooien in de wedstrijd\b(?!\s*:\s*nee)/, "2 of meer bullseye uitgooien in de wedstrijd"],
    [/9[- ]?dart/, "9-dart finish in partij"],
    [/\b170\b.*(?:uitgooi|checkout|finish)/, "170 uitgooi in de partij"],
    [/hoogste uitgooi.*meeste 180/, /wint|winst/.test(text) ? "Winst, hoogste uitgooi en meeste 180ers" : "Hoogste uitgooi en meeste 180ers"],
    [/180.*handicap|handicap.*180/, "180's Match Bet Handicap"],
    [/handicap winnaar|winner handicap|sethandicap/, setHandicapMarket],
    [/180.*(?:elke set|iedere set)|(?:elke set|iedere set).*180/, both ? "Beide spelers min. 1 180'er in elke set" : "Min. 1 180'er in elke set"],
    [/set 2.*correct score|correct score.*set 2/, "Set 2 Correct Score"],
    [/correct score.*sets/, matchScore],
    [/totaal aantal sets|aantal sets.*over|total sets/, /^over\b|meer dan/.test(text) ? "Totaal aantal sets over" : ""],
    [/180.*(?:over\/under|aantal|total)|(?:aantal|total).*180/, /^under\b|minder dan/.test(text) ? "Aantal 180's - Under" : /^over\b|meer dan/.test(text) ? "Aantal 180's - Over" : ""],
    [/180.*draw no bet/, "Meeste 180's - Draw No Bet"],
    [/180.*match bet|meeste 180/, "180's Match Bet"],
    [/\b120\b.*(?:of hoger|\+)|uitgooi.*\b120\b/, both ? "Beide spelers min. 1 uitgooi van 120 of hoger" : ""],
    [/100|100\+/, both && /meer dan 1|min(?:imaal|\.)?\s*2/.test(text) ? "Beide spelers min. 2 uitgooien van 100 of hoger" :
      both && /finish|uitgooi|checkout/.test(text) ? "Beide spelers min. 1 finish boven 100" :
      /3 of meer|min(?:imaal|\.)?\s*3|3\+/.test(text) ? "Min. 3 uitgooien van 100 of hoger" :
      /1 of meer|(?:minimaal|ten minste) (?:1|een)/.test(text) ? "1 of meer uitgooi 100 of hoger" : ""]
  ];
  const detail = rules.find(([pattern]) => pattern.test(text))?.[1] || "";
  return catalog.markets.some(entry => entry.detail === detail) ? detail : "";
}
function parseBlock(lines,catalog) {
  const {players,fixtures} = catalog;
  const ticket = blankTicket();
  ticket.date = dateFromText(lines.join(" "));
  const headers = lines.find(line => /\b(single|double|treble|\d{1,2}[- ]fold|combo|combi|accumulator)\b/i.test(line) && amounts(line).length);
  const range = amounts(headers || "");
  ticket.stake = range[0] || "";
  const gross = lines.find(line => /je maakt kans op|mogelijke uitbetaling/i.test(line));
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
    const chosen = mentionedPlayer(selection,pair) || mentionedPlayer(market,pair);
    const isWinner = /^(wedstrijd|winnaar(?: - vroege uitbetaling)?)$/i.test(market) && !!chosen;
    pick.detail = /^\d+\+ checkouts? van 100/i.test(selection) ? checkoutMarket : isWinner ? "Wedstrijd zonder handicap" : classify(selection,market,catalog);
    if (pick.detail===checkoutMarket) {pick.checkoutScope="match";pick.line=selection.match(/(\d+)\+.*checkout/i)?.[1]||"";}
    else if (catalog.markets.find(entry => entry.detail === pick.detail)?.scopes.includes("session")) pick.detail = "";
    if (pick.detail === setHandicapMarket) {
      pick.handicap = (market + " " + selection).match(/[+\-−]\s*\d+[.,]5\b/)?.[0].replace(/[−\s]/g,character => character === "−" ? "-" : "") || "";
    }
    if (lineMarkets.has(pick.detail)) {
      const pattern = pick.detail === "180's Match Bet Handicap" ? /[+−-]\s*\d+(?:[.,]\d+)?\s*$/ : /\b(?:over|under)\s+(\d+(?:[.,]\d+)?)\s*$/i;
      const parsed = selection.match(pattern);
      pick.line = (parsed?.[1] || parsed?.[0] || "").replace(/\s/g,"").replace("−","-");
    }
    if (countMarkets.has(pick.detail)) {
      pick.statScope = mentionedPlayer(market,pair) ? "player" : /^aantal\s+180/i.test(market) ? "match" : "";
    }
    if ([scoreMarket,matchScore].includes(pick.detail)) pick.setScore = selection.match(/\b[0-7]\s*[-–]\s*[0-7]\s*$/)?.[0].replace(/\s/g,"").replace("–","-") || "";
    if (chosen || !isWinner) {
      pick.for = chosen || pair[0];
      pick.against = pair.find(name => name !== pick.for);
    }
    if (fixtures.some(fixture => pair.every(name => fixture.includes(name)))) pick.round = "1e ronde";
    pick.source = [selection,market].filter(Boolean).join(" · ").slice(0,180);
    const time = (lines[i+1] || "").match(/\b(\d{1,2})[:.]\d{2}\b/);
    if (time) pick.session = Number(time[1]) >= 18 ? "Avond" : "Middag";
    recognized.push(pick);
  }
  if (!recognized.length) {
    const footer = /(?:sluiten|uitbetalen|bet id|maximaal te winnen|succesvol geplaatst|je maakt kans op|vandaag)/i;
    const candidates = lines.filter(line => !footer.test(line) && !amounts(line).length && !/^match specials|^checkout specials$/i.test(line));
    for (const [i,line] of candidates.entries()) {
      const detail = classify(line,"",catalog);
      if (!detail) continue;
      const market = catalog.markets.find(entry => entry.detail === detail);
      if (market.scopes.includes("session")) {
        const timeLine = lines.find(text => /(?:^vandaag|wk darts).*\d{1,2}[:.]\d{2}\b/i.test(text));
        const time = (timeLine || lines.join(" ")).match(/\b(\d{1,2})[:.]\d{2}\b/);
        const session = /avond/i.test(lines.join(" ")) || (time && Number(time[1]) >= 18) ? "Avond" : time ? "Middag" : "";
        const most180sPlayer = detail === session180Market && /meeste 180/i.test(line) ? mentionedPlayer(line,players) : "";
        recognized.push({...blankPick(),detail,session,most180sPlayer,line:detail === checkoutMarket ? line.match(/(\d+)\s*\+?\s*checkouts?/i)?.[1] : undefined,source:line.slice(0,160)});
      } else {
        const sides = line.match(/^(.*?)\s*\(\s*vs\.?\s+([^)]*)\)/i);
        const other = sides && recognizedPlayer(sides[2],players);
        const player = other && mentionedPlayer(sides[1] + " " + candidates.slice(i+1,i+3).join(" "),players.filter(name => name !== other));
        if (player && other) recognized.push({...blankPick(),detail,for:player,against:other,source:line.slice(0,160)});
        else recognized.push({...blankPick(),detail,source:line.slice(0,160)});
      }
    }
  }
  const expected = Math.min(20,Number(headers?.match(/\b(\d{1,2})[- ]fold/i)?.[1])) || ({single:1,double:2,treble:3})[(headers || "").match(/\b(single|double|treble)\b/i)?.[1]?.toLowerCase()] || 1;
  while (recognized.length < expected) recognized.push(blankPick());
  ticket.picks = recognized;
  return ticket;
}
export function parseReceipt(text,catalog) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const starts = lines.map((line,index) => ({line,index})).filter(({line}) =>
    /\b(single|double|treble|\d{1,2}[- ]fold|combo|combi|accumulator)\b/i.test(line) && amounts(line).length);
  if (starts.length <= 1) return [parseBlock(lines,catalog)];
  return starts.map(({index},position) => parseBlock(lines.slice(index,starts[position+1]?.index),catalog));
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
function select(label,name,items,current,required=false) {
  return '<label>' + label + '<select name="' + name + '"' + (required ? " required" : "") + '>' +
    items.map(([value,caption]) => option(value,caption,current)).join("") + '</select></label>';
}
function formPick(pick,i,catalog) {
  const label = name => "p" + i + "-" + name;
  const market = catalog.markets.find(entry => entry.detail === pick.detail);
  const sessionMarket = pick.detail === checkoutMarket ? pick.checkoutScope !== "match" : market?.scopes.length === 1 && market.scopes[0] === "session";
  const types = ["Wedstrijd","Match Specials"];
  const scopes = [["match","Bij een wedstrijd"],["session","Over een hele sessie"]];
  const categories = types.map(type => scopes.map(([key,caption]) => {
    const options = catalog.markets.filter(entry => entry.type === type && entry.scopes.includes(key) && (entry.detail!==checkoutMarket || key==="session"));
    return options.length ? '<optgroup label="' + safe(type + (type === "Match Specials" ? " · " + caption : "")) + '">' +
      options.map(entry => option(entry.detail,entry.detail,pick.detail)).join("") + '</optgroup>' : "";
  }).join("")).join("");
  const availableOpponents = pick.round === "1e ronde" && pick.for ?
    catalog.fixtures.find(pair => pair.includes(pick.for))?.filter(name => name !== pick.for) || [] :
    catalog.players.filter(name => name !== pick.for);
  const choose = list => [["","Kies een speler"],...list.map(name => [name,name])];
  const playerFields = sessionMarket ? '<p class="fine entry-session-note">Hele sessie. Kies het dagdeel.</p>' :
    select("Ingezet op (speler)",label("for"),choose(catalog.players),pick.for,true) +
    select("Ingezet tegen (tegenstander)",label("against"),choose(availableOpponents),pick.against,true);
  return '<fieldset class="receipt-pick"><legend>Selectie ' + (i+1) + '</legend><div class="entry-fields">' +
    '<label class="entry-category">Bettype<select name="' + label("detail") + '" required>' +
    option("","Kies een bestaand bettype",pick.detail) + categories + '</select></label>' + (pick.detail===checkoutMarket ? select("Checkouts tellen",label("checkoutScope"),[["session","Elke wedstrijd van de sessie"],["match","Eén wedstrijd"]],pick.checkoutScope||"session",true):"") + playerFields +
    (pick.detail === checkoutMarket ? input("Minimum 100+ per wedstrijd",label("line"),pick.line ?? "",'required inputmode="numeric"') : "") +
    (pick.detail === session180Market ? select("Speler met meeste 180’ers",label("most180sPlayer"),
      [["","Geen speler gekozen"],...catalog.players.filter(name => name !== catalog.sessionPlayer).map(name => [name,name])],pick.most180sPlayer) : "") +
    (pick.detail === setHandicapMarket ? input("Sethandicap",label("handicap"),pick.handicap,'required inputmode="decimal" placeholder="-2,5"') : "") +
    (lineMarkets.has(pick.detail) ? input(pick.detail === "180's Match Bet Handicap" ? "180-handicap" : "Grens",label("line"),pick.line ?? "",'required inputmode="decimal"') : "") +
    (countMarkets.has(pick.detail) ? select("180’s tellen voor",label("statScope"),
      [["","Kies een totaal"],["match","Beide spelers samen"],["player","Gekozen speler"]],pick.statScope,true) : "") +
    ([scoreMarket,matchScore].includes(pick.detail) ? select(pick.detail === matchScore ? "Eindstand in sets (kies eerst ronde)" : "Stand in set 2",label("setScore"),
      [["","Kies een setstand"],...scoresFor(pick).map(score => [score,score])],pick.setScore,true) : "") +
    select("Ronde",label("round"),[["","Onbekend"],...["1e ronde","2e ronde","3e ronde","4e ronde","Kwartfinale","Halve finale","Finale"].map(x=>[x,x])],pick.round) +
    select("Dagdeel",label("session"),[["",sessionMarket ? "Kies een dagdeel" : "Onbekend"],["Middag","Middag"],["Avond","Avond"]],pick.session,sessionMarket) +
    select("Uitslag selectie",label("result"),[["open","Open"],["won","Gewonnen"],["lost","Verloren"]],pick.result) +
    '</div>' + (pick.source ? '<p class="fine">Uit het screenshot · ' + safe(pick.source) + '</p>' : '') + '<div class="entry-pick-actions">' +
    '<button class="text-button" type="button" data-remove-pick="' + i + '">Verwijder selectie</button></div></fieldset>';
}
function bindValues(form,ticket) {
  const values = new FormData(form);
  return {...ticket,date:values.get("date") || "",stake:values.get("stake") || "",gross:values.get("gross") || "",external:values.get("external") || "",
    picks:ticket.picks.map((pick,i) => ({...pick,...Object.fromEntries(["detail","checkoutScope","for","against","round","session","result","handicap","most180sPlayer","line","setScore","statScope"].map(field =>
      [field,values.get("p"+i+"-"+field) || ""]))}))};
}
function normalizedTicket(ticket,catalog) {
  const stake = cents(ticket.stake), gross = cents(ticket.gross);
  if (stake === null || gross === null || gross < stake) throw new Error("Controleer de inleg en de mogelijke uitbetaling.");
  return {...ticket,stake,gross,picks:ticket.picks.map(({source,handicap,most180sPlayer,line,setScore,statScope,...pick},index) => {
    const market = catalog.markets.find(entry => entry.detail === pick.detail);
    if (!market) throw new Error("Kies een bestaand bettype bij selectie " + (index+1) + ".");
    const scope = pick.detail===checkoutMarket ? pick.checkoutScope || "session" : market.scopes.length === 1 ? market.scopes[0] : pick.for || pick.against ? "match" : "session";
    if (scope === "session") {
      if (!pick.session) throw new Error("Kies het dagdeel bij selectie " + (index+1) + ".");
      if (pick.detail === checkoutMarket && (!Number.isSafeInteger(Number(line)) || Number(line)<1)) throw new Error("Vul het minimum per wedstrijd in.");
      return {...pick,type:market.type,scope,for:"",against:"",
        ...(pick.detail === checkoutMarket ? {line:Number(line)} : {}),
        ...(pick.detail === session180Market && most180sPlayer ? {most180sPlayer} : {})};
    }
    if (pick.for === pick.against || !catalog.players.includes(pick.for) || !catalog.players.includes(pick.against)) {
      throw new Error("Kies twee verschillende spelers uit de lijst bij selectie " + (index+1) + ".");
    }
    if (pick.detail===checkoutMarket) { if(!Number.isSafeInteger(Number(line))||Number(line)<1) throw new Error("Vul het minimum per wedstrijd in."); return {...pick,type:market.type,scope,line:Number(line)}; }
    if (pick.detail === setHandicapMarket) {
      const twice = Number(String(handicap || "").trim().replace(",",".")) * 2;
      if (!Number.isInteger(twice) || Math.abs(twice) > 13 || twice % 2 === 0) {
        throw new Error("Vul een sethandicap in op een halve set bij selectie " + (index+1) + ".");
      }
      return {...pick,type:market.type,scope,handicap:twice/2};
    }
    if (lineMarkets.has(pick.detail)) {
      const value = Number(String(line || "").trim().replace(",","."));
      if (!String(line || "").trim() || !Number.isInteger(value * 2) || Math.abs(value) > 200 ||
          (pick.detail !== "180's Match Bet Handicap" && value < 0)) {
        throw new Error("Controleer de grens of handicap bij selectie " + (index+1) + ".");
      }
      if (countMarkets.has(pick.detail)) {
        if (!["match","player"].includes(statScope)) throw new Error("Kies voor wie de 180’s tellen bij selectie " + (index+1) + ".");
        return {...pick,type:market.type,scope,line:value,statScope};
      }
      return {...pick,type:market.type,scope,line:value};
    }
    if ([scoreMarket,matchScore].includes(pick.detail)) {
      if (!scoresFor(pick).includes(setScore)) throw new Error("Kies de setstand bij selectie " + (index+1) + ".");
      return {...pick,type:market.type,scope,setScore};
    }
    return {...pick,type:market.type,scope};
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
  const rows = table === "FactDeposits" ? [["DepositID","Editie","PotNumber","Datum","ParticipantCount","Bedrag","Inleg p.p."],...online.deposits.map(d=>[d.id,online.edition,d.potNumber,d.date,d.participantCount,decimal(d.amount),decimal(d.amount/d.participantCount)])] : table === "FactBets" ?
    [["BetID","SubBetID","BetVoor","BetTegen","Datum","Dagdeel","Ronde","Type Bet Categorie","Type Bet Categorie Detail","BetWon","BetWonCategorie","SubBetWon","Grens","Sethandicap","Exacte setstand","Sessievoorspelling","Totaal voor"],
      ...online.tickets.flatMap(ticket => ticket.picks.map(pick =>
        [ticket.id,++sub,pick.for,pick.against,ticket.date,pick.session,pick.round,pick.type,pick.detail,flag(ticket.result),
          ticket.picks.some(item => item.result === "open") ? "" : ticket.picks.filter(item => item.result === "won").length + "/" + ticket.picks.length,flag(pick.result),
          String(pick.line ?? "").replace(".",","),pick.handicap,pick.setScore,pick.most180sPlayer || pick.selectedPlayers?.join(", "),pick.statScope]))] :
    [["BetID","Inleg","Te winnen bedrag","Uitbetaald bedrag","DepositID","Datum","Deelnemers","Inzet p.p.","Uitbetaald p.p."],...online.tickets.map(ticket => { const count=online.deposits.find(d=>d.id===ticket.depositId).participantCount; return [ticket.id,decimal(ticket.stake),decimal(ticket.gross),decimal(ticket.payout),ticket.depositId,ticket.date,count,decimal(ticket.stake/count),ticket.payout==null?"":decimal(ticket.payout/count)]})];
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

export function mountInput(root,catalog,onSaved,seed) {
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
    input("Aantal deelnemers","participantCount","","type=number min=1 step=1 required") + input("Totale inleg (€)","amount","",'inputmode="decimal" required placeholder="0,00"') +
    '<button type="submit" class="entry-primary">Nieuwe pot starten</button></form><p data-deposit-notice class="entry-notice" role="status"></p>' +
    '<div data-deposits></div></section><section class="card entry-code">' + input("Groepscode","entry-group",codeMemo,
    'type="password" id="entry-group" autocomplete="off" placeholder="Vul de code van de groep in"') + '</section>' +
    '<section class="card"><h2>Screenshot toevoegen</h2><p class="fine">Selecteer screenshots van geplaatste tickets. Controleer de uitgelezen gegevens vóór opslag.</p>' +
    '<div class="entry-upload"><label>Afbeeldingen<input type="file" id="entry-file" multiple accept="image/png,image/jpeg,image/webp,image/bmp"></label>' +
    '<button type="button" class="text-button" id="entry-manual">Ticket handmatig invoeren</button></div>' +
    '<p class="entry-notice" data-receipt-notice role="status"></p><div id="entry-review"></div><div class="entry-actions" data-facts hidden>' +
    '<button class="text-button" type="button" data-export="FactBets">FactBets exporteren</button>' +
    '<button class="text-button" type="button" data-export="FactSaldo">FactSaldo exporteren</button><button type="button" class="text-button" data-export="FactDeposits">FactDeposits exporteren</button></div>' +
    '<div data-session-predictions></div></section></div>';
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
      '</time> Pot ' + item.potNumber + ' · ' + item.participantCount + ' deelnemers · ' + cash(item.amount/item.participantCount) + ' p.p.<strong>' + cash(item.amount) + '</strong></li>').join("") + '</ul>' : "";
    const predictions = (online?.tickets || []).slice().reverse().flatMap(ticket => ticket.picks
      .filter(pick => pick.most180sPlayer || pick.selectedPlayers).map(pick => '<li><strong>' + safe(pick.most180sPlayer || pick.selectedPlayers.join(", ")) +
        (pick.selectedPlayers?' · ieder minimaal één 100+ finish':' gooit de meeste 180’ers van de sessie') + '</strong> <span class="fine">(ticket ' + safe(ticket.id) + ')</span></li>'));
    root.querySelector("[data-session-predictions]").innerHTML = predictions.length ?
      '<h3>Opgeslagen sessievoorspellingen</h3><ul>' + predictions.join("") + '</ul>' : "";
    const details = (online?.tickets || []).slice().reverse().flatMap(ticket => ticket.picks
      .filter(pick => pick.line != null || pick.setScore).map(pick => '<li>' + safe(pick.for) + ' – ' + safe(pick.against) +
        ' · ' + safe(pick.detail) + ' <strong>' + safe(pick.setScore || (pick.detail === checkoutMarket ? "minimaal " : "") + String(pick.line).replace(".",",")) +
        '</strong>' + (pick.statScope === "match" ? ' voor beide spelers samen' : pick.statScope === "player" ? ' voor ' + safe(pick.for) : '') +
        ' <span class="fine">(ticket ' + safe(ticket.id) + ')</span></li>'));
    if (details.length) root.querySelector("[data-session-predictions]").insertAdjacentHTML("beforeend",
      '<h3>Opgeslagen grenzen en setstanden</h3><ul>' + details.join("") + '</ul>');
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
      ticket.picks.map((pick,index) => formPick(pick,index,catalog)).join("") + '<button type="button" class="text-button" data-add-pick>Voeg selectie toe</button>' +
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
        parseReceipt(text,catalog).forEach((ticket,index) => queue.push({ticket:{...ticket,imageKey:hash+":"+index},text}));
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
    if (event.target === files) {
      void extract([...files.files]);
      return;
    }
    const changed = event.target.name?.match(/^p(\d+)-(detail|for|round|checkoutScope)$/);
    if (!changed) return;
    const [field,index,key] = changed;
    const current = queue[active];
    current.ticket = bindValues(review.querySelector("form"),current.ticket);
    const pick = current.ticket.picks[Number(index)];
    if (pick.round === "1e ronde" && pick.for && (key === "for" || key === "round")) {
      pick.against = catalog.fixtures.find(pair => pair.includes(pick.for))?.find(name => name !== pick.for) || "";
    } else if (pick.for === pick.against) {
      pick.against = "";
    }
    showReview();
    review.querySelector('[name="' + field + '"]')?.focus({preventScroll:true});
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
        await request("/api/deposits",{id:depositId,date:data.get("date"),amount,participantCount:Number(data.get("participantCount"))});
        depositId = "";
        form.elements.amount.value = "";
        say(notice,"Storting vastgelegd.","success");
        try { await refreshEntry(); } catch { say(notice,"Storting vastgelegd. Ververs de pagina om het saldo te laden.","success"); }
      } else {
        const stamp = revision;
        const item = queue[active];
        item.ticket = bindValues(form,item.ticket);
        const ticket = normalizedTicket(item.ticket,catalog);
        const answer = await request("/api/check",{ticket});
        if (stamp !== revision || queue[active] !== item) return;
        pending = {ticket,mode:answer.duplicate ? "settle" : "new"};
        const other = answer.duplicate;
        say(notice,other ? "Dit lijkt op bestaand ticket " + other.id + ". Er wordt geen tweede ticket toegevoegd." :
          "Inhoud gecontroleerd. De controle heeft geen bestaand ticket gevonden.","success");
        const confirm = review.querySelector("#entry-confirm");
        confirm.innerHTML = other && !other.canUpdate ? "" :
          '<button class="entry-primary" type="button" data-save-ticket>' + (other ? "Bestaand ticket bijwerken" : "Ticket opslaan") + '</button>';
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
      say(receiptNotice,(saved.updated ? "Bijgewerkt ticket " : "Ticket opgeslagen als ") + saved.id + ".","success");
      next();
      try { await refreshEntry(); } catch { say(receiptNotice,"Ticket opgeslagen. Ververs de pagina om de cijfers te laden.","success"); }
    } catch (error) {
      say(receiptNotice,error.message || "Het ticket kon niet worden opgeslagen.","error");
    } finally { button.disabled = false; }
  });
  showOnline();
  if (!online) refreshEntry().catch(() => say(depositNotice,"De online opslag is momenteel niet bereikbaar.","error"));
}
