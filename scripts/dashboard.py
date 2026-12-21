from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from functools import partial
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from threading import Lock
from time import monotonic
import unicodedata
from urllib.request import Request, urlopen
from zipfile import BadZipFile
from balance import local_balance, public_historical_balance

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "data" / "dashboard.json"
SOURCE = "https://www.sportinglife.com/darts/news/pdc-world-darts-championship-2027-draw-schedule-betting-odds-results-and-live-sky-sports-tv-coverage-for-the-ally-pally-showpiece/235778"
HISTORIC = "https://www.sportinglife.com/darts/news/pdc-world-darts-championship-2026-draw-schedule-betting-odds-results-and-live-sky-sports-tv-coverage/228883"
ROUND_HEADINGS = {
    "round one": 1, "round two": 2, "round three": 3, "round four": 4,
    "quarter-finals": 5, "semi-finals": 6, "final": 7, "finals": 7,
}
import dartscores
from dartscores import WINNING_SETS
DATE = re.compile(r"^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(December|January)\s+(\d{1,2})", re.I)
SESSION = re.compile(r"^(Afternoon|Evening) Session\s*\(([^)]+)\)", re.I)
SCORE = re.compile(r"^(.+?)\s+(\d)\s*[-–—]\s*(\d)\s+(.+)$")
FIXTURE = re.compile(r"^(.+?)\s+v(?:s\.?)?\s+(.+)$", re.I)
WALKOVER = re.compile(r"^(.+?)\s+(?:w/o|walkover)\s+(.+?)(?:\s+\([^)]*[A-Za-z][^)]*\))?$", re.I)
SEED = re.compile(r"^\(\d{1,2}\)\s*|\s*\(\d{1,2}\)$")

class ArticleBlocks(HTMLParser):
    """Match article headings, schedule paragraphs and the first line of match items."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []
        self.tag = None
        self.content = []
        self.ended_line = False

    def handle_starttag(self, tag, attrs):
        if self.tag == "li" and tag == "br":
            self.ended_line = True
        if self.tag == "p" and tag == "br":
            self.content.append("\n")
        if self.tag is None and tag in {"h2", "h3", "h4", "p", "li"}:
            self.tag, self.content, self.ended_line = tag, [], False

    def handle_endtag(self, tag):
        if tag == self.tag:
            if tag == "p":
                self.blocks.extend((tag, " ".join(line.split())) for line in "".join(self.content).splitlines() if line.strip())
            else:
                self.blocks.append((tag, " ".join("".join(self.content).split())))
            self.tag = None

    def handle_data(self, data):
        if self.tag and not self.ended_line:
            self.content.append(data)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)

    def parse(self, html):
        self.feed(html)
        return self.blocks

def blocks_from(html):
    return ArticleBlocks().parse(html)

def normalized(name):
    unpacked = unicodedata.normalize("NFKD", name).casefold()
    return "".join(char for char in unpacked if char.isalnum())

def pair_key(players):
    return tuple(sorted(map(normalized, players)))

def parse_match(line):
    line = re.split(r"\s*\(Set Scores?[: ]", line, 1, flags=re.I)[0].strip()
    score_match = SCORE.fullmatch(line)
    fixture_match = FIXTURE.fullmatch(line)
    walkover = WALKOVER.fullmatch(line)
    if score_match:
        left, first, second, right = score_match.groups()
        score = [int(first), int(second)]
    elif fixture_match:
        left, right = fixture_match.groups()
        score = None
    elif walkover:
        left, right = walkover.groups()
        score = None
    else:
        return None
    players = [SEED.sub("", name).strip() for name in (left, right)]
    if not all(name and name[0].isalpha() and not any(char.isdigit() for char in name) for name in players):
        return None
    return {"players": players, "score": score, "walkover": players[0] if walkover else None}

def official_sessions(year):
    layout = {
        11: [(1900, [(1, 4)])], 14: [(1900, [(1, 4)])],
        27: [(1230, [(3, 3)]), (1900, [(3, 3)])],
        28: [(1230, [(3, 3)]), (1900, [(3, 3)])],
        29: [(1230, [(3, 3)]), (1900, [(3, 1), (4, 2)])],
        30: [(1230, [(4, 3)]), (1900, [(4, 3)])],
    }
    for day in [12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23]:
        round_number = 1 if day < 20 else 2
        layout[day] = [(1230, [(round_number, 4)]), (1900, [(round_number, 4)])]
    january = {1: [(1230, [(5, 2)]), (1900, [(5, 2)])], 2: [(1930, [(6, 2)])], 3: [(2000, [(7, 1)])]}
    sessions = []
    for season, month, days in [(year, 12, layout), (year + 1, 1, january)]:
        for day, slots in sorted(days.items()):
            for hhmm, rounds in slots:
                start = datetime(season, month, day, hhmm // 100, hhmm % 100, tzinfo=timezone.utc)
                sessions.append({"starts": start.isoformat(), "rounds": rounds, "matches": []})
    return sessions

def read_article(html, sessions):
    stage, active_round, current_date, active_session = None, None, None, None
    records = defaultdict(list)
    by_day = defaultdict(list)
    for session in sessions:
        dt = datetime.fromisoformat(session["starts"])
        by_day[(dt.month, dt.day)].append(session)
    for tag, line in blocks_from(html):
        heading = line.lower().strip(" :")
        if tag in {"h2", "h3", "h4"}:
            if "round-by-round results" in heading:
                stage = "bracket"
            elif stage == "bracket" and heading in ROUND_HEADINGS:
                active_round = ROUND_HEADINGS[heading]
            elif "daily schedule and results" in heading and not heading.startswith("scroll down"):
                stage = "schedule"
            elif stage == "schedule" and not DATE.match(line) and not SESSION.match(line):
                break
        if stage == "bracket" and tag == "li" and active_round:
            match = parse_match(line)
            if match:
                records[active_round].append(match)
        if stage == "schedule":
            date = DATE.match(line)
            if date:
                month = 12 if date[1].lower() == "december" else 1
                current_date = (month, int(date[2]))
                slots = by_day[current_date]
                active_session = slots[0] if len(slots) == 1 else None
            slot = SESSION.match(line)
            if slot and current_date:
                is_afternoon = slot[1].lower() == "afternoon"
                active_session = next((item for item in by_day[current_date]
                                       if (datetime.fromisoformat(item["starts"]).hour < 17) == is_afternoon), None)
            if tag == "li" and active_session:
                match = parse_match(line)
                if match:
                    active_session["matches"].append(match)
    return dict(records)

def align_score(match, players, round_number):
    if not match or not match["score"] or not all(players):
        return None
    score = match["score"] if normalized(players[0]) == normalized(match["players"][0]) else match["score"][::-1]
    if max(score) != WINNING_SETS[round_number - 1] or score[0] == score[1]:
        raise ValueError(f"Ongeldige eindstand in ronde {round_number}")
    return score

def make_bracket(draw, records, sessions=()):
    rounds = []
    for round_number in range(1, 8):
        if round_number == 1:
            pairs = draw
        else:
            winners = [item["winner"] for item in rounds[-1]]
            pairs = [winners[i:i + 2] for i in range(0, len(winners), 2)]
        indexed = {pair_key(record["players"]): record for record in records.get(round_number, [])}
        if len(indexed) != len(records.get(round_number, [])):
            raise ValueError(f"Dubbele partijen in ronde {round_number}")
        items = []
        for number, pair in enumerate(pairs, 1):
            record = indexed.get(pair_key(pair)) if all(pair) else None
            if all(pair):
                dated = [item for session in sessions if any(round_number == value for value, _ in session["rounds"])
                         for item in session["matches"] if pair_key(item["players"]) == pair_key(pair) and (item["score"] or item.get("walkover"))]
                if dated and not (record and (record["score"] or record.get("walkover"))):
                    record = dated[0]
            score = align_score(record, pair, round_number) if all(pair) else None
            walkover = record.get("walkover") if record else None
            winner = pair[0 if score[0] > score[1] else 1] if score else next(
                (name for name in pair if walkover and normalized(name) == normalized(walkover)), None)
            items.append({"number": number, "players": pair, "score": score, "winner": winner, "walkover": bool(walkover)})
        aligned = {pair_key(item["players"]) for item in items if item["winner"]}
        if any(key not in aligned for key, record in indexed.items() if record["score"] or record.get("walkover")):
            raise ValueError(f"Ongekoppelde eindstand in ronde {round_number}")
        rounds.append(items)
    return rounds

def update_scores(html, draw, previous=None, year=2026):
    sessions = official_sessions(year)
    records = read_article(html, sessions)
    if {pair_key(item["players"]) for item in records.get(1, [])} != set(map(pair_key, draw)):
        raise ValueError("Openingsronde komt niet overeen met de officiële loting")
    # Repeated schedule listings without scores must not erase confirmed matches.
    for n, items in records.items():
        by_pair = {}
        for m in items:
            k = pair_key(m["players"])
            old = by_pair.get(k)
            if old and (old["score"] or old.get("walkover")):
                if (m["score"] or m.get("walkover")) and old != m:
                    raise ValueError("Tegenstrijdige standen")
                continue
            by_pair[k] = m
        records[n] = list(by_pair.values())
    rounds = make_bracket(draw, records, sessions)
    # A fixture-only snapshot can correct the calendar without erasing confirmed scores.
    if previous and not any(m["winner"] for stage in rounds for m in stage):
        opening = [m for slot in sessions if slot["rounds"] == [(1, 4)] for m in slot["matches"]]
        if (len(opening) == len(draw) and {pair_key(m["players"]) for m in opening} == set(map(pair_key, draw))
                and all(len(slot["matches"]) == 4 for slot in sessions if slot["rounds"] == [(1, 4)])
                and [m["players"] for m in previous["rounds"][0]] == draw):
            rounds = previous["rounds"]
    lookup = {pair_key(match["players"]): (i, match) for i, stage in enumerate(rounds, 1) for match in stage if all(match["players"])}
    seen = set()
    for session in sessions:
        validated = []
        allowed_rounds = {number for number, _ in session["rounds"]}
        for indexed_match in session["matches"]:
            key = pair_key(indexed_match["players"])
            if key not in lookup:
                # A fixture can announce a later round before both winners are known.
                continue
            round_number, match = lookup[key]
            if round_number not in allowed_rounds or key in seen:
                raise ValueError("Dagprogramma wijkt af van het rondeschema")
            score = align_score(indexed_match, match["players"], round_number)
            if score and score != match["score"]:
                raise ValueError("Eindstanden in dagprogramma en uitslagenlijst verschillen")
            if indexed_match.get("walkover") and (not match["winner"] or normalized(indexed_match["walkover"]) != normalized(match["winner"])):
                raise ValueError("Walkover verschilt tussen dagprogramma en uitslagenlijst")
            validated.append({"players": match["players"], "score": match["score"], "round": round_number,
                              "walkover": match["walkover"]})
            seen.add(key)
        session["matches"] = validated
    if previous:
        new_results = {(i, match["number"]) for i, stage in enumerate(rounds) for match in stage if match["winner"]}
        old_results = {(i, match["number"]) for i, stage in enumerate(previous["rounds"]) for match in stage if match["winner"]}
        old_fixtures = {pair_key(match["players"]) for session in previous["sessions"] for match in session["matches"]}
        if not old_results <= new_results or not old_fixtures <= seen:
            raise ValueError("Eerder bevestigde uitslagen of wedstrijden ontbreken")
    return sessions, rounds

def fetch(url):
    request = Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; DBDI-Darts/1.0)", "Accept": "text/html"})
    with urlopen(request, timeout=9) as response:
        return response.read().decode(response.headers.get_content_charset() or "utf-8")

def player_regions(path):
    from openpyxl import load_workbook
    if not path.is_file():
        return {}
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        rows = book["DimPlayers"].values
        columns = next(rows)
        name_i, region_i = (columns.index(key) for key in ("Name", "LandCategorie"))
        return {normalized(row[name_i]): (row[name_i], row[region_i])
                for row in rows if row[name_i] and row[region_i] != "Sessie Bet"}
    finally:
        book.close()

def result_status(value):
    return {"ja": "won", "nee": "lost"}.get(str(value).strip().lower(), "open")

def pool_summary(workbook):
    from openpyxl import load_workbook
    regions = player_regions(workbook.with_name("DimPlayers.xlsx"))
    book = load_workbook(workbook, read_only=True, data_only=True)
    seasons = {"2025/26": {}, "2026/27": {}}
    selections = dict.fromkeys(seasons, 0)
    players = {name:region or "Onbekend land of gebied" for name,region in regions.values()}
    try:
        lines = book["Bets"].values
        headers = next(lines)
        date_i, ticket_i, sub_i, won_i = (headers.index(key) for key in ("Datum", "BetID", "SubBetID", "BetWon"))
        seen = set()
        for row in lines:
            date, ticket, sub, won = (row[i] for i in (date_i, ticket_i, sub_i, won_i))
            if ticket is None:
                continue
            if ticket == 100000:
                continue
            if isinstance(date, str):
                date = datetime.fromisoformat(date)
            if not date:
                raise ValueError("Ticketregel zonder datum")
            start = date.year if date.month >= 7 else date.year - 1
            edition = f"{start}/{(start + 1) % 100:02d}"
            if edition not in seasons:
                continue
            key = (edition, ticket, sub)
            if key in seen:
                raise ValueError("Dubbele selectieregel")
            seen.add(key)
            selections[edition] += 1
            day = date.isoformat()[:10]
            item = seasons[edition].setdefault(ticket, {"date": day, "votes": set(), "picks": []})
            item["date"] = min(item["date"], day)
            status = result_status(won)
            if status != "open":
                item["votes"].add(status)
            fields = dict(zip(headers, row))
            pick = {"session": fields.get("Dagdeel"), "round": fields.get("Ronde"),
                    "type": fields.get("Type Bet Categorie"), "detail": fields.get("Type Bet Categorie Detail"),
                    "result": result_status(fields.get("SubBetWon"))}
            for role, column in (("for", "BetVoor"), ("against", "BetTegen")):
                player = regions.get(normalized(fields.get(column) or ""))
                if player:
                    name, region = player
                    players[name] = region or "Onbekend land of gebied"
                    pick[role] = name
            item["picks"].append(pick)
    finally:
        book.close()
    summaries = {}
    analytics = {"editions": {}, "players": players}
    for edition, tickets in seasons.items():
        if any(len(item["votes"]) > 1 for item in tickets.values()):
            raise ValueError("Tegenstrijdige eindstatus binnen hetzelfde ticket")
        public_tickets = [{"date": item["date"], "result": next(iter(item["votes"]), "open"), "picks": item["picks"]}
                          for item in tickets.values()]
        public_tickets.sort(key=lambda item: item["date"])
        analytics["editions"][edition] = {"start": edition[:4] + "-12-11", "tickets": public_tickets}
        won = sum(item["result"] == "won" for item in public_tickets)
        lost = sum(item["result"] == "lost" for item in public_tickets)
        summaries[edition] = {"tickets": len(tickets), "selections": selections[edition], "won": won,
                              "lost": lost, "open": len(tickets) - won - lost}
    return summaries, analytics

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def save(data, path):
    contents = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == contents:
        return
    temp = path.with_suffix(".tmp")
    temp.write_text(contents, encoding="utf-8")
    temp.replace(path)

def merge_finals(data, draw, results, now):
    """Match both players and the scheduled day. Preserve the draw's display names."""
    records = defaultdict(list)
    for n, stage in enumerate(data["rounds"], 1):
        for m in stage:
            if m["winner"]:
                records[n].append(dict(m, walkover=m["winner"] if m.get("walkover") else None))
    used = set()
    warnings = []
    # Alexandra Palace programme 2026/27. Bracket positions keep DimPlayers spelling.
    round_two = iter([(3,14,6,2),(4,5,1,12),(10,16,11,8),(15,13,9,7),
                      (18,22,19,23),(24,20,17,21),(26,30,25,28),(31,27,29,32)])
    for slot in data["sessions"]:
        if [tuple(r) for r in slot["rounds"]] == [(2,4)]:
            positions = next(round_two)
            if not slot["matches"]:
                bracket = make_bracket(draw, records, data["sessions"])[1]
                if all(all(bracket[i-1]["players"]) for i in positions):
                    slot["matches"] = [dict(bracket[i-1], **{"round":2}) for i in positions]
        start = datetime.fromisoformat(slot["starts"])
        day = start.date().isoformat()
        for m in slot["matches"]:
            idx = (day, dartscores.pair(m["players"]))
            if idx not in results or m.get("walkover"):
                continue
            final = dartscores.match_result(m, day, results)
            if final is None:
                continue
            used.add(idx)
            if not m.get("score"):
                m["score"] = [final[dartscores.key(name)]["sets"] for name in m["players"]]
                records[m["round"]].append(m)
        expected = sum(count for _, count in slot["rounds"])
        decided = sum(bool(m.get("score") or m.get("walkover")) for m in slot["matches"])
        if now >= start + timedelta(hours=5) and decided < expected:
            warnings.append(f"{start.isoformat()} {decided}/{expected} beslist")
    if len(used) < len(results):
        warnings.append(f"{len(results)-len(used)} ongekoppelde of tegenstrijdige uitslagen")
    if not results:
        warnings.append("Geen definitieve DartScores-gegevens")
    updated = make_bracket(draw, records, data["sessions"])
    for before, after in zip(data["rounds"], updated):
        if any(m["winner"] and m["winner"] != new["winner"] for m, new in zip(before, after)):
            raise ValueError("Bevestigde winnaar zou wijzigen")
    data["rounds"] = updated
    return warnings


def load_dashboard(workbook=None, local_html=None, no_network=False):
    draw = read_json(ROOT / "scripts" / "draw.json")
    cached = read_json(OUT) if OUT.exists() else None
    data = cached or {"rounds": make_bracket(draw, {}), "sessions": official_sessions(2026),
                      "pool": {}, "status": {"scores": "seed", "pool": "snapshot"}}
    if not no_network:
        try:
            html = local_html.read_text(encoding="utf-8-sig") if local_html else fetch(SOURCE)
            data["sessions"], data["rounds"] = update_scores(html, draw, cached)
            data["status"]["scores"] = "checked"
        except (OSError, ValueError) as error:
            print(f"Uitslagenbron: {error}", flush=True)
            data["status"]["scores"] = "last-known"
    if not no_network and not local_html:
        import copy
        candidate = copy.deepcopy(data)
        try:
            finals = dartscores.final_results(dartscores.fetch(dartscores.EVENT))
            alerts = merge_finals(candidate, draw, finals, datetime.now(timezone.utc))
            data = candidate
        except (OSError, ValueError, KeyError, TypeError) as error:
            alerts = [f"DartScores niet bijgewerkt: {error}"]
        if data["status"]["scores"] == "last-known":
            alerts.append("Controleer de bron voor het programma")
        for alert in alerts:
            print(f"::warning::{alert}")
        data["status"]["scores"] = "incomplete" if alerts else "checked"
    if workbook:
        try:
            data["pool"], data["analytics"] = pool_summary(workbook)
            data.pop("archive", None)
            data["status"]["pool"] = "snapshot"
        except (OSError, ValueError, ImportError, KeyError, StopIteration, BadZipFile) as error:
            print(f"Poule-export: {error}", flush=True)
            data["status"]["pool"] = "last-known"
    return data

def serve(args, workbook):
    lock = Lock()
    last_check = float("-inf")
    status = 200

    class Handler(SimpleHTTPRequestHandler):
        def do_GET(self):
            nonlocal last_check, status
            if self.path.split("?", 1)[0] == "/data/local-balance.json":
                if not workbook:
                    self.send_error(404)
                    return
                try:
                    payload = json.dumps(local_balance(workbook), ensure_ascii=False).encode("utf-8")
                except (OSError, ValueError, ImportError, KeyError, StopIteration, BadZipFile):
                    self.send_error(503)
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            if self.path.split("?", 1)[0] == "/data/dashboard.json":
                with lock:
                    try:
                        fresh = load_dashboard(workbook, local_html=args.html,
                                               no_network=args.offline or monotonic() - last_check < 60)
                        if monotonic() - last_check >= 60:
                            last_check = monotonic()
                        save(fresh, OUT)
                        status = 200
                    except OSError as error:
                        print(f"Dashboardbestand: {error}", flush=True)
                        status = 200 if OUT.exists() else 503
                if status != 200:
                    self.send_error(status)
                    return
            super().do_GET()

        def end_headers(self):
            if self.path.split("?", 1)[0] in {"/data/dashboard.json", "/data/local-balance.json"}:
                self.send_header("Cache-Control", "no-store")
            super().end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=ROOT / "public"))
    print(f"Dashboard: http://127.0.0.1:{args.port}/", flush=True)
    with server:
        server.serve_forever()

def main():
    parser = argparse.ArgumentParser(description="Vernieuw het DBDI-dashboard of start de lokale site.")
    parser.add_argument("--workbook", type=Path, help="Pad naar FactBets.xlsx")
    parser.add_argument("--html", type=Path, help="Lokale wedstrijdbron voor verificatie")
    parser.add_argument("--offline", action="store_true", help="Herbereken alleen lokale gegevens")
    parser.add_argument("--historical-balance", type=Path, help="Voeg het bevestigde saldoverloop 2025/26 uit FactSaldo.xlsx toe aan de website-export")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    default_path = ROOT.parent / "FactBets.xlsx"
    workbook = args.workbook or (default_path if default_path.is_file() else None)
    if args.serve:
        serve(args, workbook)
    else:
        data = load_dashboard(workbook, local_html=args.html, no_network=args.offline)
        if args.historical_balance:
            data["historicalBalance"] = public_historical_balance(args.historical_balance)
        save(data, OUT)
        print(f"{len(data['sessions'])} sessies · {sum(map(len, data['rounds']))} wedstrijden · {data['status']['scores']}")

if __name__ == "__main__":
    main()
