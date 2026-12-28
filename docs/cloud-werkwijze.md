# WK Darts vanuit Codex Cloud of Dot

Gebruik deze werkwijze voor de dartspoule van DBDI. De actieve editie is 2026/27. Lees voor iedere taak de actuele online stand en werk de administratie bij op verzoek van de gebruiker. De website staat op [GitHub Pages](https://mjtijms.github.io/wk-darts/). De bestaande [invoerpagina](https://mjtijms.github.io/wk-darts/#invoer) gebruikt dezelfde online opslag als het dashboard.

## Bronnen en model

- `public/data/entry-catalog.json` bevat de geldige spelling uit DimPlayers, de eerste-rondekoppelingen en de toegestane basiscategorieën, detailcategorieën en toepassingsgebieden. `public/data/dashboard.json` bevat het programma en de laatst bevestigde uitslagen. Controleer gepubliceerde PDC-uitslagen als de export achterloopt.
- De online invoer-API beheert de tickets en stortingen voor 2026/27. Eén BetID hoort bij één ticketbedrag in FactSaldo en bij één of meer selecties in FactBets. Tel de inzet op een combi één keer. De lokale Excel- en Power BI-bestanden zijn een aparte kopie. De openbare invoerpagina exporteert FactBets en FactSaldo als CSV.
- Het saldo van deze editie begint op nul vóór de eerste storting. Stortingen verhogen het beschikbare saldo, alle geplaatste inzetten verlagen het en bevestigde uitbetalingen verhogen het. Gerealiseerde winst is uitbetaald bedrag min de inzetten op afgerekende tickets. De grafiek rekent het verschil ten opzichte van ingelegd kapitaal uit en toont het effect van open inzetten op het saldo. De historische saldoreeks van 2025/26 gebruikt ticketvolgorde. Historische volgnummers vormen geen betrouwbare BetID-koppeling met FactBets.

## Tickets uit screenshots

- Minimaal N checkouts van 100+ in elke wedstrijd van de sessie: type Match Specials, detail "Checkouts 100+ per wedstrijd", scope session, line = positief geheel getal N. Laat beide spelers leeg. Tel beide spelers samen per partij. Zonder volledige cijfers blijft de selectie open.
- Correct Score (Sets): type Match Specials, detail "Correct Score (Sets)", scope match, ronde verplicht, setScore zoals "3-0" vanuit het perspectief van for. Dit is de eindstand van de partij. Set 2 Correct Score blijft apart. Winnaar - Vroege Uitbetaling valt onder Wedstrijd zonder handicap. Controleer bij afwijkende promotionele uitbetaling het afrekenbewijs.


1. Lees alle bijlagen samen. Eén combinatie kan over meerdere screenshots lopen. Gebruik het TOTO-ticketnummer als het zichtbaar is. Vergelijk verder de datum, inzet, mogelijke bruto-uitbetaling en de volledige combinatie. Gebruik `state` en `check` om eerdere invoer te vergelijken. Als de identiteit bij ontbrekende ticketnummers onduidelijk is, vraag om bevestiging.
2. Gebruik de op het ticket getoonde inleg en de mogelijke bruto-uitbetaling, bijvoorbeeld het bedrag bij ‘Je maakt kans op’. Gebruik het zichtbare bedrag wanneer dit door afgeronde quoteringen afwijkt van een vermenigvuldiging. Een knop ‘Uitbetalen’ bij een open ticket is een cash-outaanbod. Het rekeningsaldo in de bovenbalk is geen ticketbedrag. Vraag om een volledige afbeelding of bevestiging als een verplicht bedrag of de selectie niet uit de bron blijkt. Lees de wedstrijddatum en het dagdeel uit het officiële programma als de screenshot alleen ‘Vandaag’ toont of geen datum bevat.
3. Gebruik per partij de exacte speler en tegenstander uit de catalogus. Gebruik bij een gewone winnaar `Wedstrijd` met `Wedstrijd zonder handicap`. Gebruik voor een sethandicap `Wedstrijd` met `Wedstrijd met sethandicap` en geef de getoonde waarde op als `handicap`, bijvoorbeeld `-2.5`. Een handicap op het aantal 180’ers valt in een andere bestaande detailcategorie. Behoud de exacte markt en maak geen nieuwe categorie aan voor andere schrijfwijzen.
4. Gebruik bij ‘meeste 180’ers van de sessie’ `Match Specials`, `Aantal 180 op hele avond`, scope `session` en `most180sPlayer` met een naam uit DimPlayers. Laat `for` en `against` bij sessiemarkten leeg. De server gebruikt daarvoor de bestaande aanduiding `Sessie Bet`. Vermeld bij wedstrijdmarkten scope `match` en vul beide spelers in.
5. Maak een tijdelijke JSON-invoer buiten de bestanden die naar Git gaan. Registreer een nieuw ticket als `open`, voer de online controle uit en bewaar pas na een eenduidige uitslag van die controle. Meld daarna het BetID, de status, de inleg, de mogelijke uitbetaling en het actuele dashboardsaldo. Benoem expliciet iedere noodzakelijke aanname die wel voldoende is onderbouwd.

Voorbeeld met fictieve bedragen en één selectie. Bedragen worden in hele eurocenten vastgelegd. `external` is optioneel en bevat alleen het zichtbare TOTO-ticketnummer.

```json
{
  "date": "2026-12-11",
  "stake": 1250,
  "gross": 2500,
  "picks": [
    {
      "type": "Wedstrijd",
      "detail": "Wedstrijd zonder handicap",
      "scope": "match",
      "for": "Luke Littler",
      "against": "Christian Kist",
      "round": "1e ronde",
      "session": "Avond",
      "result": "open"
    }
  ]
}
```

## Afrekenen

Bewaar bij over/under op 180’s, totaal sets over en 180-handicap de exacte waarde in `line` als getal. Bijvoorbeeld `7.5` bij ‘Under 7,5’. Geef voor over/under op 180’s daarnaast `statScope: "match"` op voor het wedstrijdtotaal of `statScope: "player"` voor de gekozen speler. Bewaar bij ‘Set 2 Correct Score’ de stand vanuit de eerste speler in `setScore`, bijvoorbeeld `"3-1"`. De betcategorie blijft gelijk. Vraag om de ontbrekende waarde als de bron onvolledig is en controleer het veld bij teruglezen. Een bestaande selectie zonder aantoonbare grens of reikwijdte blijft open.

Zoek het bestaande ticket op en onderbouw iedere aangepaste uitkomst afzonderlijk. Controleer de eindstand bij de PDC of, als de PDC-pagina vanuit de cloud niet toegankelijk of actueel is, bij een wedstrijdbron die de eindstand expliciet als definitief toont. Voor automatische afrekening wacht je tot alle wedstrijden in de relevante speelsessie voltooid zijn. Gebruik het speelschema om de sessie te bepalen.

Gebruik [DartScores](https://dartscores.co.uk/) voor Match Specials. Open vanuit het toernooi de juiste wedstrijd en het bijbehorende verslag. Controleer de editie, datum, spelersvolgorde en de definitieve status. DartScores toont onder meer 180’ers, hoogste uitgooi en 100+-finishes. Het legverslag kan worpen en finishes per leg tonen. Sommige verslagen bevatten gedeeltelijke metingen of wijken af van de eindstand. Gebruik dan alleen bevestigde gegevens die voor de specifieke markt voldoende zijn. [Darts Nerd](https://www.darts-nerd.com/) biedt voor beschikbare partijen een tweede controle van wedstrijdtotalen. Vergelijk bij verschillen de definitieve wedstrijdstatistieken en houd de selectie open zolang het verschil de uitkomst kan veranderen.

Een combinatie van voorwaarden binnen één selectie is verloren zodra een vereiste voorwaarde aantoonbaar niet is gehaald. Voor een winst moeten alle voorwaarden bevestigd zijn. Voor minstens één 180 per set zijn volledige setgegevens nodig, of een sluitende berekening uit tussentotalen en het eindtotaal. Voor de meeste 180’ers van een sessie is bewijs over de sessie nodig. Een aantoonbaar hogere score van een andere speler sluit winst uit. Beoordeel een gelijke stand of walkover pas wanneer de afrekenregel is bevestigd.

Behoud de datum, bedragen, spelers en volledige combinatie. Geef bij `settle` expliciet het BetID op. Zet alleen de onderbouwde selecties op `won` of `lost` en laat de andere `open`. De server bewaart eerdere zekerheden. Bij een bevestigde winst gebruikt de site de bruto-uitbetaling op dit ticket. Bij verlies is de uitbetaling nul. Signaleer afwijkingen tussen de geregistreerde stand en een getoond TOTO-saldo apart.

## Uitvoeren vanuit de cloud

Open een Codex Cloud-omgeving met deze repository (`MJTijms/wk-darts`). Laat de omgeving `WK_DARTS_GROUP_CODE` als HTTP secret aanbieden voor `dbdi-wk-darts-invoer.mark-tijms.chatgpt.site`. Dit is de bestaande groepscode van de invoerpagina. Voeg `mjtijms.github.io` toe aan de toegestane internetdomeinen om de openbare export te kunnen lezen. Gebruik de persoonlijke kluis of de besloten omgevingsinstellingen voor de code. Voer de code uitsluitend via die instelling in.

```sh
python3 scripts/cloud_ticket.py state
python3 scripts/cloud_ticket.py check /tmp/ticket.json
python3 scripts/cloud_ticket.py save /tmp/ticket.json
python3 scripts/cloud_ticket.py settle /tmp/ticket.json --id 49
```

`state` en `check` zijn alleen-lezen. `save` registreert één nieuw ticket en meldt een bestaand ticket zonder het opnieuw te boeken. `settle` wijzigt uitsluitend een eenduidig gematcht bestaand ticket. Beide schrijfopdrachten lezen na afloop de online status terug. Deel geen screenshots, ruwe ticketnummers of JSON-invoer via publieke commits of issues. Bij ontbrekende toegang blijft de invoer een concept.

Een opdracht aan Dot kan luiden: ‘Verwerk deze screenshots als WK-dartstickets. Start een taak in mijn Codex Cloud-omgeving WKDarts en gebruik `docs/cloud-werkwijze.md` uit `MJTijms/wk-darts`. Verifieer de invoer online en geef de BetID’s terug.’

## Geplande afrekening via GitHub Actions

De workflow **WK Darts afrekenen** controleert de bestaande tickets op de gebruikelijke Nederlandse controlemomenten. Een geplande run schrijft alleen als het programma een volledige sessie bevestigt en de bestaande ticketidentiteit klopt. Een handmatig gestarte workflow controleert alleen. De toegang staat als omgevingsgeheim in de GitHub Actions-omgeving `wk-darts-afrekening` voor `main`.

De workflow gebruikt het gepubliceerde speelschema en de definitieve wedstrijdstatistieken van DartScores. Hij herkent wedstrijdwinnaars, sethandicaps, een aantal bekende checkout- en 180-markten en de speler met de meeste 180’ers in een sessie als het bewijs daarvoor toereikend is. Ontbrekende marktparameters, onbesliste gelijke standen en markten die volledige informatie per set of leg vereisen blijven open. Werk deze zo nodig via een cloudtaak af zodra het bewijs er is.

Het afrekenrapport van een run bevat alleen aantallen en, waar nodig, het BetID, selectienummer en een korte foutcategorie. De database bewaart eerdere definitieve resultaten. Een tweede run kan alleen nog openstaande selecties afrekenen.

Dashboard en afrekening lezen dezelfde definitieve DartScores-kaarten. Sporting Life levert het programma en een extra controle. Gebruik voor invoer de DimPlayers-namen Michael Smith en Tom Sykes. Bij tegenstrijdige standen blijft de partij ter controle staan.

## Speelpotten

Elke storting opent een nieuwe pot in de editie. Registreer het totale bedrag in centen en participantCount (positief geheel). Geen individuele deelnemers. Controleer vóór registratie de bestaande stortingen. De server koppelt nieuwe tickets aan de laatste storting op of vóór de ticketdatum. Controleer depositId na opslag. Een afrekening behoudt de oorspronkelijke koppeling. Saldo per persoon is de som van de saldi per pot gedeeld door de respectieve groepsgroottes.

Bij Alle spelers checkout 100+ met expliciet genoemde namen gebruik je scope session en selectedPlayers als lijst van de exacte DimPlayers-namen. Bij een gezamenlijk minimum in één partij gebruik je Checkouts 100+ per wedstrijd met scope match, beide spelers en line.

## Free bet

Bij een volledig met bonus betaalde inzet is `stake` nul. Zet de bonuswaarde in eurocenten in `freeBet` en de getoonde mogelijke uitbetaling in `gross`. Behoud deze velden bij afrekening.
