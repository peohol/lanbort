# Agent guide

Alle kodeagenter skal følge `CLAUDE.md`; instruksene der gjelder uavhengig av hvilken agent som utfører arbeidet.

## Review guidelines

Automatisk kodegjennomgang (Codex) er et supplement til den uavhengige PR-kontrollen i [`docs/pr-kontrollstandard.md`](docs/pr-kontrollstandard.md) og følger samme terskel for funn (§5):

- Prioriter feil som rammer brukerne eller dataene deres: uautorisert tilgang, lekkasje av personopplysninger eller skjulte data, svekket innlogging eller kryptering, feil i lånets tilstand, datatap og migrasjoner som ikke tåler produksjonsdata.
- Ikke kommenter stilpreferanser, spekulative kanttilfeller med små og reversible følger eller hypotetiske fremtidige behov.
- Skriv på norsk bokmål, kort og konkret: sted, feil, konsekvens og hva som bør gjøres.
