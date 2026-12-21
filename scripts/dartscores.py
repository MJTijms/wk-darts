"""Shared DartScores final results, indexed by fixture date and roster names."""
from html.parser import HTMLParser
import json
import re
from urllib.request import Request, urlopen
from cloud_ticket import key

WINNING_SETS = [3, 3, 4, 4, 5, 6, 7]
EVENT = "https://dartscores.co.uk/events/2027/pdc-world-darts-championship"
STATS = ("180s", "high_checkout", "checkout_100_plus")


def pair(names):
    return tuple(sorted(map(key, names)))


def number(value):
    return int(value) if re.fullmatch(r"[0-9]{1,3}", str(value)) else None


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "WKDarts/1.0"}), timeout=20) as response:
        raw = response.read(4_000_001)
    if len(raw) > 4_000_000:
        raise ValueError("De bronrespons is te groot.")
    return raw.decode("utf-8")


class EventResults(HTMLParser):
    def __init__(self):
        super().__init__()
        self.final = False
        self.results = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set(attrs.get("class", "").split())
        if tag == "article" and "darts-match-card" in classes:
            self.final = "is-final" in classes
        if not (self.final and tag == "details" and attrs.get("data-match-share")):
            return
        item = json.loads(attrs["data-match-share"])
        if item.get("event") != "PDC World Darts Championship" or " sets" not in item.get("format", ""):
            return
        home, away = item["home"], item["away"]
        date = item["date"].split()
        if len(date) != 3 or date[2] not in {"Dec", "Jan"} or number(date[1]) is None:
            return
        matchday = f"{'2026-12' if date[2] == 'Dec' else '2027-01'}-{int(date[1]):02}"
        aliases = {"michaelsmitheng": "Michael Smith", "thomassykes": "Tom Sykes"}
        for player in (home, away):
            player["name"] = aliases.get(key(player["name"]), player["name"])
        match_key = (matchday, pair((home["name"], away["name"])))
        result = {key(player["name"]): {
            "sets": number(player["score"]),
            **{name: number(item.get("stats", {}).get(f"{side}_{name}")) for name in STATS},
        } for side, player in (("home", home), ("away", away))}
        if match_key in self.results and self.results[match_key] != result:
            self.results[match_key] = None
        else:
            self.results[match_key] = result


def final_results(html):
    parser = EventResults()
    parser.feed(html)
    return parser.results


def match_result(match, date, results):
    if match.get("walkover"):
        return {}
    players = tuple(map(key, match["players"]))
    target = WINNING_SETS[match["round"] - 1]
    indexed = (date, tuple(sorted(players)))
    result = results.get(indexed)
    official = match.get("score")
    if result is None:
        if indexed in results or not official:
            return None
        result = {name: {"sets": score} for name, score in zip(players, official, strict=True)}
    scores = [result[player]["sets"] for player in players]
    if any(score is None for score in scores) or max(scores) != target or min(scores) >= target:
        return None
    if official is not None and list(official) != scores:
        return None
    return result
