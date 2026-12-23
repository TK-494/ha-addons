# Migrainedagboek

Houd bij wat je eet, hoe je slaapt, hoeveel stress je hebt en wanneer je migraine hebt. De app laat
zien welke factoren vaker voorafgaan aan een aanval. Het is een patroon in je eigen notities, geen
diagnose.

## Je notities overzetten uit de oude versie

1. Open **Back-up en overzetten**, onderaan de pagina.
2. Kies het bestand met je oude notities. Je ziet hoeveel er nieuw is en hoeveel er vervangen wordt.
3. Kies **Zet in mijn dagboek**. Vóór die klik verandert er niets.

Twee keer hetzelfde bestand inlezen geeft geen dubbele notities.

## Loggen via Claude

Staat uit tot je twee instellingen invult, bij de app onder **Configuratie**:

- `claude_token`: een geheime code van minstens 24 tekens, die je zelf verzint.
- `claude_user`: de gebruikers-ID van het dagboek. Die staat onderaan de pagina.

De instelling werkt meteen, zonder herstart. Claude kan hiermee alleen notities
toevoegen, niet lezen, wijzigen of verwijderen.

## Goed om te weten

- Elke Home Assistant-gebruiker heeft een eigen dagboek. Dat gaat mee in de back-ups van Home
  Assistant. Een beheerder kan technisch wel bij de gegevens.
- Je Apple Gezondheid-bestand wordt in je browser gelezen. Alleen dagtotalen worden bewaard, en ze
  overschrijven nooit wat je zelf hebt ingevuld.
- Lukt het zip-bestand niet, pak het dan uit en kies `export.xml`.
- De lettertypen komen van Google Fonts. Zonder internet gebruikt de pagina een ander lettertype.
