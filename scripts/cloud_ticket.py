"""Check, record, or settle one ticket in the existing WK Darts service."""

import argparse
import json
import os
from pathlib import Path
import sys
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


SERVICE = "https://dbdi-wk-darts-invoer.mark-tijms.chatgpt.site"
ORIGIN = "https://mjtijms.github.io"
EDITION = "2026/27"


class TicketError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(endpoint, body=None):
    headers = {"Accept": "application/json"}
    data = None
    if body is not None:
        credential = os.environ.get("WK_DARTS_GROUP_CODE", "")
        if not credential:
            raise TicketError("Configureer WK_DARTS_GROUP_CODE als HTTP secret voor de invoer-API.")
        headers.update({"Content-Type": "application/json", "Origin": ORIGIN, "X-Group-Code": credential})
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = Request(SERVICE + endpoint, data=data, headers=headers)
    try:
        with build_opener(NoRedirect()).open(req, timeout=15) as result:
            return json.load(result)
    except HTTPError as error:
        try:
            payload = json.load(error)
        except ValueError:
            payload = {}
        if error.code == 409 and payload.get("duplicate"):
            return payload
        raise TicketError(payload.get("error") or f"De invoer-API gaf HTTP {error.code} terug.") from None
    except (URLError, TimeoutError, ValueError):
        raise TicketError("De invoer-API antwoordde niet met bruikbare gegevens. Lees de status voor een eventuele herhaling.") from None


def state():
    value = request("/api/state")
    if value.get("edition") != EDITION or not isinstance(value.get("tickets"), list):
        raise TicketError("De gegevens van de actieve editie ontbreken.")
    return value


def key(text):
    return "".join(char for char in unicodedata.normalize("NFKD", str(text)).lower() if char.isalnum())


def pick_identity(pick):
    roles = (pick.get("for", ""), pick.get("against", ""))
    if pick.get("scope") == "session" or roles == ("Sessie Bet", "Sessie Bet"):
        roles = ("", "")
    return tuple(map(key, (pick.get("type", ""), pick.get("detail", ""), *roles))) + (pick.get("handicap"),)


def verify(current, ticket_id, source, check_results=False):
    ticket = next((entry for entry in current["tickets"] if entry.get("id") == ticket_id), None)
    if ticket is None or any(ticket.get(field) != source.get(field) for field in ("date", "stake", "gross", "freeBet")):
        raise TicketError("Het teruggelezen ticket wijkt af in datum of bedragen.")
    picks = {pick_identity(pick): pick for pick in ticket["picks"]}
    if len(picks) != len(source["picks"]):
        raise TicketError("Het teruggelezen ticket heeft een afwijkend aantal selecties.")
    for candidate in source["picks"]:
        existing = picks.get(pick_identity(candidate))
        if not existing:
            raise TicketError("Een teruggelezen selectie wijkt af.")
        for field in ("round", "session", "most180sPlayer"):
            if candidate.get(field) and key(existing.get(field)) != key(candidate[field]):
                raise TicketError(f"Het teruggelezen ticket wijkt af in {field}.")
        for field in ("line", "setScore", "statScope", "selectedPlayers"):
            if field in candidate and candidate[field] != existing.get(field):
                raise TicketError(f"Het teruggelezen ticket wijkt af in {field}.")
        outcome = candidate.get("result", "open")
        if check_results and outcome != "open" and existing.get("result") != outcome:
            raise TicketError("Een opgegeven uitslag is niet bevestigd.")
    return ticket


def result_status(label, ticket, current):
    return {"actie": label, "BetID": ticket["id"], "status": ticket["result"],
            "inlegCent": ticket["stake"], "mogelijkBrutoCent": ticket["gross"], "saldoCent": current["balance"]}


def process(action, ticket, expected_id):
    if action == "save" and any(pick.get("result", "open") != "open" for pick in ticket["picks"]):
        raise TicketError("Nieuwe tickets beginnen als open. Gebruik settle voor bevestigde uitslagen.")
    body = {"ticket": ticket}
    duplicate = request("/api/check", body).get("duplicate")
    if action == "check":
        return {"geldig": True, "bestaandTicket": duplicate}
    if action == "settle":
        if not duplicate or duplicate["id"] != expected_id:
            raise TicketError("De API koppelt deze selectie niet eenduidig aan het opgegeven BetID.")
        if not duplicate["canUpdate"]:
            current = state()
            return result_status("al verwerkt", verify(current, expected_id, ticket, check_results=True), current)
        body["mode"] = "settle"
    elif duplicate:
        current = state()
        return result_status("bestaand ticket", verify(current, duplicate["id"], ticket), current)

    saved = request("/api/tickets", body)
    if not saved.get("saved") and not (action == "save" and saved.get("duplicate")):
        raise TicketError("Opslag is niet bevestigd. Controleer het bestaande ticket voordat je opnieuw probeert.")
    ticket_id = saved.get("id") if saved.get("saved") else saved["duplicate"]["id"]
    if action == "settle" and (ticket_id != expected_id or not saved.get("updated")):
        raise TicketError("Afrekening is niet bevestigd voor het opgegeven BetID.")
    current = state()
    stored = verify(current, ticket_id, ticket, check_results=(action == "settle"))
    label = "afgerekend" if action == "settle" else "opgeslagen" if saved.get("saved") else "bestaand ticket"
    return result_status(label, stored, current)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("state", help="Lees de online status.")
    for action, hint in (("check", "Controleer invoer en dubbelen."), ("save", "Registreer één nieuw ticket."),
                         ("settle", "Werk een bestaand ticket bij.")):
        sub = actions.add_parser(action, help=hint)
        sub.add_argument("ticket", type=Path, help="Tijdelijk JSON-bestand met de ticketgegevens.")
        if action == "settle":
            sub.add_argument("--id", type=int, required=True, help="Het bevestigde BetID.")
    args = parser.parse_args()
    try:
        if args.action == "state":
            result = state()
        else:
            with args.ticket.open(encoding="utf-8-sig") as source:
                ticket = json.load(source)
            if not isinstance(ticket, dict) or not isinstance(ticket.get("picks"), list) or not ticket["picks"] or not all(
                isinstance(pick, dict) for pick in ticket["picks"]
            ):
                raise TicketError("Geef één ticket met een lijst van selecties op.")
            result = process(args.action, ticket, getattr(args, "id", None))
    except (OSError, ValueError, TicketError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
