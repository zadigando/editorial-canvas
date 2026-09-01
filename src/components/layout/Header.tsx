import { Link } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { navigation, siteConfig } from "@/config/site";

export function Header() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-rule bg-background/95 backdrop-blur-[2px]">
      <div className="shell flex h-16 items-center justify-between gap-6 md:h-20">
        <Link
          to="/"
          className="font-display text-sm font-bold uppercase tracking-[0.28em]"
          aria-label={`${siteConfig.name} — página inicial`}
        >
          MM<span className="text-muted-foreground"> Editorial</span>
        </Link>

        <nav aria-label="Navegação principal" className="hidden md:block">
          <ul className="flex items-center gap-8">
            {navigation.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="meta border-b-2 border-transparent pb-1 transition-colors hover:text-foreground"
                  activeProps={{
                    className: "meta border-b-2 pb-1 text-foreground",
                    // TanStack Router concatena activeProps.className ao className base
                    // em vez de substituí-lo — border-transparent da base venceria a cor
                    // de marca por ordem de declaração no CSS gerado. Inline style
                    // garante a cor certa independente disso.
                    style: { borderBottomColor: "var(--brand-accent)" },
                  }}
                  activeOptions={{ exact: item.to === "/" }}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            className="inline-flex items-center gap-2 md:hidden"
            aria-label="Abrir menu de navegação"
          >
            <Menu className="size-5" aria-hidden />
          </SheetTrigger>
          <SheetContent side="right" className="w-[86vw] max-w-sm border-l border-rule bg-background">
            <SheetTitle className="meta px-6 pt-6">Navegação</SheetTitle>
            <nav aria-label="Navegação móvel" className="px-6 pb-10 pt-8">
              <ul className="space-y-6">
                {navigation.map((item) => (
                  <li key={item.to} className="border-b border-rule pb-5">
                    <Link
                      to={item.to}
                      onClick={() => setOpen(false)}
                      className="display-md block"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
