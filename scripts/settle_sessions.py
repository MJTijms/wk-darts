"""Settle confirmed selections after a complete WK Darts session."""

import argparse
from datetime import datetime, timedelta
import json
import math
from pathlib import Path
import re
from zoneinfo import ZoneInfo

from cloud_ticket import EDITION, TicketError, key, process, state
from dartscores import EVENT, pair, fetch, final_results, match_result


AMSTERDAM = ZoneInfo("Europe/Amsterdam")
START = datetime(2026, 12, 11, tzinfo=AMSTERDAM)
END = datetime(2027, 1, 5, 6, tzinfo=AMSTERDAM)
PROGRAM = "https://mjtijms.github.io/wk-darts/data/dashboard.json"


def comparison(value, other):
    if value is None or other is None or value == other:
        return None
    return value > other


def all_conditions(values):
    values = tuple(values)
    return False if False in values else None if None in values else True


def at_least(value, count):
    return None if value is None else value >= count


def match_outcome(pick, result):
    if not result:
        return None
    player, opponent = (result[key(pick[role])] for role in ("for", "against"))
    detail = pick["detail"]
    won = player["sets"] > opponent["sets"]
    high, other_high = player.get("high_checkout"), opponent.get("high_checkout")
    most_180s = comparison(player.get("180s"), opponent.get("180s"))
    if detail == "Checkouts 100+ per wedstrijd":
        counts = [p.get("checkout_100_plus") for p in (player, opponent)]
        minimum = pick.get("line")
        if type(minimum) is int and minimum > 0 and all(type(n) is int and n >= 0 for n in counts):
            return sum(counts) >= minimum
        return None
    if detail == "Correct Score (Sets)":
        score = pick.get("setScore") or ""
        if None in (player.get("sets"), opponent.get("sets")) or not re.fullmatch(r"[0-7]-[0-7]", score):
            return None
        if max(map(int, score.split("-"))) != max(player["sets"], opponent["sets"]) or score[0] == score[2]:
            return None
        return score == f"{player['sets']}-{opponent['sets']}"
    if detail == "Wedstrijd zonder handicap":
        return won
    if detail == "Wedstrijd met sethandicap":
        handicap = pick.get("handicap")
        if type(handicap) in (float, int) and math.isfinite(handicap) and handicap % 1 == 0.5:
            return player["sets"] + handicap > opponent["sets"]
    if detail == "Winst, hoogste uitgooi en meeste 180ers":
        return all_conditions((won, comparison(high, other_high), most_180s))
    if detail == "Hoogste uitgooi en meeste 180ers":
        return all_conditions((comparison(high, other_high), most_180s))
    if detail == "180's Match Bet":
        return most_180s
    line = pick.get("line")
    if type(line) in (float, int) and math.isfinite(line):
        if detail == "Totaal aantal sets over":
            return comparison(player["sets"] + opponent["sets"], line)
        first, second = player.get("180s"), opponent.get("180s")
        stat_scope = pick.get("statScope")
        total = first if stat_scope == "player" else first + second if (
            stat_scope == "match" and first is not None and second is not None) else None
        if detail == "Aantal 180's - Over":
            return comparison(total, line)
        if detail == "Aantal 180's - Under":
            return comparison(line, total)
        if first is not None and second is not None:
            if detail == "180's Match Bet Handicap":
                return comparison(first + line, second)
    if detail == "170 uitgooi in de partij":
        return at_least(high, 170) if high is None or high <= 170 else None
    if detail == "1 of meer uitgooi 100 of hoger":
        return at_least(high, 100)
    if detail == "Min. 3 uitgooien van 100 of hoger":
        return at_least(player.get("checkout_100_plus"), 3)
    if detail == "Beide spelers min. 1 finish boven 100":
        return all_conditions(at_least(value, 101) for value in (high, other_high))
    if detail == "Beide spelers min. 1 uitgooi van 120 of hoger":
        return all_conditions(at_least(value, 120) for value in (high, other_high))
    if detail == "Beide spelers min. 2 uitgooien van 100 of hoger":
        return all_conditions(at_least(side.get("checkout_100_plus"), 2) for side in (player, opponent))
    return None


def session_outcome(pick, matches):
    if pick["detail"] in ("Checkouts 100+ per wedstrijd", "3+ checkouts 100+ per wedstrijd"):
        minimum = 3 if pick["detail"].startswith("3+") else pick.get("line")
        if type(minimum) is not int or minimum < 1 or not matches:
            return None
        for match in matches.values():
            if not match or len(match) != 2:
                return None
            counts = [stats.get("checkout_100_plus") for stats in match.values()]
            if any(type(n) is not int or n < 0 for n in counts):
                return None
        return all(sum(stats["checkout_100_plus"] for stats in match.values()) >= minimum
                   for match in matches.values())
    only_players = [stats for match in matches.values() for stats in match.values()]
    if pick["detail"] == "Aantal 180 op hele avond" and pick.get("most180sPlayer"):
        totals = {name: stat.get("180s") for match in matches.values() for name, stat in match.items()}
        chosen = totals.get(key(pick["most180sPlayer"]))
        if chosen is None:
            return None
        others = [value for name, value in totals.items() if name != key(pick["most180sPlayer"])]
        if any(value is not None and value > chosen for value in others):
            return False
        if all(matches.values()) and others and all(value is not None and value < chosen for value in others):
            return True
    if pick["detail"] == "Alle spelers checkout 100+" and all(matches.values()):
        if "selectedPlayers" in pick:
            by_name = {name: stats for match in matches.values() for name,stats in match.items()}
            names = list(map(key, pick["selectedPlayers"]))
            if not names or not all(n in by_name for n in names):
                return None
            only_players = [by_name[n] for n in names]
        return all_conditions(at_least(stats.get("high_checkout"), 100) for stats in only_players)
    return None


def index_sessions(program, results, now):
    sessions, fixtures = {}, {}
    for session in program["sessions"]:
        start = datetime.fromisoformat(session["starts"]).astimezone(AMSTERDAM)
        if start > now:
            continue
        date = start.date().isoformat()
        session_id = (date, "Middag" if start.hour < 18 else "Avond")
        matches = {pair(match["players"]): match_result(match, date, results) for match in session["matches"]}
        complete = len(matches) == sum(count for _, count in session["rounds"]) and None not in matches.values()
        sessions[session_id] = (matches, complete, now - start >= timedelta(hours=8))
        for opponents in matches:
            fixtures[opponents] = session_id
    return sessions, fixtures


def prepare(ticket, sessions, fixtures, review, pending=None):
    picks = []
    for position, pick in enumerate(ticket["picks"], 1):
        picks.append(dict(pick))
        if pick["result"] != "open":
            continue
        opponents = pair((pick["for"], pick["against"]))
        session_pick = key(pick["for"]) == "sessiebet" or pick.get("scope") == "session"
        declared = (ticket["date"], pick["session"])
        session_id = declared if session_pick else fixtures.get(opponents, declared)
        session = sessions.get(session_id)
        if session is None:
            continue
        matches, complete, delayed = session
        if not complete or (not session_pick and opponents not in matches):
            if pending is not None:
                pending.add(session_id)
            if delayed:
                review.append({"ticket": ticket["id"], "selectie": position, "reden": "sessiegegevens onvolledig"})
            continue
        value = session_outcome(pick, matches) if session_pick else match_outcome(pick, matches[opponents])
        if value is None:
            review.append({"ticket": ticket["id"], "selectie": position, "reden": "afrekenregel of bewijs onzeker"})
        else:
            picks[-1]["result"] = "won" if value else "lost"
    if picks == ticket["picks"]:
        return None
    return {**{field: ticket[field] for field in ("date", "stake", "gross", "freeBet") if field in ticket}, "picks": picks}


def run(now, mode):
    report = {"editie": EDITION, "modus": mode, "apiGecontroleerd": False, "sessiesInAfwachting": [],
              "bijgewerkt": [], "controle": [], "aandacht": []}
    if not START <= now < END:
        return report
    tickets = state()["tickets"]
    program = json.loads(fetch(PROGRAM))
    results = final_results(fetch(EVENT))
    if not program.get("sessions") or not results:
        raise ValueError("Het programma of de uitslagen ontbreken.")
    sessions, fixtures = index_sessions(program, results, now)
    if tickets:
        ticket = next((entry for entry in tickets if entry["result"] != "open"), tickets[0])
        check = process("check", ticket, None)["bestaandTicket"]
        if not check or check["id"] != ticket["id"]:
            raise TicketError("De voorbereidingscontrole herkende het bestaande ticket niet.")
        report["apiGecontroleerd"] = True
    pending = set()
    for ticket in tickets:
        candidate = prepare(ticket, sessions, fixtures, report["aandacht"], pending)
        if not candidate:
            continue
        try:
            if mode == "apply":
                result = process("settle", candidate, ticket["id"])
                if result["actie"] == "afgerekend":
                    report["bijgewerkt"].append(ticket["id"])
            else:
                check = process("check", candidate, None)["bestaandTicket"]
                if not check or check["id"] != ticket["id"]:
                    raise TicketError("De bestaande ticketidentiteit wijkt af.")
                report["controle"].append({"ticket": ticket["id"], "kanBijwerken": check["canUpdate"]})
        except TicketError:
            report["aandacht"].append({"ticket": ticket["id"], "reden": "servercontrole vereist"})
    report["sessiesInAfwachting"] = [f"{date} {part}" for date, part in sorted(pending)]
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("check", "apply"), default="check")
    parser.add_argument("--report", type=Path, required=True)
    options = parser.parse_args()
    try:
        report = run(datetime.now(AMSTERDAM), options.mode)
    except (OSError, ValueError, KeyError, TypeError, TicketError):
        report = {"editie": EDITION, "modus": options.mode, "apiGecontroleerd": False, "bijgewerkt": [],
                  "controle": [], "aandacht": [{"reden": "bron, planning of API niet verifieerbaar"}]}
        options.report.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
        raise SystemExit("De afrekencontrole kon niet worden voltooid.") from None
    options.report.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
    print(f"Tickets bijgewerkt: {len(report['bijgewerkt'])}. Open punten: {len(report['aandacht'])}.")


if __name__ == "__main__":
    main()
