import { Link } from "@tanstack/react-router";
import { Instagram, Menu } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  hashLinkProps,
  headerConversionCta,
  navigation,
  primaryNavigation,
  siteConfig,
} from "@/config/site";
import { HeaderSearch } from "./HeaderSearch";
import { MobileSearchField } from "./MobileSearchField";

export function Header() {
  const [open, setOpen] = useState(false);
  // Client request (Marta): "colocar a logo do Instagram no cabeçalho" —
  // same official URL/config already used by the Home contact chapter
  // (routes/index.tsx), never invented here. Absent entirely if no
  // Instagram entry is configured, same discipline as ContactLinks.
  const instagram = siteConfig.socials.find((social) => social.label === "Instagram");

  return (
    <header className="sticky top-0 z-50 border-b border-rule bg-background/95 backdrop-blur-[2px]">
      <div className="shell flex h-16 items-center justify-between gap-4 md:h-20 md:gap-6">
        <Link to="/" aria-label={`${siteConfig.name} — página inicial`} className="shrink-0">
          <img src="/logo-mm.png" alt={siteConfig.name} className="h-8 w-auto md:h-9" />
        </Link>

        {/* IA do cabeçalho desktop (primaryNavigation): a IA original
            (Clientes/Cases/Eventos/Releases/Blog) evoluída com "Quem
            somos" adicionado — não substituída por uma lista nova.
            `navigation` continua alimentando o rodapé e o drawer móvel.
            `.nav-label` (Inter, caixa normal) substitui `.meta-lg` aqui
            especificamente — o registro monoespaçado/maiúsculo lia como
            técnico demais para navegação, mesmo maior; a marcação de
            capítulo mantém `.meta-lg` como estava.

            O breakpoint é lg (1024px), não md (768px) de propósito: com
            a fileira mais curta isso já não é mais estritamente
            necessário para caber, mas mantém o mesmo intervalo já
            validado em QA (o drawer móvel assume 768–1023px também). */}
        <nav aria-label="Navegação principal" className="hidden lg:block">
          <ul className="flex items-center gap-7 lg:gap-8">
            {primaryNavigation.map((item) => (
              <li key={item.label}>
                <Link
                  to={item.to}
                  {...hashLinkProps(item.hash)}
                  className="nav-label whitespace-nowrap border-b-2 border-transparent pb-1 transition-colors hover:text-brand-accent"
                  {...(item.hash
                    ? {}
                    : {
                        // Só rotas reais (não âncoras na Home) recebem estado
                        // "ativo" — `exactOptionalPropertyTypes` exige que
                        // activeProps/activeOptions fiquem ausentes, não
                        // presentes-e-`undefined`, quando não se aplicam.
                        activeProps: {
                          className: "nav-label whitespace-nowrap border-b-2 pb-1 text-foreground",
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

        {/* Grupo de ação da direita (desktop only): busca + Instagram + CTA
            juntos, nessa ordem, como um único item do flex externo — por
            isso o gap entre eles (gap-3) é deliberadamente menor que o
            gap-4/gap-6 do header e não mexe no espaçamento entre os demais
            itens. Instagram fica entre a busca e o CTA, "pertencendo" ao
            mesmo grupo em vez de isolado no extremo direito. O grupo inteiro
            fica atrás de `lg:` (nunca solto ao lado da logo no mobile); no
            mobile a mesma necessidade é coberta por MobileSearchField e pelo
            item de Instagram dentro do drawer, mais abaixo. Renderizado
            incondicionalmente porque cada item resolve sua própria ausência
            (HeaderSearch retorna null sem escopo de busca, Instagram e CTA
            são condicionais) — assim a busca nunca desaparece só porque
            Instagram/CTA estão ausentes. */}
        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          <HeaderSearch />

          {/* Ícone sozinho, mesma convenção já usada pelo gatilho do menu
              hambúrguer logo abaixo (SheetTrigger: só ícone + aria-label,
              sem rótulo visível) — mas o nome acessível real nunca depende
              só do ícone (ver critério do pedido): o aria-label nomeia a
              rede por extenso. */}
          {instagram ? (
            <a
              href={instagram.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram da MM Editorial (abre em nova aba)"
              className="inline-flex items-center text-foreground transition-colors hover:text-brand-accent"
            >
              <Instagram aria-hidden className="size-5" />
            </a>
          ) : null}

          {/* CTA comercial — ação de conversão direta, não mais uma âncora de
              rolagem até o capítulo de Contato da Home (ver
              headerConversionCta em config/site.ts). Contact follow-up
              (Marcel): destino trocado de e-mail para o WhatsApp oficial —
              por isso agora abre em nova aba com o rel de link externo
              seguro, mesma disciplina já usada no WhatsApp do Contato da
              Home. Nasce do mesmo sistema da navegação ao lado:
              texto + seta, sem preenchimento em repouso. `.thread-hover-row-cta`
              (variante escopada de `.thread-hover-row` — ver styles.css)
              desenha o traço laranja sob o conjunto inteiro (rótulo + seta)
              no hover/foco por teclado; a seta em si se desloca um pouco
              para a direita no mesmo instante — o "convite" fica no
              movimento, não numa caixa. Variante escopada em vez da classe
              global: um `<a>` clicado retém foco do navegador, e a classe
              global usa `:focus-within` (que inclui o próprio elemento em
              foco) — o CTA mais visível e persistente do site é exatamente
              onde esse traço "grudado" incomodava mais; os outros
              consumidores de `.thread-hover-row` continuam com o
              comportamento de sempre. O laranja vívido e permanente fica só
              na seta (marcador pequeno, não preenchimento de fundo — a
              regra do projeto contra laranja como cor de fundo permanece
              intacta). `:focus-visible` global (ver styles.css) continua
              sendo o indicador de acesso real; isso aqui é reforço visual,
              não substituto. Ausente por completo se nenhum WhatsApp oficial
              estiver configurado — mesma disciplina de ContactLinks. */}
          {headerConversionCta.href ? (
            <a
              href={headerConversionCta.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group thread-hover-row-cta inline-flex items-baseline gap-2 pb-1 font-sans text-[0.9375rem] font-bold tracking-[-0.005em] text-foreground transition-colors hover:text-brand-accent"
            >
              {headerConversionCta.label}
              <span
                aria-hidden
                className="text-brand transition-transform duration-300 group-hover:translate-x-1"
              >
                →
              </span>
            </a>
          ) : null}
        </div>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            className="inline-flex items-center gap-2 lg:hidden"
            aria-label="Abrir menu de navegação"
          >
            <Menu className="size-5" aria-hidden />
          </SheetTrigger>
          <SheetContent
            side="right"
            className="w-[86vw] max-w-sm border-l border-rule bg-background"
          >
            <SheetTitle className="meta px-6 pt-6">Navegação</SheetTitle>
            <nav aria-label="Navegação móvel" className="px-6 pb-10 pt-8">
              <ul className="space-y-6">
                {headerConversionCta.href ? (
                  <li className="border-b-2 border-brand pb-5">
                    <a
                      href={headerConversionCta.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setOpen(false)}
                      className="group inline-flex items-baseline gap-2 display-md"
                    >
                      {headerConversionCta.label}
                      <span
                        aria-hidden
                        className="text-brand transition-transform duration-300 group-hover:translate-x-1"
                      >
                        →
                      </span>
                    </a>
                  </li>
                ) : null}
                <MobileSearchField onSubmit={() => setOpen(false)} />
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
                {instagram ? (
                  <li className="pt-1">
                    <a
                      href={instagram.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Instagram da MM Editorial (abre em nova aba)"
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center gap-2 text-foreground transition-colors hover:text-brand-accent"
                    >
                      <Instagram aria-hidden className="size-5" />
                      <span className="nav-label">Instagram</span>
                    </a>
                  </li>
                ) : null}
              </ul>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
