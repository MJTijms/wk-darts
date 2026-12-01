from collections import defaultdict
from datetime import datetime
from decimal import Decimal
from pathlib import Path


def cents(value):
    return int(round(Decimal(str(value)) * 100))


def modern_days(rows, bets_path):
    """Use only actually recorded payouts, with zero explicitly entered for a loss."""
    from openpyxl import load_workbook
    book = load_workbook(bets_path, read_only=True, data_only=True)
    by_ticket = {}
    try:
        table = book["Bets"].values
        headers = next(table)
        ticket_i, date_i = (headers.index(label) for label in ("BetID", "Datum"))
        for row in table:
            ticket, date = row[ticket_i], row[date_i]
            if ticket is not None and date:
                label = date.isoformat()[:10] if not isinstance(date, str) else date[:10]
                if "2026-07-01" <= label < "2027-07-01":
                    by_ticket[ticket] = max(by_ticket.get(ticket, label), label)
    finally:
        book.close()

    values = defaultdict(int)
    seen = set()
    for row in rows:
        ticket = row.get("BetID")
        stake, paid = row.get("Inleg"), row.get("Uitbetaald bedrag")
        if ticket not in by_ticket or stake is None or paid is None:
            continue
        if ticket in seen:
            raise ValueError("Dubbel afgerekend ticket in FactSaldo")
        seen.add(ticket)
        settled = row.get("Datum uitbetaling")
        label = by_ticket[ticket]
        if settled:
            label = (settled if isinstance(settled, str) else settled.isoformat())[:10]
            datetime.fromisoformat(label)
        values[label] += cents(paid) - cents(stake)

    net = 0
    series = []
    for label, amount in sorted(values.items()):
        net += amount
        series.append([label, net])
    return series


def workbook_rows(sheet):
    rows = sheet.values
    headers = next(rows)
    return [dict(zip(headers, row)) for row in rows if any(value is not None for value in row)]


def historical_series(archive):
    rows = [row for row in archive if row.get("Bets") is not None and row.get("Saldo 25") is not None]
    points = sorted([int(row["Bets"]), cents(row["Saldo 25"])] for row in rows)
    if not points or points[0][0] <= 0 or len({number for number, _ in points}) != len(points):
        return []
    if all(row.get("Som winst 25") is not None for row in rows):
        opening = {cents(row["Saldo 25"]) - cents(row["Som winst 25"]) for row in rows}
        if len(opening) == 1:
            points.insert(0, [0, opening.pop()])
    return points


def public_historical_balance(path):
    from openpyxl import load_workbook
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        points = historical_series(workbook_rows(book["Saldo 2025-26"]))
    finally:
        book.close()
    if not points or points[0][0] != 0:
        raise ValueError("Het beginsaldo van 2025/26 kan niet uit het archief worden bevestigd.")
    return points


def local_balance(bets_path):
    from openpyxl import load_workbook
    path = Path(bets_path).with_name("FactSaldo.xlsx")
    if not path.is_file():
        return {}
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        archive = workbook_rows(book["Saldo 2025-26"])
        historical = historical_series(archive)
        current_rows = workbook_rows(book["FactSaldo"])
    finally:
        book.close()
    current = modern_days(current_rows, bets_path) if any(row.get("Uitbetaald bedrag") is not None for row in current_rows) else []
    return {"2025/26": historical, "2026/27": current}
