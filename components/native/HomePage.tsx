"use client";

import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { PitchTool } from "./PitchTool";
import { uiStringsFor } from "@/lib/ui-strings";
import { renderCopy } from "@/lib/render-copy";

const PAGE_MEDIA: Record<string, { src: string; alt: string }> = {
  "how-it-works": { src: "/images/laptop-headphones.png", alt: "Laptop and headphones used to change a song's key" },
  "why-this-one": { src: "/images/rehearsal-mic.png", alt: "Rehearsal microphone on a stand" },
  "who-uses": { src: "/images/karaoke-room.png", alt: "Karaoke room with a microphone and screen" },
  limits: { src: "/images/guitar-headstock.png", alt: "Guitar headstock with tuning pegs" },
};

export function HomePage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    steps?: Array<{ title: string; body: string }>;
    items?: Array<{ title?: string; body?: string; q?: string; a?: string }>;
  }>;

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="content" className="wine">
        <section className="stage" id="tool" aria-labelledby="page-title">
          <div className="stage-inner">
            <h1 id="page-title">{content.h1}</h1>
            <p className="lede">{renderCopy(content.heroText)}</p>
            <figure className="media hero-media">
              <img src="/images/empty-music-stand.png" alt="Empty music stand ready for a key change" width={1200} height={800} />
            </figure>
            <PitchTool ui={t} />
            {content.limitsNote ? <p className="below-tool">{renderCopy(content.limitsNote)}</p> : null}
          </div>
        </section>
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="band" aria-labelledby={`${section.id}-title`}>
            <div className="band-inner">
              <h2 id={`${section.id}-title`}>{section.title}</h2>
              {PAGE_MEDIA[section.id] ? (
                <figure className="media section-media">
                  <img src={PAGE_MEDIA[section.id].src} alt={PAGE_MEDIA[section.id].alt} width={880} height={586} />
                </figure>
              ) : null}
              {section.body ? <p>{renderCopy(section.body)}</p> : null}
              {section.steps ? (
                <ol className="steps">
                  {section.steps.map((step) => (
                    <li key={step.title}>
                      <strong>{step.title}</strong>
                      <p>{renderCopy(step.body)}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.items ? (
                <ul className="plain-list">
                  {section.items.map((item, index) => (
                    <li key={item.title ?? item.q ?? index}>
                      {item.title ? <strong>{item.title}</strong> : null}
                      {item.q ? <strong>{item.q}</strong> : null}
                      <p>{renderCopy(item.body ?? item.a ?? "")}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </section>
        ))}
        {content.faq && content.faq.length > 0 ? (
          <section className="band" id="faq" aria-label="Questions">
            <div className="band-inner faq">
              {content.faq.map((item) => (
                <details key={item.question}>
                  <summary>{item.question}</summary>
                  <p>{renderCopy(item.answer)}</p>
                </details>
              ))}
            </div>
          </section>
        ) : null}
        <figure className="media band-media">
          <img src="/images/piano-bench-note.png" alt="Piano bench with a note about the new key" width={1600} height={640} />
        </figure>
        <p className="updated">
          Last updated <time dateTime="2026-12-09">9 December 2026</time>
        </p>
        <div className="back-to-tool">
          {(content.ctas ?? []).map((cta, index) => (
            <p key={cta.href + cta.label}>
              {index > 0 ? " · " : null}
              <a href={cta.href === "/" ? "#tool" : cta.href}>{cta.label}</a>
            </p>
          ))}
        </div>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
