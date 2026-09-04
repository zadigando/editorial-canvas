import type { InventorySnapshot, TaxonomyInventoryRow } from "./contracts.ts";

function percent(value: number, total: number): string {
  return total === 0 ? "0.0%" : `${((value / total) * 100).toFixed(1)}%`;
}

function taxonomyTable(rows: TaxonomyInventoryRow[], total: number): string {
  const top = [...rows]
    .sort(
      (a, b) =>
        b.associations - a.associations ||
        (a.name ?? "").localeCompare(b.name ?? "", "pt-BR") ||
        a.id - b.id,
    )
    .slice(0, 15);
  if (!top.length) return "Nenhum termo referenciado.\n";
  return [
    "| ID | Nome | Slug | Associações | % dos posts | Resolvido |",
    "|---:|---|---|---:|---:|:---:|",
    ...top.map(
      (row) =>
        `| ${row.id} | ${row.name ?? "—"} | ${row.slug ?? "—"} | ${row.associations} | ${percent(row.associations, total)} | ${row.resolved ? "sim" : "não"} |`,
    ),
    "",
  ].join("\n");
}

export function renderInventoryReport(snapshot: InventorySnapshot): string {
  const { summary } = snapshot;
  const categories = snapshot.taxonomy.filter((row) => row.kind === "category");
  const tags = snapshot.taxonomy.filter((row) => row.kind === "tag");
  const cohorts = summary.scopeCohorts;
  const unresolvedMedia = summary.issues.filter(
    (issue) => issue.code === "FEATURED_MEDIA_UNRESOLVED",
  );
  const unresolvedMediaNote = unresolvedMedia.length
    ? `Referências não resolvidas: ${unresolvedMedia.map((issue) => `featured-media ID \`${issue.subjectId}\``).join(", ")}.`
    : "Todas as referências de featured media resolveram no endpoint público.";
  const bodyLabels: Record<string, string> = {
    simpleStructure: "Estrutura textual simples¹",
    withInlineImages: "Imagens no corpo",
    withHeadings: "Títulos internos",
    withLists: "Listas",
    withBlockquotes: "Blockquotes",
    withTables: "Tabelas",
    withEmbeds: "Iframe/embed/object/video/audio",
    withYouTubeEmbeds: "Embed do YouTube",
    withVimeoEmbeds: "Embed do Vimeo",
    withRecognizedShortcodes: "Shortcodes reconhecíveis",
    withBracketConstructs: "Construções entre colchetes",
    withInlineStyles: "Estilos inline",
    withActiveMarkup: "Markup ativo/script-like",
    withPageMarkers: "Marcadores Page N/M",
    withGutenbergComments: "Comentários de bloco Gutenberg",
    withUnusualTags: "Tags fora do conjunto estrutural",
    missingFeaturedMedia: "Sem featured media",
  };
  return `# Inventário do arquivo legado MM Editorial

## Snapshot

- **Fonte:** ${summary.sourceSite} — API REST pública do WordPress, somente GET.
- **Snapshot concluído em:** ${summary.completedAt}.
- **Versão do inventário:** \`${summary.schemaVersion}\`.
- **Identidade do snapshot:** \`${summary.snapshotId}\`.
- **Posts informados / obtidos:** ${summary.reportedPostTotal} / ${summary.fetchedPostTotal}, em ${summary.postPages} páginas.
- **Intervalo cronológico:** ${summary.earliestPost?.publishedAt ?? "—"} (post ${summary.earliestPost?.id ?? "—"}) a ${summary.latestPost?.publishedAt ?? "—"} (post ${summary.latestPost?.id ?? "—"}).
- **Requisições / retries:** ${summary.requestCount} / ${summary.retryCount}.
- **Pilotos localizados:** ${summary.knownPilotIdsFound.join(", ")}.

Este documento descreve um snapshot vivo da fonte na data acima, não uma verdade permanente. Uma alteração no WordPress exige uma nova execução e uma nova identidade de snapshot.

## Volume por ano

| Ano | Posts |
|---:|---:|
${summary.postsByYear.map((row) => `| ${row.year} | ${row.posts} |`).join("\n")}

Foram observados ${summary.substantiallyModifiedPosts} posts cuja modificação pública ocorreu mais de 30 dias após a publicação. A métrica é temporal; não interpreta o motivo da alteração.

## Cenários neutros de escopo

| Coorte de planejamento | Posts |
|---|---:|
| Arquivo completo | ${cohorts.entireArchive} |
| 2020 em diante | ${cohorts.from2020} |
| 2022 em diante | ${cohorts.from2022} |
| 2024 em diante | ${cohorts.from2024} |
| 2025 em diante | ${cohorts.from2025} |
| Últimos 24 meses (desde ${cohorts.latest24MonthsCutoff}) | ${cohorts.latest24Months} |

São contagens de volume, não recomendações de migração nem avaliação de relevância editorial.

## Taxonomia legada do WordPress

Foram referenciadas ${summary.uniqueCategories} categorias e ${summary.uniqueTags} tags únicas. Associações contam posts que referenciam o termo; um post pode ter vários termos.

### Categorias mais associadas

${taxonomyTable(categories, summary.fetchedPostTotal)}
### Tags mais associadas

${taxonomyTable(tags, summary.fetchedPostTotal)}
Esses termos são **taxonomia legada do WordPress**. Nomes de empresas não estabelecem cliente atual/histórico, Organization, Case, conta ou autorização de página.

## Autoria técnica

A API expôs ${summary.distinctAuthorIds} IDs numéricos distintos. A distribuição de posts entre eles, sem consultar perfis ou identidades, é: ${summary.authorPostCountDistribution.join(", ") || "—"}. O inventário não consulta \`/wp/v2/users\` e não inclui dados pessoais.

## Featured media

| Medida | Total |
|---|---:|
| Posts com featured media | ${summary.postsWithFeaturedMedia} |
| Posts sem featured media | ${summary.postsWithoutFeaturedMedia} |
| IDs únicos referenciados | ${summary.uniqueFeaturedMedia} |
| Registros resolvidos | ${summary.resolvedFeaturedMedia} |
| Registros não resolvidos | ${summary.unresolvedFeaturedMedia} |
| Registros resolvidos com alt não vazio | ${summary.featuredMediaWithAlt} (${percent(summary.featuredMediaWithAlt, summary.resolvedFeaturedMedia)}) |
| Registros resolvidos com alt vazio | ${summary.featuredMediaWithoutAlt} (${percent(summary.featuredMediaWithoutAlt, summary.resolvedFeaturedMedia)}) |
| Registros resolvidos com caption não vazia | ${summary.featuredMediaWithCaption} |
| Total público da biblioteca de mídia | ${summary.mediaLibraryTotal ?? "não medido"} |

${unresolvedMediaNote} A associação indica apenas que o WordPress relaciona a mídia ao post. Ela não comprova direitos de reutilização. O total da biblioteca não prova uso em posts. Esta análise detalha somente featured media referenciada; imagens inline são contadas estruturalmente, sem inventário completo de seus metadados.

## Estruturas dos corpos

| Fato estrutural observado | Posts | % do arquivo |
|---|---:|---:|
${Object.entries(summary.bodyCohorts)
  .map(
    ([key, value]) =>
      `| ${bodyLabels[key] ?? key} | ${value} | ${percent(value, summary.fetchedPostTotal)} |`,
  )
  .join("\n")}

¹ Estrutura textual simples permite parágrafos, títulos, listas, blockquotes, links e ênfase, mas não contém imagem, embed, tabela, shortcode reconhecido, estilo inline, markup ativo, comentário Gutenberg ou tag incomum. É uma coorte técnica, não uma declaração de prontidão.

Os corpos foram parseados em memória e descartados. O snapshot persistido contém somente flags/contagens derivadas; não contém HTML bruto nem EditorialDocuments.

## Superfície de URLs legadas

| Medida | Total |
|---|---:|
| Paths legados únicos válidos | ${summary.uniqueLegacyPaths} |
| URLs inválidas | ${summary.invalidLegacyUrls} |
| URLs de origem estrangeira | ${summary.foreignLegacyUrls} |
| Paths duplicados | ${summary.duplicateLegacyPaths} |
| Slugs duplicados | ${summary.duplicateSlugs} |

O inventário preserva e quantifica a superfície existente. Não escolhe URL futura, canonical, redirects ou estrutura \`/releases\`.

## O que o inventário não estabelece

- vínculo de cliente ou status de conta atual/histórico;
- direitos de reutilização de imagens;
- aprovação editorial ou de publicação;
- prioridade ou recorte recomendado de migração;
- URL final, canonical ou política de redirects;
- prontidão de produção de qualquer Article/revision.

## Decisões para Marta

1. Migrar o arquivo completo ou adotar um recorte cronológico explícito?
2. Preservar paths legados quando possível ou adotar nova estrutura com redirects revisados?
3. Quais imagens legadas podem ser reutilizadas, e quem confirma direitos e alt/caption?
4. Como categorias/tags com nomes de empresas devem ser revisadas contra o novo modelo de Organization, sem inferência automática?
5. Quem aprova conteúdo migrado e cada revisão para a nova publicação?
6. Quais estruturas legadas exigem revisão editorial/manual antes de qualquer normalização em escala?
`;
}
