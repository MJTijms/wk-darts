from collections import defaultdict
from datetime import date
import json
from pathlib import Path
import sys
import unicodedata

from openpyxl import load_workbook


def key(value):
    return "".join(char for char in unicodedata.normalize("NFKD", value).casefold() if char.isalnum())


def sheet_rows(path, sheet):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        values = workbook[sheet].values
        headers = next(values)
        return [dict(zip(headers, row)) for row in values if any(value is not None for value in row)]
    finally:
        workbook.close()


def catalog(directory, draw):
    names = {}
    for row in sheet_rows(directory / "DimPlayers.xlsx", "DimPlayers"):
        name = row["Name"]
        if not name:
            continue
        normalized = key(name)
        if normalized in names and names[normalized] != name:
            raise ValueError(f"Meer dan één DimPlayers-naam komt overeen met {name}")
        names[normalized] = name
    session_player = names[key("Sessie Bet")]
    fixtures = [[names[key(name)] for name in pair] for pair in draw]
    players = sorted({name for pair in fixtures for name in pair}, key=str.casefold)
    market_scopes = defaultdict(set)
    for row in sheet_rows(directory / "FactBets.xlsx", "Bets"):
        played = row["Datum"]
        if isinstance(played, str):
            played = date.fromisoformat(played)
        if not played or not ("2025-12-11" <= played.isoformat()[:10] <= "2026-01-03"):
            continue
        market = (row["Type Bet Categorie"], row["Type Bet Categorie Detail"])
        if not all(market):
            continue
        sides = (row["BetVoor"], row["BetTegen"])
        market_scopes[market].add("session" if session_player in sides else "match")
    market_scopes.pop(("Match Specials", "3+ checkouts 100+ per wedstrijd"), None)
    market_scopes[("Match Specials", "Checkouts 100+ per wedstrijd")].update(("match","session"))
    market_scopes[("Match Specials", "2 of meer bullseye uitgooien in de wedstrijd")].add("match")
    market_scopes[("Match Specials", "Meeste 180's - Draw No Bet")].add("match")
    market_scopes[("Match Specials", "Correct Score (Sets)")].add("match")
    if len(players) != 128 or not market_scopes:
        raise ValueError("De actuele loting of historische categorieën zijn onvolledig.")
    if len({detail for _, detail in market_scopes}) != len(market_scopes):
        raise ValueError("Een detailcategorie valt onder meer dan één type bet.")
    markets = [{"type": category, "detail": detail, "scopes": sorted(scopes)}
               for (category, detail), scopes in sorted(market_scopes.items(), key=lambda item: (item[0][0] != "Wedstrijd", item[0][1].casefold()))]
    return {"edition":"2026/27", "players":players, "fixtures":fixtures,
            "sessionPlayer":session_player, "markets":markets}


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    site = Path(__file__).resolve().parents[1]
    draw = json.loads((site / "scripts/draw.json").read_text(encoding="utf-8-sig"))
    data = catalog(directory, draw)
    output = site / "public/data/entry-catalog.json"
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(data['players'])} DimPlayers-deelnemers en {len(data['markets'])} historische betcategorieën.")
