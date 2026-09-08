import { Link } from "@tanstack/react-router";
import { hashLinkProps, navigation, siteConfig } from "@/config/site";
import { ContactLinks } from "./ContactLinks";

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-32 border-t border-rule">
      <div className="shell editorial-grid py-16 md:py-24">
        <div className="col-span-4 md:col-span-6 lg:col-span-5">
          <img
            src="/logo-mm.png"
            alt={siteConfig.name}
            className="h-12 w-auto md:h-16 lg:h-20"
          />
          <p className="body-text mt-6 max-w-md text-muted-foreground">
            Agência boutique de comunicação corporativa e assessoria de
            imprensa.
          </p>
          <div className="mt-8 space-y-1 text-sm leading-relaxed text-muted-foreground">
            <p>{siteConfig.legalCompany.name}</p>
            <p>CNPJ {siteConfig.legalCompany.cnpj}</p>
          </div>
        </div>

        <nav
          aria-label="Navegação do rodapé"
          className="col-span-2 md:col-span-3 lg:col-span-3 lg:col-start-7"
        >
          <ul className="space-y-3">
            {navigation.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  {...hashLinkProps(item.hash)}
                  className="body-text underline-offset-8 hover:underline"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="col-span-2 md:col-span-3 lg:col-span-3 lg:col-start-10">
          <ContactLinks />
          {siteConfig.socials.length > 0 ? (
            <ul className="mt-6 space-y-2">
              {siteConfig.socials.map((social) => (
                <li key={social.href}>
                  <a
                    href={social.href}
                    className="body-text underline-offset-8 hover:underline"
                    rel="noreferrer"
                    target="_blank"
                  >
                    {social.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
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
