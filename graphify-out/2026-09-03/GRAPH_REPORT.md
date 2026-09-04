# Graph Report - editorial-canvas  (2026-09-03)

## Corpus Check
- 114 files · ~67,267 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 819 nodes · 1149 edges · 114 communities (52 shown, 62 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 21 edges (avg confidence: 0.62)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `191583b1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- index.tsx
- devDependencies
- Part B - Semantic Extraction (Parallel Subagents)
- sidebar.tsx
- cms/types.ts
- compilerOptions
- __root.tsx
- utils.ts
- /graphify Full Pipeline
- components.json
- routeTree.gen.ts
- server.ts
- badge.tsx
- command.tsx
- menubar.tsx
- cn
- carousel.tsx
- dependencies
- DESIGN.md — MM Editorial
- PENDING_CONTENT.md — MM Editorial
- AutomotiveProofSection.tsx
- HeroCover.tsx
- context-menu.tsx
- dropdown-menu.tsx
- table.tsx
- Conflito 2: Paleta Pendente
- alert-dialog.tsx
- sheet.tsx
- breadcrumb.tsx
- drawer.tsx
- navigation-menu.tsx
- select.tsx
- card.tsx
- toggle-group.tsx
- alert.tsx
- input-otp.tsx
- brand.ts
- Lovable Editor Sync
- Rotas Planejadas (Seção 51)
- accordion.tsx
- avatar.tsx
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
- @radix-ui/react-alert-dialog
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
- Reveal.tsx
- package.json
- scripts
- vite
- eslint-config-prettier
- @eslint/js
- eslint-plugin-prettier
- eslint-plugin-react-hooks
- eslint-plugin-react-refresh
- lightningcss
- prettier
- @types/node
- @types/react
- @types/react-dom
- typescript
- typescript-eslint
- tabs.tsx

## God Nodes (most connected - your core abstractions)
1. `cn()` - 90 edges
2. `compilerOptions` - 22 edges
3. `DESIGN.md — MM Editorial` - 15 edges
4. `PENDING_CONTENT.md — MM Editorial` - 13 edges
5. `buildHomeStream()` - 10 edges
6. `buildEditorialStream()` - 9 edges
7. `react` - 8 edges
8. `Reveal()` - 8 edges
9. `FileRoutesByPath` - 8 edges
10. `/graphify Full Pipeline` - 8 edges

## Surprising Connections (you probably didn't know these)
- `Honesty Rules` --semantically_similar_to--> `Proibição de Conteúdo Falso (Seção 57)`  [INFERRED] [semantically similar]
  .claude/skills/graphify/SKILL.md → CLAUDE.md
- `Confidence Score Rubric` --semantically_similar_to--> `Proibição de Conteúdo Falso (Seção 57)`  [INFERRED] [semantically similar]
  .claude/skills/graphify/references/extraction-spec.md → CLAUDE.md
- `Lovable Footer / Dev Instructions` --semantically_similar_to--> `Lovable Editor Sync`  [INFERRED] [semantically similar]
  CLAUDE.md → README.md
- `Rotas Planejadas (Seção 51)` --conceptually_related_to--> `TanStack Start File-Based Routing Convention`  [AMBIGUOUS]
  CLAUDE.md → src/routes/README.md
- `CalendarDayButton()` --references--> `react`  [EXTRACTED]
  src/components/ui/calendar.tsx → package.json

## Import Cycles
- 2-file cycle: `src/cms/index.ts -> src/cms/related.ts -> src/cms/index.ts`

## Hyperedges (group relationships)
- **Graphify Sequential Pipeline Steps** — claude_skills_graphify_skill_step2_detect, claude_skills_graphify_skill_step3_extraction, claude_skills_graphify_skill_step4_build_cluster, claude_skills_graphify_skill_step5_label_communities, claude_skills_graphify_skill_step9_manifest_cleanup [EXTRACTED 1.00]
- **MM Editorial Content Architecture Pattern** — claude_content_data_models, claude_editorial_stream_component, claude_cms_headless_architecture, claude_editorial_thread_concept [INFERRED 0.85]

## Communities (114 total, 62 thin omitted)

### Community 0 - "index.tsx"
Cohesion: 0.15
Nodes (12): getHomeProofModules(), getPeople(), AutomotiveProofSection(), ThreadFrame(), ThreadRule(), ThreadRuleProps, ThreadSpine(), MethodNote (+4 more)

### Community 1 - "devDependencies"
Cohesion: 0.18
Nodes (11): eslint, globals, nitro, devDependencies, eslint, globals, nitro, @tanstack/devtools-vite (+3 more)

### Community 2 - "Part B - Semantic Extraction (Parallel Subagents)"
Cohesion: 0.06
Nodes (36): Token Reduction Benchmark (Step 8), FalkorDB Export / Push, MCP Stdio Server (Step 7d), Neo4j Export / Push, SVG / GraphML Export, graphify export wiki, Node ID Format Spec, graphify clone <url> (+28 more)

### Community 3 - "sidebar.tsx"
Cohesion: 0.06
Nodes (31): Input, Separator, Sidebar, SidebarContent, SidebarContext, SidebarContextProps, SidebarFooter, SidebarGroup (+23 more)

### Community 4 - "cms/types.ts"
Cohesion: 0.07
Nodes (41): basePath, buildEditorialStream(), buildHomeStream(), normalize(), sortStream(), cms, getCases(), getClients() (+33 more)

### Community 5 - "compilerOptions"
Cohesion: 0.06
Nodes (31): DOM, DOM.Iterable, ES2022, eslint.config.js, src/**/*.ts, src/**/*.tsx, vite/client, vite.config.ts (+23 more)

### Community 6 - "__root.tsx"
Cohesion: 0.23
Nodes (6): ContactLinks(), Footer(), ContactLink, navigation, siteConfig, SocialLink

### Community 7 - "utils.ts"
Cohesion: 0.09
Nodes (12): entryKindLabel, Checkbox, HoverCardContent, PopoverContent, Progress, RadioGroup, RadioGroupItem, ScrollArea (+4 more)

### Community 8 - "/graphify Full Pipeline"
Cohesion: 0.10
Nodes (22): Explicit Anti-Pattern Rejection List (Seção 7), Graphify Slash-Command Trigger Rule, DESIGN.md Handoff Document, MM Editorial (Agência Boutique), Proibição de Conteúdo Falso (Seção 57), Approved Reference Sites (Burson, FSB, Máquina, Printer, Casa Rex), /graphify add <url>, --watch Background Watcher (+14 more)

### Community 9 - "components.json"
Cohesion: 0.11
Nodes (18): aliases, components, hooks, lib, ui, utils, iconLibrary, registries (+10 more)

### Community 10 - "routeTree.gen.ts"
Cohesion: 0.08
Nodes (27): ChapterInProgress(), ChapterInProgressProps, getRouter(), Route, Route, Route, Route, Route (+19 more)

### Community 11 - "server.ts"
Cohesion: 0.17
Nodes (13): consumeLastCapturedError(), describeError(), describeStatus(), originalConsoleError, safeStringify(), renderErrorPage(), fetch(), getServerEntry() (+5 more)

### Community 12 - "badge.tsx"
Cohesion: 0.67
Nodes (3): Badge(), BadgeProps, badgeVariants

### Community 13 - "command.tsx"
Cohesion: 0.12
Nodes (14): Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut() (+6 more)

### Community 14 - "menubar.tsx"
Cohesion: 0.12
Nodes (11): Menubar, MenubarCheckboxItem, MenubarContent, MenubarItem, MenubarLabel, MenubarRadioItem, MenubarSeparator, MenubarShortcut() (+3 more)

### Community 15 - "cn"
Cohesion: 0.19
Nodes (16): Button, ButtonProps, buttonVariants, Calendar(), CalendarDayButton(), Pagination(), PaginationContent, PaginationEllipsis() (+8 more)

### Community 16 - "carousel.tsx"
Cohesion: 0.05
Nodes (36): react, react, Carousel, CarouselApi, CarouselContent, CarouselContext, CarouselContextProps, CarouselItem (+28 more)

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
Cohesion: 0.13
Nodes (4): ProofEvidence, AutomotiveProofSectionProps, EvidenceImage(), EvidenceTitle()

### Community 21 - "HeroCover.tsx"
Cohesion: 0.26
Nodes (10): MediaAsset, VideoAsset, HeroCover(), HeroCoverProps, ArtComposition(), HeroMedia(), HeroMediaMode, HeroMediaProps (+2 more)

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

### Community 26 - "alert-dialog.tsx"
Cohesion: 0.22
Nodes (8): AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter(), AlertDialogHeader(), AlertDialogOverlay, AlertDialogTitle

### Community 27 - "sheet.tsx"
Cohesion: 0.22
Nodes (9): Header(), SheetContent, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay, SheetTitle (+1 more)

### Community 28 - "breadcrumb.tsx"
Cohesion: 0.25
Nodes (7): Breadcrumb, BreadcrumbEllipsis(), BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator()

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

### Community 34 - "alert.tsx"
Cohesion: 0.40
Nodes (4): Alert, AlertDescription, AlertTitle, alertVariants

### Community 35 - "input-otp.tsx"
Cohesion: 0.40
Nodes (4): InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot

### Community 36 - "brand.ts"
Cohesion: 0.40
Nodes (4): BRAND_PALETTE_CONFIGURED, BRAND_TYPOGRAPHY_CONFIGURED, brandTokens, typographyRoles

### Community 37 - "Lovable Editor Sync"
Cohesion: 0.67
Nodes (3): Lovable Footer / Dev Instructions, Editorial Canvas (Project README), Lovable Editor Sync

### Community 38 - "Rotas Planejadas (Seção 51)"
Cohesion: 0.50
Nodes (4): Rotas Planejadas (Seção 51), Stack Técnica (Seção 50: React + Vite + Tailwind + shadcn/ui + React Router), __root.tsx App Shell, TanStack Start File-Based Routing Convention

### Community 39 - "accordion.tsx"
Cohesion: 0.50
Nodes (3): AccordionContent, AccordionItem, AccordionTrigger

### Community 40 - "avatar.tsx"
Cohesion: 0.50
Nodes (3): Avatar, AvatarFallback, AvatarImage

### Community 41 - "EditorialStream.tsx"
Cohesion: 0.18
Nodes (7): EditorialStream(), StoryMeta(), RelatedContentPreview(), dateFormatter, formatDate(), formatDateRange(), shortFormatter

### Community 42 - "Content Data Models (Cliente/Case/Release/Evento/Post)"
Cohesion: 0.67
Nodes (3): Headless CMS Data Layer (getClients/getCases/...), Content Data Models (Cliente/Case/Release/Evento/Post), EditorialStream Component

### Community 43 - "semantically_similar_to Edge Type"
Cohesion: 0.67
Nodes (3): Hyperedge Extraction Rule, semantically_similar_to Edge Type, Vision Extraction Rules by Image Type

### Community 97 - "Reveal.tsx"
Cohesion: 0.24
Nodes (8): asideWidth, bodyWidth, NarrativeSection(), NarrativeSectionProps, NarrativeWidth, Reveal(), RevealProps, useInView()

### Community 98 - "package.json"
Cohesion: 0.29
Nodes (6): name, overrides, rolldown, private, sideEffects, type

### Community 99 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, build:dev, dev, format, lint, preview

### Community 113 - "tabs.tsx"
Cohesion: 0.50
Nodes (3): TabsContent, TabsList, TabsTrigger

## Ambiguous Edges - Review These
- `Rotas Planejadas (Seção 51)` → `TanStack Start File-Based Routing Convention`  [AMBIGUOUS]
  CLAUDE.md · relation: conceptually_related_to

## Knowledge Gaps
- **401 isolated node(s):** `$schema`, `style`, `rsc`, `tsx`, `css` (+396 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **62 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `Rotas Planejadas (Seção 51)` and `TanStack Start File-Based Routing Convention`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `cn()` connect `cn` to `index.tsx`, `sidebar.tsx`, `utils.ts`, `badge.tsx`, `command.tsx`, `menubar.tsx`, `carousel.tsx`, `AutomotiveProofSection.tsx`, `HeroCover.tsx`, `context-menu.tsx`, `dropdown-menu.tsx`, `table.tsx`, `alert-dialog.tsx`, `sheet.tsx`, `breadcrumb.tsx`, `drawer.tsx`, `navigation-menu.tsx`, `select.tsx`, `card.tsx`, `toggle-group.tsx`, `alert.tsx`, `input-otp.tsx`, `accordion.tsx`, `avatar.tsx`, `EditorialStream.tsx`, `Reveal.tsx`, `tabs.tsx`?**
  _High betweenness centrality (0.350) - this node is a cross-community bridge._
- **Why does `dependencies` connect `dependencies` to `carousel.tsx`, `clsx`, `cmdk`, `date-fns`, `embla-carousel-react`, `@fontsource/playfair-display`, `@hookform/resolvers`, `lucide-react`, `@radix-ui/react-accordion`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-label`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-radio-group`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slider`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `@radix-ui/react-tooltip`, `react-day-picker`, `react-dom`, `react-hook-form`, `react-resizable-panels`, `sonner`, `tailwind-merge`, `tailwindcss`, `@tanstack/react-query`, `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `tw-animate-css`, `vaul`, `vite-tsconfig-paths`, `zod`, `package.json`?**
  _High betweenness centrality (0.257) - this node is a cross-community bridge._
- **Why does `react` connect `carousel.tsx` to `dependencies`, `sidebar.tsx`, `cn`?**
  _High betweenness centrality (0.228) - this node is a cross-community bridge._
- **What connects `$schema`, `style`, `rsc` to the rest of the system?**
  _401 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Part B - Semantic Extraction (Parallel Subagents)` be split into smaller, more focused modules?**
  _Cohesion score 0.06031746031746032 - nodes in this community are weakly interconnected._
- **Should `sidebar.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06156156156156156 - nodes in this community are weakly interconnected._