from base64 import b64encode
from pathlib import Path
import argparse
import json

from balance import local_balance

parser = argparse.ArgumentParser(description="Maak een zelfstandige HTML-voorvertoning.")
parser.add_argument("destination", type=Path)
parser.add_argument("--workbook", type=Path, help="Voeg vertrouwelijke saldowaarden toe aan een lokale voorvertoning")
args = parser.parse_args()

PUBLIC = Path(__file__).resolve().parents[1] / "public"
page = (PUBLIC / "index.html").read_text(encoding="utf-8")
css = (PUBLIC / "styles.css").read_text(encoding="utf-8")


def script_body(filename):
    script = (PUBLIC / filename).read_text(encoding="utf-8")
    return "\n".join(line.removeprefix("export ") for line in script.splitlines() if not line.startswith("import "))


def inline_module(filename, exports):
    names = ", ".join(exports)
    return "const { " + names + " } = (() => {\n" + script_body(filename) + "\nreturn { " + names + " };\n})();"


code = "\n\n".join([
    inline_module("balance-chart.js", ["balancePanels", "currentEdition", "onlineBalance", "mountBalanceCharts", "unmountBalanceCharts"]),
    inline_module("statistics.js", ["mountStatistics"]),
    inline_module("input.js", ["mountInput", "readOnlineInput", "mergeOnlineInput"]),
    script_body("app.js"),
])
snapshot = (PUBLIC / "data" / "dashboard.json").read_text(encoding="utf-8")
snapshot = snapshot.replace("<", "\\u003c")
balance_markup = ""
if args.workbook:
    balance_payload = json.dumps(local_balance(args.workbook), ensure_ascii=False).replace("<", "\\u003c")
    balance_markup = '<script id="balance-snapshot" type="application/json">' + balance_payload + '</script>\n'
page = page.replace('<link rel="stylesheet" href="styles.css">', '<style>\n' + css + '\n</style>')
page = page.replace(
    '<script type="module" src="app.js"></script>',
    '<script id="snapshot" type="application/json">' + snapshot + '</script>\n' + balance_markup + '<script type="module">\n' + code + '\n</script>',
)
for asset in ("assets/logo.webp", "assets/hero.webp"):
    uri = "data:image/webp;base64," + b64encode((PUBLIC / asset).read_bytes()).decode("ascii")
    page = page.replace(asset, uri)
page = page.replace('<button id="refresh"', '<button hidden id="refresh"')
page = page.replace("DBDI · WK Darts 2026/27</span>", "DBDI · WK Darts 2026/27 · Lokale voorvertoning</span>")
args.destination.write_text(page, encoding="utf-8")
