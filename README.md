# lanbort

En app for gratis deling av ting. Medlemskap og utlån er gratis; et låneabonnement på 30 kr/mnd. planlegges etter piloten.

## Produktgrunnlag

- [Dokumentasjonskart](docs/README.md)
- [Produktvisjon v1.0](docs/vision/README.md)
- [Styrende produktprinsipper](docs/vision/00-styrende-produktprinsipper.md)
- [Opprinnelig visjonsnotat – historisk](VISION.md)

Produktvisjon v1.0 er det kanoniske visjonsgrunnlaget.

## Planlegging og spesifikasjon

Planleggingsløpet fra visjon til byggbar spesifikasjon ble fullført 1. oktober 2026.

- [Planleggingsløp og fullført TODO](docs/planning/README.md)
- [Produktspesifikasjon](docs/product-spec/README.md)
- [UX-modell](docs/ux/README.md)
- [Systemarkitektur](docs/architecture/README.md)
- [Tverrgående validering](docs/validation.md)
- [Åpne detaljbeslutninger](docs/open-decisions.md)

## Neste fase

- [Implementeringsplan](docs/implementation/README.md)
- [Kodeagent-arbeidspakker](docs/implementation/work-packages.md)
- [Kvalitetsporter](docs/implementation/quality-gates.md)
- [Plan: Vipps, nye enheter og låneabonnement](docs/implementation/vipps-identitet-og-abonnement.md)

Fase 0–7 og brukerflaten (Fase 8) er levert, og Port D for den lukkede piloten er oppfylt. Privat chat er på for alle innloggede; ende-til-ende-krypteringen er avviklet og chatten bygget om til en vanlig, privat meldingstjeneste ([ADR-0012](docs/architecture/decisions/ADR-0012-serverbasert-privat-chat.md), #254). Plattformforvaltning er bygget, men står av i produksjon til sin port. Hva som er ferdig, hva som står av, og hva som gjenstår før Port C og Port E, står i [kvalitetsportene](docs/implementation/quality-gates.md#status-15-oktober-2026).

- [Lokal utvikling, database og CI](docs/implementation/local-development.md)
