# Changelog — Financials

## 0.32.0 — 2026-12-18

### Nieuw
- **Ook voor gebruikers die geen beheerder zijn.** Financials staat nu bij elke Home
  Assistant-gebruiker in de zijbalk. Iedereen houdt een eigen, gescheiden administratie; een nieuwe
  gebruiker begint leeg.

## 0.31.0 — 2026-12-04

### Nieuw
- **Limiet per creditcard** op **Instellingen**. Het overzicht toont dan hoeveel je nog kunt
  besteden op de kaart („Nog € 963,57 beschikbaar van € 1.000").

### Opgelost
- **Creditcard telt als schuld.** Onder *Saldo nu* stond de creditcard als positief bedrag. Nu
  staat er wat je nog moet betalen, als negatief bedrag, en dat gaat van je totaal af. Omdat de
  export geen saldo bevat, telt de app de aankopen sinds de laatste afschrijving die die
  afschrijving nog niet dekte.

## 0.30.0 — 2026-12-04

### Nieuw
- **Saldo nu op het overzicht.** Een blok met het actuele saldo van elke rekening, het totaal van je
  betaalrekeningen en het totaal van alles. Per rekening staat tot wanneer de gegevens lopen. Bij
  de creditcard staat „berekend": die export bevat geen banksaldo, dus het bedrag is opgeteld uit de
  geïmporteerde transacties.

## 0.29.1 — 2026-12-04

### Opgelost
- **Betrouwbare back-ups.** Home Assistant zet de app nu even stil tijdens een back-up, zodat de
  database in één consistente staat wordt gekopieerd.

## 0.29.0 — 2026-12-04

### Opgelost
- **Geld naar je spaarrekening telt niet meer als te besteden.** Een overboeking naar je eigen
  spaarrekening was geen uitgave, dus het bedrag bleef in *Nog te besteden* staan. Nu gaat wat je
  deze periode spaart eraf, en komt wat je uit sparen haalt erbij. Onder *Hoe is dit berekend?*
  staat de regel „naar sparen".

## 0.28.1 — 2026-12-04

### Nieuw
- Het versienummer staat linksboven naast **Financials**, zodat je ziet welke versie er draait.

## 0.28.0 — 2026-12-04

### Opgelost
- **Nog te besteden was te rooskleurig bij wekelijkse vaste lasten.** Een wekelijkse of
  tweewekelijkse incasso werd maar één keer meegeteld, en helemaal niet meer zodra hij deze maand
  al een keer was afgeschreven. Nu telt elke keer die nog komt tot het einde van de periode mee.
- **Meerdere incasso's van dezelfde partij werden één post.** Twee polissen bij één verzekeraar
  telden als één vaste last; was de ene al afgeschreven, dan leek de andere dat ook. Nu telt elke
  machtiging apart. Een vernieuwde machtiging (oude stopt, nieuwe begint) blijft één post.
- De volledige export beschermt tekstvelden nu ook tegen formules in Excel.

## 0.27.0 — 2026-12-04

### Nieuw
- **Alle gegevens exporteren** (knop op **Instellingen**). Eén zip met je database, elke tabel als
  CSV, de cijfers zoals de app ze berekent (o.a. *Nog te besteden* voor de laatste 6 periodes) en je
  originele bankbestanden. Handig als back-up, of om de berekeningen na te laten rekenen.

## 0.26.1 — 2026-12-04

### Nieuw
- **Rekening archiveren.** Op **Rekeningen** kun je een rekening die je niet meer gebruikt op
  *Niet meer in gebruik* zetten. Die telt dan niet meer mee in totalen en geeft geen melding
  „Nog niet bijgewerkt" meer.

## 0.26.0 — 2026-11-30

### Nieuw
- **Ieder een eigen huishoudboekje.** Elke Home Assistant-gebruiker krijgt een eigen database en
  eigen map met uploads. Andere gebruikers zien jouw gegevens niet, ook niet door een
  import-nummer te raden. Linksboven staat van wie het huishoudboekje is.
- Je bestaande gegevens gaan naar de eerste HA-beheerder die de app na deze update opent.

### Beveiliging
- De app gelooft alleen wie Home Assistant Ingress zegt dat je bent, en alleen als het verzoek echt
  van Ingress komt. Een andere add-on op het interne netwerk kon de app tot nu toe rechtstreeks
  aanspreken en alles zien.
- **Sensoren verwijderd.** Saldi en uitgaven stonden als sensor in Home Assistant, zichtbaar voor
  iedere HA-gebruiker. De add-on heeft daardoor ook geen toegang tot de Home Assistant-API meer
  nodig.

## 0.25.0 — 2026-11-22

### Nieuw
- **Pagina Saldoverloop** in het menu. Een grote grafiek met het totaal en elke rekening, met een
  legenda waarin je rekeningen aan- en uitzet. Daaronder per rekening een eigen kleine grafiek met
  **eigen schaal**: op één gezamenlijke as is een betaalrekening van een paar honderd euro naast een
  spaarrekening een platte streep, op zijn eigen as zie je elke salarisdag terug.
- Bovenaan: totaal nu en het verschil over de gekozen periode (6 maanden tot 10 jaar; je keuze wordt
  onthouden). Per rekening ook het huidige saldo en de verandering.
- Op **Rekeningen** linkt de bestaande grafiek naar de nieuwe pagina.

### Techniek
- Alleen frontend; gebruikt het bestaande `/api/dashboard/balance-history`. Rekeningen zonder bekend
  saldo krijgen geen lege grafiek maar een voetnoot.

## 0.24.1 — 2026-10-26

### Opgelost
- **Lege ruimte in de transactieregel en toch horizontaal scrollen.** Je browser bewaarde ook de
  kolombreedtes. De actiekolom stond nog op 380px uit de tijd dat er vijf knoppen in zaten, terwijl
  er nu één ⋯ in staat — 340px wit per regel, en een tabel die niet paste. Kolommen hebben nu naast
  een minimum ook een **maximum**, dat net als het minimum op eerder bewaarde breedtes wordt
  toegepast. De bewaarde indeling begint bovendien eenmalig opnieuw, want een layout van september
  beschrijft een tabel die niet meer bestaat.
- Standaardbreedtes teruggebracht naar 944px in totaal, zodat de tabel op een laptop past zonder
  zijwaarts schuiven.

### Nieuw
- **De navigatiebalk blijft staan** bij het scrollen in plaats van mee te lopen. Op een kort scherm
  schuift een lang menu binnen zijn eigen kader. Op telefoonformaat plakt de navigatiestrook boven
  aan het scherm.

## 0.24.0 — 2026-10-25

### Nieuw
- **De app merkt nu zelf dat je een oude versie bekijkt.** Staat er een nieuwere versie klaar terwijl
  je browser nog een gecachte pagina draait, dan verschijnt bovenaan een balk met een knop
  *Nieuwe versie laden*. Die laadt een adres dat je browser nog niet kent, want een gewone herlaad
  komt uit dezelfde cache die het probleem veroorzaakte.
- `/api/health` geeft de naam van de huidige bundel; de pagina vergelijkt die met het script
  waaruit zij zelf geladen is, en controleert elke vijf minuten opnieuw.

### Note
- Zonder deze balk is "ik heb bijgewerkt maar zie niets" niet te onderscheiden van "de wijziging
  werkt niet". Drie releases gingen zo ongezien voorbij.
- 274 tests.

## 0.23.1 — 2026-10-25

### Opgelost
- **"Ik heb bijgewerkt maar zie de oude versie."** `index.html` werd uitgeleverd zonder
  `Cache-Control`. Een browser mag dan zelf bepalen hoe lang de pagina geldig blijft — in de praktijk
  ongeveer een tiende van de leeftijd van het bestand, dus een versie die vijf weken stond hield de
  oude pagina dagen vast zonder de server iets te vragen. Een update van de add-on veranderde dan
  niets op het scherm. De pagina gaat nu op `no-cache` (altijd navragen, met de ETag kost dat een
  304 en een paar bytes) en de bundels op `immutable` (hun naam bevat al een vingerafdruk, dus die
  mogen voor altijd bewaard blijven).
- Dit gold voor élke update, niet alleen deze: 0.22.0, 0.22.1 en 0.23.0 waren geïnstalleerd terwijl
  het scherm 0.21.0 bleef tonen.

### Techniek
- Cache-headers in `main.py`, met 4 tests. 272 tests.

## 0.23.0 — 2026-10-25

### Gewijzigd
- **Alle rij-acties zitten achter één knop ⋯.** Verdelen, Labels, Notitie, Regel maken en Markeer
  als eenmalig staan nu in één venster per transactie, met bovenaan welke transactie het is. Vijf
  tekstknoppen per rij maakten de tabel 1440px breed en de rechtse actie onbereikbaar; horizontaal
  scrollen is daarvoor geen oplossing. De tabel is nu 1024px en past zonder zijwaarts schuiven.
- Een transactie die als eenmalig is gemarkeerd draagt het label **eenmalig** vóór de omschrijving,
  dus de stand is zichtbaar zonder het venster te openen.

### Opgelost
- Dat de knop *Eenmalig* uit 0.22.0 in de praktijk niet te vinden was.

## 0.22.1 — 2026-10-25

### Opgelost
- **De knop "Eenmalig" was niet te vinden.** Hij werd wel getekend, maar vijf knoppen op normale
  maat hebben 506px nodig terwijl de kolom op 480 stond — de laatste viel naar een tweede regel of
  voorbij de rechterrand van het scherm. De knoppen in de actiekolom zijn nu compacter (zelfde
  woorden, kleinere maat): vijf passen in 385px, en de kolom staat op 390 — net zo breed als toen
  er vier knoppen stonden.
- Mijn meting van 476px klopte niet: die ging uit van `px-3`, terwijl de knoppen sinds de
  palet-refactor `px-4` zijn.

## 0.22.0 — 2026-10-25

### Nieuw
- **Vinkje "Eenmalig" per transactie.** Een grote eenmalige aankoop — een motor, een nieuwe ketel —
  is echt geld, maar zegt niets over wat een maand kost. Markeer hem bij Transacties en hij valt uit
  het gemiddelde, de mediaan en het verloop per maand, maar blijft in het totaal en in zijn
  categorie staan. Het aantal en het bedrag staan erbij op de uitgaventabs.
- De scheefheidsmelding wijst nu naar dat vinkje.

### Gewijzigd
- De trendgrafiek *Vaste en variabele lasten* op het overzicht laat eenmalige posten ook weg — een
  maandreeks met één aankoop erin is een grafiek van die aankoop.
- Actiekolom van de transactietabel 380 → 480px, want er staat een vijfde knop (gemeten: 476 nodig).

### Techniek
- Schemaversie 7: kolom `transactions.one_off`. `PATCH /transactions/{id}/one-off`.
  `expense-breakdown` geeft `one_off` (totaal + aantal) en rekent gemiddelde/mediaan/verloop zonder.
- Twee tests dat de markering een add-on-update en een latere import overleeft. 268 tests.

## 0.21.0 — 2026-10-25

### Nieuw
- **Mediaan per maand** op Vaste lasten en Variabele uitgaven, nu als hoofdgetal met het gemiddelde
  eronder. Het gemiddelde is de verkeerde samenvatting van uitgaven: één dure maand trekt het naar
  een bedrag waar geen enkele maand zat.
- **Waarschuwing bij scheefheid**: ligt het gemiddelde meer dan 25% boven de mediaan, dan staat
  erbij welke maand de duurste was, met een link naar de grootste uitgaven in die periode.
- **Geld dat heen en terug gaat wordt benoemd.** Ging er in dezelfde periode geld naar een rekening
  die jou óók betaalde, dan staat dat apart met bedrag eruit, bedrag erin en netto — meestal een
  eigen spaarrekening die de app niet kent, een gezamenlijke rekening, of iemand met wie je
  verrekent. Dit is de gebruikelijke oorzaak van een variabel totaal dat hoger is dan je inkomen.

### Techniek
- `expense-breakdown` geeft `monthly_median`, `busiest_period` en `round_trip` (totaal, aandeel,
  tegenpartijen met in/uit/netto). Transacties leest `sort`/`desc` uit de URL.
- 262 tests.

## 0.20.3 — 2026-09-20

### Nieuw
- De tegel **Inkomsten** op het overzicht splitst nu in **loon** en **overig**. Loon is wat van je
  ingestelde salarisbetaler komt; overig is de rest — Tikkies, terugbetalingen, verkoop, en ook
  overboekingen vanaf een eigen rekening die niet onder Rekeningen staat. "Overig" is een link
  naar precies die bijschrijvingen in de gekozen periode, zodat je kunt zien wat het is.
- Transacties leest `direction` uit de URL.

### Techniek
- `summary` geeft `income_salary` en `income_other` (null zolang er geen salarisbetaler is).
  257 tests.

## 0.20.2 — 2026-09-20

### Opgelost
- **"Nog niet bijgewerkt" sloeg aan op rekeningen die gewoon rustig zijn.** De maatstaf was tien
  dagen sinds de laatste transactie, voor élke rekening. Nu geldt per rekening haar eigen ritme:
  verouderd is pas na drie keer de gebruikelijke tijd tussen twee boekingen (en nooit binnen tien
  dagen). Een spaarrekening die maandelijks beweegt wordt dus na 90 dagen gemeld, een betaalrekening
  na 10.
- "Bijgewerkt t/m" is nu de laatste **upload** waar de rekening in zat, niet de laatste boeking. Een
  gisteren geüploade CSV dekt tot gisteren, ook als er twee maanden niets gebeurd is.
- De melding zegt erbij wat het ritme van die rekening is, zodat je kunt zien waarom hij aanslaat.

### Techniek
- `_coverage_of()` in dashboard.py; `coverage`-rijen krijgen `last_upload`, `current_through`,
  `typical_gap_days`, `stale_after_days`, `stale`. 4 nieuwe tests (256).

## 0.20.1 — 2026-09-20

### Nieuw
- **Doorklikken vanuit de taartdiagrammen**: klik op een categorienaam of een taartpunt (overzicht
  én de twee uitgaventabs) en je krijgt alle transacties van die categorie in precies de gekozen
  periode. "Zonder categorie" gaat naar de ongecategoriseerde transacties van die periode.
- **Categorieën alfabetisch** in elke keuzelijst (transacties, regels, budget, verdelen, te
  categoriseren). Ze stonden op seed-volgorde, wat als willekeur oogde.

### Gewijzigd
- De periodekiezer toont per periode de echte datums zodra je maand niet op de 1e begint —
  "augustus 2026 (25 aug – 24 sep)" — met een regel eronder die uitlegt waarom september nog niet
  bestaat. Dat leek een ontbrekende maand.
- Transacties leest `date_from`/`date_to` uit de URL, zodat een link een periode kan meegeven.

### Techniek
- `/dashboard/periods` geeft per optie `start`/`end` en de `boundary` (modus + dag).
- `expense-breakdown` geeft `category_id` per categorierij.
- 252 tests.

## 0.20.0 — 2026-09-20

### Nieuw
- **Periodekiezer**: op Overzicht, Vaste lasten en Variabele uitgaven kies je nu direct een maand
  (van/t/m als keuzelijst) of een bereik van meerdere maanden. Eén keuze, gedeeld over de drie
  pagina's. ‹ › schuiven het hele venster op; snelknoppen 3/6/12 mnd, Dit jaar en Alles eindigen op
  de maand die je bekijkt.
- Bij een bereik wordt vergeleken met een even lang bereik ervoor (kwartaal t.o.v. vorig kwartaal).
- **Budget** krijgt een directe maandkeuze naast ‹ ›.

### Gewijzigd
- *Wat is er nog vrij* staat alleen bij één maand; over een bereik heeft die vraag geen antwoord.
- De cashflow-grafiek op het overzicht volgt de gekozen periode (minimaal 12 maanden, eindigend op
  de gekozen maand) in plaats van altijd de laatste 12.

### Techniek
- `periods.PeriodRange` + `resolve_range()`: één bereikbegrip voor alle dashboard-endpoints.
  `summary`, `by-category`, `expense-breakdown` en `cashflow` accepteren `from`/`to` (JJJJ-MM);
  oude parameters blijven werken. Nieuw endpoint `/dashboard/periods` levert de keuzelijst.
- Frontend: `period.js` (context, sessionStorage) en `PeriodPicker`. Twee `<select>`s in plaats
  van `<input type=month>`, dat Safari op de Mac niet ondersteunt.
- 24 nieuwe tests; met de vier vervallen thematests komt het totaal op 250.

### Opgelost
- DOCS.md bevatte drie secties dubbel onder *Instellingen*.

### Ook in 0.20.0 — één vormgeving (30 augustus, tot nu ongecommit)

Eerste van drie releases die de vormgeving op Apple's ontwerptaal zetten. Deze gaat over kleur en
componenten; navigatie volgt in 0.21, de Budget-tab in 0.22.

### Gewijzigd
- **Eén vormgeving.** Het palet is vervangen door Apple's systeemkleuren. `Standaard` en `Google`
  zijn allebei vervallen, en daarmee ook de themakiezer onder **Instellingen → Uiterlijk**.
- **Donkere modus staat nu op zwart.** Voorheen was de grond `slate-900` met nog donkerder randen
  erop; nu is de grond zwart en zijn de kaarten juist lichter. Diepte ontstaat door licht op zwart
  te stapelen — andersom leest het vlak.
- **Randen zijn vervangen door hoogte.** Kaarten hebben geen lijn meer maar een zachte schaduw,
  knoppen zijn pilvormig, en invoervelden hebben een grijze vulling in plaats van een omlijning.
- Licht of donker blijft de systeeminstelling volgen; dat liep al via `darkMode: "media"` en staat
  los van het palet.

### Verwijderd
- `GET` en `PUT /api/settings/appearance`, de instelling `appearance_theme`, en `theme.js`. Een
  achtergebleven rij in de settings-tabel is onschadelijk: die tabel is key/value, dus er is geen
  migratie nodig.
- De sleutel `financials.theme` uit `localStorage` wordt bij het opstarten opgeruimd.

### Techniek
- `index.css` draagt de hele omzetting: de kleurtrappen zijn hergebruikt, dus geen enkele
  `bg-slate-800` in een pagina hoefde aangeraakt te worden. De neutrale trap is bewust asymmetrisch
  — het lichte uiteinde draagt het lichte thema, het donkere uiteinde het donkere.
- Nieuw: `.glass-bar` voor sticky balken, met een `@supports`-terugval naar dekkend. Binnen een
  Ingress-iframe kan `backdrop-filter` alleen dit document bemonsteren, nooit het HA-scherm
  eromheen — glas hoort dus op chrome en nergens anders.
- `borderRadius.card` (18px) toegevoegd aan `tailwind.config.js`.
- Vier tests over het thema vervallen.

## 0.19.1 — 2026-08-10

### Opgelost
- De knoppen **Verdelen / Labels / Notitie / Regel maken** liepen over het categorieveld heen. De
  tabel heeft een vaste kolomindeling, dus wat niet in de kolom past wordt niet afgekapt maar over
  de buurkolom heen getekend — en de actiekolom stond op 250px terwijl de vier knoppen samen 374px
  nodig hebben (gemeten, niet geschat). De kolom is nu 380px.
- Kolommen hebben nu een minimumbreedte, die ook geldt voor breedtes die je eerder had ingesteld.
  Anders bleef een te smalle kolom te smal, ook na de fix.
- Mocht een knop er ooit alsnog niet in passen, dan breken de knoppen af naar een tweede regel in
  plaats van over de buurkolom heen te lopen. De categoriekeuze krimpt mee met zijn kolom.

## 0.19.0 — 2026-08-10

### Nieuw
- **Privacymodus**: knop bovenaan de zijbalk (en sneltoets **P**) die alle bedragen vervangt door
  `€ ••••` en IBAN's inkort tot de laatste vier cijfers, zodat je de app kunt laten zien zonder je
  cijfers te laten zien. Werkt op elk tabblad, inclusief de grafieken en hun tooltips. De stand
  wordt onthouden, zodat een herlaadactie midden in een demo niet alsnog alles toont.

### Techniek
- Maskeren gebeurt in `format.js` (`money`, `axisMoney`, `maskAccount`) in plaats van per component,
  zodat een nieuw scherm dat `money()` gebruikt automatisch meedoet.
- Alle as-labels van de grafieken liepen langs een eigen formatter; die gaan nu door `axisMoney`.

## 0.18.0 — 2026-08-09

### Nieuw
- **Regels opschonen**: regels die naar dezelfde categorie en hetzelfde veld kijken worden
  samengevoegd tot één regel met alle patronen. Eerst een voorbeeld van wat er zou gebeuren, pas na
  bevestigen wordt er iets verwijderd. Wat er matcht verandert niet; de laagste prioriteit van de
  groep blijft gelden. Regels met een bedraggrens of vaste rekening blijven apart — die voorwaarden
  veranderen de betekenis van een patroon.

### Techniek
- Test die bewijst dat een add-on-update alles laat staan wat de gebruiker heeft gemaakt: eigen
  regels, eigen categorieën, handmatige keuzes, en een verwijderde standaardregel die niet terugkomt.
  Dat was tot nu toe een toezegging en is nu een test.
- 230 tests.

## 0.17.0 — 2026-08-09

### Fixed
- **Het overzicht laadde traag.** Drie van de elf verzoeken deden ieder afzonderlijk een volledige
  analyse van terugkerende betalingen over het hele grootboek — 136 ms per stuk, en een
  synchrone server handelt ze na elkaar af. De uitkomst hangt alleen af van de transacties en de
  periode-instelling, dus die wordt nu bewaard achter een vingerafdruk van allebei (één
  aggregaatquery van ~2 ms). **Samen 509 ms → 82 ms**; koud, na een import of herstart, 219 ms.

### Changed
- **Het overzicht is opgeschoond.** Het lastenblok, de grootste tegenpartijen en het saldoverloop
  stonden er dubbel: die hebben inmiddels hun eigen tabblad. Elf verzoeken zijn er zeven geworden.
  Op hun plek staat een verwijzingenblok, zodat wat verdween ook vindbaar blijft.
- **Saldoverloop verhuisd naar Rekeningen**, waar de saldi staan, met een keuze van 6 tot 60 maanden.

### Nieuw
- **Tabblad Nog te categoriseren** — een werkblad in plaats van een lijstje. Per tegenpartij één
  keuzelijst; kiezen verwerkt de hele groep in één keer en schrijft standaard meteen de regel, zodat
  dezelfde groep bij de volgende import niet terugkomt. Met voortgangsbalk en het openstaande bedrag.

### Techniek
- 223 tests, waaronder twee die bewaken dat de cache een hercategorisering of nieuwe transacties
  opmerkt.

## 0.16.0 — 2026-08-09

### Nieuw
- **Kleurenthema instelbaar** onder Instellingen → Uiterlijk, met een **Google**-thema dat de
  kleuren van het Google-thema in Home Assistant volgt: blauw #1a73e8, rood, geel en groen uit het
  Material-palet, vlakke kaarten en ronde knoppen. Licht/donker blijft je systeeminstelling volgen.
- De keuze staat bij de add-on opgeslagen, niet in de browser, dus telefoon en laptop zien er
  hetzelfde uit.

### Techniek
- Kleurschalen lopen nu via CSS-variabelen die Tailwind uitleest, zodat een thema één attribuut op
  `<html>` is in plaats van een herschrijving van 360 kleurklassen in 20 bestanden. Met
  `<alpha-value>` blijven opacity-varianten (`bg-slate-500/40`) werken.
- Het thema wordt vóór de eerste render uit een lokale cache toegepast en daarna verzoend met de
  opgeslagen instelling — anders zie je bij elke keer laden even het verkeerde palet.
- Gecontroleerd dat alle 51 gebruikte kleurklassen in beide paletten gedefinieerd zijn.
- 216 tests.

### Note
- Home Assistant geeft zijn thema niet door aan een add-on-iframe; daar is geen API voor. Dit is
  daarom een bijpassend voorkeursthema, geen live synchronisatie — dat staat ook zo in de UI.

## 0.15.0 — 2026-08-09

### Nieuw
- **Twee nieuwe tabbladen: Vaste lasten en Variabele uitgaven.** Elk met een taartdiagram per
  categorie, grootste tegenpartijen, verloop per maand en een tabel met bedrag, maandgemiddelde,
  aandeel en aantal transacties.
- **Periodekeuze** per tabblad: deze periode, 3, 6 of 12 maanden, of alles vanaf je oudste
  transactie. Voor variabele uitgaven is een langer bereik meestal zinvoller — één maand
  boodschappen is vooral ruis.
- Het taartdiagram is nu een gedeelde component, zodat het overzicht en beide tabbladen dezelfde
  kleuren en indeling gebruiken. Boven acht categorieën gaat de rest in één *overig*-punt, zodat de
  ring blijft kloppen met het bedrag erboven.

### Techniek
- `GET /dashboard/expense-breakdown?kind=&months=`; `months=0` betekent alles. Vast plus variabel is
  precies alle uitgaven, één keer geteld — daar staat een test op.
- 212 tests.

## 0.14.0 — 2026-08-09

### Nieuw
- **Sorteren op elke kolom** in het transactieoverzicht: datum, omschrijving, rekening, bedrag en
  categorie, op- en aflopend. Rekening sorteert op de weergavenaam, niet op nummer. Transacties
  zonder categorie komen in beide richtingen onderaan — een ontbrekende waarde is geen rangorde.
- **Kolombreedtes zijn versleepbaar** en worden onthouden, met een knop om ze terug te zetten. De
  omschrijving wordt niet meer afgekapt maar loopt door, zodat breder maken ook echt meer laat zien.
- **Sidebar inklapbaar** tot pictogrammen (≈170 px winst voor de tabel), met de naam als tooltip.
  Ook onthouden.

### Techniek
- De sorteer-join zit alleen op de paginaquery, niet op de telling en de somrijen: anders zou een
  transactie met een ontbrekende rekeningregel stil uit de totalen vallen terwijl hij wel in de
  lijst staat. Daar staat een test op.
- 206 tests.

## 0.13.1 — 2026-08-09

### Security
- **Afhankelijkheden bijgewerkt na een audit.** `pip-audit` meldde veertien
  beveiligingsadviezen tegen de vastgezette versies, allemaal in `starlette` en
  `python-multipart` — precies de twee bibliotheken die het uploaden van bestanden afhandelen, en
  dus het grootste aanvalsoppervlak van deze add-on. Bijgewerkt naar fastapi 0.141.1,
  starlette 1.6.0, python-multipart 0.0.32, sqlalchemy 2.0.51, pydantic 2.13.4, uvicorn 0.52.1.
  Daarna: geen bekende kwetsbaarheden, alle 208 tests groen, en met een echte server geverifieerd
  door 9.193 regels te importeren.

### Fixed
- **Testaantallen klopten niet.** Vanaf 0.9.0 stonden er te hoge getallen in dit changelog — geschat
  in plaats van geteld. De suite telt **201 gevallen** uit 189 testfuncties (parametrisering telt
  door). Er ontbreekt niets; alleen het getal was mis.
- **Schemaversie stond op 3** terwijl er migraties voor 4, 5 en 6 bestonden. Een bestaande database
  werd daardoor bij elke start opnieuw door de migratiestappen gehaald (onschadelijk — de
  kolomcontrole is idempotent) en de beveiliging tegen een terugval naar een oudere add-on-versie
  deed niets. Nu op 6.

## 0.13.0 — 2026-08-09

### Nieuw
- **Filteren en zoeken op de pagina Terugkerend**: op ritme, categorie, soort (vast of variabel),
  herkomst (incassant-ID of naam), bedragbereik per maand, en alleen gewijzigde bedragen. Zoeken op
  naam en categorie, sorteren op zes velden op- of aflopend.
- **Het totaal rekent mee met het filter.** "Alleen maandelijks" beantwoordt daarmee direct wat je
  maandabonnementen samen kosten, in plaats van een kortere lijst te geven om zelf op te tellen.
- De keuzelijsten tonen hoeveel posten er per ritme en per categorie zijn.
- Elke post laat nu zien of hij als vaste last of als variabel telt, met uitleg bij het label.

### Note
- Overwogen om de detectie strenger te maken zodat losse aankopen niet als "jaarlijks" opduiken,
  maar op echte gegevens blijkt regelmaat van tussenpozen daar geen bruikbaar signaal voor: Netflix,
  HBO Max en Amazon hebben grillige tussenpozen door gaten in de historie, terwijl drie
  supermarktbezoeken toevallig regelmatig kunnen liggen. Een drempel die de ruis wegfiltert sloopt
  ook zeventien echte incasso's. Het filter *alleen vaste lasten* doet dit werk beter dan een
  heuristiek dat zou kunnen.

### Techniek
- 201 tests. (Eerdere regels in dit changelog noemen te hoge aantallen; zie 0.13.1.)

## 0.12.0 — 2026-08-09

### Nieuw
- **Lastenoverzicht op het dashboard.** De gestapelde grafiek liet zien *hoeveel* vastlag maar niet
  *wat*. Nu drie kerngetallen (vast, variabel, over na vaste lasten), een verhoudingsbalk, de vaste
  posten stuk voor stuk met bedrag per maand en interval, en daarnaast het variabele geld per
  categorie. De maandgrafiek zit nog steeds in het blok, ingeklapt.

### Changed
- **Scherpere definitie van "vast".** Terugkerend is niet hetzelfde als vast: de supermarkt komt ook
  elke week terug. Een kost geldt nu als vast bij een incassomachtiging, of bij een bedrag dat binnen
  15% gelijk blijft (dat vangt creditcard-abonnementen). Op echte gegevens levert dat € 1.402 per
  maand aan verplichtingen op, terwijl tankbeurten, thuisbezorgd en motorkleding terecht aan de
  variabele kant blijven — 26 terugkerende posten die géén vaste last zijn.

### Techniek
- 201 tests.

## 0.11.0 — 2026-08-09

### Nieuw
- **Tabblad Salaris**: al je loonbetalingen bij elkaar, met per betaling de opbouw in vast en
  variabel, een gemiddelde over de laatste twaalf, en een gestapelde grafiek waarin de maand met
  vakantiegeld er direct uitspringt.
- **Sjabloon**: de laatst gemaakte verdeling wordt hergebruikt. De vaste delen blijven gelijk en het
  verschil landt op het variabele deel — je basissalaris is elke maand hetzelfde, de vergoeding is
  wat wisselt. Ook in één klik op alle nog niet verdeelde betalingen toe te passen.
- Weigert het sjabloon toe te passen als de vaste delen samen groter zijn dan die betaling, in plaats
  van een verdeling te maken die niet klopt.

### Fixed
- De salaris-route riep zichzelf intern aan als gewone functie, waardoor FastAPI's `Query`-object in
  plaats van het getal in de query terechtkwam en de fout ver van de oorzaak opdook.

### Techniek
- 191 tests.

## 0.10.0 — 2026-08-09

### Nieuw
- **Een regel kan meerdere patronen bevatten**, één per regel tekst, met dezelfde categorie en
  prioriteit. Varianten van dezelfde winkel horen daarmee bij elkaar in plaats van in losse regels.
- **Suggestie na handmatig categoriseren.** Zijn er meer transacties van dezelfde tegenpartij zonder
  categorie, dan biedt de app aan het patroon toe te voegen aan een *bestaande* regel voor die
  categorie. Zonder dat groeit de regellijst met elke correctie: op een echte set van 544 regels
  waren er 168 zelfgemaakt, waaronder drie aparte McDonald's-varianten en tien motorzaken.
- Je eigen regels worden als eerste voorgesteld, daarna regels die al meerdere patronen verzamelen.
  Een geseede regel met alleen `hypotheek` aanbieden als plek voor je huisbaas is technisch juist en
  duidelijk verkeerd.

### Techniek
- De regel-engine compileert een regel naar één vergelijking per patroon, dus de
  eerste-passende-wint-volgorde downstream verandert niet.
- Patronen behouden hun spaties; alleen de regeleindes die ze scheiden worden verwijderd.
- 181 tests.

## 0.9.0 — 2026-08-09

### Nieuw
- **Balk bovenaan het overzicht** met vrij besteedbaar bedrag, dagen tot het volgende loon, de
  verdeling vast/variabel inkomen, en tot welke datum de gegevens lopen.
- **Vrij besteedbaar** trekt niet alleen af wat je al uitgaf, maar ook de incasso's die deze periode
  nog komen. Alleen betalingen met een machtiging tellen mee — de supermarkt herhaalt zich ook, maar
  wordt niet geïncasseerd.
- **Dagen tot loon** uit je eigen betaalgeschiedenis, met weekends en Nederlandse feestdagen. Op 39
  historische betalingen voorspelt de regel er 36 exact, inclusief de verschuiving voor
  Pinkstermaandag. December wisselt te veel en wordt als schatting gemarkeerd in plaats van als feit.
- **Transacties verdelen over meerdere categorieën.** Bedoeld voor loon — basissalaris apart van
  reiskosten- en thuiswerkvergoeding — maar werkt net zo goed voor een bouwmarktbon. De delen moeten
  tot op de cent kloppen met het bedrag.
- **Variabel inkomen** als eigenschap van een categorie, zodat het overzicht vaste en wisselende
  inkomsten uit elkaar houdt.
- **Datumdekking per rekening**, met waarschuwing welke rekening achterloopt en hoeveel dagen.
- **Uitgebreidere regelcontrole**: naast dubbele en overschaduwde regels nu ook identieke regels,
  dezelfde organisatie in twee categorieën, en (op verzoek) regels die op geen enkele transactie
  passen.

### Techniek
- Categorie-overzichten lezen de delen van een verdeelde transactie in plaats van het totaalbedrag.
- Schemaversie 6: tabel `transaction_splits`, kolom `categories.variable_income`.
- 174 tests.

## 0.8.1 — 2026-08-09

### Fixed
- **Salarisdag deed niets zolang er geen betaler gekozen was.** Zonder salarisbron valt er geen
  salarisdatum te vinden, dus viel elke maand terug op de vaste dag — de stand leek actief maar
  gedroeg zich exact als *Vaste dag*. Een salaris dat op de 22e binnenkwam telde daardoor nog steeds
  mee met de vorige maand.
  - Kies je nu Salarisdag en is er een duidelijke kandidaat in je gegevens, dan wordt die automatisch
    ingesteld en krijg je te zien wie. Een betaler die je zelf hebt ingevuld wordt nooit overschreven.
  - Is er geen kandidaat, dan staat er een waarschuwing in plaats van stilte.

## 0.8.0 — 2026-08-09

### Nieuw
- **Regels zijn volledig te bewerken.** Tot nu toe kon je een regel alleen uitzetten of verwijderen;
  nu pas je categorie, veld, vergelijking (bevat / is exact / begint met), waarde, bedragbereik en
  actief-status aan in één scherm.
- **Prioriteit direct in de tabel** aanpasbaar, zonder het bewerkscherm te openen — dat is de knop
  die je nodig hebt als twee regels om dezelfde transactie vechten.
- **Live voorbeeld tijdens het bewerken**: hoeveel transacties de regel raakt, hoeveel er al in die
  categorie staan, hoeveel handmatig vastgezet zijn en hoeveel er dus werkelijk zouden verhuizen,
  met voorbeeldregels. Zo maak je een regel niet per ongeluk te breed.
- Waarschuwing in het bewerkscherm als een waarde een spatie aan het begin of eind heeft, zodat je
  hem niet per ongeluk weghaalt.
- De herkomstkolom toont nu ook wélke batch, of dat een regel vanaf een transactie of via import is
  ontstaan.

### Techniek
- 160 tests, waaronder één die bewijst dat het verlagen van een prioriteit daadwerkelijk een andere
  regel laat winnen.

## 0.7.0 — 2026-08-09

### Nieuw
- **Tweede set standaardregels** voor categorieën die in de praktijk ontstaan: Betaalverzoeken,
  Gaming, Bios/Uitjes, Dating, ICT Hardware en Software, Motor en benodigdheden, plus uitbreidingen
  op Bankkosten, Belasting, Brandstof, Leningen, Sport & Fitness, Zorg & Apotheek, Restaurant,
  Abonnementen, Kleding en Beleggen. Opgesteld op basis van wat er in echte Nederlandse bankdata
  blijft liggen, niet op gevoel.
- **Seed in genummerde batches.** Een update kan nu nieuwe standaardregels meebrengen zonder
  bestaande installaties te overschrijven en zonder regels terug te zetten die je bewust weghaalde.
- **Regels exporteren en importeren** als JSON, inclusief herkomst per regel en het aantal
  transacties dat hij vangt. Categorieën op naam, dus het bestand overleeft een herinstallatie.
- **Conflictcontrole**: waarschuwt bij dubbele patronen en bij regels die door een bredere regel
  worden overschaduwd en dus nooit vuren.
- Elke regel houdt bij hoe hij ontstaan is: standaard, handmatig, vanaf een transactie, of
  geïmporteerd.

### Fixed
- **Regelwaarden werden getrimd.** De spatie in `"ns "` is juist wat voorkomt dat hij "jetbrai**ns**"
  vangt; bij import werd die weggehaald, wat 28 precieze regels stilzwijgend zou verbreden. Waarden
  worden nu overal letterlijk bewaard.
- `bioscoop` niet opgenomen in de nieuwe set: het bevat `coop`, dat al met hogere prioriteit naar
  Boodschappen wijst, dus de regel had nooit kunnen vuren.

### Techniek
- Nieuwe regels krijgen bewust een lagere prioriteit dan bestaande. Ze kunnen daardoor alleen
  transacties oppakken die nog nergens bij horen — je bestaande categorisering verandert niet.
- Schemaversie 5: `rules.origin`, `seed_batch`, `source_transaction_id`, `note`.
- 155 tests.

## 0.6.0 — 2026-08-09

### Nieuw
- **Maandgrens volgt de werkelijke salarisdatum.** Tot nu toe was *Salarisdag* één vaste dag van de
  maand. Werkgevers schuiven die betaling als hij in het weekend valt of rond de feestdagen, waardoor
  het salaris in die maanden in de vorige periode belandde — in deze gegevens 12 van de 26 maanden.
  Elke periode begint nu op de dag dat het salaris echt geboekt is.
- **Salaris herkennen op naam van de betaler** in plaats van op bedrag. Een drempel van "boven
  €1.000" ving ook leningen op, die op willekeurige dagen binnenkomen en de grens meesleepten. De app
  stelt de werkgever zelf voor op basis van terugkerende grote inkomsten.
- **Correctie per maand** onder Instellingen, met per maand de bron: salarisdatum, vaste dag of
  handmatig. Een handmatige correctie wint altijd en is met één klik terug te draaien.

### Techniek
- De maandindeling in SQL volgt de echte grenzen: één extra CASE-tak per afwijkende maand in plaats
  van één per maand in de historie.
- De "gebruikelijke betaaldag" wordt pas afgeleid vanaf drie waarnemingen; daaronder blijft de
  ingestelde terugvaldag staan in plaats van een dag uit ruis te verzinnen.
- Schemaversie 4: tabel `period_overrides`.
- 141 tests.

## 0.5.0 — 2026-08-09

### Nieuw
- **Spaarrekeningen worden automatisch herkend** — geen pinbetalingen, geen incasso's, verkeer bijna
  volledig tussen eigen rekeningen. Daarmee klopt *Gespaard* meteen, in plaats van € 0,00 te tonen
  tot je een verborgen instelling vindt. Een handmatig gekozen soort wordt nooit overschreven.
- **Inkomsten per categorie** als tweede taartdiagram op het overzicht, even groot als de uitgaven
  ernaast, zodat "waar komt het vandaan" net zo leesbaar is als "waar gaat het heen".
- **Alles selecteren** in het transactieoverzicht: een vinkje in de kopregel voor de hele pagina, en
  *Alle … selecteren* voor de volledige filterselectie over alle pagina's heen.
- Handmatig ingestelde categorieën zijn nu zichtbaar gemarkeerd als **vast**.

### Fixed
- **Handmatig ingestelde categorieën konden verdwijnen.** Werd een transactie later herkend als
  interne overboeking of als creditcard-afrekening, dan werd de categorie gewist — ook als jij hem
  zelf had gezet. Nu wordt alleen een door de app geraden categorie opgeschoond.
- *Ook handmatige keuzes overschrijven* zat wel in de API maar zonder waarschuwing. Die zit nu achter
  een bevestiging die eerst uitrekent hoeveel van jouw keuzes eraan zouden gaan.
- Bankcode `db` werd als incasso gelezen, maar Rabobank gebruikt hem voor diverse boekingen: geen van
  de 1.989 `db`-regels heeft een incassant-ID, terwijl alle 1.679 echte incasso's op `ei` staan. Dat
  blokkeerde de herkenning van een spaarrekening waarvan élke regel `db` is, en gaf een fout label in
  het transactieoverzicht.

### Techniek
- Schemaversie 3: kolom `accounts.kind_auto`, met een echte ALTER voor bestaande installaties.
- 126 tests, waaronder een set die specifiek bewaakt dat geen enkel automatisch proces een handmatige
  keuze ongevraagd overschrijft.

## 0.4.0 — 2026-08-09

### Nieuw
- **Labels**: een tweede laag naast de categorie, voor uitgaven die bij meerdere dingen horen —
  bijvoorbeeld brandstof die bij een vakantie hoort. Eén categorie per transactie (de boekhouding
  blijft kloppen), daarnaast onbeperkt labels.
  - Labels per transactie, met de mogelijkheid er direct een nieuwe aan te maken.
  - Een hele selectie in één keer labelen of ontlabelen.
  - Filteren op label in het transactieoverzicht, en labels in de CSV-export.
  - Pagina **Labels** met per label het totaal, uitgesplitst per categorie.

### Techniek
- Schema-versie 2: nieuwe tabellen `tags` en `transaction_tags`, geen wijziging aan bestaande
  tabellen, dus bestaande installaties migreren vanzelf.
- Labels raken geen enkel bedrag: inkomsten, uitgaven, budgetten en categorieën blijven identiek.
  Daar zijn expliciet tests voor.
- 109 tests.

## 0.3.2 — 2026-08-09

### Fixed
- **Build brak op Home Assistant.** `pip install --require-hashes=false` is ongeldig: het is een
  schakelaar zonder waarde, dus pip stopte met een usage-fout en de image werd nooit gebouwd. Vlag
  verwijderd; de versies staan al vast in `requirements.txt` en `scripts/audit.sh` controleert ze
  buiten de build om.
- Het opruimen van `__pycache__` gebeurde met een glob die op een andere basis-image niets vindt en
  dan de build laat mislukken. Weggehaald — `PYTHONDONTWRITEBYTECODE` doet het werk al.
- De gebruiker werd op UID 1000 vastgezet, wat botst als de basis-image dat nummer al gebruikt.
  Alpine kiest nu zelf een nummer; niets buiten de container hangt ervan af.

## 0.3.1 — 2026-08-09

### Fixed
- Categorieën konden alleen verwijderd worden, niet aangemaakt of hernoemd. De API kon het al; het
  formulier ontbrak. Nu een **Nieuwe categorie**-knop en klik-om-te-bewerken, inclusief kleur,
  inkomsten-vlag en *buiten het budget houden*.

## 0.3.0 — 2026-08-09

### Nieuw
- **Budget per categorie per maand**, met doorschuiven van wat je overhoudt, *vorige maand
  overnemen* en een voorstel op basis van de mediaan van de afgelopen zes maanden.
- **Sensoren in Home Assistant** via de Supervisor — saldo totaal en per rekening, uitgaven en
  inkomsten deze maand, vaste lasten en het aantal ongecategoriseerde transacties. Geen token of
  configuratie nodig; bijgewerkt na elke import en elk half uur.

### Techniek
- Sensorpublicatie is best effort: een onbereikbare Supervisor laat een import nooit mislukken, en
  buiten Home Assistant doet de module niets.
- Interne overboekingen tellen nooit mee in een budget.
- 93 tests.

## 0.2.0 — 2026-08-09

### Nieuw
- **Overzichtspagina**: KPI's met vergelijking t.o.v. vorige periode, cashflow per maand,
  categorieverdeling, saldoverloop en vaste-versus-variabele lasten. Om te schakelen tussen
  huishouden (interne overboekingen eruit) en één rekening (die tellen wél mee).
- **Categorie-detail** met verloop en grootste tegenpartijen.
- **Terugkerende betalingen** herkend op incassant-ID, met bedrag per maand en signalering als een
  bedrag verandert.
- **Werkvoorraad**: ongecategoriseerde transacties gegroepeerd, grootste bedragen eerst.
- **Eigen rekening toevoegen zonder import**, zodat geld naar een rekening die je niet importeert
  niet als uitgave telt.

### Fixed
- Creditcard-afschrijvingen van vóór de kaartexport telden als uitgave; nu herkend als intern met de
  melding dat de andere kant ontbreekt.
- `detect_salary_day` gebruikte een ongeldig SQL-type en liet de instellingenpagina crashen.

## 0.1.0 — 2026-08-09

Eerste versie. Opvolger van de `finance-dashboard` add-on, opnieuw opgebouwd
zodat meerdere rekeningen en een creditcard vanaf het begin in het datamodel
passen.

### Nieuw

- **Drie CSV-formaten**: Rabobank betaal/spaar, Rabobank creditcard en ASN Bank.
  Automatische herkenning met handmatige keuze eroverheen.
- **Controlescherm vóór import**: herkend formaat, rekening, aantal regels,
  periode en de eerste vijf regels zoals ze gelezen zijn. Pas daarna wordt er
  iets opgeslagen.
- **Geüploade bestanden blijven bewaard** in `/data/uploads`: opnieuw inlezen,
  downloaden, of verwijderen — met of zonder de bijbehorende transacties.
- **Scheiding tussen rekeningen**: overboekingen tussen je eigen rekeningen
  worden aan elkaar gekoppeld en tellen niet mee als inkomsten of uitgaven,
  terwijl beide regels blijven bestaan en de saldi blijven kloppen.
- **Creditcard-afrekening verrekend** tegen de losse kaartaankopen, zodat
  uitgaven niet dubbel geteld worden.
- **Categorieregels in de database** in plaats van in de code, met een
  Nederlandse startset en een "regel maken"-knop die vooraf toont hoeveel
  transacties geraakt worden.
- **Maandgrens instelbaar**: kalendermaand, salarisdag of een vaste dag.

### Techniek

- Bedragen als hele centen; geen floats in de boekhouding.
- Geen pandas: stdlib `csv`, wat de image fors kleiner maakt.
- Container draait als niet-root gebruiker waar het kan, met een eerlijke
  waarschuwing als dat op de host niet lukt.
- CSP, nosniff, referrer-policy en permissions-policy; `X-Frame-Options`
  bewust weggelaten omdat Ingress de add-on in een iframe toont.
- Padtraversal-bescherming op alle bestandspaden, upload-limiet van 25 MB in
  blokken gelezen, formule-injectie geneutraliseerd bij export, IBAN's
  afgekort in de logs.
- 64 tests op synthetische bestanden; geen echte bankgegevens in de repository.

### Bekend

- Geen `package-lock.json`, dus de Docker-build gebruikt `npm install`.
- Overzichtspagina met grafieken volgt in 0.2.0.
