# Chat, varsler og saker

> **Status:** Systemarkitektur v0.1.

## Privat chat

### Lagring og tilgang
Privat chat er en vanlig, serverbasert meldingstjeneste ([ADR-0012](decisions/ADR-0012-serverbasert-privat-chat.md)):
- meldingene lagres som tekst i databasen, kryptert under overføring og ved lagring av plattformen
- bare samtalens deltakere leser og skriver, håndhevet av domenepolicyer på serveren
- administrator- og plattformforvalterroller gir ingen tilgang, og det finnes ikke noe grensesnitt for å lese andres meldinger
- historikken er tilgjengelig på alle brukerens enheter etter vanlig innlogging
- meldingstekst havner aldri i logger, hendelser, varsler eller analyse

Den tidligere ende-til-ende-krypteringen ([ADR-0010](decisions/ADR-0010-e2ee-protokoll-enheter-og-recovery.md)) er erstattet.

### Metadata
Serveren lagrer samtale-ID, deltakere, avsender, tidspunkt og hvor langt hver deltaker har lest. Metadata skal minimeres og ikke brukes til sosial rangering/profilering.

### Ingen lesebekreftelser
Den andre deltakeren får aldri vite om en melding er lest. Serveren lagrer hvor langt hver deltaker selv har lest, bare for egne uleste og varsler.

## Lånelogistikk ved blokkering

Logistikk-kanalen bruker samme meldingstjeneste som privat chat, men har egen samtaletype og servervalidert livssyklus:
- eksisterer bare for konkret kvalifisert lån
- tillater bare deltakende parter
- kan stenges av sikkerhetstiltak
- stenges når lånet ikke lenger krever logistikk

## Strukturerte lånehendelser

Forespørsel, godkjenning, avtaleendring, overlevering og retur er ikke chat. UI kan vise dem i en samtalelignende tidslinje, men data kommer fra domenedatabasen og skal kunne valideres uten å dekryptere privat tekst.

## Administrative saker

Administrative samtaler/saker lagres serverlesbart med:
- case-ID og type
- organisatorisk kontekst
- deltakere og roller
- tildelt saksbehandler
- eksplisitte skrive-/leserunder
- vedlegg og innsendt dokumentasjon
- revisjonshendelser

Tilgangen kontrolleres per sak. Inhabilitet overstyrer generell administratorrolle.

## Privat melding som dokumentasjon

Klienten tilbyr eksplisitt «Legg fram i sak». Brukeren velger konkrete meldinger, og serveren kopierer dem til saken etter å ha sjekket at brukeren er deltaker i samtalen og part i saken. Det finnes ingen mekanisme som åpner resten av samtalen for saksbehandleren.

## Varsler

Varselobjekt opprettes fra domenehendelser. Eksterne leveranser skal som standard inneholde minst mulig sensitiv tekst, særlig for skjulte miljøer og saker. E-post/push kan bruke generisk formulering som «Du har en ny hendelse i Lånbort» når mer detalj kan røpe kontekst.

Leveringsfeil påvirker ikke domenehendelsen. Retry skjer asynkront og idempotent.
