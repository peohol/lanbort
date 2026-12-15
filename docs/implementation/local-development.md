# Lokal utvikling, database og CI

> **Status:** Gjeldende for implementeringsgrunnlaget fra Fase 0. Teknologivalgene er beskrevet i [ADR-0006](../architecture/decisions/ADR-0006-applikasjonsstack-og-runtime.md)–[ADR-0008](../architecture/decisions/ADR-0008-integrasjoner-og-drift.md); dette dokumentet beskriver bare hvordan grunnlaget brukes.

## Forutsetninger

- Node.js 24.x (låst i `.node-version` og `package.json`; `@types/node` følger samme hovedversjon)
- pnpm 12.8.1 (låst i `packageManager`)
- Docker, som Supabase CLI bruker for den lokale databasen

## Første oppsett

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm env:local
pnpm db:reset
pnpm dev
```

`pnpm db:start` starter lokal database, Supabase Auth, Supabase Storage (private objektbilder) og Mailpit (lokal e-postboks). `pnpm env:local` skriver `.env` fra `.env.example` med verdiene den kjørende lokale stacken har generert, slik at ingen nøkler ligger i repoet. `.env` er ignorert av git, og både Next.js-appen og verktøyene leser den.

Innlogging bruker engangskode på e-post. Lokalt havner e-postene i Mailpit på <http://127.0.0.1:54324>. Malen ligger i `supabase/templates/`, og Auth-innstillingene står under `[auth]` i `supabase/config.toml`. Det hostede prosjektet får de samme, med avvikene under `[remotes.production]` (se [hostet produksjon](#hostet-produksjon)).

## Repo-struktur

| Mappe | Ansvar |
| --- | --- |
| `apps/web` | Next.js-app med UI og Route Handlers som HTTP/API-grense |
| `apps/ops` | Revisjonsloggede driftskommandoer: `pnpm ops:platform-role`, `pnpm ops:steward-passkeys` og `pnpm ops:restore` |
| `packages/contracts` | Delte API-kontrakter (Zod). Inneholder aldri serverens autorisasjonslogikk |
| `packages/database` | Kysely/Postgres-adapter og genererte databasetyper. Kun for serverkode |
| `packages/domain` | Serverens domenekjerne: aktørmodell, policy-/autorisasjons-API, hendelser, transactional outbox, idempotente kommandoer, konto og plattformroller. Kun for serverkode |
| `packages/auth` | Eneste adapter mot Supabase Auth. Gir leverandørnøytral, verifisert identitet. Kun for serverkode |
| `packages/storage` | Eneste adapter mot Supabase Storage, og bildebehandling som fjerner metadata. Kun for serverkode |
| `packages/email` | Eneste adapter mot e-postleverandøren (Resend) for varslings-e-post. Kun for serverkode |
| `packages/places` | Eneste adapter mot stedsnavntjenesten (Kartverket) for søk nær et sted. Kun for serverkode |
| `packages/observability` | Strukturert logging med tillatelsesliste for felt |
| `supabase/` | Lokal Supabase-konfigurasjon, SQL-migrasjoner og pgTAP-tester |

## Database og migrasjoner

SQL-filene i `supabase/migrations/` er den autoritative skjemahistorikken. Den lokale databasen kjører PostgreSQL 17 (`[db] major_version` i `supabase/config.toml`), som skal være samme hovedversjon som de hostede Supabase-miljøene. Domenedata legges i det private `app`-skjemaet, som ikke er eksponert gjennom Supabase Data API, og som `anon`, `authenticated` og `service_role` ikke har tilgang til.

### Endre skjemaet

1. `pnpm db:migration:new <kort_navn>` oppretter en ny, tidsstemplet migrasjonsfil.
2. Skriv SQL-en i den nye filen.
3. `pnpm db:reset` bygger databasen på nytt fra tom tilstand med alle migrasjoner.
4. `pnpm db:test` kjører pgTAP-testene i `supabase/tests/`.
5. `pnpm db:types` regenererer `packages/database/src/generated/database.ts` fra den migrerte databasen. Filen skal ikke redigeres for hånd.
6. Commit migrasjonen, testene og de genererte typene sammen.

### Tilbakerulling og reset

- **Lokalt og i CI:** `pnpm db:reset` sletter den lokale databasen og bygger den på nytt fra migrasjonene. Dette er den normale måten å komme tilbake til en kjent tilstand på.
- **Migrasjoner endres ikke etter at de er pushet.** En feil rettes med en ny migrasjon som reverserer eller korrigerer endringen, slik at historikken alltid kan spilles av fra tom database.
- **Hostede miljøer:** De ligger på Supabase Free uten automatisk backup. Gjenoppbygging fra migrasjonene og gjenoppretting fra manuelle dumps følger [backup og gjenoppretting](backup-restore.md).

### Hostet produksjon

Produksjon er Vercel-prosjektet bak <https://www.lånbort.no> (`www.xn--lnbort-iua.no`, som er `APP_URL`; `https://lanbort.vercel.app` er et bevisst alternativt tilgangspunkt for vanlig appbruk og er også tillatt som redirect-adresse i Supabase Auth; plattformforvalterflater som krever passkey stoppes på Vercel-adressen med beskjed om å bruke `APP_URL`, fordi verken WebAuthn-legitimasjon eller innloggingscookies kan deles mellom domenene, mens andre Vercel preview-/deployment-adresser sender videre til `APP_URL`; API-ene og de planlagte jobbene svarer overalt) og Supabase-prosjektet som står som `project_id` under `[remotes.production]` i `supabase/config.toml`. Skjema og Auth-innstillinger endres bare med Supabase CLI gjennom GitHub-arbeidsflyten **Supabase production** (`.github/workflows/supabase-production.yml`), som startes manuelt fra `main` og trenger repo-hemmeligheten `SUPABASE_ACCESS_TOKEN`:

- `migrate-dry-run`, deretter `migrate`: kjører nye migrasjoner og viser historikken etterpå. En migrasjon som er eldre enn den nyeste i produksjon (merget etter at en senere ble kjørt), krever `include_all`; se først at den ikke bygger på noe den senere endret.
- `config-diff`, deretter `config-push`: setter Auth-innstillinger og e-postmaler fra `supabase/config.toml`.
- `status`: viser migrasjonshistorikken lokalt mot hostet.
- `repair`: bare for å rette en historikk som ikke stemmer med det som faktisk er i databasen, etter at det er kontrollert.

Migrasjoner kjøres aldri mot produksjon på andre måter, for da får historikken versjoner som ikke finnes i repoet.

Kjør `migrate` rett etter at en migrasjon er slått sammen. Produksjonsbygget i Vercel venter på det: `pnpm ops:migrations` (en del av `build` i `apps/web`) sammenligner `supabase/migrations` med databasens historikk og venter inntil 20 minutter så lenge en mangler. Kommer den ikke, feiler bygget, forrige deploy fortsetter å svare, og deployen startes på nytt etter `migrate`. Utenfor et produksjonsbygg gjør kommandoen ingenting; `pnpm ops:migrations --now` sjekker én gang mot `DATABASE_URL`.

Vercel bygger bare `main` automatisk (`git.deploymentEnabled` i `apps/web/vercel.json`); PR-grener får ingen forhåndsvisning for hver commit, fordi CI tester dem. En forhåndsvisning lages bare når Peder har bedt om å vurdere en UI-endring før sammenslåing eller må avgjøre et uavklart designvalg på den ([prosjektinstruks](../prosjektinstruks.md) §4), fra grenen med Vercels API (`create_deployment`), og PR-en venter da på ham. Et produksjonsbygg hoppes over når alt siden forrige vellykkede utrulling er dokumentasjon (`scripts/ci/vercel-ignore.mts`, samme regler som CI); pilotens kontroll av at produksjonen kjører nyeste versjon godtar at det som er nyere på `main`, bare er dokumentasjon.

Appens servere kjører i Vercels region `arn1` (Stockholm), samme sted som databasen, og Vercel Cron kjører de planlagte jobbene etter tidsplanen i `apps/web/vercel.json`. Appen kobler seg til databasen gjennom Supabase sin «Transaction pooler» (port 6543), fordi Vercel ikke når den direkte databaseadressen, som bare finnes på IPv6. Tilkoblingen går over TLS som sjekker sertifikat og vertsnavn mot Supabases rotsertifikat (`packages/database/src/tls.ts`); bare en database på maskinen selv nås uten TLS. En tilkoblingsadresse som selv velger TLS (`sslmode` og lignende) eller en annen vert (`host`), avvises for en database som ikke er lokal. Den kobler seg til som sin egen rolle, `lanbort_app` (brukernavnet `lanbort_app.<prosjektref>` i pooleren), som bare kan lese og skrive appens data og kjøre appens funksjoner. Den eier ingenting, kan ikke endre skjemaet eller slå av vaktene på tabeller som bare skal vokse, og når ikke Auths eller Storages tabeller (migrasjonen `app_server_role`, pgTAP 0053). Rollen lages av migrasjonene uten innlogging; passordet settes én gang i produksjon som en ferdig SCRAM-hash (`alter role lanbort_app login password 'SCRAM-SHA-256$…'`), så klarteksten aldri når databasen eller loggene, og står ellers bare i `DATABASE_URL` i Vercel. Arbeidsflyten skriver poolerens adresse i loggen. Går noe galt, rulles Vercel tilbake til forrige deploy, som har den gamle `DATABASE_URL`.

Produksjon er en lukket pilot: bare adresser produkteier har lagt til, får en innloggingskode ([drift av piloten](pilot-operations.md)).

Innloggingskodene sendes gjennom Resend fra det verifiserte domenet lånbort.no (`[remotes.production.auth.email.smtp]`). Passordet er en Resend-nøkkel med bare sendetilgang i repo-hemmeligheten `SUPABASE_AUTH_SMTP_PASSWORD`; uten den stopper `config-push` før noe endres.

### Testdatabase

CI starter en isolert lokal Supabase-database, bygger den fra alle migrasjoner, kjører pgTAP-testene, kontrollerer at genererte typer stemmer med skjemaet og kjører alle `*.integration.test.ts` mot databasen (`pnpm test:integration`, som krever `DATABASE_URL`). Testene og appen bruker serverens egen rolle, slik produksjon gjør; `ADMIN_DATABASE_URL` er eierens tilkobling, bare for testoppsett i Auths tabeller og for drift. `pnpm env:local` og `pnpm db:reset` gir rollen det lokale passordet fra `.env.example`. Ingen delt eller hostet database brukes i testene.

## CI-kontroller

CI er risikobasert: jobben `classify` avgjør automatisk, ut fra alle filene en endring legger til, endrer, sletter eller flytter, hvilke testjobber den trenger. Reglene står i `packages/contracts/src/ci-scope.ts` og er testet der; arbeidsflyten er `.github/workflows/ci.yml`. Den bredeste filen avgjør, og alt reglene ikke uttrykkelig gjør smalere, får full kontroll.

| Omfang | Filer | Testjobber |
| --- | --- | --- |
| Dokumentasjon | Markdown hvor som helst, `docs/` og designprototyper i `design/` | `quality` som bare enhetstester og formatering (blant enhetstestene er de som holder dokumenter mot koden, som pilotens testmatrise), og `security` |
| Visuelt | Stilene til én side eller ett område i appen (`apps/web/src/app/**/*.module.css`), ikke felles komponenter eller globale stiler | `quality` i sin helhet med produksjonsbygg, `e2e` med et visuelt utvalg (`ciVisualSpecs`: tilgjengelighet på alle sider på mobil og PC, temaene og røyktesten) og `security` |
| Full | Alt annet: kode, felleskomponenter, globale stiler, avhengigheter, CI, databasen, tilgang, innlogging, privat chat og lånelogikk | Alle |

- **Hva som sammenlignes.** En PR vurderes på alle endringene sine siden den gikk ut fra `main`, uansett hvor mange commits den har. På `main` sammenlignes med den nyeste versjonen som besto full kontroll, så en smal kjøring aldri bygger på en som feilet eller var smalere. Finnes ingen slik versjon, kjøres alt.
- **Samlekontrollen `required`** kjører alltid til slutt og består bare når omfanget er avgjort og hver påkrevd jobb har kjørt ferdig og bestått. En jobb som kjørte og feilet, stopper den også når den ikke var påkrevd. Den er den eneste kontrollen grenbeskyttelsen på `main` krever, fordi GitHub regner en hoppet-over jobb som bestått. Oppsummeringen av kjøringen viser omfanget, de endrede filene og for hver jobb om den er bestått, ikke relevant, feilet eller mangler.
- **Utdaterte kjøringer avbrytes** når en nyere versjon av samme PR overtar. Kjøringer på `main` avbrytes ikke.
- **Full regresjon** kjører ukentlig på `main` (mandag natt) når noe annet enn dokumentasjon er endret siden siste fullstendige kontroll (ellers bare dokumentkontrollene og sikkerhetsskanningen), og kan startes manuelt før en viktig milepæl: `gh api -X POST repos/peohol/lanbort/actions/workflows/ci.yml/dispatches -f ref=main`. En manuell kjøring på en PR-gren gir full kontroll for den versjonen.
- **Under utvikling** kjører arbeidstrådene målrettede tester for koden og flytene de endrer (`pnpm --filter <pakke> exec vitest run <fil>`, `pnpm --filter @lanbort/web test:e2e <fil>`), og gjenbruker den kjørende lokale databasen og et bygg som fortsatt stemmer med koden. `pnpm db:reset` trengs etter nye migrasjoner eller når databasen har vokst så mye at tester går tregt. Hele pakken overlates til CI.

| Jobb | Hva den beviser |
| --- | --- |
| `quality` | Lint, typecheck, enhetstester, Prettier og produksjonsbygg (`pnpm check`) |
| `database` | Migrasjoner fra tom database, pgTAP, typekontroll mot skjema og integrasjonstester mot databasen (`pnpm test:integration`), blant dem backup/restore-øvelsen (WP-72). `stress.integration.test.ts` er samtidighets- og idempotensstresstesten for Port D (WP-71): parallelle godkjenninger, samtidige retries med samme nøkkel, dobbelttrykk med nye nøkler, avtaleendringer fra begge sider og gjenåpnet retur, med krav om at dataene blir som om kommandoene kom etter hverandre og at hvert avslag er et forventet domenesvar. `security/pilot-access.integration.test.ts` er autorisasjons- og personverntesten for Port D (WP-70): en fremmed og et tidligere medlem prøver hver kommando og spørring som tar en ressurs-ID mot alt som finnes i et skjult miljø, og får samme svar som for ID-er som ikke finnes; den viser også hva en låntaker som har gått ut, en senere og en tidligere medeier, en inhabil administrator, en som melder mulig dødsfall og en plattformforvalter uten godkjent sterkere innlogging (ADR-0011, ikke bygget ennå) faktisk når |
| `e2e` | Playwright mot produksjonsbygget og lokal Supabase: røyktest (CSP, sikkerhetshoder, helse), registrering og innlogging med e-postkode, utlogging, ny innlogging og negative API-tester. `accessibility.spec.ts` går gjennom alle kjernesidene på mobil og desktop (WP-65): WCAG 2.2 A/AA med axe, ingen sidelengs scrolling, berøringsmål på minst 44 px, tastaturrekkefølge med synlig og udekket fokus, dobbel tekststørrelse, redusert bevegelse og tekstlig nettstatus. En ny side trenger bare en linje i `pages` der. `concurrency.spec.ts` (WP-71) sender samme kommando mange ganger samtidig over HTTP og dobbeltklikker på lånets neste steg i nettleseren: én virkning, samme svar og ingen serverfeil. `authorization.spec.ts` (WP-70) spør hver lese-rute i API-et om et skjult miljøs innhold og om ID-er som ikke finnes, og krever likt svar ned til status, hoder og innhold |
| `security` | `pnpm audit` for produksjonsavhengigheter, selvtest av Gitleaks og skanning av hele git-historikken |

CI har bare lesetilgang til repoet (`permissions: contents: read`), og avhengigheter installeres med `--frozen-lockfile`.

### Hemmelighetsskanning

`scripts/security/secret-scan.sh` kjører en pinnet Gitleaks-versjon. Selvtesten lager en kunstig GitHub-lignende testverdi ved kjøretid fra et fast frø, og krever at Gitleaks både rapporterer funn og klassifiserer det som `github-pat` før repoet skannes. Ingen tokenlignende verdi ligger i repoet. Gitleaks er bevisst låst til 8.30.0 inntil en kjent regresjon i 8.30.1 er verifisert løst.

Se [servergrense og autorisasjon](server-boundary.md) for hvordan nye API-er, policyer og kommandoer skal bygges.

## Kjente begrensninger i grunnlaget

- Den automatiske tilgjengelighetsgjennomgangen erstatter ikke manuell testing med skjermleser og forstørrelse på ekte enheter. Den hører til tilgjengelighetsgjennomgangen i Port E, sammen med det endelige WCAG-målet (PS-NFR-010).

- Alle sider har nonce-basert CSP for skript uten `'unsafe-inline'` (`src/security-headers.ts`). Stiler tillater fortsatt `'unsafe-inline'`. `next dev` får i tillegg `'unsafe-eval'`, aldri produksjonsbygget.
- Saker som bare Lånbort behandler, som melding om mulig dødsfall, vises bare der `PLATFORM_STEWARDS_ENABLED=true` (lokalt og i CI, fra `.env.example`). Det er den samme bryteren som slår på plattformforvalternes tilgang (ADR-0011), og den settes ikke i et hostet miljø før den tilgangen er verifisert der.
- Pilotflaten for den lukkede piloten (`/pilot`, [pilot-ui.md](pilot-ui.md)) finnes bare der `PILOT_ENABLED=true` (lokalt og i CI, fra `.env.example`). Lokalt gir `select app.grant_pilot_lead('<e-post>', 'Lokal');` med `ADMIN_DATABASE_URL` en konto rollen som pilotansvarlig.
- Det finnes et hostet produksjonsmiljø (se [hostet produksjon](#hostet-produksjon)), men ikke noe staging-miljø. Serveren trenger `SUPABASE_SECRET_KEY` i plattformens hemmelighetslager for objektbilder; uten den svarer bilde-API-ene `unavailable`. E-postvarsler trenger `RESEND_API_KEY` (hemmelig), `NOTIFICATION_EMAIL_FROM` (avsender på et verifisert domene) og `APP_URL` (appens offentlige adresse); uten dem venter e-postkøen. Lokalt og i CI sendes ingen varslings-e-post. Siden «Personvern og sikkerhet» viser hvem som driver Lånbort og hvor man melder fra, fra `OPERATOR_NAME` og `CONTACT_EMAIL`; de settes bare i plattformen, siden repoet er offentlig.
