import { siteConfig } from "@/config/site";

/**
 * Links de contato baseados em configuração central.
 * Sem formulário, sem CRM, sem newsletter — fora do escopo.
 * Se não houver contato oficial configurado, nada é exibido — em
 * qualquer modo. O lembrete para a equipe de engenharia mora em
 * PENDING_CONTENT.md, não numa nota visível na página: um aviso em tela
 * ("pendente de entrega... ver PENDING_CONTENT.md") é exatamente o tipo
 * de linguagem interna de CMS que uma apresentação ao cliente não pode
 * expor, mesmo em desenvolvimento.
 */
export function ContactLinks({ className }: { className?: string }) {
  if (siteConfig.contacts.length === 0) {
    return null;
  }

  return (
    <ul className={className}>
      {siteConfig.contacts.map((contact) => (
        <li key={contact.href} className="border-t border-rule py-4">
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

export function SocialLinks({ className }: { className?: string }) {
  if (siteConfig.socials.length === 0) return null;
  return (
    <ul className={className}>
      {siteConfig.socials.map((social) => (
        <li key={social.href}>
          <a
            href={social.href}
            className="body-text underline-offset-8 hover:underline"
            rel="noopener noreferrer"
            target="_blank"
          >
            {social.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
