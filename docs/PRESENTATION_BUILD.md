# Presentation build

The client presentation is a production-mode build with a deliberately narrow content gate. It is neither normal development nor final production, and it does not authorize any Article.

## Modes

| Mode                | Build inputs                                                                          | Content                                        | Article review routes            | Home identity                                                            |
| ------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| Development         | `npm run dev`                                                                         | Development samples plus presentation content  | Available for known review slugs | Development review                                                       |
| Client presentation | `VITE_PRESENTATION_MODE=true` and `VITE_PRESENTATION_ORIGIN=https://<preview-origin>` | Presentation records only; samples stay hidden | Unavailable (real 404)           | `noindex, nofollow, noarchive`; no canonical or public-site JSON-LD      |
| Final production    | No presentation variables                                                             | Only published, approved standard content      | Unavailable (real 404)           | Existing public canonical, indexability and WebSite/Organization JSON-LD |

`VITE_PRESENTATION_MODE` never changes `import.meta.env.DEV` and never enables `SHOW_SAMPLE_CONTENT`. The DEV-only release registry and detail loaders therefore remain inaccessible in a presentation build.

## Home proof correction

`home-proof-automotive` is a presentation-safe module, while its `relationshipClientIds` currently point at development-only Client fixtures. The provider previously required every referenced Client to be visible before returning the module, so the whole section disappeared in a production-mode presentation build.

The module and its optional Client enrichment now resolve independently:

- module visibility controls the Iveco HI-WAY/Fenatran proof;
- Client visibility remains unchanged;
- `AutomotiveProofSection` receives only independently visible Clients;
- with no presentation-safe Clients, it omits “Relações no arquivo” but retains the full core proof.

This produces chapters 01–06 without promoting sample Client records. Final production still withholds the presentation-only module.

## Search and social metadata

Presentation Home uses the existing `REVIEW_NOINDEX` policy. It emits no canonical, `og:url`, WebSite JSON-LD or Organization JSON-LD. Title, description, Open Graph and Twitter card metadata remain available for client sharing.

Canonical/public identity continues to come only from `SITE_ORIGIN` (`https://mmeditorial.com.br`). `VITE_PRESENTATION_ORIGIN` changes only the absolute delivery URL for the committed `/og-image.png` asset in an explicit presentation build. It is validated as an HTTPS origin with no credentials, path, query or fragment. It cannot affect canonical URLs, sitemap, structured data or Article URL decisions.

The existing `/favicon.ico` and `/og-image.png` are copied unchanged to the build output. `public/robots.txt` remains a public-origin artifact and is not rewritten for a preview host. `/sitemap.xml` is generated at request time (`src/server/editorial/sitemap.ts`) but still emits only `SITE_ORIGIN`-rooted URLs via `absoluteUrl()` — a preview host never changes sitemap URL identity either.

## Future Cloudflare configuration

The client-presentation build environment will need exactly:

```text
VITE_PRESENTATION_MODE=true
VITE_PRESENTATION_ORIGIN=https://<the-actual-client-preview-host>
```

The second value must be the externally reachable HTTPS origin serving that same presentation build, without a trailing path. Do not define either variable in final production. This slice does not change Cloudflare configuration or deploy anything.

## Build and validation

```bash
npm run build
VITE_PRESENTATION_MODE=true \
VITE_PRESENTATION_ORIGIN=https://mm-presentation.example.test \
npm run build
```

For a presentation build, inspect the compiled handler at `/`, `/releases`, all three known `/releases/<slug>` paths, an unknown detail path, `/favicon.ico` and `/og-image.png`. The Home must contain chapters 01–06, the three real stream stories and the Iveco/Fenatran proof, while omitting sample Client enrichment. Review detail paths must return 404. The placeholder `/releases` remains available with its existing public-noindex behavior.

The `.example.test` origin is only a deterministic local validation value. Replace it with the actual Cloudflare preview origin during the later deployment configuration step.
