# ADR-0010 — E2EE-protokoll for privat chat: MLS, kontonøkkel, enheter og recovery

**Status:** Erstattet av [ADR-0012](ADR-0012-serverbasert-privat-chat.md) (produkteier, 10. desember 2026). Beholdes som beslutningshistorikk; ingenting her gjelder lenger. Opprinnelig vedtatt 4. oktober 2026 (lukket OD-0005).
**Forankring:** PS-COM-004–PS-COM-007, PS-COM-009, PS-COM-013, PS-NFR-007, PS-NFR-008, ADR-0002, ADR-0003, ADR-0007

## Beslutning i korte trekk

- Privat chat bruker **Messaging Layer Security (MLS, RFC 9420)**, IETF-standarden for ende-til-ende-kryptert gruppemeldinger. Vi lager ingen egen protokoll.
- Hver **enhet** er et eget medlem i MLS-gruppen. En samtale mellom to personer er en gruppe med alle enhetene til begge.
- Hver **konto** har en **kontonøkkel** som bare finnes på kontoens egne godkjente enheter. Den signerer hvilke enheter som tilhører kontoen. Kontakter husker kontonøkkelen og varsles hvis den endres.
- En **ny enhet** får tilgang til samtaler bare når en eksisterende enhet godkjenner den, og ser bare meldinger sendt etter at den kom med. Innlogging alene gir ingen tilgang.
- **Recovery** skjer med en gjenopprettingsnøkkel som bare brukeren har. Har brukeren mistet alle enheter og gjenopprettingsnøkkelen, får kontoen ny kontonøkkel, kontaktene varsles, og gammel historikk er tapt. Det finnes ingen servervei til klartekst.
- Serveren er bare **leveringstjeneste**: den lagrer ciphertext og offentlige nøkler, bestemmer rekkefølgen på gruppeendringer og håndhever hvem som får sende til hvem. Den har aldri en nøkkel som kan dekryptere en privat melding.
- Biblioteket er **ts-mls** (MIT, ren TypeScript), låst til eksakt versjon og kapslet i pakken `@lanbort/e2ee`. Ingen annen kode bruker ts-mls direkte.

## Krav beslutningen oppfyller

Fra produkteiers normative prinsipper (4. oktober 2026), PS-COM-005 og PS-NFR-007:

1. reell E2EE: server, database og plattformforvalter kan under normal drift ikke dekryptere privat meldingsinnhold
2. veletablert protokoll og bibliotek, konservative valg
3. eksplisitt modell for flere enheter, nøkkelbytte, enhetstap og recovery
4. ingen skjult serverbakdør i recovery; tapt historikk er bedre enn svekket E2EE
5. ny enhet får ikke gammel historikk bare fordi brukeren kan logge inn
6. ærlig beskrivelse av hva webklienten kan love
7. kryptografisk materiale havner aldri i logger, revisjonshendelser eller analyse

## 1. Protokoll: MLS (RFC 9420)

MLS er valgt fordi den er en publisert IETF-standard med formell sikkerhetsanalyse, og fordi modellen passer kravene uten tillegg:

- **Flere enheter er innebygd:** hver enhet er et medlem (blad) i gruppen, med egne nøkler.
- **Forward secrecy:** nøkler slettes etter bruk, så en senere kompromittert enhet kan ikke lese gamle meldinger fra serveren.
- **Post-compromise security:** når en enhet bytter nøkler (commit), mister en angriper som hadde stjålet gammel tilstand, tilgangen.
- **Ny deltaker ser ikke historikk:** et nytt medlem får nøkler fra og med epoken det ble lagt til i. Dette er nøyaktig regel 5.
- **Fjerning er kryptografisk:** et fjernet medlem får ikke nøklene til neste epoke.

**Ciphersuite:** `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` (RFC 9420s obligatoriske suite). Den er støttet av alle MLS-implementasjoner og krever ingen ekstra avhengigheter. Den står ett sted (`CIPHERSUITE` i `@lanbort/e2ee`). Overgang til en hybrid post-kvante-suite vurderes når en slik suite er endelig standardisert og støttet i biblioteket; det skjer ved at nye grupper opprettes med ny suite.

## 2. Bibliotek: ts-mls bak et eget adapter

| Alternativ | Vurdering |
| --- | --- |
| **ts-mls** (MIT, TypeScript) | **Valgt.** Implementerer hele RFC 9420, testes mot de offisielle MLS-testvektorene og i nettleser, bruker WebCrypto og `@hpke/core`, aktivt vedlikeholdt med sikkerhetsrettelser (1.6.3/1.6.4, august 2026). Ikke formelt revidert. |
| OpenMLS (Rust → WASM) | Mer moden kjerne, men npm-pakken `openmls-wasm` er eksperimentell (0.1.0) og ikke oppdatert siden 2025. |
| Wire core-crypto | Brukt i produksjon i nettleser, men GPL-3.0. Lisensen passer ikke en lukket webklient. |
| libsignal | AGPL-3.0 og bare innebygd Node-modul, ikke nettleser. Signals flerenhetsmodell (Sesame) er dessuten et tillegg utenfor kjerneprotokollen. |
| Matrix Olm/Megolm (vodozemac, Apache-2.0) | Revidert og moden, men bundet til Matrix sin datamodell og protokoll for nøkkeldeling. Megolm har svakere post-compromise-egenskaper enn MLS. |
| Egen konstruksjon med libsodium | Avvist. Det ville være å designe egen protokoll. |

**Konsekvenser av valget:**

- Versjonen låses eksakt i `packages/e2ee/package.json`. Oppgradering skjer bevisst, med adapterets tester som vakt. Sikkerhetsutgivelser i 1.x tas inn straks.
- ts-mls 1.x oppgir ikke avsender for applikasjonsmeldinger i offentlig API (2.x gjør det). Adapteret leser derfor avsenderen med bibliotekets egen dekryptering (`unprotectPrivateMessage`) på uendret tilstand, mens tilstanden bare endres av `processPrivateMessage`. Når 2.x er endelig utgitt, bytter vi til det offentlige feltet.
- Biblioteket er ikke revidert. Port C krever derfor uendret en **uavhengig kryptografisk gjennomgang av protokollbruken** før privat chat aktiveres for reelle brukere.
- Hvis biblioteket under implementering viser seg uegnet, gjøres en ny vurdering som dokumenteres her. Det velges ikke svakere sikkerhet for å bli ferdig. Fordi MLS-meldingsformatet er standard, berører et bytte bare `@lanbort/e2ee`.

## 3. Identitet: kontonøkkel og enhetsnøkler

**Kontonøkkel.** Et Ed25519-nøkkelpar per konto, laget på kontoens første enhet. Den private delen finnes bare på kontoens godkjente enheter og eventuelt kryptert under brukerens gjenopprettingsnøkkel (punkt 8). Den signerer:

- **enhetssertifikater:** «enhet D med signaturnøkkel K tilhører konto A»
- **tilbakekallinger:** «enhet D tilhører ikke lenger konto A»

Signaturene har et formålsmerke (`Lanbort device-certificate v1`, `Lanbort device-revocation v1`), så en signatur laget for ett formål aldri kan gjenbrukes til et annet.

**Enhetsnøkkel.** Hver enhet lager sitt eget signaturnøkkelpar for MLS. Den private delen forlater aldri enheten. Enhetssertifikatet er identiteten i enhetens MLS-legitimasjon (basic credential).

**Hvem en enhet stoler på.** Hver enhet har et eget tillitslager:

- Første gang den ser en kontos kontonøkkel, husker den nøkkelen (trust on first use).
- En annen kontonøkkel senere blir **ikke** godtatt automatisk. Brukeren får beskjed om at kontaktens sikkerhetskode er endret, med den nye koden, og nøkkelen godtas først når brukeren har sett det. Godkjenningen gjelder nøyaktig nøkkelen bak koden som ble vist, også etter navigering og ny innlasting. Viser serveren enda en ny nøkkel før brukeren har godtatt, blir den viste koden stående til brukeren ber om å se den nye, og den må godtas for seg.
- Kontakter kan sammenligne en **sikkerhetskode** utledet fra begge kontonøklene for å utelukke at serveren har byttet nøkkel ved første kontakt. Formatet følger Signals «safety number» (iterert SHA-512, 60 sifre); WP-43 bygger visningen.

**Adgangskontroll i hver gruppe (MLS authentication service).** En enhet godtas som medlem bare hvis enhetssertifikatet:

1. er signert med den kontonøkkelen mottakerens enhet har husket for kontoen
2. binder enhetens faktiske MLS-signaturnøkkel
3. gjelder en konto som er deltaker i samtalen etter serverens domeneregler
4. ikke er tilbakekalt

Dette sjekkes av hver klient for hvert medlem som legges til, hver nøkkeloppdatering og hele gruppen ved innmelding. En enhet serveren har lagt inn i nøkkelkatalogen uten kontoens kontonøkkel («spøkelsesenhet»), blir dermed avvist av alle ærlige klienter, også når en annen deltakers klient er lurt til å legge den til.

## 4. Samtaler og flere enheter

- En samtale er én MLS-gruppe. Gruppe-ID er samtalens ID (med generasjonsnummer, se punkt 9).
- Medlemmene er alle ikke-tilbakekalte enheter til samtalens deltakere.
- Når en konto får ny enhet, legger kontoens egne enheter den til i kontoens aktive samtaler. Kontaktene får ingen advarsel, fordi enheten er signert med Peders kjente kontonøkkel, og de ser heller ikke Peders enheter: det angår Peder, som selv må godkjenne hver ny enhet og alltid varsles når en kobles til (PS-COM-016). Kontaktene varsles bare når kontonøkkelen endres. (Produkteiers beslutning 15. oktober 2026; før det viste «Om samtalen» antall enheter og når den nyeste ble koblet til.)
- Bare forslagene `add`, `remove` og `update` godtas i en commit. Alt annet MLS tillater (reinit, eksterne forslag, PSK, endring av gruppeutvidelser) avvises av klienten.
- En enhet kan bare fjernes når mottakerens egen enhet ikke lenger stoler på den: den er tilbakekalt med signatur fra sin kontonøkkel, kontoen har fått ny kontonøkkel, eller kontoen er ikke lenger deltaker. Hver mottaker sjekker dette selv og avviser ellers hele commiten, så én deltaker kan ikke kaste ut en annens enhet.
- Korte meldinger fylles opp til 1024 byte før kryptering, så lengden ikke røper innholdet.
- Hver samtale er mellom nøyaktig to kontoer, der den ene er enhetens egen, og det endres aldri. Klienten husker de to kontoene første gang den ser samtalen, og bruker ikke en katalog fra serveren som legger til en tredje konto eller bytter ut den andre. Serveren kan dermed ikke smugle inn en ekstra deltaker («spøkelsesbruker»). Viser samtalesiden en annen person enn kontoen gruppen er med, sendes ingenting mer i samtalen, og det vises ingen sikkerhetskode for den personen. Meldingene i samtalen tilskrives da ikke personen siden viser, verken i samtalen eller i samtalelisten, og krypteringslinjen sier ikke at den personen kan lese dem.
- Meldings-ID-en ligger inne i den krypterte meldingen og kommer fra avsenderen. En mottatt melding legges bare til hvis ID-en er ny, så en deltaker kan ikke erstatte eller endre en melding som allerede står i historikken.

## 5. Ny enhet (kobling)

1. Den nye enheten logger inn som vanlig. Det gir ingen chattilgang.
2. Den lager sin enhetsnøkkel, et engangs HPKE-nøkkelpar (RFC 9180, samme algoritmer som ciphersuiten) og en tilfeldig hemmelighet på 128 bit. Hemmeligheten vises bare på skjermen, som QR-kode eller som en kode på 26 tegn som kan tastes inn. Serveren får de offentlige nøklene og en forpliktelse til dem (HMAC-SHA256 med en nøkkel utledet fra hemmeligheten), aldri selve hemmeligheten.
3. En eksisterende enhet skanner koden eller får den tastet inn. Den finner forespørselen hvis forpliktelse koden åpner, viser hvilken enhet som ber om tilgang, og brukeren godkjenner. Har serveren byttet en nøkkel, åpner koden ingen forespørsel.
4. Den eksisterende enheten signerer enhetssertifikatet og lager en pakke med kontonøkkelen, kontaktenes kontonøkler som kontoen allerede stoler på, enhetene den vet er tilbakekalt, og, hvis brukeren velger det, nøkkelen til et historikkarkiv og gjenopprettingsnøkkelens backupnøkkel (punkt 8). Backupnøkkelen åpner også sikkerhetskopiens historikk, så en enhet som bare skal se nye meldinger, får den ikke. Har kontoen festet flere kontonøkler enn pakken rommer, tas kontaktene brukeren skriver med, først. Pakken krypteres først med AES-GCM under en nøkkel utledet fra hemmeligheten og deretter med HPKE til den nye enhetens engangsnøkkel. Begge lagene er bundet til forespørselens nøkler. Serveren ser bare ciphertext. Siden den ikke kjenner hemmeligheten, kan den verken bytte nøklene eller lage en egen pakke med en kontonøkkel den selv kontrollerer.
5. Den nye enheten starter med de samme festede kontonøklene for kontaktene og de samme tilbakekallingene som enheten som godkjente den. En nøkkel serveren senere viser og som avviker, gir derfor varsel om endret sikkerhetskode også på den nye enheten. Den nye enheten legges til i kontoens samtaler (punkt 4) og ser meldinger fra nå av. Gammel historikk får den bare hvis brukeren valgte å overføre den i steg 4.

Koblingsforespørselen utløper etter kort tid og kan brukes én gang. En fullført godkjenning utløser dessuten sikkerhetsvarsel til kontoeieren både i app og på verifisert e-post, uavhengig av hvem som godkjente koblingen (PS-COM-016). Varselet leder til «Mine enheter», der ukjente enheter kan tilbakekalles; det inneholder ikke chatinnhold eller nøkkelmateriale.

## 6. Nøkkelbytte

| Hva | Når | Hvordan |
| --- | --- | --- |
| Gruppenøkler | hver gang medlemmer endres, og ellers jevnlig fra hver enhet | MLS-commit (`rotateKeys`) |
| Nøkkelpakker (key packages) | engangsbruk; enheten fyller på | ny pakke publiseres; hver pakke gjelder høyst 28 dager, og én reservepakke hindrer at katalogen tømmes |
| Enhetsnøkkel | ved mistanke om kompromittering | enheten fjernes og kobles på nytt |
| Kontonøkkel | når alle enheter og gjenopprettingsnøkkelen er tapt, eller ved mistanke om kompromittering | tilbakestilling, punkt 7 |

Hvor ofte en enhet skal rotere gruppenøkler uten medlemsendring, settes ett sted i WP-43.

## 7. Tap av enhet

**Brukeren har fortsatt en annen godkjent enhet:**

1. Brukeren fjerner den tapte enheten under «Mine enheter».
2. Den godkjente enheten signerer en tilbakekalling. Serveren logger den tapte enheten ut og slutter å levere til den og å godta meldinger fra den.
3. Tilbakekallingen leveres til alle deltakernes enheter. Deretter får alle samtaler den tapte enheten var med i, en commit som fjerner den; den godtas bare av enheter som har verifisert tilbakekallingen. Både kontoens egne og kontaktenes enheter gjør dette så snart de får tilbakekallingen, og alltid før de legger til nye medlemmer.
4. Klienter godtar ikke senere en tilbakekalt enhet, heller ikke fra en gammel nøkkelpakke. Det en enhet som ikke lenger er tiltrodd, sender før commiten som fjerner den, vises ikke.

Serveren kan holde en tilbakekalling tilbake fra en kontakt. Det gir ikke den tapte enheten tilgang: den er fjernet kryptografisk fra kontoens egne grupper, og serveren har stengt sesjonen. Dette er en kjent, akseptert restrisiko.

**Brukeren har mistet alle enheter:** se punkt 8.

**Utlogging** av en enhet som har chat, sletter enhetens chatttilstand og lokale historikk og tilbakekaller enheten. Brukeren varsles om dette før utlogging.

Er chatten på enheten ikke til å åpne (nøklene mangler, eller tilstanden er ødelagt), kan den ikke signere en tilbakekalling. Da stenger serveren den ute når sesjonen avsluttes: den slutter å levere til den og å godta meldinger fra den, og den teller ikke lenger blant kontoens enheter. Uten signatur har kontaktene ingen tilbakekalling å verifisere, så enheten blir stående i gruppene deres, men den får ingenting levert, og nettleseren har slettet nøklene. Det gir serveren ingen ny makt: den kan allerede slutte å levere til en enhet.

## 8. Recovery og historikk

**Historikk lagres på enheten.** På grunn av forward secrecy kan ciphertext på serveren ikke dekrypteres senere. Leste meldinger lagres derfor dekryptert i enhetens lokale lager (kryptert i ro, punkt 10). Serveren sletter ciphertext når alle mottakerenheter har hentet den, eller etter en øvre frist som settes ett sted i WP-43 og følger pilotpolicyen for oppbevaring (OD-0002).

**Historikkarkiv.** Én felles mekanisme for både kobling og sikkerhetskopi: historikken pakkes og krypteres med en tilfeldig 256-bit nøkkel (AES-256-GCM via WebCrypto, i biter). Bare nøkkelen avgjør hvem som kan lese den. Arkivet har med hvilke to kontoer hver samtale er mellom, slik enheten som lagde det hadde fastslått dem. En enhet som får historikken, bruker dem i stedet for det serveren sier, også før den er med i samtalens gruppe. Så lenge historikken ennå ikke er hentet, sier enheten ikke hvem noen samtale er med, starter ingen gruppe og krypterer ingenting. Har den allerede fastslått noen andre, sendes ingenting mer i samtalen. En mottatt melding tilskrives bare den kontoen den ble bekreftet å være fra, og bare når samtalesiden viser nettopp den kontoen. Et arkiv fra før kontoene ble tatt med, kan fortsatt leses. Da hentes kontoene fra meldingene i det som ble bekreftet å være fra den andre. Har den bare brukerens egne meldinger, viser samtalen og samtalelisten ingen motpart før enheten selv har fastslått hvem samtalen er med.

**Gjenopprettingsnøkkel (valgfri, tilbys brukeren):**

- 256 tilfeldige bit laget på enheten, vist én gang som 52 tegn i grupper. Brukeren skriver den ned eller lagrer den i en passordbehandler. Når og hvor den tilbys, står i PS-COM-019.
- Fra den utledes (HKDF-SHA256) en nøkkel som krypterer en sikkerhetskopi av kontonøkkelen, historikkarkivets nøkkel, kontaktenes festede kontonøkler og tilbakekallingene enheten kjenner. En enhet som tar en ny sikkerhetskopi, tar først med tilbakekallingene og historikken den forrige hadde, så en enhet som ligger etter, aldri sikkerhetskopierer mindre enn det som var der. Serveren erstatter bare sikkerhetskopien enheten leste (den sender SHA-256 av den); har en annen enhet tatt en ny i mellomtiden, leser enheten den og prøver igjen. En sikkerhetskopi under enhetens nøkkel som ikke kan leses, erstattes ikke, og det gjør heller ikke en med et historikkarkiv som ikke kan dekrypteres eller leses som historikk. Bare et arkiv serveren ikke lenger har, gir ingen historikk å ta vare på. Sikkerhetskopien og arkivet lagres hos serveren som ciphertext.
- Hver enhet lager sitt eget historikkarkiv for sikkerhetskopien. Et nytt arkiv erstatter bare enhetens eget uferdige, så en annen enhets arkiv blir liggende til det er tatt i bruk eller utløper. På samme enhet gjøres sikkerhetskopi og nøkkelbytte ett om gangen.
- En ny gjenopprettingsnøkkel lages i to steg. Først vises koden. Serveren får nøkkelen først når brukeren har sagt at koden er tatt vare på, og steg to tar i bruk nøyaktig den nøkkelen hvis kode ble vist, aldri en annen som ble laget i mellomtiden. Dermed er en nøkkel i bruk alltid en brukeren har. Den erstatter da den gamle og sikkerhetskopien under den, i samme steg som den nye sikkerhetskopien får arkivet med historikken fra den gamle og enhetens egen.
- Nøkkelen lagres på enheten før den sendes. Kommer det ikke noe svar, blir den liggende så lenge serveren fortsatt kan ta den imot, det vil si så lenge sikkerhetskopien den skulle erstatte, er der. Tok serveren den imot, tar enheten sikkerhetskopi under den videre. Det avklares også av seg selv etter en ny innlasting, også for kontoens første nøkkel.
- Kan enheten ikke åpne sikkerhetskopien som finnes, lages den nye nøkkelen først når brukeren uttrykkelig har bekreftet at innholdet går tapt, uansett hva serveren sier om historikk i den. Bekreftelsen gjelder bare den sikkerhetskopien den ble gitt for.
- **Passord eller PIN brukes aldri** som grunnlag. En laventropi-hemmelighet kan knekkes av den som har ciphertexten, og uten maskinvarebasert forsøksbegrensning (HSM) har vi ingen måte å hindre det på.

**Recovery-tilfellene:**

| Situasjon | Resultat |
| --- | --- |
| Én godkjent enhet igjen | Kobling (punkt 5). Ingen endring for kontaktene. |
| Alle enheter tapt, gjenopprettingsnøkkel finnes | Kontonøkkel og historikk hentes fra sikkerhetskopien. Gamle enheter tilbakekalles. Kontaktene ser ingen nøkkelendring. Kontaktenes enheter legger den nye enheten til i samtalene. |
| Alle enheter og gjenopprettingsnøkkel tapt | **Tilbakestilling:** ny kontonøkkel, alle gamle enheter utestengt. Kontaktene får beskjed om at sikkerhetskoden er endret og må godta det før samtalen fortsetter. Gammel historikk er tapt. |

Tilbakestilling krever nylig innlogging og eksplisitt bekreftelse, har fartsgrense (WP-73), gir en sikkerhetshendelse og et varsel til kontoens e-post. En som har overtatt e-postkontoen kan dermed tilbakestille, men får ingen gammel historikk, og kontaktene ser advarselen.

## 9. Serverens rolle (leveringstjeneste)

Serveren:

- lagrer kontonøkkelens og enhetenes **offentlige** materiale, sertifikater og tilbakekallinger, og sjekker signaturene som forsvar i dybden (klientene sjekker uansett selv)
- deler ut engangs nøkkelpakker atomisk, med fartsgrense
- tar imot og leverer ciphertext, velkomstmeldinger (welcome) og koblingspakker
- **bestemmer rekkefølgen:** nøyaktig én commit vinner hver epoke. En commit godtas bare hvis epoken i meldingshodet er samtalens nåværende epoke; ellers avvises den, og avsenderen henter vinneren og prøver igjen. Klienten tar i bruk sin egen commit først når serveren har godtatt den (`PendingCommit.accept()`), eller forkaster den (`discard()`). Mens den venter, sender og mottar enheten ingenting i samtalen, så commiten alltid gjelder tilstanden den ble laget fra.
- **autoriserer** etter ADR-0002: at sendende enhet tilhører sesjonens konto og ikke er tilbakekalt, at kontoen er deltaker, at samtalen er åpen, og at reglene for blokkering og første kontakt (PS-COM-006) er oppfylt
- tar bare ut av leveringen enheter den selv allerede har stengt ute (tilbakekalt, under erstattet kontonøkkel eller slettet), så en deltaker ikke kan stenge en annens levende enhet ute fra leveringen; kryptografisk fjerning avgjøres uansett av mottakerne (punkt 4)
- kobler ikke flere enn 100 levende enheter til én konto, så en gjenoppretting alltid kan tilbakekalle alle de andre i én forespørsel
- sletter levert ciphertext (punkt 8)

Serveren importerer aldri `@lanbort/e2ee`. En test (`boundary.test.ts`) feiler hvis noen modul utenom klientkomponenter (`"use client"`) gjør det, også sider, layout og proxy i webappen, som kjører på serveren.

**Etter gjenoppretting fra backup** kan serverens epoker ligge bak klientenes. Alle samtaler får da en ny gruppe (ny generasjon av gruppe-ID-en), engangs nøkkelpakker, koblingsforespørsler og ventende ciphertext regnes som tapt, og enhetene publiserer nye nøkkelpakker. Lokal historikk på enhetene består.

## 10. Lagring på enheten

- Gruppetilstand, enhetsnøkkel, kontonøkkel og lokal historikk lagres i nettleserens IndexedDB, kryptert med en ikke-eksporterbar AES-GCM-nøkkel fra WebCrypto. Det gjør at enhetens chattdata kan slettes ved å slette én nøkkel, og at rådata ikke ligger lesbart på disk. Det beskytter **ikke** mot kode som kjører i appen (punkt 13).
- I minnet holdes nøkler i `Secret`, som ikke kan skrives ut som JSON, tekst, `inspect` eller kopieres med `structuredClone`. Brukte nøkkelbytes nullstilles (`wipe`).
- Krypteringsarbeidet bør kjøre i en egen Web Worker, slik at nøkler ikke ligger i hovedtrådens objekter. Det er forsvar i dybden, ikke en garanti.

## 11. Vedlegg

Hvert private vedlegg krypteres på enheten med en tilfeldig nøkkel per fil (AES-256-GCM i biter) og lastes opp som ciphertext til en egen privat bøtte for E2EE-vedlegg (ADR-0007). Nøkkelen og sjekksummen sendes inne i MLS-meldingen. Serveren kan ikke skanne innholdet; klienten begrenser filtyper og størrelse og behandler mottatte filer som ubetrodde.

## 12. Logging, revisjonshendelser og analyse

- Loggeren slipper bare gjennom felt på tillatelseslisten (`@lanbort/observability`); nøkler, sertifikater og ciphertext er ikke på den og skal aldri legges til.
- Revisjons- og domenehendelser for chat inneholder bare ID-er og tilstand (for eksempel samtale opprettet, enhet koblet, enhet tilbakekalt, kontonøkkel tilbakestilt), aldri nøkkelmateriale, sertifikater, ciphertext eller meldingsinnhold. Selve meldingssendingen er ikke en domenehendelse.
- Varsler om nye meldinger viser aldri meldingstekst, vedlegg eller hvilket lån det gjelder. I den innloggede appen viser varselet avsenderens navn og antall nye meldinger; e-post er generisk og viser verken avsender, lån eller innhold (PS-COM-018, ADR-0008).
- Chatsidene skal ikke ha analyse- eller tredjepartsskript.

## 13. Hva webklienten realistisk kan love

**E2EE i Lånbort beskytter mot:**

- at serveren, databasen, backupene eller noen med tilgang til dem leser private meldinger
- at en administrator- eller plattformforvalterrolle i appen gir innsyn
- at en database- eller backuplekkasje røper meldingsinnhold
- at en ny innlogging på kontoen gir tilgang til gammel historikk

**E2EE i en nettleser beskytter ikke mot:**

- **kompromittert klientkode:** webappen lastes fra serveren hver gang. Den som kontrollerer leveransen (en angriper i byggekjeden eller hostingen, eller en driftsansvarlig som bevisst endrer koden), kan levere kode som leser meldingene før kryptering eller etter dekryptering. Derfor står det «under normal drift».
- XSS, ondsinnede nettleserutvidelser og kompromitterte enheter
- at en deltaker tar skjermbilde eller videresender
- metadata: serveren vet hvem som snakker med hvem, når, omtrent hvor mye og fra hvor mange enheter

**Tiltak:** streng CSP uten `unsafe-inline` for skript på chatsidene (nonce-basert, med `'strict-dynamic'`). Fordi nøklene ligger i lagringen til hele opprinnelsen (punkt 10), har også alle andre sider samme nonce-baserte skriptregel; ingen side tillater innebygde skript uten nonce. Chatsidene har i tillegg ingen eksterne kilder, og navigering inn i eller ut av chat laster siden på nytt, slik at hver side kjører under sine egne hoder. Ellers gjelder: ingen tredjepartsskript, låste og kontrollerte avhengigheter, beskyttet deploy-prosess og egen sikkerhetsgjennomgang av nøkkelhåndteringen (Port C). Sterkere vern mot kompromittert webleveranse krever signert eller innebygd klient og vurderes særskilt hvis det blir et krav.

Produktteksten skal ikke love mer enn dette. Den kan si at meldingene er ende-til-ende-kryptert og at Lånbort ikke kan lese dem, og lenke til en forklaring av grensene.

## 14. Ingen lesebekreftelser

Klienten sender ingen «lest»- eller «skriver»-signaler (PS-COM-004). Enhetens kvittering til serveren om at ciphertext er hentet, brukes bare til sletting og vises aldri for andre deltakere.

## Hva de neste arbeidspakkene trenger

**WP-43 — privat E2EE-chat**

- Bygger på `@lanbort/e2ee` (`Conversation`, `createKeyPackage`, `createDevice`, `certifyDevice`, `revokeDevice`, tillitslageret) og utvider bare der.
- Servertabeller i `app`-skjemaet for: kontonøkler (gjeldende og tidligere), enheter med sertifikat og tilbakekalling, engangs nøkkelpakker, samtaler og deltakere (type, epoke, generasjon, åpen/stengt), meldingskø med per-enhet leveringsmarkør, velkomstmeldinger, koblingsforespørsler med kort levetid, sikkerhetskopier. Alt er ciphertext eller offentlig materiale.
- Commit-rekkefølge med epoke-sjekk i én transaksjon; fartsgrenser (WP-73) for meldinger, nøkkelpakker og koblinger.
- Første kontakt (PS-COM-006), blokkering og «Fjern fra mine samtaler» (PS-COM-009) håndheves på serveren.
- Lagring på enheten (punkt 10), koblingsflyt med QR og kode, «Mine enheter», tilbakestilling og sikkerhetskode. Permissions-Policy må tillate kamera på koblingssiden.
- CSP uten `unsafe-inline` for skript på chatsidene.
- Gjenopprettingsnøkkel med sikkerhetskopi kan leveres i WP-43 eller i en egen pakke rett etter, men chat aktiveres ikke for reelle brukere før kobling, fjerning av enhet og tilbakestilling virker og Port C er oppfylt.
- Nye hendelsestyper og tabeller klassifiseres for gjenoppretting (WP-72), i tråd med punkt 9.
- Meldingen i en låneforespørsel er del av den strukturerte forespørselen og omfattes ikke av ende-til-ende-krypteringen (PS-LOAN-004, avklart i OD-0015).

**WP-44 — lånelogistikk ved blokkering**

- Egen samtaletype (`loan_logistics`) med egen MLS-gruppe for de to lånepartene, samme krypto.
- Serveren åpner og stenger den etter lånets tilstand. Én part kan ikke stenge den mens lånet pågår (OD-0020, PS-COM-007). Stengt betyr at serveren ikke lenger godtar meldinger eller velkomster; klientene viser kanalen som lukket.
- «Korte meldinger» håndheves uten å lese innholdet: serveren avviser ciphertext over én polstringsstørrelse, og kanalen har ikke vedlegg.

**WP-46 — privat melding som saksdokumentasjon**

- «Send inn som dokumentasjon» er en aktiv handling: brukeren velger konkrete meldinger eller vedlegg i sin lokale, dekrypterte historikk, og klienten sender en lesbar kopi med meldings-ID, tidspunkt og avsender til saken som nye `case_entries` (WP-45).
- Det finnes ingen servermekanisme som åpner resten av samtalen, og ingen nøkkel som kan deles med saksbehandler.
- Kopien merkes som innsendt av parten. Plattformen kan ikke kryptografisk bevise at teksten er uendret; den andre parten får legge fram sitt syn i sakens egne forklaringsrunder.

## Konsekvenser

- OD-0005 er avklart. Port C har fortsatt krav om uavhengig kryptografisk gjennomgang, testet XSS/CSP/supply chain, definert UX for nøkkel- og enhetstap og ingen skjult «dekrypter alt»-vei.
- Pakken `@lanbort/e2ee` finnes med tester som viser kravene i praksis: to kontoer med flere enheter, at serveren aldri ser klartekst, at en ny enhet ikke kan lese eldre meldinger, at en tilbakekalt og fjernet enhet ikke kan lese nye, at spøkelsesenheter og enheter fra kontoer utenfor samtalen avvises, at en deltaker ikke kan fjerne en annens enhet uten gyldig tilbakekalling, at endret kontonøkkel ikke godtas uten brukerens kvittering, at bare én av to samtidige commits vinner, og at nøkkelmateriale ikke kan skrives ut.
- Privat chat er fortsatt ikke tilgjengelig i appen før WP-43 er bygget og Port C er oppfylt.
- **Unntak (OD-0056, 11. oktober 2026):** i den lukkede piloten er privat chat på for inviterte deltakere før den uavhengige gjennomgangen, etter en [egen risikovurdering](../../implementation/chat-pilot-risikovurdering.md) og med aktiv bekreftelse fra hver bruker (PS-COM-023). Unntaket gjelder bare piloten; kravet om uavhengig gjennomgang før bred lansering står.

## Når beslutningen må vurderes på nytt

- når ts-mls 2.x er endelig utgitt (avsender i offentlig API), eller hvis biblioteket ikke lenger vedlikeholdes
- hvis den uavhengige gjennomgangen avdekker svakheter i biblioteket eller bruken
- når en hybrid post-kvante-ciphersuite er endelig standardisert
- hvis det blir krav om vern mot kompromittert webleveranse (signert eller innebygd klient)
