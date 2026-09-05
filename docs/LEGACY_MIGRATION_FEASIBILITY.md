# Legacy Migration Feasibility

## Basis

Este relatório descreve achados de **viabilidade técnica de normalização de corpo**
sobre um conjunto de cobertura estrutural determinístico, não uma extrapolação
para o arquivo completo. Fatos de arquivo (Slice 12) e achados de amostra
(Slice 13) são mantidos separados em todo este documento.

- **Fonte:** https://mmeditorial.com.br/ — API REST pública do WordPress, somente GET.
- **Identidade do snapshot de inventário usado:** `293ae1167c9d3091babdb85fbbb1154e52fba95d85caf381eee3b8e7642b8e2c`.
- **Execução da feasibility concluída em:** 2026-09-05T12:37:20.850Z (iniciada em 2026-09-05T12:37:18.027Z).
- **Versão do algoritmo de seleção:** `mm-migration-feasibility/v1`.
- **Tamanho do conjunto de cobertura:** 60 posts selecionados.
- **Conjunto avaliado (consistência de origem confirmada):** 60 posts.
- **Requisições HTTP / retries:** 1 / 0.
- **Discrepância de consistência de origem:** 0 de 60 (0.0%).

## Coverage

| Coorte | Contagem no arquivo | Selecionados | Avaliados | Nota de cobertura |
|---|---:|---:|---:|---|
| Pilotos conhecidos | 3 | 3 | 3 | Todos os 3 posts do arquivo com este sinal foram selecionados. |
| Marcador Page N/M | 1 | 1 | 1 | Todos os 1 posts do arquivo com este sinal foram selecionados. |
| Shortcode reconhecido | 4 | 4 | 4 | Todos os 4 posts do arquivo com este sinal foram selecionados. |
| Embed/iframe/object/video/audio | 7 | 7 | 7 | Todos os 7 posts do arquivo com este sinal foram selecionados. |
| Tabela | 16 | 16 | 16 | Todos os 16 posts do arquivo com este sinal foram selecionados. |
| Imagem inline | 89 | 19 | 19 | Amostra parcial de 89 posts do arquivo com este sinal. |
| Estilo inline | 192 | 23 | 23 | Amostra parcial de 192 posts do arquivo com este sinal. |
| Construção entre colchetes | 58 | 12 | 12 | Amostra parcial de 58 posts do arquivo com este sinal. |
| Tag incomum | 28 | 24 | 24 | Amostra parcial de 28 posts do arquivo com este sinal. |
| Estrutura simples (baseline) | 1057 | 7 | 7 | Amostra parcial de 1057 posts do arquivo com este sinal. |
| Sem featured media | 57 | 1 | 1 | Amostra parcial de 57 posts do arquivo com este sinal. |
| Cobertura pré-2020 | 413 | 33 | 33 | Amostra parcial de 413 posts do arquivo com este sinal. |
| Cobertura 2024+ | 330 | 18 | 18 | Amostra parcial de 330 posts do arquivo com este sinal. |

IDs pilotos incluídos (16905, 16908, 16912) — presentes no arquivo carregado:
16905, 16908, 16912; ausentes: nenhum.

## Outcomes

| Resultado | Contagem | % |
|---|---:|---:|
| NORMALIZED_CLEAN | 13 | 21.7% do conjunto avaliado |
| NORMALIZED_WITH_REVIEW | 26 | 43.3% do conjunto avaliado |
| CONTENT_WITHHELD | 21 | 35.0% do conjunto avaliado |
| NORMALIZATION_FAILED | 0 | 0.0% do conjunto avaliado |
| SOURCE_CHANGED | 0 | 0.0% do conjunto selecionado (não avaliado) |

Percentuais de resultado de normalização (NORMALIZED_CLEAN, NORMALIZED_WITH_REVIEW,
CONTENT_WITHHELD, NORMALIZATION_FAILED) usam o **conjunto avaliado**
(60) como denominador. SOURCE_CHANGED usa o **conjunto
de cobertura selecionado** (60) como denominador, porque
esses posts nunca foram normalizados contra a revisão de inventário desatualizada
— não fazem parte do conjunto avaliado. Nenhum percentual nesta seção usa o
arquivo completo de 1.292 posts como denominador.

## Diagnostic patterns

| Código | Ocorrências | Posts afetados |
|---|---:|---:|
| `MEDIA_UNRESOLVED` | 34 | 19 |
| `MEDIA_ALT_MISSING` | 24 | 10 |
| `INLINE_UNWRAPPED` | 21 | 14 |
| `UNSUPPORTED_STRUCTURE` | 17 | 16 |
| `MEDIA_HTTP` | 12 | 11 |
| `EMBED_WITHHELD` | 5 | 5 |
| `SHORTCODE_REVIEW` | 5 | 4 |
| `HEADING_LEVEL` | 2 | 1 |
| `PARSE_REPAIR` | 2 | 1 |
| `CAPTION_AMBIGUOUS` | 1 | 1 |
| `PAGE_ARTIFACT` | 1 | 1 |

Estes são os códigos de diagnóstico já existentes no normalizador
(`tools/wordpress-probe/normalize-body.ts`), não uma nova taxonomia.

## Structural findings

### Títulos internos

- Posts avaliados com este sinal na fonte: 1 de 60.
- Soma de contagens na fonte: 2.
- Soma de contagens representadas no documento normalizado: 1.
- Exemplo de observação técnica: 2 HEADING_LEVEL diagnostic(s) for H1→H2 normalization (info).

### Listas

- Posts avaliados com este sinal na fonte: 48 de 60.
- Soma de contagens na fonte: 76.
- Soma de contagens representadas no documento normalizado: 76.
- Exemplo de observação técnica: 0 LIST_STRUCTURE diagnostic(s) (error, withheld) for reversed ordering, a non-safe-integer start, an explicit per-item value, or non-item list content — a valid numeric start (e.g. start="5") is represented normally and is not itself a withholding trigger.

### Imagens inline

- Posts avaliados com este sinal na fonte: 19 de 60.
- Soma de contagens na fonte: 34.
- Soma de contagens representadas no documento normalizado: 34.
- Exemplo de observação técnica: MEDIA_UNRESOLVED: 1, MEDIA_ALT_MISSING: 0, MEDIA_HTTP: 1, LEGACY_DIMENSIONS: 0. Counts only — no alt inference, no reuse-rights inference.

### Tabelas

- Posts avaliados com este sinal na fonte: 16 de 60.
- Soma de contagens na fonte: 17.
- O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação).
- Exemplo de observação técnica: EditorialDocument has no table block type; every source table is withheld via UNSUPPORTED_STRUCTURE (error).

### Embeds

- Posts avaliados com este sinal na fonte: 7 de 60.
- Soma de contagens na fonte: 7.
- Soma de contagens representadas no documento normalizado: 2.
- Exemplo de observação técnica: Source iframe/embed/object/video/audio count: 1 (of which 1 recognized as YouTube by inventory). Normalized: 1 youtube embed block(s) represented, 0 EMBED_WITHHELD diagnostic(s) for unrecognized/active embeds.

### Shortcodes/colchetes

- Posts avaliados com este sinal na fonte: 4 de 60.
- Soma de contagens na fonte: 15.
- O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação).
- Exemplo de observação técnica: Shortcodes are never executed or removed — retained as literal text. 1 SHORTCODE_REVIEW diagnostic(s) (retained, for review).

### Estilos inline

- Posts avaliados com este sinal na fonte: 23 de 60.
- Soma de contagens na fonte: 117.
- O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação).
- Exemplo de observação técnica: No style field exists anywhere in the EditorialDocument grammar. Non-image inline styles are dropped silently with no diagnostic. 0 LEGACY_DIMENSIONS diagnostic(s) (image-only, evidence-only, not blocking).

### Tags incomuns

- Posts avaliados com este sinal na fonte: 24 de 60.
- Soma de contagens na fonte: 57.
- O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação).
- Exemplo de observação técnica: Most unusual/unknown tags reached directly are unwrapped via the generic wrapper path (child content retained, tag identity discarded) — 0 INLINE_UNWRAPPED diagnostic(s). A tag inside an already-withheld subtree (e.g. table descendants such as tbody/tr/td when the enclosing table is withheld) is not independently preserved through INLINE_UNWRAPPED.

### Marcadores Page N/M

- Posts avaliados com este sinal na fonte: 1 de 60.
- Soma de contagens na fonte: 1.
- O grid fechado do EditorialDocument não representa esta categoria como bloco (ver observação).
- Exemplo de observação técnica: Page N/M markers are retained as plain text, never withheld. 1 PAGE_ARTIFACT diagnostic(s) (retained).


## Media implications

Esta amostra observa apenas **representação de normalização de corpo**. Ela não
busca metadados de biblioteca de mídia (nenhuma chamada a `/wp/v2/media`) — o
normalizador recebe `media: []` deliberadamente, então toda imagem inline
produz `MEDIA_UNRESOLVED` como achado estrutural esperado, não como defeito do
normalizador. Acessibilidade (alt text) e direitos de reuso permanecem
completamente fora do escopo desta amostra: nenhum texto alternativo foi
inferido, nenhum direito de reuso foi avaliado ou aprovado.

## Observed in the live technical coverage set

Achados abaixo evidenciados pelos próprios diagnósticos/estruturas desta execução — nenhuma correção foi feita nesta slice:

- Tabelas nunca são representadas (`EditorialDocument` não tem bloco de tabela) — todo `<table>` fonte é retido como `UNSUPPORTED_STRUCTURE`.
- Embeds não-YouTube (iframe/object/embed de outros provedores) são sempre descartados via `EMBED_WITHHELD`.

## Known normalizer behavior confirmed by characterization

Comportamento determinístico comprovado pelo normalizador existente e por testes offline, mas não necessariamente encontrado nesta amostra de 60 posts:

- Listas ordenadas com `reversed`, um `start` inválido/não inteiro seguro, ou um `<li value=...>` explícito descartam a lista inteira em vez de renumerar; um `start` numérico válido (ex.: `start="5"`) é representado normalmente e não é, por si só, um gatilho de descarte.

## What this DOES NOT establish

- prontidão de publicação;
- aprovação de publicação;
- vínculo de cliente ou status de conta atual/histórico;
- direitos de reutilização de imagens;
- prioridade de migração;
- escopo final de migração;
- estrutura final de URL;
- estratégia de redirect;
- prontidão de SEO;
- percentual de normalização limpa do arquivo completo (esta amostra cobre
  60 de 1.292 posts do arquivo, não o arquivo inteiro).

Os resultados de normalização de corpo para os três pilotos conhecidos nesta
amostra são um cross-check de leitura apenas — não substituem nem revertem os
vereditos BLOCKED de `docs/ARTICLE_PRODUCTION_READINESS.md`, que avaliam uma
questão mais ampla (prontidão de produção, incluindo autorização e mapeamento
de relacionamento), não normalização de corpo isoladamente:

- Post 16905: NORMALIZED_CLEAN.
- Post 16908: NORMALIZED_WITH_REVIEW.
- Post 16912: NORMALIZED_WITH_REVIEW.

## Engineering questions after Marta

1. Quais gaps aparentes do normalizador (tabelas, embeds não-YouTube, listas
   com numeração não suportada — reversed/start inválido/value por item)
   merecem uma slice isolada futura?
2. Quais estruturas legadas exigem uma fila de exceção manual em vez de
   normalização automática?
3. Quanto de ferramental de revisão de migração se torna necessário sob uma
   migração de arquivo completo?
4. O que muda sob um subconjunto de migração cronológico (por exemplo, apenas
   posts a partir de 2020)?
5. Quais etapas de acessibilidade/mídia permanecem fora da normalização de
   corpo e precisam de um processo dedicado?
6. A amostra de 60 posts revelou diagnósticos
   ambíguos o suficiente para justificar uma segunda rodada de amostragem
   dirigida a cohortes específicas?
