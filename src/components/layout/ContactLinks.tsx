import { siteConfig } from "@/config/site";

/**
 * Links de contato baseados em configuração central.
 * Sem formulário, sem CRM, sem newsletter — fora do escopo.
 * Se não houver contato oficial configurado, nada é exibido em produção.
 */
export function ContactLinks({ className }: { className?: string }) {
  if (siteConfig.contacts.length === 0) {
    if (!import.meta.env.DEV) return null;
    return (
      <p className={`meta ${className ?? ""}`}>
        Contatos oficiais pendentes de entrega — ver PENDING_CONTENT.md
      </p>
    );
  }

  return (
    <ul className={className}>
      {siteConfig.contacts.map((contact) => (
        <li key={contact.href} className="border-t border-rule py-4">
          <span className="meta block">{contact.label}</span>
          <a href={contact.href} className="display-md underline-offset-8 hover:underline">
            {contact.value}
          </a>
        </li>
      ))}
    </ul>
  );
}
