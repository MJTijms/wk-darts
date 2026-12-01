# DBDI · WK Darts

Website voor het WK 2026/27 met het pouleoverzicht, het officiële sessieprogramma en het volledige afvalschema.

## Lokaal starten

Dubbelklik op `Start-WK-Darts.cmd` op Windows, of start de server via de terminal.

Gebruik Python 3.10 of hoger. Voor het lokale Excel-bestand installeer je eenmaal `python -m pip install -r requirements.txt`.

```powershell
python scripts/dashboard.py --serve
```

Open [het dashboard](http://127.0.0.1:8765/). De server zoekt `FactBets.xlsx` in de bovenliggende map. Staat het elders, geef het volledige pad op met `--workbook`. Bij ieder verzoek naar de dashboardgegevens leest de server het werkboek opnieuw. De wedstrijdbron wordt maximaal eenmaal per minuut opgehaald. Bij een bronfout blijven de eerder bevestigde gegevens beschikbaar.

De poule toont aantallen reguliere tickets, selecties en ticketstatus per editie. De historische technische regel met BetID 100000 is uitgezonderd. Gebruik eerst de gebruikelijke lokale werkwijze om nieuwe tickets in te voeren en eindstatussen vast te leggen. Ververs daarna de webpagina. Voor het huidige programma staan de 36 sessies en de 64 openingspartijen uit de officiële PDC-publicatie klaar. Spelers per sessie en uitslagen worden aangevuld via Sporting Life. De setstanden en walkovers bepalen welke spelers doorgaan.

Bij **Afvalschema** bepaalt de gekozen ronde het startpunt van de flowchart. Bij **Statistieken** zijn er drie pagina’s voor saldo en dagresultaten, bettypes en spelers. Editie, dagdeel, ronde, bettype, detailtype en speler blijven geselecteerd terwijl je tussen deze pagina’s wisselt. Het dagdiagram telt combinatietickets één keer. De uitsplitsingen per type en speler tellen afzonderlijke selecties. Als beide edities resultaten hebben, telt het dagdiagram op basis van de relatieve toernooidag. Voor spelers en hun regio’s leest de website DimPlayers.xlsx naast FactBets.xlsx.

Op **Type bet** is het succespercentage het aandeel gewonnen onder de afgehandelde tickets of selecties. De verdeling toont standaard alle tickettypes. Klik op een tickettype om het uit te lichten of kies een dagdeel om het hele dashboard te filteren. Op **Spelers** filtert een land of gebied de tabel. Een klik op een speler toont de tegenstanders binnen de actieve filters, met alleen de selecties tussen die twee spelers.

## Invoer 2026/27

Open [Invoer](https://mjtijms.github.io/wk-darts/#invoer) om geregistreerde stortingen en tickets toe te voegen. De groepscode is nodig voor elke schrijfactie. De screenshotlezer draait in de browser. Bij onleesbare velden kan de uploader de tekst corrigeren. De server valideert voor opslag opnieuw en houdt dubbele TOTO-tickets, screenshots en overeenkomende tickets tegen. De browser stuurt alleen bevestigde velden en een afbeeldingsvingerafdruk.

Ticketinvoer gebruikt uitsluitend de namen van de deelnemers uit DimPlayers en de betcategorieën van 2025/26. Bij een wedstrijd zijn beide spelers verplicht. Bij een historische sessiecategorie gebruikt FactBets de bestaande waarde Sessie Bet. De screenshotlezer stelt een categorie uit de lijst voor bij een herkenbare omschrijving. Een onbekende omschrijving moet voor opslag worden gekoppeld aan een categorie uit de lijst.

De online opslag is de bron voor het dashboard van 2026/27. Het beginsaldo is € 0. Stortingen verhogen het saldo, inleg verlaagt het, en een gewonnen ticket voegt de op het ticket getoonde bruto uitbetaling toe. Een verloren ticket betaalt € 0 uit. Een normale wedstrijdbet kan op basis van de uitslag worden afgehandeld. Specials kunnen bij een bestaand ticket worden aangevuld met bevestigde uitslagen.

Zodra er tickets staan, kun je FactBets en FactSaldo op de invoerpagina als CSV exporteren. De lokale Power BI- en Excel-bronbestanden zijn aparte bestanden.

Het saldo staat alleen in de lokale server en in een lokale voorvertoning die met \`--workbook\` is gemaakt. Voor 2025/26 gebruikt de website de kolom \`Saldo 25\` in ticketvolgorde. De historische nummers zijn geen betrouwbare koppeling met FactBets. Voor 2026/27 kan het lokale dashboard het werkelijk afgerekende nettoresultaat tonen zodra een kolom \`Uitbetaald bedrag\` beschikbaar is in FactSaldo, met nul bij een afgerekend verlies. \`Datum uitbetaling\` is optioneel. Zonder die datum wordt de datum van de laatste selectie gebruikt. Het oorspronkelijke werkboek hoeft voor deze versie niet te worden aangepast.

## GitHub Pages

Zet de inhoud van deze projectmap in een eigen GitHub-repository op de branch `main`. Kies in **Settings → Pages → Build and deployment** voor **GitHub Actions**. De workflow maakt de website vanuit `public`, haalt in december en januari iedere 30 minuten wedstrijdgegevens op en bewaart de laatst bevestigde export in de repository. De pagina leest die export opnieuw bij laden of via **Verversen**.

Voor nieuwe poulecijfers voer je lokaal `python scripts/dashboard.py` uit en voeg je de bijgewerkte `public/data/dashboard.json` toe aan je volgende commit. GitHub Pages gebruikt daarvan alleen de geaggregeerde cijfers. De werkboeken, screenshots en financiële gegevens horen in de lokale beheermap.

## Bronnen en beeld

- [Officiële loting](https://livescores.pdc.tv/news/2026/november/30/littler-to-play-kist-at-paddy-power-world-darts-championship/)
- [Officieel sessieprogramma en tijden](https://identity.pdc.tv/wcfaq)
- [Toernooiprogramma en uitslagen bij Sporting Life](https://www.sportinglife.com/darts/news/pdc-world-darts-championship-2027-draw-schedule-betting-odds-results-and-live-sky-sports-tv-coverage-for-the-ally-pally-showpiece/235778)
- Beeld gemaakt met de ingebouwde ImageGen-modus, met de middelste persoon uit de aangeleverde foto als referentie. Prompt voor het beeldmerk: een rond, transparant cartoonportret met bril, donkere krullen en stoppelbaard in dennengroen, ivoor en baksteenrood. Prompt voor de illustratie: modern sportaffiche met dezelfde persoon in zijn uitzwaai en de punt van de laatste pijl in de smalle binnenring van de 20. De tweede beeldbewerking zette de punt precies op de binnenring.
