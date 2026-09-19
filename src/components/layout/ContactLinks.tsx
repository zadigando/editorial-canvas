import { Instagram } from "lucide-react";
import { siteConfig, type SocialLink } from "@/config/site";

/**
 * Links de contato baseados em configuração central.
 * Sem formulário, sem CRM, sem newsletter — fora do escopo.
 * Se não houver contato oficial configurado, nada é exibido — em
 * qualquer modo. O lembrete para a equipe de engenharia mora em
 * PENDING_CONTENT.md, não numa nota visível na página: um aviso em tela
 * ("pendente de entrega... ver PENDING_CONTENT.md") é exatamente o tipo
 * de linguagem interna de CMS que uma apresentação ao cliente não pode
 * expor, mesmo em desenvolvimento.
 *
 * Único consumidor real hoje é o Contato da Home (routes/index.tsx) —
 * por isso o espaçamento abaixo (py-3 por linha) pode ser ajustado
 * diretamente aqui, sem precisar de uma variante "compacta" à parte.
 */
export function ContactLinks({ className }: { className?: string }) {
  if (siteConfig.contacts.length === 0) {
    return null;
  }

  return (
    <ul className={className}>
      {siteConfig.contacts.map((contact) => (
        <li key={contact.href} className="border-t border-rule py-3">
          <span className="meta block">{contact.label}</span>
          <a
            href={contact.href}
            className="body-text font-medium [overflow-wrap:anywhere] underline-offset-8 hover:underline"
          >
            {contact.value}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ContactAddress({ className }: { className?: string }) {
  const { address } = siteConfig;
  return (
    <address className={className}>
      {address.street}
      <br />
      CEP: {address.postalCode} - {address.city} - {address.state}
    </address>
  );
}

/** Ícone opcional por rede — hoje só Instagram tem um glifo reconhecível
 * (reaproveita o ícone já existente em lucide-react, nenhuma dependência
 * nova). Redes sem entrada aqui continuam como link de texto puro. */
const SOCIAL_ICONS: Partial<Record<SocialLink["label"], typeof Instagram>> = {
  Instagram,
};

/**
 * `items` deixa o chamador decidir QUAIS redes exibir sem duplicar dados
 * nem apagar nada de `siteConfig.socials` — hoje a Home passa só o
 * registro do Instagram (ver routes/index.tsx), mas Facebook/X seguem
 * intactos na config para qualquer consumidor futuro que precise deles.
 */
export function SocialLinks({
  className,
  items = siteConfig.socials,
}: {
  className?: string;
  items?: readonly SocialLink[];
}) {
  if (items.length === 0) return null;
  return (
    <ul className={className}>
      {items.map((social) => {
        const Icon = SOCIAL_ICONS[social.label];
        return (
          <li key={social.href}>
            <a
              href={social.href}
              className="body-text inline-flex items-center gap-2 underline-offset-8 hover:underline"
              rel="noopener noreferrer"
              target="_blank"
            >
              {Icon ? <Icon aria-hidden className="size-4" /> : null}
              {social.label}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
