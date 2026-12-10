# ADR-0012 — Privat chat som vanlig, serverbasert meldingstjeneste

**Status:** Vedtatt (produkteier, 10. desember 2026). Erstatter [ADR-0010](ADR-0010-e2ee-protokoll-enheter-og-recovery.md) og krypteringsdelen av [ADR-0003](ADR-0003-e2ee-separasjon.md); skillet mellom privat chat, lånehendelser og saker i ADR-0003 står.
**Forankring:** PS-COM-004–PS-COM-007, PS-COM-009, PS-COM-013, PS-COM-017, PS-COM-018, PS-NFR-007, PS-NFR-008, ADR-0002, ADR-0004, ADR-0007

## Beslutning i korte trekk

- Privat chat er en **vanlig, privat meldingstjeneste**, slik man kjenner den fra for eksempel FINN.no. Meldingene lagres som tekst i databasen og hentes av serveren på vegne av samtalens deltakere. Det finnes ingen ende-til-ende-kryptering, ingen chat-enheter og ingen nøkler i nettleseren.
- **Kryptering under overføring** (TLS overalt) og **ved lagring** gjøres av plattformene: Supabase krypterer databasen, backupene og fillageret (AES-256, med nøkler beskyttet i HSM). Lånbort lager ingen egen kryptografi.
- **Tilgang** avgjøres på serveren (ADR-0002): bare samtalens deltakere leser og skriver. Miljøadministratorer og plattformforvaltere har ingen vei til private samtaler, og det finnes ikke noe grensesnitt for å lese andres meldinger.
- Chat virker **med en gang etter vanlig innlogging**, på alle enheter, med hele historikken. Det er ingen aktivering, merknad, kobling av enheter, gjenopprettingsnøkkel eller sikkerhetskode.
- Reglene som ikke skyldes krypteringen, står: hvem som kan starte en samtale, blokkering, én samtale per personpar, lånelogistikk ved blokkering, personlig skjuling og demping, ingen lesebekreftelser, samlede varsler uten meldingstekst og melding som saksdokumentasjon bare når en part selv velger det.

## Hvorfor

E2EE (ADR-0010) ga uforholdsmessig mye kompleksitet og friksjon: rundt 24 000 linjer klient-, server- og protokollkode, egne enheter og nøkler per konto, kobling med QR-kode, gjenopprettingsnøkler, historikk som bare fantes på enhetene, egne sikkerhetshoder for chatsidene og et krav om uavhengig kryptografisk gjennomgang (Port C) som piloten måtte gjøre unntak fra (OD-0056). Lånbort er en utlånsplattform, ikke en sikker meldingstjeneste. Meldingene handler om å avtale henting og levering, og risikobildet tilsvarer det i andre markedsplasser med privat meldingsfunksjon. Sikkerhetsnivået skal stå i forhold til formålet, og enkelhet er et eget kvalitetskrav.

Det vi gir opp, er vern mot at noen med tilgang til produksjonsdatabasen eller backupene leser meldinger. Det vernet erstattes av vanlige tiltak: streng tilgangsstyring til driften, kryptering ved lagring, ingen innsyn i appen og logging av unntaksvis innsyn (se «Administrativt innsyn»).

## 1. Data

| Tabell | Innhold |
| --- | --- |
| `chat_conversations` | Samtale: type (`private` eller `loan_logistics`), personparet eller lånets logistikkanal, sist aktivitet |
| `chat_participants` | Deltaker: skjult (PS-COM-009), dempet, sist lest (bare for egne uleste og varsler, aldri vist for den andre, PS-COM-004) |
| `chat_messages` | Melding: samtale, avsender, tekst, tidspunkt |

Meldingsteksten er ren tekst, høyst 4000 tegn (like langt som et saksinnlegg, så en melding kan legges fram i en sak). En melding i lånelogistikk-kanalen er høyst 500 tegn («korte meldinger», PS-COM-007). Det tilsvarer omtrent grensen før, som var én krypteringsblokk på om lag 1000 byte. En melding kan ikke endres eller slettes enkeltvis i piloten. Chatten har ingen vedlegg (se punkt 7).

Det finnes ingen enhetstabeller, nøkkeltabeller, leveringskø per enhet, arkiver eller sikkerhetskopier av nøkler. Meldinger lagres én gang og hentes av hver deltaker så mange ganger det trengs.

## 2. Tilgangskontroll

- Nettleseren har ingen direkte tilgang til tabellene. All lesing og skriving går gjennom domenekommandoer og -spørringer med policy (ADR-0002, [serverens grense](../../implementation/server-boundary.md)).
- **Lese** en samtale og dens meldinger: bare deltakerne. Alle andre, også administratorer og plattformforvaltere, får samme svar som for en samtale som ikke finnes (`not_found`). En deaktivert konto kan fortsatt lese sine samtaler.
- **Skrive:** bare en aktiv deltaker, og bare mens samtalen er åpen. Blokkering i en av retningene eller en inaktiv deltaker stenger ordinær chat (PS-USR-006); logistikkanalen følger lånets tilstand (PS-COM-007).
- **Starte:** venner, eller den som har fått en strukturert kontakt fra den andre (PS-COM-006). En blokkert, inaktiv eller ukjent person ser ut som ingen.
- Sidevis henting av historikk sjekker deltakelse for hver forespørsel; meldings-ID-er gir ingen tilgang alene.
- Fartsgrenser for sending og start av samtaler (WP-73).
- Tilgangskontrollen testes på databasenivå (pgTAP), i domenet (integrasjonstester med negative tilfeller) og i autorisasjonsprobene (WP-70) for hver rute med samtale- eller meldings-ID.

## 3. Livssyklus, varsler og synkronisering

- Samtaler, skjuling, demping og logistikkanalens åpning og stenging følger de samme reglene som før.
- Nye meldinger gir ett samlet informasjonsvarsel per samtale med avsenderens navn og antall, aldri meldingstekst (PS-COM-018). E-post er av som standard og generisk når den er på.
- Klienten henter nye meldinger og samtalelisten mens Samtaler er åpen (hvert 15. sekund og når fanen får fokus), slik som før. Det innføres ingen sanntidstjeneste.
- «Sist lest» lagres per deltaker på serveren, så uleste og varsler stemmer på alle enhetene.
- Sletter en deltaker kontoen, står samtalen for den andre, med avsenderen vist som tidligere bruker (som med E2EE, der mottakeren beholdt sin kopi). Når ingen av deltakerne har konto lenger, slettes samtalen med meldingene. Detaljene står i [oppbevaringen](../../implementation/retention.md).
- Gjenoppretting fra backup trenger ingen særbehandling av chat.

## 4. Saksdokumentasjon (WP-46)

«Legg fram i sak» er fortsatt en aktiv handling fra en part: brukeren velger konkrete meldinger, og serveren kopierer dem til saken etter å ha sjekket at brukeren er deltaker i samtalen og part i saken. Kopien blir saksdata med meldings-ID, tidspunkt og avsender. Saksbehandleren får ingen tilgang til resten av samtalen (PS-COM-013). Fordi serveren kopierer meldingen selv, er kopien nå bevislig lik originalen.

## 5. Kryptering under overføring og ved lagring

- **Overføring:** HTTPS med HSTS mellom nettleser og app (Vercel), TLS mellom app og database (Supabase).
- **Lagring:** Supabase krypterer databasevolumer, backuper og Storage med AES-256, med nøkler beskyttet i FIPS 140-2-sertifiserte HSM-er ([Supabase Security](https://supabase.com/security), [databehandleravtalen](https://supabase.com/downloads/docs/Supabase+DPA+250314.pdf)).
- **Egen backup** (OD-0022): ligger som før i et privat GitHub-repo som bare produkteier har tilgang til, og GitHub krypterer lagringen. En egen krypteringsnøkkel ville måtte ligge på samme sted som gjenopprettingsøvelsen, og ville ikke beskytte mot mer ([backup og gjenoppretting](../../implementation/backup-restore.md)).
- Lånbort legger ikke på kolonnekryptering eller annen egen kryptografi. Nøklene ville måtte ligge hos serveren som leser meldingene, så det ville gi kompleksitet uten reelt vern.

## 6. Logging, feilrapporter og analyse

- Meldingstekst skal aldri havne i logger, feilrapporter, revisjonshendelser, domenehendelser, varsler, e-post eller analyse.
- Loggeren slipper bare gjennom felt på tillatelseslisten (`@lanbort/observability`); meldingstekst er ikke på den.
- Teksten valideres (lengde, tegn) før den sendes til databasen, slik at en databasefeil ikke kan ta med radinnholdet i en feilmelding. Feil fra databasen logges uten detaljfelt.
- Domenehendelser for chat inneholder bare ID-er og tilstand. Selve sendingen er ingen domenehendelse; varselet bygges fra ID-er og antall.
- Det er ingen analyse- eller tredjepartsskript i appen. Det innføres ingen automatisk overvåkning eller skanning av meldingsinnhold.

## 7. Vedlegg

Chatten har ingen vedlegg, og det bygges ikke nå. Hvis det kommer, gjelder: filene ligger i en privat bøtte uten offentlige lenker, og leveres bare gjennom en serverrute som sjekker at brukeren er deltaker i samtalen, med samme regler for lesing som meldingene.

## 8. Administrativt innsyn

- Appen har ingen funksjon for å lese andres meldinger, heller ikke for plattformforvaltere.
- Den som drifter Lånbort, har teknisk tilgang til databasen. Innsyn i meldinger skjer bare når det er nødvendig av rettslige grunner eller for å oppfylle en deltakers egen innsynsrett, etter produkteiers uttrykkelige ja i den konkrete saken, begrenset til formålet, og føres i driftsloggen med hvem, når, hvilken samtale og hvorfor ([pilotdrift](../../implementation/pilot-operations.md)).
- Moderering skjer som før på grunnlag av det en part selv rapporterer eller legger fram i en sak.

## 9. Enheter og innlogging

«Mine enheter» under Konto viser de innloggede enhetene (innloggingsøktene) med navn og type, og lar brukeren logge ut en enhet, for eksempel en mistet telefon. Det er en sikkerhetsmekanisme for innloggingen og har ingenting med chat å gjøre. Innlogging med engangskode på e-post, passkeys for forvaltere (ADR-0011) og planen for Vipps står uendret.

## 10. Overgang fra E2EE

Serveren hadde ingen meldingstekst; krypterte meldinger fantes bare lokalt på enhetene. Ingen ende-til-ende-kryptert melding gjøres serverlesbar. Chatten nullstilles: E2EE-tabellene, enhetene, nøklene og varslene som bare gjaldt krypteringen, fjernes med en egen migrasjon etter produkteiers ja, og nettleseren sletter sin lokale chatlagring ved neste besøk. `@lanbort/e2ee`, ts-mls, de egne sikkerhetshodene og omlastingen for chatsidene, `CHAT_ENABLED`-sperren og merknaden før bruk (PS-COM-023) fjernes helt. Det finnes ikke to meldingssystemer side om side etter overgangen.

## Hva produktet lover

Teksten i appen sier at meldingene er private mellom deltakerne, at de lagres kryptert hos Lånbort, og at ingen i Lånbort leser dem i vanlig drift, bare unntaksvis når loven krever det eller en deltaker selv ber om innsyn (punkt 8). Den sier ikke at de er ende-til-ende-kryptert.

## Konsekvenser

- Port C sitt krav om uavhengig kryptografisk gjennomgang og pilotunntaket OD-0056 bortfaller. Kravene om autorisasjon, personvern og at meldingstekst ikke lekker, gjelder som for andre private data.
- PS-COM-005, PS-COM-016, PS-COM-019, PS-COM-023, PS-COM-024 og PS-NFR-007 er endret eller erstattet i produktspesifikasjonen.
- Risikovurderingen, trusselmodellen og personvernsiden oppdateres.

## Når beslutningen må vurderes på nytt

- hvis Lånbort får formål eller brukergrupper der meldingene typisk er sensitive
- hvis juridisk vurdering (OD-0007) eller tilsyn krever sterkere vern av meldingsinnhold
- hvis det kommer vedlegg eller andre innholdstyper med høyere risiko
