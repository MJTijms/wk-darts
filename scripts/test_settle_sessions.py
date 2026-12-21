from datetime import datetime
from html import escape
import json
import unittest
from unittest.mock import patch

import settle_sessions as settlement


def match(names, scores, stats=None, match_class="is-final", date="Sat 12 Dec"):
    value = {
        "event": "PDC World Darts Championship", "format": "Best of 5 sets", "date": date,
        "home": {"name": names[0], "score": scores[0]}, "away": {"name": names[1], "score": scores[1]},
        "stats": stats or {},
    }
    return (f'<article class="darts-match-card {match_class}">'
            f'<details data-match-share="{escape(json.dumps(value), quote=True)}"></details></article>')


class SessionSettlementTests(unittest.TestCase):
    def test_named_players(self):
        pick = {"detail":"Alle spelers checkout 100+", "selectedPlayers":["A","C"]}
        matches = {1:{"a":{"high_checkout":100},"b":{"high_checkout":50}},
                   2:{"c":{"high_checkout":120},"d":{"high_checkout":75}}}
        self.assertTrue(settlement.session_outcome(pick,matches))
        self.assertFalse(settlement.session_outcome(dict(pick,selectedPlayers=["A","B"]),matches))
        self.assertIsNone(settlement.session_outcome(dict(pick,selectedPlayers=["A","E"]),matches))

    def test_combined_checkouts(self):
        pick = {"detail":"Checkouts 100+ per wedstrijd","line":2,"for":"A","against":"B"}
        result = {"a":{"sets":3,"checkout_100_plus":2},"b":{"sets":1,"checkout_100_plus":0}}
        self.assertTrue(settlement.match_outcome(pick,result))
        self.assertFalse(settlement.match_outcome(dict(pick,line=3),result))
        del result["b"]["checkout_100_plus"]
        self.assertIsNone(settlement.match_outcome(pick,result))

    def test_session_minimum(self):
        pick = {"detail":"Checkouts 100+ per wedstrijd", "line":2}
        matches = {i: {"a":{"checkout_100_plus":1},"b":{"checkout_100_plus":1}} for i in range(4)}
        self.assertIs(settlement.session_outcome(pick, matches), True)
        self.assertIs(settlement.session_outcome(dict(pick, line=3), matches), False)
        matches[3]["a"]["checkout_100_plus"] = 0
        self.assertIs(settlement.session_outcome(pick, matches), False)
        del matches[0]["a"]["checkout_100_plus"]
        self.assertIsNone(settlement.session_outcome(pick, matches))

    def test_exact_sets(self):
        pick = {"detail":"Correct Score (Sets)", "for":"A", "against":"B", "setScore":"3-0"}
        result = {"b":{"sets":0},"a":{"sets":3}}
        self.assertIs(settlement.match_outcome(pick, result), True)
        self.assertIs(settlement.match_outcome(dict(pick,setScore="3-1"), result), False)
        self.assertIsNone(settlement.match_outcome(dict(pick,setScore=""), result))

    def setUp(self):
        self.names = ["Cameron Menzies", "Jack Drayton"]
        self.fixture = {"players": self.names, "round": 1, "score": None}
        self.result = match(self.names, [0, 3], {"home_180s": 5, "away_180s": 4})
        self.now = datetime(2026, 12, 12, 17, tzinfo=settlement.AMSTERDAM)
        self.program = {"sessions": [{"starts": "2026-12-12T13:30:00+01:00", "rounds": [[1, 1]], "matches": [self.fixture]}]}
        self.pick = {"for": self.names[0], "against": self.names[1], "type": "Match Specials",
                     "detail": "Winst, hoogste uitgooi en meeste 180ers", "result": "open", "session": "Middag"}
        self.ticket = {"id": 51, "date": "2026-12-12", "result": "open", "stake": 100, "gross": 200,
                       "picks": [self.pick]}

    def test_loss_decides_special_without_complete_statistics(self):
        results = settlement.final_results(self.result)
        sessions, fixtures = settlement.index_sessions(self.program, results, self.now)
        review = []
        candidate = settlement.prepare(self.ticket, sessions, fixtures, review)
        self.assertEqual(candidate["picks"][0]["result"], "lost")
        self.assertEqual(review, [])
        self.assertEqual(self.pick["result"], "open")

    def test_unknown_special_goes_to_review(self):
        self.pick["detail"] = "Min. 1 180'er in elke set"
        sessions, fixtures = settlement.index_sessions(self.program, settlement.final_results(self.result), self.now)
        review = []
        self.assertIsNone(settlement.prepare(self.ticket, sessions, fixtures, review))
        self.assertEqual(review[0]["selectie"], 1)

    def test_does_not_settle_incomplete_session(self):
        self.program["sessions"][0]["rounds"] = [[1, 2]]
        sessions, fixtures = settlement.index_sessions(self.program, settlement.final_results(self.result), self.now)
        pending = set()
        self.assertIsNone(settlement.prepare(self.ticket, sessions, fixtures, [], pending))
        self.assertEqual(pending, {("2026-12-12", "Middag")})

    def test_rejects_live_and_disagreeing_results(self):
        live = match(self.names, [0, 3], match_class="is-live")
        self.assertEqual(settlement.final_results(live), {})
        self.fixture["score"] = [3, 0]
        self.assertIsNone(settlement.match_result(self.fixture, "2026-12-12", settlement.final_results(self.result)))

    def test_unknown_180s_are_not_zero(self):
        result = settlement.match_result(self.fixture, "2026-12-12", settlement.final_results(match(self.names, [0, 3])))
        self.pick["detail"] = "180's Match Bet"
        self.assertIsNone(settlement.match_outcome(self.pick, result))

    def test_under_distinguishes_match_total_from_player_total(self):
        result = settlement.match_result(self.fixture, "2026-12-12", settlement.final_results(self.result))
        pick = {**self.pick, "detail": "Aantal 180's - Under", "line": 7.5}
        self.assertIsNone(settlement.match_outcome(pick, result))
        self.assertFalse(settlement.match_outcome({**pick, "statScope": "match"}, result))
        self.assertTrue(settlement.match_outcome({**pick, "statScope": "player"}, result))

    def test_checks_api_without_writing_already_processed_ticket(self):
        self.ticket["result"] = self.pick["result"] = "lost"
        with (patch.object(settlement, "state", return_value={"tickets": [self.ticket]}),
              patch.object(settlement, "fetch", side_effect=[json.dumps(self.program), self.result]),
              patch.object(settlement, "process", return_value={"bestaandTicket": {"id": 51, "canUpdate": False}}) as process):
            report = settlement.run(self.now, "apply")
            process.assert_called_once_with("check", self.ticket, None)
        self.assertTrue(report["apiGecontroleerd"])
        self.assertEqual(report["bijgewerkt"], [])


if __name__ == "__main__":
    unittest.main()
