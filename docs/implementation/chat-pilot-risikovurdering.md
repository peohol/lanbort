# Risikovurdering: privat chat

> **Status:** Revidert 10. desember 2026 da privat chat ble en vanlig, serverbasert meldingstjeneste ([ADR-0012](../architecture/decisions/ADR-0012-serverbasert-privat-chat.md), #254). Erstatter vurderingen fra 11. oktober 2026 av ende-til-ende-kryptert chat uten uavhengig gjennomgang (OD-0056), som står i git-historikken. Gjelder den lukkede piloten og skal vurderes på nytt før bred lansering (Port E).

## Hva som vurderes

Privat chat lar to brukere skrive til hverandre om lån, henting og levering. Meldingene lagres som tekst i databasen, og serveren leser dem på vegne av samtalens deltakere. Bare deltakerne har tilgang i appen; miljøadministratorer og plattformforvaltere har ingen. Plattformene krypterer under overføring og ved lagring, også backupene. Det er ingen ende-til-ende-kryptering, og chat virker med en gang etter innlogging på alle enheter.

Meldingene handler normalt om å avtale lån. Risikobildet tilsvarer andre markedsplasser med privat meldingsfunksjon, som FINN.no. Vurderingen dekker personvernet til deltakerne og misbruk av chatten; resten av sikkerhetsbildet står i [trusselmodellen](../architecture/08-sikkerhet-og-threat-model.md).

## Hva vi gir opp, og hvorfor det er forsvarlig

Med ende-til-ende-kryptering kunne heller ikke den som drifter Lånbort lese meldingene. Det vernet er borte: den som har tilgang til produksjonsdatabasen eller backupene, kan teknisk sett lese meldinger. Det er forsvarlig fordi

- meldingene gjelder lån av ting, ikke sensitive forhold, og Lånbort ber ikke om sensitive opplysninger
- bare produkteier og Claude-øktene som jobber for ham har tilgang til produksjonsdatabasen, Supabase og backup-repoet (Claude gjennom Supabase-koblingen og arbeidsflyten «Supabase production»), og ingen av dem henter meldingstekst uten produkteiers ja etter rutinen
- innsyn skjer bare når det er rettslig nødvendig eller en deltaker selv ber om det, etter den dokumenterte rutinen: med produkteiers ja i den konkrete saken, begrenset til formålet og ført i driftsloggen ([pilotdrift](pilot-operations.md#innsyn-i-private-meldinger))
- E2EE ga uforholdsmessig mye kompleksitet og friksjon, og kompleksitet er i seg selv en sikkerhetsrisiko

## Risikoene

| Risiko | Sannsynlighet | Konsekvens | Tiltak |
| --- | --- | --- | --- |
| En feil i tilgangskontrollen lar en annen bruker lese en samtale | Lav. Én policy for lesing og skriving, sjekket for hver forespørsel | En uvedkommende leser meldinger | Domenepolicyer på serveren (ADR-0002), ingen direkte tilgang fra nettleseren, nøytralt svar til alle andre, tester på databasenivå, i domenet og i WP-70-probene for hver chatrute |
| En administrator eller forvalter leser andres meldinger | Lav | Brudd på løftet om privat chat | Ingen funksjon i appen gir slik tilgang; moderering bygger bare på det en part selv rapporterer eller legger fram i en sak |
| Noen i driften leser meldinger uten grunn | Lav. Bare produkteier og Claude-øktene som jobber for ham har tilgang | Brudd på personvernet | Rutinen for unntaksvis innsyn med logg, som også gjelder Claude: spørringer mot meldingene henter aldri meldingsteksten uten produkteiers ja; personvernsiden sier at ingen i Lånbort leser meldingene i vanlig drift, og når det unntaksvis kan skje |
| Meldingstekst havner i logger, feilrapporter, varsler eller e-post | Lav | Teksten spres og lagres lenger enn samtalen | Loggen tar bare felt på en tillatelsesliste, teksten valideres før lagring, varsler og e-post har aldri meldingstekst, ingen analyse eller tredjepartsskript |
| Overtatt konto eller mistet enhet gir tilgang til hele historikken | Lav til middels | Inntrengeren leser brukerens samtaler | Innlogging med engangskode på e-post; «Mine enheter» lar brukeren logge ut en mistet enhet; sikkerhetshenvendelser har betjent kanal |
| Lekket backup eller database | Lav | Alle meldinger kan leses | Supabase krypterer ved lagring (AES-256), den egne backupen ligger i et privat repo som bare produkteier og Claude-øktene som jobber for ham har tilgang til, backuper beholdes i 7 dager |
| Trakassering eller svindel i chat | Lav i en lukket pilot | Ubehag eller tap for en deltaker | Første kontakt krever en sammenheng, blokkering stenger samtalen, fartsgrenser, rapportering og «Legg fram i sak» |
| XSS eller kompromittert webleveranse | Lav | Skript kan lese det brukeren ser | CSP med nonce, ingen tredjepartsskript, låste avhengigheter, Gitleaks og `pnpm audit` i CI; meldingstekst vises bare som tekst |

Samlet: restrisikoen er lav og står i forhold til formålet. Den viktigste gjenværende risikoen er tilgangen driften har til databasen, og den håndteres med at bare produkteier og Claude-øktene som jobber for ham har tilgang, og at innsyn bare skjer etter rutinen, også for Claude.

## Overgangen fra E2EE

Serveren hadde ingen meldingstekst, og ingen ende-til-ende-kryptert melding gjøres serverlesbar. Chatten nullstilles med produkteiers ja (10. desember 2026): den gamle testsamtalen, enhetene, nøklene og chatvarslene slettes, og nettleserne sletter sin lokale chatlagring ved neste besøk ([ADR-0012](../architecture/decisions/ADR-0012-serverbasert-privat-chat.md) punkt 10).

## Hva som gjenstår før bred lansering

- vurdere på nytt om formålet eller brukergruppene gjør meldingene mer sensitive (ADR-0012, «Når beslutningen må vurderes på nytt»)
- juridisk gjennomgang av personvernerklæringen og innsynsrutinen (OD-0007)
- uavhengig sikkerhetsgjennomgang eller penetrasjonstest som også dekker chatten (Port E)

## Hvis noe skjer

Følg [alvorlige hendelser](pilot-operations.md#alvorlige-hendelser). Har uvedkommende fått tilgang til meldinger: steng tilgangen først, sikre loggene, og vurder om deltakerne og Datatilsynet skal varsles.
