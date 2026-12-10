import type { ReactNode } from "react";

/** Turn approved markdown-ish copy into elements: [label](href) and **bold**. */
export function renderCopy(text: string | null | undefined): ReactNode {
  if (!text) return null;
  const chunks = text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g);
  return chunks.map((chunk, i) => {
    const link = chunk.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = link[2];
      const safe = href.startsWith("/") || href.startsWith("https://") || href.startsWith("mailto:");
      return safe ? <a key={i} href={href} {...(href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{link[1]}</a> : <span key={i}>{link[1]}</span>;
    }
    const bold = chunk.match(/^\*\*([^*]+)\*\*$/);
    if (bold) return <strong key={i}>{bold[1]}</strong>;
    return <span key={i}>{chunk}</span>;
  });
}
