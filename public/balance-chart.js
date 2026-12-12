export const currentEdition = "2026/27";

const euro = new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR"});
const signedEuro = new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR",signDisplay:"exceptZero"});
const wholeEuro = new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR",maximumFractionDigits:0});
const date = new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short",timeZone:"UTC"});
const safe = value => String(value).replace(/[&<>"']/g,char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const cash = cents => euro.format(cents / 100);
const colors = {
  ink:"#192e28", muted:"#52645a", paper:"#fdfcf8", grid:"#dce1d7", baseline:"#5d675d",
  gain:"#2d7253", gainFill:"#dcecdf", loss:"#a54436", lossFill:"#f3ded7", even:"#52645a", evenFill:"#eaf0e7",
};
const tone = value => value > 0 ? "gain" : value < 0 ? "loss" : "even";

export function onlineBalance(online) {
  const flows = new Map();
  function getDay(day) {
    if (!flows.has(day)) flows.set(day,{funding:0,net:0});
    return flows.get(day);
  }
  online.deposits.forEach(entry => { getDay(entry.date).funding += entry.amount; });
  online.tickets.forEach(ticket => { getDay(ticket.date).net += (ticket.payout || 0) - ticket.stake; });
  const earliest = online.deposits.map(entry => entry.date).sort()[0];
  const opening = online.opening || 0;
  const baseline = opening + (flows.get(earliest)?.funding || 0);
  let actual = opening;
  let funding = opening;
  const days = [...flows].sort(([a],[b]) => a.localeCompare(b));
  const points = days.map(([day,{funding:deposit,net}]) => {
    funding += deposit;
    actual += deposit + net;
    return [day,actual - Math.max(0,funding - baseline),actual];
  });
  if (points.length) points.unshift(["start",baseline,baseline]);
  return {points,baseline,adjusted:funding > baseline,source:"online"};
}

function seriesFor(edition, balance) {
  if (!Array.isArray(balance)) return balance;
  const archive = edition === "2025/26";
  return {points:balance,baseline:archive && balance[0]?.[0] === 0 ? balance[0][1] : 0,
    source:archive ? "archive" : "local"};
}

function label(point, axis = false) {
  if (point === "start" || point === 0) return axis ? "Start" : "Beginsaldo";
  if (typeof point === "number") return (axis ? "#" : "Ticket ") + point;
  return date.format(new Date(point));
}

function context(series) {
  if (series.source === "archive") return "Op ticketvolgorde";
  if (series.source === "local") return "Nettoresultaat uit het lokale werkboek";
  return series.adjusted ? "Saldo gecorrigeerd voor latere stortingen" : "Beschikbaar saldo per dag";
}

function inlegLabel(series) {
  return series.source === "local" ? "Nulpunt" : "Startinleg";
}

function amountSummary(series) {
  const [,plotted,actual = plotted] = series.points.at(-1);
  const difference = plotted - series.baseline;
  return {difference,amount:signedEuro.format(difference / 100),actual};
}

export function balancePanels(balances,edition,{home = false} = {}) {
  const editions = edition === "all" ? Object.keys(balances || {}).sort() : [edition];
  const available = editions.map(key => [key,seriesFor(key,balances?.[key])]).filter(([,series]) => series?.points.length);
  return '<section class="card balance-card' + (home ? ' home-balance' : '') + '"><h2>Saldoverloop</h2>' +
    (available.length ? available.map(([key,series]) => {
      const {amount,difference,actual} = amountSummary(series);
      const comparable = series.adjusted ? '<th scope="col">Saldo op de lijn</th>' : '';
      return '<div class="balance-series"><div class="balance-head"><div><h3>' + safe(key) + '</h3><p class="fine">' + context(series) +
        '</p><p class="balance-current">' + (series.source === "local" ? "Resultaat " : "Saldo ") + '<strong>' + cash(actual) + '</strong></p></div>' +
        '<div class="balance-kpi ' + tone(difference) + '"><span>Winst / verlies</span><strong>' + amount + '</strong></div></div>' +
        '<canvas class="balance-plot" data-balance="' + safe(key) + '" aria-hidden="true"></canvas>' +
        '<div class="balance-foot"><div><div class="balance-legend"><span class="balance-guide">' + inlegLabel(series) + ' ' + cash(series.baseline) +
        '</span><span class="balance-key-gain">Boven de inleg</span><span class="balance-key-loss">Onder de inleg</span></div>' +
        (series.source === "online" ? '<p class="fine">Open inzetten tellen mee in het saldo.</p>' : '') + '</div>' +
        '<button class="text-button" type="button" data-balance-download="' + safe(key) + '">Download afbeelding</button></div>' +
        '<p class="fine" data-balance-export-status role="status" hidden></p>' +
        '<details class="balance-details"><summary>Bekijk saldowaarden</summary><table><thead><tr><th scope="col">' +
        (series.source === "archive" ? "Volgnr." : "Datum") + '</th><th scope="col">Saldo</th>' + comparable + '</tr></thead><tbody>' +
        series.points.map(([point,shown,actual = shown]) => '<tr><th scope="row">' + safe(label(point)) + '</th><td>' + cash(actual) + '</td>' +
          (series.adjusted ? '<td>' + cash(shown) + '</td>' : '') + '</tr>').join("") + '</tbody></table></details></div>';
    }).join("") : '<p class="fine">Voor deze editie zijn nog geen saldogegevens beschikbaar.</p>') + '</section>';
}

function chart(ctx,series,width,height) {
  const {points,baseline} = series;
  const amounts = points.map(([,value]) => value/100);
  const base = baseline/100;
  const minimum = Math.min(base,...amounts);
  const maximum = Math.max(base,...amounts);
  const range = Math.max(maximum - minimum,10);
  const approximate = range / 4;
  const magnitude = 10 ** Math.floor(Math.log10(approximate));
  const step = [1,2,2.5,5,10].find(value => value*magnitude >= approximate) * magnitude;
  const min = Math.floor((minimum - range*.09)/step)*step;
  const max = Math.ceil((maximum + range*.09)/step)*step;
  const left = width < 400 ? 55 : 69;
  const right = width - 12;
  const top = 14;
  const bottom = height - 31;
  const y = value => bottom - (bottom-top)*(value-min)/(max-min);
  const x = index => left + (right-left)*(points.length === 1 ? .5 : index/(points.length-1));
  const baseY = y(base);
  const axisEuro = step % 1 ? euro : wholeEuro;

  function line(color,x1,y1,x2,y2) {
    ctx.beginPath();
    ctx.moveTo(x1,y1);
    ctx.lineTo(x2,y2);
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function trace() {
    ctx.moveTo(x(0),y(amounts[0]));
    amounts.slice(1).forEach((value,i) => ctx.lineTo(x(i+1),y(value)));
  }
  function clipped(color,clipTop,clipBottom,draw) {
    if (clipBottom <= clipTop) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0,clipTop,width,clipBottom-clipTop);
    ctx.clip();
    ctx.beginPath();
    draw(color);
    ctx.restore();
  }

  ctx.font = "12px Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.muted;
  ctx.textAlign = "right";
  for (let value = min; value <= max + step/2; value += step) {
    if (Math.abs(y(value)-baseY) < 15) continue;
    ctx.fillText(axisEuro.format(value),left-8,y(value));
    line(colors.grid,left,y(value),right,y(value));
  }
  ctx.fillText(axisEuro.format(base),left-8,baseY);
  const areas = [["gain",0,baseY],["loss",baseY,height]];
  for (const [area,from,to] of areas) {
    clipped(colors[area+"Fill"],from,to,color => {
      trace();
      ctx.lineTo(x(points.length-1),baseY);
      ctx.lineTo(x(0),baseY);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  ctx.setLineDash([5,4]);
  line(colors.baseline,left,baseY,right,baseY);
  ctx.setLineDash([]);
  ctx.lineWidth = 2.8;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const [area,from,to] of areas) {
    clipped(colors[area],from,to,color => {
      trace();
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }

  ctx.fillStyle = colors[tone(amounts.at(-1)-base)];
  ctx.beginPath();
  ctx.arc(x(points.length-1),y(amounts.at(-1)),4,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle = colors.muted;
  const labelCount = Math.min(points.length,width < 400 ? 3 : 6);
  for (let index = 0; index < labelCount; index++) {
    const position = labelCount === 1 ? 0 : Math.round(index*(points.length-1)/(labelCount-1));
    ctx.textAlign = labelCount === 1 ? "center" : index === 0 ? "left" : index === labelCount-1 ? "right" : "center";
    ctx.fillText(label(points[position][0],true),x(position),bottom+19);
  }
}

function exportCard(series,edition) {
  const canvas = document.createElement("canvas");
  canvas.width = 1800;
  canvas.height = 980;
  const ctx = canvas.getContext("2d");
  ctx.scale(2,2);
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0,0,900,490);
  ctx.fillStyle = colors.muted;
  ctx.font = "bold 15px Segoe UI, sans-serif";
  ctx.fillText("DBDI WK DARTS  " + edition,30,39);
  ctx.fillStyle = colors.ink;
  ctx.font = "42px Georgia, serif";
  ctx.fillText("Saldoverloop",28,88);
  ctx.fillStyle = colors.muted;
  ctx.font = "16px Segoe UI, sans-serif";
  const {difference,amount,actual} = amountSummary(series);
  ctx.fillText((series.source === "local" ? "Resultaat " : "Saldo ") + cash(actual) + "  ·  " + context(series),30,115);
  const status = tone(difference);
  ctx.fillStyle = colors[status+"Fill"];
  ctx.beginPath();
  ctx.roundRect(650,29,220,90,13);
  ctx.fill();
  ctx.fillStyle = colors[status];
  ctx.textAlign = "right";
  ctx.font = "600 15px Segoe UI, sans-serif";
  ctx.fillText("Winst / verlies",850,59);
  ctx.font = "bold 28px Segoe UI, sans-serif";
  ctx.fillText(amount,850,92);

  ctx.save();
  ctx.translate(27,138);
  chart(ctx,series,846,272);
  ctx.restore();
  ctx.font = "15px Segoe UI, sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = colors.muted;
  ctx.fillText(inlegLabel(series) + " " + cash(series.baseline),30,435);
  ctx.fillStyle = colors.gain;
  ctx.fillText("Boven de inleg",246,435);
  ctx.fillStyle = colors.loss;
  ctx.fillText("Onder de inleg",410,435);
  if (series.source === "online") {
    ctx.fillStyle = colors.muted;
    ctx.fillText("Open inzetten tellen mee in het saldo.",30,462);
  }
  return canvas;
}

let observer;
export function unmountBalanceCharts() {
  observer?.disconnect();
}

export function mountBalanceCharts(root,balances) {
  unmountBalanceCharts();
  const canvases = [...root.querySelectorAll("canvas[data-balance]")];
  function draw(canvas) {
    const {clientWidth:width,clientHeight:height} = canvas;
    if (!width || !height) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width*scale;
    canvas.height = height*scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale,scale);
    const edition = canvas.dataset.balance;
    chart(ctx,seriesFor(edition,balances[edition]),width,height);
  }
  if (canvases.length) {
    observer = new ResizeObserver(items => items.forEach(item => draw(item.target)));
    canvases.forEach(canvas => { draw(canvas); observer.observe(canvas); });
  }
  for (const button of root.querySelectorAll("[data-balance-download]")) {
    const edition = button.dataset.balanceDownload;
    button.addEventListener("click",() => {
      const notice = button.closest(".balance-series").querySelector("[data-balance-export-status]");
      exportCard(seriesFor(edition,balances[edition]),edition).toBlob(blob => {
        if (!blob) {
          notice.textContent = "Downloaden is niet gelukt. Probeer het opnieuw.";
          notice.hidden = false;
          return;
        }
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "WK-Darts-saldoverloop-" + edition.replace("/","-") + ".png";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),1000);
      },"image/png");
    });
  }
}
