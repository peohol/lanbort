# Kvalitetsporter

> **Status:** Obligatoriske porter før de angitte milepælene (prøve 2). Hvor hver port står, er samlet i [status 15. oktober 2026](#status-15-oktober-2026).

## Port A — Før domeneutvidelse etter fase 1

Må være oppfylt:
- migrasjoner kan kjøres fra tom database
- autorisasjon har både positive og negative automatiserte tester
- alle sensitive API-er går gjennom samme policygrense
- secrets/dependencies skannes i CI
- audit/outbox-baseline fungerer
- retry av samme idempotente testkommando gir ikke duplikat

## Port B — Før lånekjernen regnes som ferdig

Må være oppfylt:
- parallelle godkjenninger kan ikke dobbeltbooke samme objekt
- tilgang som forsvinner før godkjenning stopper lånet
- tilgang som forsvinner etter godkjenning fjerner ikke nødvendig lånetilgang
- avtalesnapshot påvirkes ikke av senere objektredigering
- tidlig retur frigjør kun faktisk fri periode
- gjenåpnet returhistorikk sletter ingen gammel hendelse
- alle overgangene i PS-LOAN er dekket av domenetester

## Port C — Før privat chat aktiveres

Privat chat er en vanlig, serverbasert meldingstjeneste ([ADR-0012](../architecture/decisions/ADR-0012-serverbasert-privat-chat.md), produkteier 10. desember 2026). Kravene erstatter de tidligere kravene for ende-til-ende-kryptert chat (ADR-0010), med uavhengig kryptografisk gjennomgang og pilotunntaket OD-0056.

Må være oppfylt:
- bare samtalens deltakere leser og skriver, avgjort på serveren; tilgangen har positive og negative tester på databasenivå og i domenet, og hver rute med samtale- eller meldings-ID har probe i WP-70
- ingen administrator- eller forvalterfunksjon gir tilgang til andres meldinger, og unntaksvis innsyn følger den dokumenterte rutinen ([pilotdrift](pilot-operations.md#innsyn-i-private-meldinger))
- meldingstekst havner ikke i logger, feilrapporter, domene- eller revisjonshendelser, varsler, e-post eller analyse
- meldinger krypteres under overføring og ved lagring, også i backuper
- sidene har CSP uten `unsafe-inline` for skript og ingen tredjepartsskript
- ingen ende-til-ende-krypteringskode, -ruter, -tabeller eller -avhengigheter står igjen, og det finnes bare ett meldingssystem

## Port D — Før lukket pilot med reelle brukere

Må være oppfylt:
- alle fase 1–3-kritiske flyter er ende-til-ende-testet
- autorisasjons-/personverntest WP-70 er grønn
- samtidighets-/idempotensstresstest WP-71 er grønn
- backup/restore WP-72 er gjennomført, også én gjenoppretting mot et hostet miljø
- backupnivået for piloten er besluttet av produkteier (ADR-0009), satt opp i produksjon og verifisert med en gjenoppretting; før denne beslutningen er betalt backup ingen forutsetning for noen port
- rate limiting og misbruksvern er aktivert
- sikkerhetskritiske henvendelser har en betjent kanal: `CONTACT_EMAIL` i produksjon er en adresse produkteier leser, og GitHubs private sårbarhetsmeldinger er slått på ([pilot-operations](pilot-operations.md#henvendelser-om-sikkerhet-og-personvern))
- produksjonshemmeligheter er skilt fra utvikling
- OD-0002 har minst en eksplisitt pilot-retentionpolicy
- OD-0006 er avgjort ([PS-OBJ-018](../product-spec/03-utlansobjekter.md))
- WebAuthn for plattformforvaltere ([ADR-0011](../architecture/decisions/ADR-0011-webauthn-for-plattformforvaltere.md), avgjør OD-0010) er implementert før privilegerte plattformforvalterhandlinger aktiveres; til da er de avvist
- en konservativ pilotpolicy begrenser risikofylte objekter ([PS-OBJ-019](../product-spec/03-utlansobjekter.md))
- representanttilgang ved død eller varig utilgjengelighet er deaktivert og testet utilgjengelig, så lenge OD-0003 ikke er avgjort
- kjente mangler er dokumentert og vurdert

## Port E — Før bred/offentlig lansering

I tillegg til pilotport:
- OD-0001 er ferdig juridisk/sikkerhetsmessig
- OD-0002 har endelige retentionregler
- OD-0007 juridisk lanseringsgjennomgang er fullført
- OD-0008 er løst dersom organisasjonen har behovet
- uavhengig sikkerhetsgjennomgang/penetrasjonstest
- tilgjengelighetsgjennomgang mot gjeldende krav
- driftsberedskap, restore og hendelseshåndtering er dokumentert

## Status 15. oktober 2026

Hver rad sier hva slags sjekk påstanden hviler på:

- **Test:** databasetester (pgTAP), integrasjonstester og nettlesertester i CI. De kjører i sin helhet for hver kodeendring, både i PR-en og på `main`, og ukentlig på `main`; endringer i bare dokumentasjon eller stilene til én side får de kontrollene som er relevante ([CI-kontroller](local-development.md#ci-kontroller)). Hemmelighetsskanning og avhengighetskontroll kjører for hver endring.
- **Produksjon:** lest fra eller kjørt mot det hostede oppsettet (Supabase, Vercel og www.lånbort.no).
- **Uavhengig:** gjort av noen utenfor prosjektet. Ingen slik gjennomgang er gjort ennå. Alt under er bygget og sjekket av Claude.

### Port A og B

Oppfylt. Port A er beskrevet under Fase 1 i [implementeringsplanen](README.md). Port B dekkes av domenetestene for WP-31–35 og WP-45, også PS-LOAN-018–019 og PS-LOAN-022 (pgTAP 0054). Sjekk: test.

### Port C: under ombygging

Kravene ble endret 10. desember 2026 da ende-til-ende-krypteringen ble avviklet ([ADR-0012](../architecture/decisions/ADR-0012-serverbasert-privat-chat.md), #254). Status for hvert krav settes i sluttgjennomgangen av #254, når den nye chatten og oppryddingen i databasen er i produksjon. Den tidligere statusen, med unntaket for den uavhengige kryptografiske gjennomgangen (OD-0056), står i git-historikken.

### Port D: oppfylt etter de interne sjekkene

Piloten åpnes først når produkteier legger inn de første deltakerne ([drift av piloten](pilot-operations.md#slik-legger-produkteier-til-en-deltaker)).

| Krav | Status | Sjekk |
| --- | --- | --- |
| Fase 1–3-kritiske flyter er ende-til-ende-testet | Ja. Hele nettleserpakken var grønn på desktop 10. oktober 2026 (302 tester). Hovedflytene var grønne på mobil (Pixel 7, 97 tester): lån, retur, uenighet, anmeldelser, blokkering, moderering, kontolivssyklus, saker og vanskelige tilstander. 11. oktober 2026 ble hele pakken kjørt mot produksjonsbygget med privat chat og plattformforvaltning av, som i produksjon: 293 tester var grønne, blant dem registrering, venner, miljøer, utlån, retur, rapportering og varsler. De 20 som feilet eller ikke kjørte, krever chat eller forvaltning slått på. Rapport til administratorene, tilbaketrekking og lukking ble i tillegg kjørt til ende uten forvaltning, og Lånbort vises da som ikke tilgjengelig | Test |
| WP-70 er grønn | Ja | Test |
| WP-71 er grønn | Ja | Test |
| Backup/restore med gjenoppretting mot et hostet miljø | Ja. En ekte backup av produksjon er gjenopprettet til et isolert miljø 10. og 11. oktober 2026. Gjenoppretting av Supabases egen backup er ikke øvd | Produksjon |
| Backupnivå besluttet, satt opp og verifisert | Ja, «To lag» (OD-0022). Det er verifisert med gjenoppretting 11. oktober 2026 | Produksjon |
| Fartsgrenser og misbruksvern | Ja (WP-73). Bildeopplastinger har egen grense (#187) | Test |
| Betjent kanal for sikkerhetshenvendelser | Ja. `CONTACT_EMAIL` (sikkerhet@lånbort.no) videresendes til produkteier, og GitHubs private sårbarhetsmeldinger er på | Produksjon |
| Produksjonshemmeligheter skilt fra utvikling | Ja. De ligger bare i Vercel og GitHub | Produksjon |
| OD-0002 har en pilotpolicy | Ja ([oppbevaring](retention.md)) | Test; jobben kjører i produksjon |
| OD-0006 avgjort | Ja | – |
| WebAuthn før privilegerte forvalterhandlinger | Bygget (ADR-0011), men av i produksjon. `PLATFORM_STEWARDS_ENABLED` finnes ikke i Vercel, og forvalterrutene svarer «finnes ikke». Uten bryteren får ingen sesjon `aal2`, så alle privilegerte handlinger avvises. Forvalteren får sikkerhetsvarsel, også på e-post, når passkeys endres og når rollen trekkes tilbake (#197) | Test; produksjon 11. oktober 2026 |
| Pilotpolicy for risikofylte objekter | Ja (PS-OBJ-019) | Test |
| Representanttilgang er av og testet utilgjengelig | Ja (pgTAP 0030) | Test |
| Kjente mangler er dokumentert og vurdert | Ja ([kjente mangler](pilot-operations.md#kjente-mangler)) | – |

I tillegg er trusselmodellen revidert før piloten ([sikkerhet og trusselmodell](../architecture/08-sikkerhet-og-threat-model.md)). Alle migrasjonene på main er kjørt i produksjon, og det er sjekket 11. oktober 2026.

### Port E: gjenstår

| Krav | Status |
| --- | --- |
| OD-0001 ferdig juridisk og sikkerhetsmessig | Åpen. Pilotgrensen gjelder til da |
| OD-0002 endelige oppbevaringsregler | Åpen. Pilotpolicyen gjelder |
| OD-0007 juridisk lanseringsgjennomgang | Åpen |
| OD-0008, dersom behovet finnes | Åpen |
| Uavhengig sikkerhetsgjennomgang eller penetrasjonstest | Ikke gjort |
| Tilgjengelighetsgjennomgang mot gjeldende krav | Automatisk sjekk (axe) på mobil og desktop i CI. Manuell gjennomgang med skjermleser og det endelige WCAG-målet (PS-NFR-010) gjenstår |
| Driftsberedskap, restore og hendelseshåndtering dokumentert | Dokumentert for piloten ([drift](pilot-operations.md), [backup](backup-restore.md)). Punktene under «Gjenstår før bred lansering» i [trusselmodellen](../architecture/08-sikkerhet-og-threat-model.md#gjenstår-før-bred-lansering) står igjen |
