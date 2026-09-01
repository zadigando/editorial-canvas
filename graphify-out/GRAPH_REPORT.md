# Graph Report - .  (2026-09-01)

## Corpus Check
- Corpus is ~38,738 words - fits in a single context window. You may not need a graph.

## Summary
- 761 nodes · 1121 edges · 97 communities (48 shown, 49 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 23 edges (avg confidence: 0.64)
- Token cost: 144,483 input · 0 output

## Community Hubs (Navigation)
- Editorial Content Stream Pipeline
- ESLint/Prettier Tooling
- Graphify Export & Integration Commands
- shadcn Form Inputs (Input/Separator/Sidebar)
- Mock CMS Sample Content
- TypeScript/Vite Build Config
- TanStack Router Route Tree
- Editorial Hover/Preview UI Primitives
- MM Editorial Brief: Anti-Pattern & Trust Rules
- shadcn Component Registry Config
- Hero Media (Video/Art Composition)
- Lovable Error Capture Utility
- shadcn Badge & Pagination
- shadcn Command Palette
- shadcn Menubar
- shadcn Alert Dialog
- shadcn Form Field Primitives
- Misc UI Dependencies (CVA, OTP, Avatar, Recharts)
- shadcn Carousel
- Footer & Lovable Error Reporting
- Header & Mobile Sheet Nav
- shadcn Chart Primitives
- shadcn Context Menu
- shadcn Dropdown Menu
- shadcn Table
- MM Editorial Brief: Visual Identity & Grid
- shadcn Custom Hooks
- Contact Links & Site Nav Config
- shadcn Breadcrumb
- shadcn Drawer
- shadcn Navigation Menu
- shadcn Select
- shadcn Card
- shadcn Toggle/ToggleGroup
- shadcn Alert
- shadcn Input OTP
- Brand Token Config Stubs
- Lovable Platform Sync Docs
- Routing Spec Conflict (React Router vs TanStack)
- shadcn Accordion
- shadcn Avatar
- shadcn Tabs
- Headless CMS Data Layer
- Graphify Extraction Rules (Hyperedges/Similarity/Vision)
- shadcn Toast (Sonner)
- Deploy & DNS Cutover Prep
- SEO & robots.txt Config
- Dependency: clsx
- Dependency: cmdk
- Dependency: date-fns
- Dependency: embla-carousel-react
- Dependency: Playfair Display Font
- Dependency: @hookform/resolvers
- Dependency: lucide-react Icons
- Dependency: Radix Accordion
- Dependency: Radix Alert Dialog
- Dependency: Radix Aspect Ratio
- Dependency: Radix Checkbox
- Dependency: Radix Collapsible
- Dependency: Radix Context Menu
- Dependency: Radix Dialog
- Dependency: Radix Dropdown Menu
- Dependency: Radix Hover Card
- Dependency: Radix Label
- Dependency: Radix Navigation Menu
- Dependency: Radix Popover
- Dependency: Radix Progress
- Dependency: Radix Radio Group
- Dependency: Radix Scroll Area
- Dependency: Radix Select
- Dependency: Radix Separator
- Dependency: Radix Slider
- Dependency: Radix Slot
- Dependency: Radix Switch
- Dependency: Radix Tabs
- Dependency: Radix Toggle
- Dependency: Radix Toggle Group
- Dependency: Radix Tooltip
- Dependency: react-day-picker
- Dependency: react-dom
- Dependency: react-hook-form
- Dependency: react-resizable-panels
- Dependency: sonner
- Dependency: tailwind-merge
- Dependency: tailwindcss
- Dependency: @tanstack/react-query
- Dependency: @tanstack/react-router
- Dependency: @tanstack/react-start
- Dependency: @tanstack/router-plugin
- Dependency: tw-animate-css
- Dependency: vaul
- Dependency: vite-tsconfig-paths
- Dependency: zod

## God Nodes (most connected - your core abstractions)
1. `cn()` - 84 edges
2. `compilerOptions` - 22 edges
3. `formatDate()` - 12 edges
4. `buildHomeStream()` - 10 edges
5. `buildEditorialStream()` - 9 edges
6. `ThreadRule()` - 9 edges
7. `NarrativeSection()` - 9 edges
8. `SampleTag()` - 9 edges
9. `react` - 8 edges
10. `getClients()` - 8 edges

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
- **Lovable Platform Sync & Constraints** — claude_lovable_footer_note, readme_lovable_platform, agents_lovable_git_history_warning [INFERRED 0.85]

## Communities (97 total, 49 thin omitted)

### Community 0 - "Editorial Content Stream Pipeline"
Cohesion: 0.08
Nodes (40): basePath, buildEditorialStream(), buildHomeStream(), normalize(), sortStream(), cms, getCases(), getClients() (+32 more)

### Community 1 - "ESLint/Prettier Tooling"
Cohesion: 0.04
Nodes (48): eslint, eslint-config-prettier, @eslint/js, eslint-plugin-prettier, eslint-plugin-react-hooks, eslint-plugin-react-refresh, globals, @lovable.dev/vite-tanstack-config (+40 more)

### Community 2 - "Graphify Export & Integration Commands"
Cohesion: 0.06
Nodes (36): Token Reduction Benchmark (Step 8), FalkorDB Export / Push, MCP Stdio Server (Step 7d), Neo4j Export / Push, SVG / GraphML Export, graphify export wiki, Node ID Format Spec, graphify clone <url> (+28 more)

### Community 3 - "shadcn Form Inputs (Input/Separator/Sidebar)"
Cohesion: 0.06
Nodes (30): Input, Separator, Sidebar, SidebarContent, SidebarContext, SidebarContextProps, SidebarFooter, SidebarGroup (+22 more)

### Community 4 - "Mock CMS Sample Content"
Cohesion: 0.11
Nodes (23): mockClients, mockCases, mockEvents, mockPeople, mockPosts, mockReleases, localProvider, CmsProvider (+15 more)

### Community 5 - "TypeScript/Vite Build Config"
Cohesion: 0.06
Nodes (31): DOM, DOM.Iterable, ES2022, eslint.config.js, src/**/*.ts, src/**/*.tsx, vite/client, vite.config.ts (+23 more)

### Community 6 - "TanStack Router Route Tree"
Cohesion: 0.11
Nodes (25): getRouter(), Route, Route, Route, Route, Route, Route, Route (+17 more)

### Community 7 - "Editorial Hover/Preview UI Primitives"
Cohesion: 0.09
Nodes (12): entryKindLabel, Checkbox, HoverCardContent, PopoverContent, Progress, RadioGroup, RadioGroupItem, ScrollArea (+4 more)

### Community 8 - "MM Editorial Brief: Anti-Pattern & Trust Rules"
Cohesion: 0.10
Nodes (22): Explicit Anti-Pattern Rejection List (Seção 7), Graphify Slash-Command Trigger Rule, DESIGN.md Handoff Document, MM Editorial (Agência Boutique), Proibição de Conteúdo Falso (Seção 57), Approved Reference Sites (Burson, FSB, Máquina, Printer, Casa Rex), /graphify add <url>, --watch Background Watcher (+14 more)

### Community 9 - "shadcn Component Registry Config"
Cohesion: 0.11
Nodes (18): aliases, components, hooks, lib, ui, utils, iconLibrary, registries (+10 more)

### Community 10 - "Hero Media (Video/Art Composition)"
Cohesion: 0.17
Nodes (14): MediaAsset, VideoAsset, ThreadFrame(), HeroCover(), HeroCoverProps, ArtComposition(), HeroMedia(), HeroMediaMode (+6 more)

### Community 11 - "Lovable Error Capture Utility"
Cohesion: 0.17
Nodes (13): consumeLastCapturedError(), describeError(), describeStatus(), originalConsoleError, safeStringify(), renderErrorPage(), fetch(), getServerEntry() (+5 more)

### Community 12 - "shadcn Badge & Pagination"
Cohesion: 0.18
Nodes (14): Badge(), BadgeProps, badgeVariants, Pagination(), PaginationContent, PaginationEllipsis(), PaginationItem, PaginationLink() (+6 more)

### Community 13 - "shadcn Command Palette"
Cohesion: 0.12
Nodes (14): Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut() (+6 more)

### Community 14 - "shadcn Menubar"
Cohesion: 0.12
Nodes (11): Menubar, MenubarCheckboxItem, MenubarContent, MenubarItem, MenubarLabel, MenubarRadioItem, MenubarSeparator, MenubarShortcut() (+3 more)

### Community 15 - "shadcn Alert Dialog"
Cohesion: 0.17
Nodes (13): AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter(), AlertDialogHeader(), AlertDialogOverlay, AlertDialogTitle (+5 more)

### Community 16 - "shadcn Form Field Primitives"
Cohesion: 0.15
Nodes (11): FormControl, FormDescription, FormFieldContext, FormFieldContextValue, FormItem, FormItemContext, FormItemContextValue, FormLabel (+3 more)

### Community 17 - "Misc UI Dependencies (CVA, OTP, Avatar, Recharts)"
Cohesion: 0.15
Nodes (13): class-variance-authority, input-otp, dependencies, class-variance-authority, input-otp, @radix-ui/react-avatar, @radix-ui/react-menubar, recharts (+5 more)

### Community 18 - "shadcn Carousel"
Cohesion: 0.15
Nodes (12): Carousel, CarouselApi, CarouselContent, CarouselContext, CarouselContextProps, CarouselItem, CarouselNext, CarouselOptions (+4 more)

### Community 19 - "Footer & Lovable Error Reporting"
Cohesion: 0.22
Nodes (6): Footer(), LovableErrorOptions, LovableEvents, reportLovableError(), Window, ErrorComponent()

### Community 20 - "Header & Mobile Sheet Nav"
Cohesion: 0.22
Nodes (9): Header(), SheetContent, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay, SheetTitle (+1 more)

### Community 21 - "shadcn Chart Primitives"
Cohesion: 0.20
Nodes (7): ChartConfig, ChartContainer, ChartContext, ChartContextProps, ChartLegendContent, ChartTooltipContent, THEMES

### Community 22 - "shadcn Context Menu"
Cohesion: 0.20
Nodes (9): ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuShortcut(), ContextMenuSubContent (+1 more)

### Community 23 - "shadcn Dropdown Menu"
Cohesion: 0.20
Nodes (9): DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut(), DropdownMenuSubContent (+1 more)

### Community 24 - "shadcn Table"
Cohesion: 0.22
Nodes (8): Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow

### Community 25 - "MM Editorial Brief: Visual Identity & Grid"
Cohesion: 0.25
Nodes (8): CSS Brand Color Tokens (DEV PALETTE placeholder), Conflito 1: Blog É Obrigatório, Conflito 2: Paleta Pendente, 12/6/4-Column Editorial Grid, EditorialThread (Assinatura Visual), Hero Media Modes (art/imagem/vídeo ambiente/vídeo narrativo), Hierarquia das Informações, PENDING_CONTENT.md

### Community 26 - "shadcn Custom Hooks"
Cohesion: 0.25
Nodes (7): react, react, useCarousel(), useChart(), useFormField(), useSidebar(), useIsMobile()

### Community 27 - "Contact Links & Site Nav Config"
Cohesion: 0.43
Nodes (5): ContactLinks(), ContactLink, navigation, siteConfig, SocialLink

### Community 28 - "shadcn Breadcrumb"
Cohesion: 0.25
Nodes (7): Breadcrumb, BreadcrumbEllipsis(), BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator()

### Community 29 - "shadcn Drawer"
Cohesion: 0.25
Nodes (6): DrawerContent, DrawerDescription, DrawerFooter(), DrawerHeader(), DrawerOverlay, DrawerTitle

### Community 30 - "shadcn Navigation Menu"
Cohesion: 0.25
Nodes (7): NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuList, NavigationMenuTrigger, navigationMenuTriggerStyle, NavigationMenuViewport

### Community 31 - "shadcn Select"
Cohesion: 0.25
Nodes (7): SelectContent, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger

### Community 32 - "shadcn Card"
Cohesion: 0.29
Nodes (6): Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle

### Community 33 - "shadcn Toggle/ToggleGroup"
Cohesion: 0.33
Nodes (5): ToggleGroup, ToggleGroupContext, ToggleGroupItem, Toggle, toggleVariants

### Community 34 - "shadcn Alert"
Cohesion: 0.40
Nodes (4): Alert, AlertDescription, AlertTitle, alertVariants

### Community 35 - "shadcn Input OTP"
Cohesion: 0.40
Nodes (4): InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot

### Community 36 - "Brand Token Config Stubs"
Cohesion: 0.40
Nodes (4): BRAND_PALETTE_CONFIGURED, BRAND_TYPOGRAPHY_CONFIGURED, brandTokens, typographyRoles

### Community 37 - "Lovable Platform Sync Docs"
Cohesion: 0.67
Nodes (4): Lovable Git History Warning, Lovable Footer / Dev Instructions, Editorial Canvas (Project README), Lovable Editor Sync

### Community 38 - "Routing Spec Conflict (React Router vs TanStack)"
Cohesion: 0.50
Nodes (4): Rotas Planejadas (Seção 51), Stack Técnica (Seção 50: React + Vite + Tailwind + shadcn/ui + React Router), __root.tsx App Shell, TanStack Start File-Based Routing Convention

### Community 39 - "shadcn Accordion"
Cohesion: 0.50
Nodes (3): AccordionContent, AccordionItem, AccordionTrigger

### Community 40 - "shadcn Avatar"
Cohesion: 0.50
Nodes (3): Avatar, AvatarFallback, AvatarImage

### Community 41 - "shadcn Tabs"
Cohesion: 0.50
Nodes (3): TabsContent, TabsList, TabsTrigger

### Community 42 - "Headless CMS Data Layer"
Cohesion: 0.67
Nodes (3): Headless CMS Data Layer (getClients/getCases/...), Content Data Models (Cliente/Case/Release/Evento/Post), EditorialStream Component

### Community 43 - "Graphify Extraction Rules (Hyperedges/Similarity/Vision)"
Cohesion: 0.67
Nodes (3): Hyperedge Extraction Rule, semantically_similar_to Edge Type, Vision Extraction Rules by Image Type

## Ambiguous Edges - Review These
- `Rotas Planejadas (Seção 51)` → `TanStack Start File-Based Routing Convention`  [AMBIGUOUS]
  CLAUDE.md · relation: conceptually_related_to

## Knowledge Gaps
- **371 isolated node(s):** `$schema`, `style`, `rsc`, `tsx`, `css` (+366 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **49 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What is the exact relationship between `Rotas Planejadas (Seção 51)` and `TanStack Start File-Based Routing Convention`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **Why does `cn()` connect `shadcn Badge & Pagination` to `Editorial Content Stream Pipeline`, `shadcn Form Inputs (Input/Separator/Sidebar)`, `Editorial Hover/Preview UI Primitives`, `Hero Media (Video/Art Composition)`, `shadcn Command Palette`, `shadcn Menubar`, `shadcn Alert Dialog`, `shadcn Form Field Primitives`, `shadcn Carousel`, `Header & Mobile Sheet Nav`, `shadcn Chart Primitives`, `shadcn Context Menu`, `shadcn Dropdown Menu`, `shadcn Table`, `shadcn Breadcrumb`, `shadcn Drawer`, `shadcn Navigation Menu`, `shadcn Select`, `shadcn Card`, `shadcn Toggle/ToggleGroup`, `shadcn Alert`, `shadcn Input OTP`, `shadcn Accordion`, `shadcn Avatar`, `shadcn Tabs`?**
  _High betweenness centrality (0.372) - this node is a cross-community bridge._
- **Why does `dependencies` connect `Misc UI Dependencies (CVA, OTP, Avatar, Recharts)` to `ESLint/Prettier Tooling`, `shadcn Custom Hooks`, `Dependency: clsx`, `Dependency: cmdk`, `Dependency: date-fns`, `Dependency: embla-carousel-react`, `Dependency: Playfair Display Font`, `Dependency: @hookform/resolvers`, `Dependency: lucide-react Icons`, `Dependency: Radix Accordion`, `Dependency: Radix Alert Dialog`, `Dependency: Radix Aspect Ratio`, `Dependency: Radix Checkbox`, `Dependency: Radix Collapsible`, `Dependency: Radix Context Menu`, `Dependency: Radix Dialog`, `Dependency: Radix Dropdown Menu`, `Dependency: Radix Hover Card`, `Dependency: Radix Label`, `Dependency: Radix Navigation Menu`, `Dependency: Radix Popover`, `Dependency: Radix Progress`, `Dependency: Radix Radio Group`, `Dependency: Radix Scroll Area`, `Dependency: Radix Select`, `Dependency: Radix Separator`, `Dependency: Radix Slider`, `Dependency: Radix Slot`, `Dependency: Radix Switch`, `Dependency: Radix Tabs`, `Dependency: Radix Toggle`, `Dependency: Radix Toggle Group`, `Dependency: Radix Tooltip`, `Dependency: react-day-picker`, `Dependency: react-dom`, `Dependency: react-hook-form`, `Dependency: react-resizable-panels`, `Dependency: sonner`, `Dependency: tailwind-merge`, `Dependency: tailwindcss`, `Dependency: @tanstack/react-query`, `Dependency: @tanstack/react-router`, `Dependency: @tanstack/react-start`, `Dependency: @tanstack/router-plugin`, `Dependency: tw-animate-css`, `Dependency: vaul`, `Dependency: vite-tsconfig-paths`, `Dependency: zod`?**
  _High betweenness centrality (0.280) - this node is a cross-community bridge._
- **Why does `react` connect `shadcn Custom Hooks` to `Misc UI Dependencies (CVA, OTP, Avatar, Recharts)`, `shadcn Alert Dialog`?**
  _High betweenness centrality (0.247) - this node is a cross-community bridge._
- **What connects `$schema`, `style`, `rsc` to the rest of the system?**
  _371 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Editorial Content Stream Pipeline` be split into smaller, more focused modules?**
  _Cohesion score 0.08432539682539683 - nodes in this community are weakly interconnected._
- **Should `ESLint/Prettier Tooling` be split into smaller, more focused modules?**
  _Cohesion score 0.04081632653061224 - nodes in this community are weakly interconnected._