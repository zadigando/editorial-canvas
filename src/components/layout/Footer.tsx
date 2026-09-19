import { Link } from "@tanstack/react-router";
import { hashLinkProps, navigation, siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

/**
 * `compact` (Home Contact microfix): a Home já fecha seu próprio Contato
 * com respiro final adequado (ver routes/index.tsx) — o `mt-32` padrão,
 * pensado para rotas que terminam sem nenhuma seção de fechamento
 * própria, dobrava esse respiro na Home e criava um vão em branco
 * grande demais antes do Footer. Nenhuma outra rota passa esta prop —
 * o espaçamento padrão (`mt-32`) permanece exatamente como estava em
 * todas as demais páginas (ver __root.tsx). */
export function Footer({ compact = false }: { compact?: boolean }) {
  const year = new Date().getFullYear();

  return (
    <footer className={cn(compact ? "mt-12 md:mt-16" : "mt-32", "border-t border-rule")}>
      <div className="shell editorial-grid py-16 md:py-24">
        <div className="col-span-4 md:col-span-6 lg:col-span-5">
          <img src="/logo-mm.png" alt={siteConfig.name} className="h-12 w-auto md:h-16 lg:h-20" />
          <p className="body-text mt-6 max-w-md text-muted-foreground">
            Comunicação que gera visibilidade, reputação e negócios.
          </p>
          <div className="mt-8 space-y-1 text-sm leading-relaxed text-muted-foreground">
            <p>{siteConfig.legalCompany.name}</p>
            <p>CNPJ {siteConfig.legalCompany.cnpj}</p>
          </div>
        </div>

        <nav
          aria-label="Navegação do rodapé"
          className="col-span-4 md:col-span-3 lg:col-span-3 lg:col-start-7"
        >
          <ul className="space-y-3">
            {navigation.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  {...hashLinkProps(item.hash)}
                  className="body-text underline-offset-8 hover:text-brand-accent hover:underline"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="shell flex flex-col gap-2 border-t border-rule py-8 md:flex-row md:items-center md:justify-between">
        <p className="meta">
          © {year} {siteConfig.name}
        </p>
        {siteConfig.legalLinks.length > 0 ? (
          <ul className="flex gap-6">
            {siteConfig.legalLinks.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="meta hover:text-foreground">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </footer>
  );
}
