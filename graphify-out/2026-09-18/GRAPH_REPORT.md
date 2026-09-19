# Graph Report - editorial-canvas  (2026-09-15)

## Corpus Check
- 421 files · ~471,963 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1296 nodes · 2165 edges · 140 communities (76 shown, 64 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 27 edges (avg confidence: 0.64)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f06af015`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- HeroCover.tsx
- devDependencies
- Part B - Semantic Extraction (Parallel Subagents)
- sidebar.tsx
- local.ts
- compilerOptions
- index.tsx
- utils.ts
- Proibição de Conteúdo Falso (Seção 57)
- components.json
- routeTree.gen.ts
- server.ts
- SEO.md — Technical SEO architecture
- command.tsx
- menubar.tsx
- cn
- form.tsx
- dependencies
- DESIGN.md — MM Editorial
- PENDING_CONTENT.md — MM Editorial
- AutomotiveProofSection.tsx
- validation/archive.ts
- context-menu.tsx
- dropdown-menu.tsx
- table.tsx
- Conflito 2: Paleta Pendente
- probe.ts
- meta.ts
- cms/index.ts
- drawer.tsx
- navigation-menu.tsx
- select.tsx
- card.tsx
- toggle-group.tsx
- cms/types.ts
- carousel.tsx
- brand.ts
- Lovable Editor Sync
- Rotas Planejadas (Seção 51)
- Publication foundation — Slice 01
- article-assembly.test.ts
- EditorialStream.tsx
- Content Data Models (Cliente/Case/Release/Evento/Post)
- semantically_similar_to Edge Type
- sonner.tsx
- Cloudflare Pages / Vercel Deploy Prep
- SEO Técnico (Seção 46)
- clsx
- cmdk
- date-fns
- embla-carousel-react
- @fontsource/playfair-display
- @hookform/resolvers
- lucide-react
- @radix-ui/react-accordion
- structured-data.ts
- @radix-ui/react-aspect-ratio
- @radix-ui/react-checkbox
- @radix-ui/react-collapsible
- @radix-ui/react-context-menu
- @radix-ui/react-dialog
- @radix-ui/react-dropdown-menu
- @radix-ui/react-hover-card
- @radix-ui/react-label
- @radix-ui/react-navigation-menu
- @radix-ui/react-popover
- @radix-ui/react-progress
- @radix-ui/react-radio-group
- @radix-ui/react-scroll-area
- @radix-ui/react-select
- @radix-ui/react-separator
- @radix-ui/react-slider
- @radix-ui/react-slot
- @radix-ui/react-switch
- @radix-ui/react-tabs
- @radix-ui/react-toggle
- @radix-ui/react-toggle-group
- @radix-ui/react-tooltip
- react-day-picker
- react-dom
- react-hook-form
- react-resizable-panels
- sonner
- tailwind-merge
- tailwindcss
- @tanstack/react-query
- @tanstack/react-router
- @tanstack/react-start
- @tanstack/router-plugin
- tw-animate-css
- vaul
- vite-tsconfig-paths
- zod
- sitemap.ts
- package.json
- scripts
- vite
- include
- @eslint/js
- SEO_MIGRATION.md — WordPress → new-site URL migration plan
- Foton review vertical — Slice 07
- eslint-plugin-react-refresh
- lightningcss
- prettier
- @types/node
- @types/react
- @types/react-dom
- typescript
- typescript-eslint
- /graphify Full Pipeline
- Steps 6b-8 - Wiki/Neo4j/FalkorDB/SVG/GraphML/MCP/Benchmark
- graphify clone <url>
- BFS vs DFS Traversal Modes
- --update Incremental Re-extraction Flow
- Step 4 - Build Graph, Cluster, Analyze, Export
- globals
- parse5
- @tanstack/devtools-vite
- normalize-body.ts
- NarrativeSection.tsx
- seo/site.ts
- alert.tsx
- PeopleHistoryMovement.tsx
- seo-privacy.test.ts
- seo-routes.test.ts
- chart.tsx
- alert-dialog.tsx
- current-visibility.test.ts
- react
- button.tsx
- pagination.tsx
- accordion.tsx
- @radix-ui/react-alert-dialog
- production-artifacts.ts
- tabs.tsx
- vite-env.d.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 90 edges
2. `compilerOptions` - 22 edges
3. `SEO.md — Technical SEO architecture` - 17 edges
4. `DESIGN.md — MM Editorial` - 15 edges
5. `absoluteUrl()` - 14 edges
6. `analyzePost()` - 14 edges
7. `PENDING_CONTENT.md — MM Editorial` - 13 edges
8. `runProbe()` - 13 edges
9. `Publication foundation — Slice 01` - 13 edges
10. `evaluatePublication()` - 12 edges

## Surprising Connections (you probably didn't know these)
- `Honesty Rules` --semantically_similar_to--> `Proibição de Conteúdo Falso (Seção 57)`  [INFERRED] [semantically similar]
  .claude/skills/graphify/SKILL.md → CLAUDE.md
- `Confidence Score Rubric` --semantically_similar_to--> `Proibição de Conteúdo Falso (Seção 57)`  [INFERRED] [semantically similar]
  .claude/skills/graphify/references/extraction-spec.md → CLAUDE.md
- `Lovable Footer / Dev Instructions` --semantically_similar_to--> `Lovable Editor Sync`  [INFERRED] [semantically similar]
  CLAUDE.md → README.md
- `outcome()` --calls--> `evaluatePublication()`  [EXTRACTED]
  tests/future-publication.test.ts → src/content/domain/evaluate-publication.ts
- `Rotas Planejadas (Seção 51)` --conceptually_related_to--> `TanStack Start File-Based Routing Convention`  [AMBIGUOUS]
  CLAUDE.md → src/routes/README.md

## Import Cycles
- 2-file cycle: `src/cms/index.ts -> src/cms/related.ts -> src/cms/index.ts`

## Hyperedges (group relationships)
- **Graphify Sequential Pipeline Steps** — claude_skills_graphify_skill_step2_detect, claude_skills_graphify_skill_step3_extraction, claude_skills_graphify_skill_step4_build_cluster, claude_skills_graphify_skill_step5_label_communities, claude_skills_graphify_skill_step9_manifest_cleanup [EXTRACTED 1.00]
- **MM Editorial Content Architecture Pattern** — claude_content_data_models, claude_editorial_stream_component, claude_cms_headless_architecture, claude_editorial_thread_concept [INFERRED 0.85]

## Communities (140 total, 64 thin omitted)

### Community 0 - "HeroCover.tsx"
Cohesion: 0.22
Nodes (13): MediaAsset, VideoAsset, HeroCover(), HeroCoverProps, ArtComposition(), HeroMedia(), HeroMediaMode, HeroMediaProps (+5 more)

### Community 1 - "devDependencies"
Cohesion: 0.15
Nodes (13): eslint, eslint-config-prettier, eslint-plugin-prettier, eslint-plugin-react-hooks, nitro, devDependencies, eslint, eslint-config-prettier (+5 more)

### Community 2 - "Part B - Semantic Extraction (Parallel Subagents)"
Cohesion: 0.20
Nodes (12): Node ID Format Spec, Domain-Hint Whisper Prompt Composition, Whisper Transcription Flow, DEEP_MODE (--mode deep), No API Key Required, Semantic Extraction Cache (Step B0), Step 2.5 - Video/Audio Transcription, Step 3 - Extract Entities and Relationships (+4 more)

### Community 3 - "sidebar.tsx"
Cohesion: 0.05
Nodes (38): Input, Separator, SheetContent, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay (+30 more)

### Community 4 - "local.ts"
Cohesion: 0.16
Nodes (15): mockClients, mockHomeProofModules, mockCases, mockEvents, mockPeople, mockPosts, mockReleases, presentationPosts (+7 more)

### Community 5 - "compilerOptions"
Cohesion: 0.06
Nodes (31): DOM, DOM.Iterable, ES2022, eslint.config.js, src/**/*.ts, src/**/*.tsx, vite.config.ts, compilerOptions (+23 more)

### Community 6 - "index.tsx"
Cohesion: 0.19
Nodes (9): getHomeProofModules(), getPeople(), ContactLinks(), Footer(), Header(), ContactLink, navigation, siteConfig (+1 more)

### Community 7 - "utils.ts"
Cohesion: 0.07
Nodes (17): Avatar, AvatarFallback, AvatarImage, Checkbox, InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot (+9 more)

### Community 8 - "Proibição de Conteúdo Falso (Seção 57)"
Cohesion: 0.22
Nodes (9): Explicit Anti-Pattern Rejection List (Seção 7), DESIGN.md Handoff Document, MM Editorial (Agência Boutique), Proibição de Conteúdo Falso (Seção 57), Approved Reference Sites (Burson, FSB, Máquina, Printer, Casa Rex), calls Edge Direction & Single-Language Rule, Confidence Score Rubric, Honesty Rules (+1 more)

### Community 9 - "components.json"
Cohesion: 0.11
Nodes (18): aliases, components, hooks, lib, ui, utils, iconLibrary, registries (+10 more)

### Community 10 - "routeTree.gen.ts"
Cohesion: 0.10
Nodes (21): getRouter(), Route, RootComponent(), Route, BlogRoute, CasesRoute, ClientesRoute, EventosRoute (+13 more)

### Community 11 - "server.ts"
Cohesion: 0.17
Nodes (13): consumeLastCapturedError(), describeError(), describeStatus(), originalConsoleError, safeStringify(), renderErrorPage(), fetch(), getServerEntry() (+5 more)

### Community 12 - "SEO.md — Technical SEO architecture"
Cohesion: 0.10
Nodes (20): 404 / error behavior, Architecture, Article structured data — future contract, not wired in, Canonical strategy, Decision log, Environment & domain caveat, Favicon & OG image, Head merge behavior (verified empirically) (+12 more)

### Community 13 - "command.tsx"
Cohesion: 0.12
Nodes (14): Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut() (+6 more)

### Community 14 - "menubar.tsx"
Cohesion: 0.12
Nodes (11): Menubar, MenubarCheckboxItem, MenubarContent, MenubarItem, MenubarLabel, MenubarRadioItem, MenubarSeparator, MenubarShortcut() (+3 more)

### Community 15 - "cn"
Cohesion: 0.16
Nodes (14): Badge(), BadgeProps, badgeVariants, Breadcrumb, BreadcrumbEllipsis(), BreadcrumbItem, BreadcrumbLink, BreadcrumbList (+6 more)

### Community 16 - "form.tsx"
Cohesion: 0.15
Nodes (11): FormControl, FormDescription, FormFieldContext, FormFieldContextValue, FormItem, FormItemContext, FormItemContextValue, FormLabel (+3 more)

### Community 17 - "dependencies"
Cohesion: 0.15
Nodes (13): class-variance-authority, input-otp, dependencies, class-variance-authority, input-otp, @radix-ui/react-avatar, @radix-ui/react-menubar, recharts (+5 more)

### Community 18 - "DESIGN.md — MM Editorial"
Cohesion: 0.11
Nodes (16): 10. Linguagem de interação, 11. Anti-padrões, 12. Estendendo o sistema, 13. Pendências conhecidas, 14. Fontes de verdade, 1. Tese de design, 2. Personalidade visual, 3. Composição e grid (+8 more)

### Community 19 - "PENDING_CONTENT.md — MM Editorial"
Cohesion: 0.14
Nodes (13): 10. Homepage narrative copy, 11. Platform note (not a content item), 1. Brand & visual identity, 2. Site metadata & business information, 3. Team ("Pessoas"), 4. Clients ("Clientes"), 5. Cases, 6. Releases (+5 more)

### Community 20 - "AutomotiveProofSection.tsx"
Cohesion: 0.12
Nodes (5): ProofEvidence, AutomotiveProofSection(), AutomotiveProofSectionProps, EvidenceImage(), EvidenceTitle()

### Community 21 - "validation/archive.ts"
Cohesion: 0.05
Nodes (62): ArchiveEntity, ArchiveRecord, Byline, Case, ContentSnapshot, Event, EventOccurrence, MMRelationshipProfile (+54 more)

### Community 22 - "context-menu.tsx"
Cohesion: 0.20
Nodes (9): ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuShortcut(), ContextMenuSubContent (+1 more)

### Community 23 - "dropdown-menu.tsx"
Cohesion: 0.20
Nodes (9): DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut(), DropdownMenuSubContent (+1 more)

### Community 24 - "table.tsx"
Cohesion: 0.22
Nodes (8): Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow

### Community 25 - "Conflito 2: Paleta Pendente"
Cohesion: 0.25
Nodes (8): CSS Brand Color Tokens (DEV PALETTE placeholder), Conflito 1: Blog É Obrigatório, Conflito 2: Paleta Pendente, 12/6/4-Column Editorial Grid, EditorialThread (Assinatura Visual), Hero Media Modes (art/imagem/vídeo ambiente/vídeo narrativo), Hierarquia das Informações, PENDING_CONTENT.md

### Community 26 - "probe.ts"
Cohesion: 0.08
Nodes (57): evaluatePublication(), timestampSchema, fixture(), documentText(), inlinesText(), input(), normalize(), source (+49 more)

### Community 27 - "meta.ts"
Cohesion: 0.12
Nodes (15): ChapterInProgress(), ChapterInProgressProps, Route, Route, Route, Route, Route, Route (+7 more)

### Community 28 - "cms/index.ts"
Cohesion: 0.23
Nodes (14): basePath, buildEditorialStream(), buildHomeStream(), normalize(), sortStream(), cms, getCases(), getClients() (+6 more)

### Community 29 - "drawer.tsx"
Cohesion: 0.25
Nodes (6): DrawerContent, DrawerDescription, DrawerFooter(), DrawerHeader(), DrawerOverlay, DrawerTitle

### Community 30 - "navigation-menu.tsx"
Cohesion: 0.25
Nodes (7): NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuList, NavigationMenuTrigger, navigationMenuTriggerStyle, NavigationMenuViewport

### Community 31 - "select.tsx"
Cohesion: 0.25
Nodes (7): SelectContent, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger

### Community 32 - "card.tsx"
Cohesion: 0.29
Nodes (6): Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle

### Community 33 - "toggle-group.tsx"
Cohesion: 0.33
Nodes (5): ToggleGroup, ToggleGroupContext, ToggleGroupItem, Toggle, toggleVariants

### Community 34 - "cms/types.ts"
Cohesion: 0.15
Nodes (10): CaseLayoutVariant, CaseStudy, ContentStatus, EntryKind, Feature, HomeVariant, ProofEvidenceKind, RichBlock (+2 more)

### Community 35 - "carousel.tsx"
Cohesion: 0.15
Nodes (12): Carousel, CarouselApi, CarouselContent, CarouselContext, CarouselContextProps, CarouselItem, CarouselNext, CarouselOptions (+4 more)

### Community 36 - "brand.ts"
Cohesion: 0.40
Nodes (4): BRAND_PALETTE_CONFIGURED, BRAND_TYPOGRAPHY_CONFIGURED, brandTokens, typographyRoles

### Community 37 - "Lovable Editor Sync"
Cohesion: 0.67
Nodes (3): Lovable Footer / Dev Instructions, Editorial Canvas (Project README), Lovable Editor Sync

### Community 38 - "Rotas Planejadas (Seção 51)"
Cohesion: 0.50
Nodes (4): Rotas Planejadas (Seção 51), Stack Técnica (Seção 50: React + Vite + Tailwind + shadcn/ui + React Router), __root.tsx App Shell, TanStack Start File-Based Routing Convention

### Community 39 - "Publication foundation — Slice 01"
Cohesion: 0.04
Nodes (43): Article revision assembly — Slice 06, Binding, not a second Article model, Deterministic identity and trust limits, Media/accessibility interface, Probe adapter, Readiness versus authorization, Validation and deferred work, API and trace (+35 more)

### Community 40 - "article-assembly.test.ts"
Cohesion: 0.06
Nodes (62): evaluateArticleDelivery(), articleMediaReviewTargets(), ArticleReadiness, assessArticleReadiness(), assembleArticleRevision(), AssemblyPolicy, defaultAssemblyPolicy, Article (+54 more)

### Community 41 - "EditorialStream.tsx"
Cohesion: 0.15
Nodes (9): entryKindLabel, EditorialStream(), StoryMeta(), RelatedContentPreview(), HoverCardContent, dateFormatter, formatDate(), formatDateRange() (+1 more)

### Community 42 - "Content Data Models (Cliente/Case/Release/Evento/Post)"
Cohesion: 0.67
Nodes (3): Headless CMS Data Layer (getClients/getCases/...), Content Data Models (Cliente/Case/Release/Evento/Post), EditorialStream Component

### Community 43 - "semantically_similar_to Edge Type"
Cohesion: 0.67
Nodes (3): Hyperedge Extraction Rule, semantically_similar_to Edge Type, Vision Extraction Rules by Image Type

### Community 55 - "structured-data.ts"
Cohesion: 0.20
Nodes (16): articleBreadcrumbJsonLd(), articleJsonLd(), ArticleSeoByline, ArticleSeoCover, ArticleSeoInput, buildArticleMeta(), absoluteUrl(), globalOgImageRef() (+8 more)

### Community 97 - "sitemap.ts"
Cohesion: 0.25
Nodes (9): Indexability, isSitemapEligible(), ROBOTS_CONTENT, robotsContent(), buildSitemapXml(), escapeXml(), SITE_ROUTES, SitemapRoute (+1 more)

### Community 98 - "package.json"
Cohesion: 0.29
Nodes (6): name, overrides, rolldown, private, sideEffects, type

### Community 99 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, build:dev, content:probe, dev, format, lint, preview (+3 more)

### Community 101 - "include"
Cohesion: 0.17
Nodes (11): node, src/content/**/*.ts, src/vite-env.d.ts, tests/**/*.ts, tools/wordpress-probe/**/*.ts, ./tsconfig.json, vite/client, compilerOptions (+3 more)

### Community 103 - "SEO_MIGRATION.md — WordPress → new-site URL migration plan"
Cohesion: 0.20
Nodes (9): Canonical rules (post-cutover), Current state, Pre-cutover requirements (in order), Redirect rules (for the future cutover implementation), Search Console readiness (cannot be performed locally — not claimed as done), SEO_MIGRATION.md — WordPress → new-site URL migration plan, Sitemap cutover, Validation checklist (for whoever executes the cutover) (+1 more)

### Community 104 - "Foton review vertical — Slice 07"
Cohesion: 0.14
Nodes (12): Dependency flow, Foton review vertical — Slice 07, Intentionally deferred, Rendering and accessibility, Route and isolation, Source and binding, Validation record / review limitations, Presentation and media (+4 more)

### Community 113 - "/graphify Full Pipeline"
Cohesion: 0.33
Nodes (7): Graphify Slash-Command Trigger Rule, /graphify add <url>, --watch Background Watcher, Native CLAUDE.md Integration (graphify claude install), Post-Commit Auto-Rebuild Hook, Fast Path: Existing Graph Check, /graphify Full Pipeline

### Community 114 - "Steps 6b-8 - Wiki/Neo4j/FalkorDB/SVG/GraphML/MCP/Benchmark"
Cohesion: 0.29
Nodes (7): Token Reduction Benchmark (Step 8), FalkorDB Export / Push, MCP Stdio Server (Step 7d), Neo4j Export / Push, SVG / GraphML Export, graphify export wiki, Steps 6b-8 - Wiki/Neo4j/FalkorDB/SVG/GraphML/MCP/Benchmark

### Community 115 - "graphify clone <url>"
Cohesion: 0.33
Nodes (6): graphify clone <url>, Cross-Repo Graph Merge, Monorepo Multi-Subfolder Flow, Step 0 - GitHub Clone / Multi-path Merge, Step 1 - Ensure Graphify Installed, Step 2 - Detect Files

### Community 116 - "BFS vs DFS Traversal Modes"
Cohesion: 0.33
Nodes (6): BFS vs DFS Traversal Modes, graphify explain Command, graphify path Command, graphify reflect --if-stale / LESSONS.md, save-result Feedback Loop / Work Memory, Constrained Query Vocabulary Expansion (Step 0)

### Community 117 - "--update Incremental Re-extraction Flow"
Cohesion: 0.33
Nodes (6): --cluster-only Flow, --update Incremental Re-extraction Flow, prune_sources Deletion-Only Rule, Manifest Stamping Rule (#2015), graph.json Shrink Guard (#479), Step 9 - Manifest, Cost Tracker, Cleanup

### Community 118 - "Step 4 - Build Graph, Cluster, Analyze, Export"
Cohesion: 0.40
Nodes (5): --directed Flag, Step 4.5 - Graph Health Check, Step 4 - Build Graph, Cluster, Analyze, Export, Step 5 - Label Communities, Step 6 - Obsidian Vault + HTML Export

### Community 122 - "normalize-body.ts"
Cohesion: 0.07
Nodes (38): EditorialBlock, EditorialDocument, EditorialInline, EditorialMediaReference, EditorialParagraph, clean(), isDocumentLinkUrl(), isDocumentWebUrl() (+30 more)

### Community 123 - "NarrativeSection.tsx"
Cohesion: 0.33
Nodes (5): asideWidth, bodyWidth, NarrativeSection(), NarrativeSectionProps, NarrativeWidth

### Community 124 - "seo/site.ts"
Cohesion: 0.39
Nodes (3): FAVICON_PATH, GLOBAL_OG_IMAGE, SITE_ORIGIN

### Community 125 - "alert.tsx"
Cohesion: 0.40
Nodes (4): Alert, AlertDescription, AlertTitle, alertVariants

### Community 126 - "PeopleHistoryMovement.tsx"
Cohesion: 0.18
Nodes (9): ThreadFrame(), ThreadRule(), ThreadRuleProps, ThreadSpine(), MethodNote, PeopleHistoryMovement(), PeopleHistoryMovementProps, PeopleRail() (+1 more)

### Community 127 - "seo-privacy.test.ts"
Cohesion: 0.83
Nodes (3): IGNORED_DIRS, TEXT_EXTENSIONS, walk()

### Community 129 - "chart.tsx"
Cohesion: 0.20
Nodes (7): ChartConfig, ChartContainer, ChartContext, ChartContextProps, ChartLegendContent, ChartTooltipContent, THEMES

### Community 130 - "alert-dialog.tsx"
Cohesion: 0.22
Nodes (8): AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter(), AlertDialogHeader(), AlertDialogOverlay, AlertDialogTitle

### Community 131 - "current-visibility.test.ts"
Cohesion: 0.20
Nodes (10): CmsProvider, BaseEntry, base, channels, client, proof, scenarios, CurrentChannel (+2 more)

### Community 132 - "react"
Cohesion: 0.33
Nodes (6): react, react, useCarousel(), useChart(), useFormField(), useSidebar()

### Community 133 - "button.tsx"
Cohesion: 0.39
Nodes (6): Button, ButtonProps, buttonVariants, Calendar(), CalendarDayButton(), PaginationLink()

### Community 134 - "pagination.tsx"
Cohesion: 0.25
Nodes (7): Pagination(), PaginationContent, PaginationEllipsis(), PaginationItem, PaginationLinkProps, PaginationNext(), PaginationPrevious()

### Community 135 - "accordion.tsx"
Cohesion: 0.50
Nodes (3): AccordionContent, AccordionItem, AccordionTrigger

### Community 137 - "production-artifacts.ts"
Cohesion: 0.29
Nodes (8): CLIENT_ASSET_EXTENSIONS, findClientFilesContaining(), findProductionOutput(), ProductionOutputDirs, walk(), output, repoRoot, REVIEW_ONLY_STRINGS

### Community 139 - "tabs.tsx"
Cohesion: 0.50
Nodes (3): TabsContent, TabsList, TabsTrigger

## Ambiguous Edges - Review These
- `Rotas Planejadas (Seção 51)` → `TanStack Start File-Based Routing Convention`  [AMBIGUOUS]
  CLAUDE.md · relation: conceptually_related_to

## Knowledge Gaps
- **587 isolated node(s):** `Architecture`, `Verified route matrix`, `Head merge behavior (verified empirically)`, `Title / description strategy`, `URL-builder hardening` (+582 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **64 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `Rotas Planejadas (Seção 51)` and `TanStack Start File-Based Routing Convention`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `cn()` connect `cn` to `HeroCover.tsx`, `chart.tsx`, `alert-dialog.tsx`, `sidebar.tsx`, `button.tsx`, `pagination.tsx`, `accordion.tsx`, `utils.ts`, `tabs.tsx`, `command.tsx`, `menubar.tsx`, `form.tsx`, `AutomotiveProofSection.tsx`, `context-menu.tsx`, `dropdown-menu.tsx`, `table.tsx`, `drawer.tsx`, `navigation-menu.tsx`, `select.tsx`, `card.tsx`, `toggle-group.tsx`, `carousel.tsx`, `EditorialStream.tsx`, `NarrativeSection.tsx`, `alert.tsx`, `PeopleHistoryMovement.tsx`?**
  _High betweenness centrality (0.295) - this node is a cross-community bridge._
- **Why does `dependencies` connect `dependencies` to `react`, `@radix-ui/react-alert-dialog`, `clsx`, `cmdk`, `date-fns`, `embla-carousel-react`, `@fontsource/playfair-display`, `@hookform/resolvers`, `lucide-react`, `@radix-ui/react-accordion`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-label`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-radio-group`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slider`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `@radix-ui/react-tooltip`, `react-day-picker`, `react-dom`, `react-hook-form`, `react-resizable-panels`, `sonner`, `tailwind-merge`, `tailwindcss`, `@tanstack/react-query`, `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `tw-animate-css`, `vaul`, `vite-tsconfig-paths`, `zod`, `package.json`?**
  _High betweenness centrality (0.173) - this node is a cross-community bridge._
- **Why does `react` connect `react` to `dependencies`, `sidebar.tsx`, `button.tsx`?**
  _High betweenness centrality (0.165) - this node is a cross-community bridge._
- **What connects `Architecture`, `Verified route matrix`, `Head merge behavior (verified empirically)` to the rest of the system?**
  _587 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `sidebar.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05391120507399577 - nodes in this community are weakly interconnected._
- **Should `compilerOptions` be split into smaller, more focused modules?**
  _Cohesion score 0.0625 - nodes in this community are weakly interconnected._