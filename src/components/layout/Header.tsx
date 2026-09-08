import { Link } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { contactCta, hashLinkProps, navigation, siteConfig } from "@/config/site";

export function Header() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-rule bg-background/95 backdrop-blur-[2px]">
      <div className="shell flex h-16 items-center justify-between gap-4 md:h-20 md:gap-6">
        <Link to="/" aria-label={`${siteConfig.name} — página inicial`} className="shrink-0">
          <img src="/logo-mm.png" alt={siteConfig.name} className="h-8 w-auto md:h-9" />
        </Link>

        {/* O breakpoint é lg (1024px), não md (768px) de propósito: sete
            rótulos reais + CTA não cabem com respiro no tablet (768px) —
            confirmado em QA visual. O ajuste é de densidade de navegação
            (o drawer móvel já existente assume esse intervalo), não uma
            redução de escala tipográfica nem um mega-menu novo. */}
        <nav aria-label="Navegação principal" className="hidden lg:block">
          <ul className="flex items-center gap-6 lg:gap-7">
            {navigation.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  {...hashLinkProps(item.hash)}
                  className="meta-lg whitespace-nowrap border-b-2 border-transparent pb-1 transition-colors hover:text-foreground"
                  {...(item.hash
                    ? {}
                    : {
                        // Só rotas reais (não âncoras na Home) recebem estado
                        // "ativo" — `exactOptionalPropertyTypes` exige que
                        // activeProps/activeOptions fiquem ausentes, não
                        // presentes-e-`undefined`, quando não se aplicam.
                        activeProps: {
                          className: "meta-lg whitespace-nowrap border-b-2 pb-1 text-foreground",
                          // TanStack Router concatena activeProps.className ao className base
                          // em vez de substituí-lo — border-transparent da base venceria a cor
                          // de marca por ordem de declaração no CSS gerado. Inline style
                          // garante a cor certa independente disso.
                          style: { borderBottomColor: "var(--brand-accent)" },
                        },
                        activeOptions: { exact: true },
                      })}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* CTA comercial — único preenchimento laranja sólido do cabeçalho,
            o uso "pequeno preenchimento/selo" que a paleta já autoriza
            explicitmente (ver styles.css). Aponta para o capítulo Contato;
            nunca para um canal que ainda não existe. */}
        <Link
          to={contactCta.to}
          {...hashLinkProps(contactCta.hash)}
          className="hidden shrink-0 bg-brand px-4 py-2 text-[0.8125rem] font-medium uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] transition-opacity hover:opacity-90 lg:inline-block"
        >
          {contactCta.label}
        </Link>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            className="inline-flex items-center gap-2 lg:hidden"
            aria-label="Abrir menu de navegação"
          >
            <Menu className="size-5" aria-hidden />
          </SheetTrigger>
          <SheetContent side="right" className="w-[86vw] max-w-sm border-l border-rule bg-background">
            <SheetTitle className="meta px-6 pt-6">Navegação</SheetTitle>
            <nav aria-label="Navegação móvel" className="px-6 pb-10 pt-8">
              <ul className="space-y-6">
                <li className="border-b border-rule pb-5">
                  <Link
                    to={contactCta.to}
                    {...hashLinkProps(contactCta.hash)}
                    onClick={() => setOpen(false)}
                    className="inline-block bg-brand px-4 py-2 text-sm font-medium uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)]"
                  >
                    {contactCta.label}
                  </Link>
                </li>
                {navigation.map((item) => (
                  <li key={item.label} className="border-b border-rule pb-5">
                    <Link
                      to={item.to}
                      {...hashLinkProps(item.hash)}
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
