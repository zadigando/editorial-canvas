import { isDocumentLinkUrl } from "../../content/domain/document-urls.ts";

/** Inert DOM input; rebuild an allowlisted semantic fragment. No remote assets,
 * CSS, event handlers or source layout attributes survive into the editor. */
export function cleanPastedHtml(
  html: string,
  document: Document,
): { html: string; simplified: boolean } {
  const source = document.createElement("template");
  source.innerHTML = html;
  const target = document.createElement("div");
  let simplified = false;
  function append(sourceNode: Node, parent: Node) {
    if (sourceNode.nodeType === 3) {
      parent.appendChild(document.createTextNode(sourceNode.textContent ?? ""));
      return;
    }
    if (sourceNode.nodeType !== 1) return;
    const el = sourceNode as Element;
    const tag = el.tagName.toLowerCase();
    if (["script", "style", "head", "meta", "link", "object"].includes(tag)) {
      simplified = true;
      return;
    }
    if (["img", "iframe", "video", "audio", "svg", "canvas"].includes(tag)) {
      const text = el.getAttribute("alt")?.trim();
      const p = document.createElement("p");
      p.textContent = text ? `[Mídia não importada: ${text}]` : "[Mídia não importada]";
      parent.appendChild(p);
      simplified = true;
      return;
    }
    let outputTag =
      (
        { b: "strong", i: "em", h1: "h2", div: "p", td: "p", th: "p", figcaption: "p" } as Record<
          string,
          string
        >
      )[tag] ?? tag;
    const allowed = [
      "p",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "strong",
      "em",
      "a",
      "ul",
      "ol",
      "li",
      "blockquote",
      "br",
      "hr",
    ];
    if (tag === "a" && !isDocumentLinkUrl(el.getAttribute("href") ?? "")) {
      outputTag = "span";
      simplified = true;
    }
    // Flatten nested lists explicitly; retain every item's text and basic formatting.
    if ((tag === "ul" || tag === "ol") && el.parentElement?.closest("li")) {
      simplified = true;
      for (const li of Array.from(el.children)) {
        parent.appendChild(document.createElement("br"));
        for (const child of Array.from(li.childNodes)) append(child, parent);
      }
      return;
    }
    let destination: Node = parent;
    if (allowed.includes(outputTag)) {
      const node = document.createElement(outputTag);
      if (outputTag === "a") node.setAttribute("href", el.getAttribute("href")!);
      if (outputTag === "ol" && /^-?\d+$/.test(el.getAttribute("start") ?? ""))
        node.setAttribute("start", el.getAttribute("start")!);
      parent.appendChild(node);
      destination = node;
    } else if (!["span", "html", "body"].includes(tag)) simplified = true;
    if (["td", "th", "h1"].includes(tag)) simplified = true;
    // Word/Docs frequently use inline CSS for basic emphasis. Keep only this meaning.
    const style = (el as HTMLElement).style;
    for (const mark of [
      /^(bold(er)?|[6-9]00)$/.test(style?.fontWeight ?? "") && !["b", "strong"].includes(tag)
        ? "strong"
        : "",
      style?.fontStyle === "italic" && !["i", "em"].includes(tag) ? "em" : "",
    ]) {
      if (!mark) continue;
      const node = document.createElement(mark);
      destination.appendChild(node);
      destination = node;
    }
    for (const child of Array.from(el.childNodes)) append(child, destination);
  }
  for (const child of Array.from(source.content.childNodes)) append(child, target);
  return { html: target.innerHTML, simplified };
}
