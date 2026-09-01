# Graph Report - editorial-canvas  (2026-08-31)

## Corpus Check
<<<<<<< HEAD
- 97 files · ~26,379 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 671 nodes · 991 edges · 84 communities (37 shown, 47 thin omitted)
=======
- 98 files · ~26,990 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 683 nodes · 1023 edges · 91 communities (41 shown, 50 thin omitted)
>>>>>>> 57a29f5 (updating graph)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 11 edges (avg confidence: 0.5)
- Token cost: 0 input · 0 output

## Graph Freshness
<<<<<<< HEAD
- Built from commit: `b3a8d26e`
=======
- Built from commit: `9431c559`
>>>>>>> 57a29f5 (updating graph)
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
<<<<<<< HEAD
- cms/index.ts
=======
- index.tsx
>>>>>>> 57a29f5 (updating graph)
- cms/types.ts
- devDependencies
- sidebar.tsx
- compilerOptions
<<<<<<< HEAD
- index.tsx
=======
- __root.tsx
>>>>>>> 57a29f5 (updating graph)
- utils.ts
- components.json
- server.ts
- command.tsx
- menubar.tsx
- routeTree.gen.ts
- alert-dialog.tsx
- form.tsx
- dependencies
- carousel.tsx
- cn
<<<<<<< HEAD
- Project Instructions
=======
- sheet.tsx
>>>>>>> 57a29f5 (updating graph)
- context-menu.tsx
- dropdown-menu.tsx
- table.tsx
- breadcrumb.tsx
- drawer.tsx
- navigation-menu.tsx
- select.tsx
- card.tsx
<<<<<<< HEAD
- toggle-group.tsx
- @radix-ui/react-slider
=======
- site.ts
- alert.tsx
>>>>>>> 57a29f5 (updating graph)
- input-otp.tsx
- brand.ts
- accordion.tsx
- avatar.tsx
- badge.tsx
- tabs.tsx
- sonner.tsx
<<<<<<< HEAD
=======
- Editorial Canvas
>>>>>>> 57a29f5 (updating graph)
- clsx
- cmdk
- date-fns
- embla-carousel-react
- @hookform/resolvers
<<<<<<< HEAD
- input-otp
=======
- Project Instructions
>>>>>>> 57a29f5 (updating graph)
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
<<<<<<< HEAD
- @radix-ui/react-menubar
=======
- scroll-area.tsx
>>>>>>> 57a29f5 (updating graph)
- @radix-ui/react-popover
- @radix-ui/react-progress
- @radix-ui/react-scroll-area
- @radix-ui/react-select
- @radix-ui/react-separator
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
<<<<<<< HEAD

## God Nodes (most connected - your core abstractions)
1. `cn()` - 78 edges
2. `compilerOptions` - 22 edges
3. `buildHomeStream()` - 9 edges
4. `buildEditorialStream()` - 9 edges
5. `SampleTag()` - 9 edges
6. `formatDate()` - 9 edges
7. `react` - 8 edges
8. `getClients()` - 8 edges
9. `ThreadRule()` - 8 edges
10. `FileRoutesByPath` - 8 edges
=======
- Routes
- @fontsource/playfair-display
- @radix-ui/react-navigation-menu
- @radix-ui/react-radio-group
- @radix-ui/react-slider

## God Nodes (most connected - your core abstractions)
1. `cn()` - 82 edges
2. `compilerOptions` - 22 edges
3. `buildHomeStream()` - 10 edges
4. `formatDate()` - 10 edges
5. `buildEditorialStream()` - 9 edges
6. `ThreadRule()` - 9 edges
7. `NarrativeSection()` - 9 edges
8. `SampleTag()` - 9 edges
9. `react` - 8 edges
10. `getClients()` - 8 edges
>>>>>>> 57a29f5 (updating graph)

## Surprising Connections (you probably didn't know these)
- `CalendarDayButton()` --references--> `react`  [EXTRACTED]
  src/components/ui/calendar.tsx → package.json
- `useCarousel()` --references--> `react`  [EXTRACTED]
  src/components/ui/carousel.tsx → package.json
- `useChart()` --references--> `react`  [EXTRACTED]
  src/components/ui/chart.tsx → package.json
- `useFormField()` --references--> `react`  [EXTRACTED]
  src/components/ui/form.tsx → package.json
- `useSidebar()` --references--> `react`  [EXTRACTED]
  src/components/ui/sidebar.tsx → package.json

## Import Cycles
- 2-file cycle: `src/cms/index.ts -> src/cms/related.ts -> src/cms/index.ts`

<<<<<<< HEAD
## Communities (84 total, 47 thin omitted)

### Community 0 - "cms/index.ts"
Cohesion: 0.10
Nodes (31): basePath, buildEditorialStream(), buildHomeStream(), normalize(), sortStream(), cms, getCases(), getClients() (+23 more)

### Community 1 - "cms/types.ts"
Cohesion: 0.13
Nodes (22): mockClients, mockCases, mockEvents, mockPeople, mockPosts, mockReleases, localProvider, CmsProvider (+14 more)
=======
## Communities (91 total, 50 thin omitted)

### Community 0 - "index.tsx"
Cohesion: 0.08
Nodes (38): HomeVariant, MediaAsset, VideoAsset, EditorialStream(), span, ThreadFrame(), ThreadRule(), ThreadRuleProps (+30 more)

### Community 1 - "cms/types.ts"
Cohesion: 0.09
Nodes (38): basePath, buildEditorialStream(), buildHomeStream(), normalize(), sortStream(), cms, getCases(), getClients() (+30 more)
>>>>>>> 57a29f5 (updating graph)

### Community 2 - "devDependencies"
Cohesion: 0.04
Nodes (48): eslint, eslint-config-prettier, @eslint/js, eslint-plugin-prettier, eslint-plugin-react-hooks, eslint-plugin-react-refresh, globals, @lovable.dev/vite-tanstack-config (+40 more)

### Community 3 - "sidebar.tsx"
<<<<<<< HEAD
Cohesion: 0.05
Nodes (38): Input, Separator, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay, SheetTitle (+30 more)
=======
Cohesion: 0.06
Nodes (31): Input, Separator, Sidebar, SidebarContent, SidebarContext, SidebarContextProps, SidebarFooter, SidebarGroup (+23 more)
>>>>>>> 57a29f5 (updating graph)

### Community 4 - "compilerOptions"
Cohesion: 0.06
Nodes (31): DOM, DOM.Iterable, ES2022, eslint.config.js, src/**/*.ts, src/**/*.tsx, vite/client, vite.config.ts (+23 more)

<<<<<<< HEAD
### Community 5 - "index.tsx"
Cohesion: 0.06
Nodes (33): getPeople(), MediaAsset, VideoAsset, ThreadFrame(), ThreadRuleProps, ThreadSpine(), HeroCover(), HeroCoverProps (+25 more)

### Community 6 - "utils.ts"
Cohesion: 0.08
Nodes (15): Alert, AlertDescription, AlertTitle, alertVariants, Checkbox, HoverCardContent, PopoverContent, Progress (+7 more)
=======
### Community 5 - "__root.tsx"
Cohesion: 0.22
Nodes (6): Footer(), LovableErrorOptions, LovableEvents, reportLovableError(), Window, ErrorComponent()

### Community 6 - "utils.ts"
Cohesion: 0.09
Nodes (14): Checkbox, HoverCardContent, PopoverContent, Progress, RadioGroup, RadioGroupItem, Slider, Switch (+6 more)
>>>>>>> 57a29f5 (updating graph)

### Community 7 - "components.json"
Cohesion: 0.11
Nodes (18): aliases, components, hooks, lib, ui, utils, iconLibrary, registries (+10 more)

### Community 8 - "server.ts"
Cohesion: 0.17
Nodes (13): consumeLastCapturedError(), describeError(), describeStatus(), originalConsoleError, safeStringify(), renderErrorPage(), fetch(), getServerEntry() (+5 more)

### Community 9 - "command.tsx"
Cohesion: 0.12
Nodes (14): Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut() (+6 more)

### Community 10 - "menubar.tsx"
Cohesion: 0.12
Nodes (11): Menubar, MenubarCheckboxItem, MenubarContent, MenubarItem, MenubarLabel, MenubarRadioItem, MenubarSeparator, MenubarShortcut() (+3 more)

### Community 11 - "routeTree.gen.ts"
Cohesion: 0.11
Nodes (25): getRouter(), Route, Route, Route, Route, Route, Route, Route (+17 more)

### Community 12 - "alert-dialog.tsx"
Cohesion: 0.22
Nodes (8): AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter(), AlertDialogHeader(), AlertDialogOverlay, AlertDialogTitle

### Community 13 - "form.tsx"
Cohesion: 0.15
Nodes (11): FormControl, FormDescription, FormFieldContext, FormFieldContextValue, FormItem, FormItemContext, FormItemContextValue, FormLabel (+3 more)

### Community 14 - "dependencies"
Cohesion: 0.15
<<<<<<< HEAD
Nodes (13): class-variance-authority, dependencies, class-variance-authority, @radix-ui/react-avatar, @radix-ui/react-navigation-menu, @radix-ui/react-radio-group, recharts, @tailwindcss/vite (+5 more)
=======
Nodes (13): class-variance-authority, input-otp, dependencies, class-variance-authority, input-otp, @radix-ui/react-avatar, @radix-ui/react-menubar, recharts (+5 more)
>>>>>>> 57a29f5 (updating graph)

### Community 15 - "carousel.tsx"
Cohesion: 0.07
Nodes (25): react, react, Carousel, CarouselApi, CarouselContent, CarouselContext, CarouselContextProps, CarouselItem (+17 more)

### Community 16 - "cn"
Cohesion: 0.19
Nodes (16): Button, ButtonProps, buttonVariants, Calendar(), CalendarDayButton(), Pagination(), PaginationContent, PaginationEllipsis() (+8 more)

<<<<<<< HEAD
=======
### Community 17 - "sheet.tsx"
Cohesion: 0.22
Nodes (9): Header(), SheetContent, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay, SheetTitle (+1 more)

>>>>>>> 57a29f5 (updating graph)
### Community 18 - "context-menu.tsx"
Cohesion: 0.20
Nodes (9): ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuShortcut(), ContextMenuSubContent (+1 more)

### Community 19 - "dropdown-menu.tsx"
Cohesion: 0.20
Nodes (9): DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut(), DropdownMenuSubContent (+1 more)

### Community 20 - "table.tsx"
Cohesion: 0.22
Nodes (8): Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow

### Community 21 - "breadcrumb.tsx"
Cohesion: 0.25
Nodes (7): Breadcrumb, BreadcrumbEllipsis(), BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator()

### Community 22 - "drawer.tsx"
Cohesion: 0.25
Nodes (6): DrawerContent, DrawerDescription, DrawerFooter(), DrawerHeader(), DrawerOverlay, DrawerTitle

### Community 23 - "navigation-menu.tsx"
Cohesion: 0.25
Nodes (7): NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuList, NavigationMenuTrigger, navigationMenuTriggerStyle, NavigationMenuViewport

### Community 24 - "select.tsx"
Cohesion: 0.25
Nodes (7): SelectContent, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger

### Community 25 - "card.tsx"
Cohesion: 0.29
Nodes (6): Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle

<<<<<<< HEAD
### Community 26 - "toggle-group.tsx"
Cohesion: 0.33
Nodes (5): ToggleGroup, ToggleGroupContext, ToggleGroupItem, Toggle, toggleVariants
=======
### Community 26 - "site.ts"
Cohesion: 0.43
Nodes (5): ContactLinks(), ContactLink, navigation, siteConfig, SocialLink

### Community 27 - "alert.tsx"
Cohesion: 0.40
Nodes (4): Alert, AlertDescription, AlertTitle, alertVariants
>>>>>>> 57a29f5 (updating graph)

### Community 28 - "input-otp.tsx"
Cohesion: 0.40
Nodes (4): InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot

### Community 29 - "brand.ts"
Cohesion: 0.40
Nodes (4): BRAND_PALETTE_CONFIGURED, BRAND_TYPOGRAPHY_CONFIGURED, brandTokens, typographyRoles

### Community 30 - "accordion.tsx"
Cohesion: 0.50
Nodes (3): AccordionContent, AccordionItem, AccordionTrigger

### Community 31 - "avatar.tsx"
Cohesion: 0.50
Nodes (3): Avatar, AvatarFallback, AvatarImage

### Community 32 - "badge.tsx"
Cohesion: 0.67
Nodes (3): Badge(), BadgeProps, badgeVariants

### Community 33 - "tabs.tsx"
Cohesion: 0.50
Nodes (3): TabsContent, TabsList, TabsTrigger

<<<<<<< HEAD
## Knowledge Gaps
- **343 isolated node(s):** `Graphify`, `$schema`, `style`, `rsc`, `tsx` (+338 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **47 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.
=======
### Community 35 - "Editorial Canvas"
Cohesion: 0.50
Nodes (3): Build with Lovable, Development, Editorial Canvas

## Knowledge Gaps
- **347 isolated node(s):** `$schema`, `style`, `rsc`, `tsx`, `css` (+342 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **50 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.
>>>>>>> 57a29f5 (updating graph)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

<<<<<<< HEAD
- **Why does `cn()` connect `cn` to `cms/index.ts`, `sidebar.tsx`, `index.tsx`, `utils.ts`, `command.tsx`, `menubar.tsx`, `alert-dialog.tsx`, `form.tsx`, `carousel.tsx`, `context-menu.tsx`, `dropdown-menu.tsx`, `table.tsx`, `breadcrumb.tsx`, `drawer.tsx`, `navigation-menu.tsx`, `select.tsx`, `card.tsx`, `toggle-group.tsx`, `input-otp.tsx`, `accordion.tsx`, `avatar.tsx`, `badge.tsx`, `tabs.tsx`?**
  _High betweenness centrality (0.458) - this node is a cross-community bridge._
- **Why does `dependencies` connect `dependencies` to `devDependencies`, `carousel.tsx`, `@radix-ui/react-slider`, `clsx`, `cmdk`, `date-fns`, `embla-carousel-react`, `@hookform/resolvers`, `input-otp`, `lucide-react`, `@radix-ui/react-accordion`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-label`, `@radix-ui/react-menubar`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `@radix-ui/react-tooltip`, `react-day-picker`, `react-dom`, `react-hook-form`, `react-resizable-panels`, `sonner`, `tailwind-merge`, `tailwindcss`, `@tanstack/react-query`, `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `tw-animate-css`, `vaul`, `vite-tsconfig-paths`, `zod`?**
  _High betweenness centrality (0.350) - this node is a cross-community bridge._
- **Why does `react` connect `carousel.tsx` to `cn`, `sidebar.tsx`, `dependencies`?**
  _High betweenness centrality (0.308) - this node is a cross-community bridge._
- **What connects `Graphify`, `$schema`, `style` to the rest of the system?**
  _343 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `cms/index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09877551020408164 - nodes in this community are weakly interconnected._
- **Should `cms/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._
=======
- **Why does `cn()` connect `cn` to `index.tsx`, `sidebar.tsx`, `utils.ts`, `command.tsx`, `menubar.tsx`, `alert-dialog.tsx`, `form.tsx`, `carousel.tsx`, `sheet.tsx`, `context-menu.tsx`, `dropdown-menu.tsx`, `table.tsx`, `breadcrumb.tsx`, `drawer.tsx`, `navigation-menu.tsx`, `select.tsx`, `card.tsx`, `alert.tsx`, `input-otp.tsx`, `accordion.tsx`, `avatar.tsx`, `badge.tsx`, `tabs.tsx`, `scroll-area.tsx`?**
  _High betweenness centrality (0.453) - this node is a cross-community bridge._
- **Why does `dependencies` connect `dependencies` to `devDependencies`, `carousel.tsx`, `clsx`, `cmdk`, `date-fns`, `embla-carousel-react`, `@hookform/resolvers`, `lucide-react`, `@radix-ui/react-accordion`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-label`, `@radix-ui/react-popover`, `@radix-ui/react-progress`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-toggle`, `@radix-ui/react-toggle-group`, `@radix-ui/react-tooltip`, `react-day-picker`, `react-dom`, `react-hook-form`, `react-resizable-panels`, `sonner`, `tailwind-merge`, `tailwindcss`, `@tanstack/react-query`, `@tanstack/react-router`, `@tanstack/react-start`, `@tanstack/router-plugin`, `tw-animate-css`, `vaul`, `vite-tsconfig-paths`, `zod`, `@fontsource/playfair-display`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-radio-group`, `@radix-ui/react-slider`?**
  _High betweenness centrality (0.344) - this node is a cross-community bridge._
- **Why does `react` connect `carousel.tsx` to `cn`, `sidebar.tsx`, `dependencies`?**
  _High betweenness centrality (0.303) - this node is a cross-community bridge._
- **What connects `$schema`, `style`, `rsc` to the rest of the system?**
  _347 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `index.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07948568088836938 - nodes in this community are weakly interconnected._
- **Should `cms/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0859538784067086 - nodes in this community are weakly interconnected._
>>>>>>> 57a29f5 (updating graph)
- **Should `devDependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.04081632653061224 - nodes in this community are weakly interconnected._