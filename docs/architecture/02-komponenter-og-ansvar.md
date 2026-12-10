# Komponenter og ansvar

> **Status:** Systemarkitektur v0.1.

## Webklient

Ansvar:
- presentasjon og lokale UX-tilstander
- skjema-/draftbevaring ved nettverksfeil
- tilgjengelighetssemantikk
- aldri beslutte autorisasjon eller endelig domenestatus alene

## Identitet og sesjon

Ansvar:
- kontoautentisering
- verifisert e-post
- sesjonsutstedelse/tilbakekalling
- sterkere autentisering for privilegerte roller
- re-autentisering ved særskilt sensitive handlinger

Produktprofil og sosial identitet skal holdes logisk adskilt fra autentiseringshemmeligheter.

## Domene-API

Ansvar:
- kommandoer og spørringer for brukere, miljøer, objekter, lån, saker og anmeldelser
- policy-/autorisasjonskontroll
- tilstandsoverganger og invariants
- idempotens
- transaksjoner
- publisering av domenehendelser til outbox

API-et bør organiseres etter domeneområder, ikke etter UI-sider.

## Datakjerne

Ansvar:
- autoritativ strukturert tilstand
- relasjonelle constraints
- avtaleøyeblikksbilder
- append-only relevante hendelser
- transaksjonell outbox

## Privat meldingskomponent

Ansvar ([ADR-0012](decisions/ADR-0012-serverbasert-privat-chat.md)):
- samtaler, deltakere og meldinger, med tilgang bare for deltakerne
- hvem som kan starte og skrive, ut fra relasjon, blokkering og lånets tilstand
- personlig skjuling, demping og hvor langt hver deltaker har lest
- ingen kobling som gir administrator eller forvalter lesetilgang

## Saks-/administrasjonskomponent

Ansvar:
- serverlesbar, strengt autorisert sakskommunikasjon
- separate første forklaringer
- dokumentasjon som bruker uttrykkelig sender inn
- saksbehandlertildeling og habilitet
- revisjonshendelser

## Varslingskomponent

Ansvar:
- bygge brukerrettede varsler fra committed domenehendelser
- klassifisere varslingsnivå
- respektere kanalpreferanser
- ikke endre domenestatus

## Søk/geografi

Ansvar:
- avledet indeks av kun oppdagbare data
- tekst- og geografisk søk
- rask fjerning ved avpublisering/tap av adgang
- ingen indeksering av skjulte miljøer for uvedkommende søk

Indeksen er aldri sannhetskilde for rettigheter eller faktisk ledighet.

## Medielager

Separate tilgangsmønstre:
- vanlige objektbilder
- administrative saksvedlegg

De må ikke dele en «offentlig URL betyr adgang»-modell.

## Jobbkø/scheduler

Ansvar:
- tidsfrister og påminnelser
- gjennomføring av inaktivitets-/arkiveringsregler
- varseldistribusjon
- retry av idempotente bakgrunnsjobber
- housekeeping og sletting etter policy
