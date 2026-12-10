# Kommunikasjon, varsler og saker

> **Status:** Arbeidsversjon av produktspesifikasjonen.

### PS-COM-001 — Varsel, chat og sak er ulike konsepter
**Forankring:** [Tre forskjellige kommunikasjonsformer](../vision/06-kommunikasjon-varsler-og-saker.md)

Systemet skal ikke bruke én universell innboks som semantisk modell. Varsler retter oppmerksomhet, chat støtter samtale, og saker støtter styrte prosesser med særskilt tilgang og ansvar.

### PS-COM-002 — Varslingspreferanser endrer ikke systemtilstand
**Forankring:** [Systemhendelser påvirkes ikke av varslingsvalg](../vision/06-kommunikasjon-varsler-og-saker.md)

Å slå av en kanal eller et informasjonsvarsel skal aldri hindre at en underliggende låne-, sikkerhets- eller saksstatus endres etter reglene.

### PS-COM-003 — Varsler har tre prioriteringsnivåer
**Forankring:** UX-P08; [Varslingspreferanser](../vision/06-kommunikasjon-varsler-og-saker.md)

- **Påkrevd:** kritiske konto-/sikkerhetshendelser og viktige hendelser i eksisterende lån. Skal alltid være tilgjengelig i appen.
- **Handlingsvarsel:** hendelser som vanligvis krever eller inviterer til handling. Skal være synlige i appen; eksterne kanaler kan slås av.
- **Informasjonsvarsel:** lavere prioritet og kan slås helt av.

### PS-COM-004 — Privat chat har ingen lesebekreftelser
**Forankring:** UX-P17; [Ingen lesebekreftelser i privat chat](../vision/06-kommunikasjon-varsler-og-saker.md)

Åpning eller lesing av privat melding skal ikke eksponeres som sosialt signal og skal aldri tolkes som samtykke.

### PS-COM-005 — Privat chat er privat for deltakerne
**Forankring:** [Privat kommunikasjon](../vision/06-kommunikasjon-varsler-og-saker.md#privat-kommunikasjon); ADR-0012

Privat fritekst mellom to brukere, inkludert privat samtale rundt et konkret lån, er bare tilgjengelig for samtaledeltakerne i appen. Miljøadministratorer og plattformforvaltere har ingen tilgang, og ingen i Lånbort leser meldingene i vanlig drift. Unntaksvis innsyn skjer bare når det er rettslig nødvendig eller for å oppfylle en deltakers egen innsynsrett, er avgrenset til formålet, krever produkteiers godkjenning og loggføres (ADR-0012 §8). Meldingene lagres på serveren, kryptert under overføring og ved lagring, og hele historikken er tilgjengelig på alle brukerens enheter rett etter vanlig innlogging, uten eget oppsett. Chatten er ikke ende-til-ende-kryptert (produkteier, 10. desember 2026; erstatter kravet om ende-til-ende-kryptering fra 4. oktober 2026). Strukturerte lånehendelser og den valgfrie meldingen i en låneforespørsel (PS-LOAN-004) er del av den strukturerte henvendelsen og omfattes ikke av dette kravet.

### PS-COM-006 — Ikke-venners første kontakt er kontrollert
**Forankring:** PS-USR-005

Før mottakeren åpner for fri samtale kan en ikke-venn bare sende den strukturerte henvendelsen som hører til den legitime produktkonteksten. En slik henvendelse skal ikke kunne brukes til meldingsspam.

### PS-COM-007 — Blokkert lån kan bruke snever logistikk
**Forankring:** VP-10, VP-11; [Direktemeldinger mellom brukere](../vision/06-kommunikasjon-varsler-og-saker.md)

Ved blokkering stenges ordinær fri chat. For reservert eller aktivt lån kan strukturerte handlinger og en tydelig avgrenset logistikk-kanal bestå for korte meldinger om overlevering, retur, tid, sted og objekt. Kanalen avsluttes først når lånet er avsluttet (eller når en av dem ikke lenger er part i lånet), og kan ikke stenges av én part mens lånet pågår. Hver part kan dempe samtalen (ingen varsler) eller arkivere den (fjerne den fra egen samtaleliste, som PS-COM-009); det påvirker ikke den andre parten. Trakassering rapporteres og håndteres med vanlig moderering. (Produkteier, 6. oktober 2026, OD-0020.)

### PS-COM-008 — Strukturert avtaleinnhold er systemdata
**Forankring:** VP-15

Forespørsler, godkjenning/avslag, tidsendringer, returbekreftelser og andre avtalerelevante handlinger skal representeres som strukturerte hendelser som systemet kan validere og historisere; de skal ikke bare finnes i fritekst.

### PS-COM-009 — «Fjern fra mine samtaler» er personlig skjuling
**Forankring:** [Fjerning av chat fra egen visning](../vision/06-kommunikasjon-varsler-og-saker.md)

Handlingen påvirker bare egen samtaleliste og sletter ikke den andre partens historikk eller underliggende felles data. Generell «slett for alle» inngår ikke i kjerneproduktet.

### PS-COM-010 — Administratorkontakt tilhører funksjonen
**Forankring:** [Kontakt med administratorene i et miljø](../vision/06-kommunikasjon-varsler-og-saker.md)

En administrativ samtale med et miljø tilhører miljøets administratorfunksjon. Den kan tildeles en saksbehandler, men går tilbake til felles kø dersom vedkommende mister rollen eller blir utilgjengelig. Historikken følger saken, ikke personen.

### PS-COM-011 — Saksbehandling har eksplisitt tilgang og tildeling
**Forankring:** VP-16; [Saksbehandler](../vision/06-kommunikasjon-varsler-og-saker.md)

En sak har kontekst, parter, autoriserte saksbehandlerroller og eventuelt én ansvarlig saksbehandler. Tildeling gir ikke bredere myndighet enn sakstypen tilsier.

### PS-COM-012 — Første forklaringsrunde kan være separat
**Forankring:** VP-12; [Separate forklaringer ved konflikt](../vision/06-kommunikasjon-varsler-og-saker.md)

For konfliktsaker der uavhengige forklaringer er viktige skal systemet kunne holde partenes første forklaringer skjult for hverandre til saksprosessen åpner for videre deling.

### PS-COM-013 — Privat chat åpnes ikke automatisk for saksbehandler
**Forankring:** VP-08; [Ingen automatisk åpning av privat chat ved konflikt](../vision/06-kommunikasjon-varsler-og-saker.md)

Opprettelse av sak gir ikke administrator eller plattformforvalter adgang til privat chat. En part kan selv sende inn en kopi eller annet materiale; den innsendte kopien blir deretter saksdata.

### PS-COM-014 — Saksdata korrigeres uten stille omskriving
**Forankring:** VP-15

Faktiske korrigeringer og endret vurdering registreres som nye saks-/revisjonshendelser.

### PS-COM-015 — Melding om mulig dødsfall er egen konfidensiell verifikasjonssak
**Forankring:** [Melding om mulig dødsfall eller varig utilgjengelighet](../vision/06-kommunikasjon-varsler-og-saker.md)

Meldingen skal ikke automatisk endre konto, lån eller tilgang. Bare autoriserte plattformforvaltere skal behandle verifikasjonen.

### PS-COM-016 — Nye godkjente chat-enheter utløser sikkerhetsvarsel
**Status:** Utgått 10. desember 2026 (ADR-0012). Det finnes ikke lenger chat-enheter. Teksten under er historikk.

**Forankring:** UX-P08; PS-COM-003, PS-COM-005; ADR-0010 §5

Når en eksisterende, godkjent enhet godkjenner kobling av en ny chat-enhet til kontoen, skal kontoeieren få ett påkrevd varsel i appen og en sikkerhetsmelding til sin verifiserte e-postadresse. Hendelsen varsles også når kontoeieren selv utførte godkjenningen: en uventet ny enhet kan bety at kontoen er kompromittert. Varselet viser bare at en enhet er koblet til, forklarer at den kan motta nye meldinger, men ikke automatisk tidligere historikk, og leder til «Konto › Mine enheter», slik at en ukjent enhet kan tilbakekalles. Det skal ikke inneholde private nøkler, chatinnhold eller annen sensitiv samtaleinformasjon. Varsling opprettes fra den allerede registrerte `chat.device_linked`-hendelsen gjennom den idempotente varslingsmotoren, slik at samme kobling ikke gir duplikater. Et mislykket varsel må ikke rulle tilbake en gyldig enhetskobling.

### PS-COM-017 — Én privat samtale per personpar
**Forankring:** PS-COM-005, PS-COM-007; UX-IA-014

To personer har én privat samtale, også når de har flere lån eller forespørsler mellom seg. Lån og forespørsler lenker til den samme samtalen, og samtalen viser de pågående lånene og forespørslene mellom partene. Lånelogistikk-kanalen ved blokkering (PS-COM-007) er en egen samtale knyttet til hvert enkelt pågående lån. (Produkteier, 9. oktober 2026, OD-0045.)

### PS-COM-018 — Varsel om nye meldinger samles per samtale
**Forankring:** PS-COM-002–PS-COM-004, PS-COM-007; ADR-0012 §3 og §6

Nye meldinger i en samtale gir ett samlet informasjonsvarsel i appens varslingssenter, på som standard. Varselet viser avsenderens navn og antall nye meldinger, men aldri meldingstekst, vedlegg eller hvilket lån det gjelder. Nye meldinger før samtalen er åpnet, oppdaterer samme varsel i stedet for å lage nye, og varselet regnes som lest når samtalen åpnes. E-post er et frivillig valg som er av som standard; slått på er e-posten generisk og viser verken avsender, lån eller meldingsinnhold. Demping av en samtale gjelder bare meldingsvarsler fra den samtalen, aldri påkrevde sikkerhetsvarsler eller varsler om bindende lånehendelser. (Produkteier, 9. oktober 2026, OD-0043.)

### PS-COM-019 — Gjenopprettingsnøkkelen tilbys uten å mase
**Status:** Utgått 10. desember 2026 (ADR-0012). Det finnes ikke lenger gjenopprettingsnøkler. Teksten under er historikk.

**Forankring:** ADR-0010 §8; UX-P08

Gjenopprettingsnøkkelen for privat chat tilbys én gang rett etter at privat chat er slått på, med «Ikke nå», og kan alltid lages fra «Mine enheter». Den som takket nei, får én diskret påminnelse i Samtaler som ikke hindrer bruk, etter at hen faktisk har begynt å utveksle meldinger, og bare så lenge ingen gjenopprettingsnøkkel finnes. Det gis ingen gjentatte dialoger eller regelmessige påminnelser. Tekster om gjenoppretting lover bare at sikkerhetskopierte meldinger kan hentes tilbake. (Produkteier, 9. oktober 2026, OD-0044.)

### PS-COM-023 — Privat chat i piloten tas i bruk med åpne øyne
**Status:** Utgått 10. desember 2026 (ADR-0012). Merknaden og sperren skyldtes den ikke gjennomgåtte krypteringen; chat virker nå med en gang etter innlogging. Teksten under er historikk.

**Forankring:** PS-COM-005, PS-NFR-015; OD-0056

Så lenge privat chat er på uten den uavhengige kryptografiske gjennomgangen Port C krever, får hver bruker, før første gangs bruk, en kort og forståelig forklaring: krypteringen er laget og testet internt, men ikke gjennomgått av uavhengige, så det kan finnes uoppdagede svakheter; sensitive opplysninger bør ikke skrives; og chat kan bli slått av på kort varsel. Brukeren bekrefter aktivt å ha lest og forstått dette før chat slås på for kontoen, og serveren tar ikke imot en chatnøkkel uten bekreftelsen. Chat er frivillig: resten av Lånbort virker uten. Chat er bare tilgjengelig mens Lånbort er en lukket pilot for inviterte. (Produkteier, 11. oktober 2026, OD-0056.)

### PS-COM-020 — En rapport eller mekling lukkes med en kort avslutningsmelding
**Forankring:** VP-15, VP-16; PS-COM-011, PS-TRUST-013; OD-0038

Når en rapport eller en mekling lukkes, skriver behandleren en kort, forståelig avslutningsmelding til partene. Den sier at saken er avsluttet og eventuelt hvor prosessen står, men røper ikke konfidensielle vurderinger, tiltak mot andre, andre parters beskyttede opplysninger eller hvem som rapporterte. En mekling kan avsluttes med en nøytral oppsummering av om partene ble enige. Administratoren avgjør aldri privatrettslig skyld (PS-TRUST-013). Meldingen blir sakens siste innlegg.

### PS-COM-021 — Den som åpnet en sak, kan trekke den, men ikke stanse en nødvendig vurdering
**Forankring:** VP-16, VP-17; PS-COM-010, PS-COM-011; OD-0040

Den som tok kontakt med administratorene, kan selv avslutte henvendelsen mens den er åpen. Den som sendte en rapport, kan trekke rapporten. Det sletter ikke opplysningene som er sendt inn, og stanser ikke en nødvendig sikkerhets- eller modereringsvurdering: en autorisert behandler kan videreføre vurderingen og et eventuelt tiltak. En mekling kan ikke lukkes ensidig av én part, bare av en habil administrator. Forskjellen vises tydelig der handlingen tilbys.

### PS-COM-022 — En mekling lukkes ikke automatisk når partene avklarer lånet
**Forankring:** PS-LOAN-013, PS-LOAN-014, PS-LOAN-017, PS-COM-011; OD-0041

Når partene selv avklarer et lån som har en åpen mekling, står saken åpen. Den viser lånets gjeldende status og at partene har avklart lånet, og behandleren får «Lukk saken» som neste steg. Dette er en oppryddingsoppgave og skal ikke gå foran tidskritiske saker i køen.

### PS-COM-024 — Enheter for privat chat er lette å kjenne igjen
**Status:** Erstattet 10. desember 2026 (ADR-0012 §9): det finnes ikke lenger chat-enheter. Gjenkjenningen gjelder videre for de innloggede enhetene under «Mine enheter», men navnet og typen kommer nå automatisk fra det nettleseren sier, og brukeren kan ikke lenger endre dem. Teksten under er historikk.

**Forankring:** PS-COM-005, PS-COM-016; ADR-0010 §5 og §7

En enhet for privat chat vises med et forståelig navn og et ikon for typen (mobil, nettbrett eller PC). Ved registrering foreslås navn og type ut fra det nettleseren selv sier om enheten, for eksempel «Windows-PC · Edge» eller «iPhone · Safari», uten ekstra steg. Det som ikke kan avgjøres sikkert, foreslås ikke; da vises en nøytral betegnelse. Brukeren kan senere endre navn og type under «Mine enheter», og endringen vises likt på alle brukerens enheter. Listen viser hvilken enhet som er i bruk nå, operativsystem og nettleser når de er kjent, og skiller flere registreringer fra samme fysiske enhet. En enhet som venter på godkjenning, vises med navnet og typen den selv oppgir, tydelig merket som ubekreftet. Navn og type er bare visning: de brukes aldri som sikkerhetsbevis, vises bare for kontoens eier og endrer ikke kryptografisk identitet, godkjenning eller tilbakekalling. Enheter registrert før dette fyller inn det de selv kan si, neste gang de åpnes. (Produkteier, 15. oktober 2026.)

## Kanalstandard for pilot

Alle relevante hendelser representeres i appens varslingssenter. Verifisert e-post brukes som reservekanal for sikkerhets-/kontohendelser og tidskritiske hendelser i allerede godkjente lån. Vanlige handlings- og informasjonsvarsler skal kunne konfigureres uten at dette endrer systemtilstand. Web push kan legges til når teknisk støtte og samtykke er på plass.
