"use client";

import type { NativeRouteProps } from "./registry";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { PitchTool } from "./PitchTool";
import { uiStringsFor } from "@/lib/ui-strings";
import { renderCopy } from "@/lib/render-copy";

const SEMITONES: Array<[string, string, string]> = [
  ["+1", "Minor second", "C to C#"],
  ["+2", "Major second", "C to D"],
  ["+3", "Minor third", "C to D#"],
  ["+4", "Major third", "C to E"],
  ["+5", "Perfect fourth", "C to F"],
  ["+7", "Perfect fifth", "C to G"],
  ["+12", "Octave up", "C to C"],
  ["−2", "Major second down", "C to A#"],
  ["−5", "Perfect fourth down", "C to G"],
  ["−12", "Octave down", "C to C"],
];

const ANCHORS: Record<string, string> = {
  "free-online-pitch-changer": "who-uses",
  "free-limits": "limits",
  "three-steps": "how-it-works",
  "semitone-table": "why-this-one",
};

export function HomePage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sections = (content.sections ?? []) as Array<{
    id: string;
    title: string;
    body?: string;
    steps?: Array<{ title: string; body: string }>;
    items?: Array<{ title?: string; body?: string; q?: string; a?: string }>;
    qa?: Array<{ q: string; a: string }>;
  }>;

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="content" className="wine">
        <section className="stage" id="tool" aria-labelledby="page-title">
          <div className="stage-inner">
            <h1 id="page-title">{content.h1}</h1>
            <PitchTool ui={t} />
            {content.heroText ? <p className="lede">{renderCopy(content.heroText)}</p> : null}
            <nav className="on-this-page" aria-label="On this page">
              <a href="#who-uses">Who uses it</a>
              <a href="#how-it-works">How it works</a>
              <a href="#why-this-one">Why this one</a>
              <a href="#limits">What to expect</a>
            </nav>
            {content.limitsNote ? <p className="below-tool">{renderCopy(content.limitsNote)}</p> : null}
          </div>
        </section>
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="band" aria-labelledby={`${section.id}-title`}>
            <div className="band-inner">
              {ANCHORS[section.id] ? <span id={ANCHORS[section.id]} className="anchor" aria-hidden="true" /> : null}
              <h2 id={`${section.id}-title`}>{section.title}</h2>
              {section.id === "no-upload" ? (
                <figure className="no-upload-flow">
                  <svg viewBox="0 0 640 96" role="img" aria-label="Your browser decodes the audio, shifts the key and encodes the saved file; no server is involved">
                    <rect className="fb" x="2" y="23" width="150" height="50" rx="10" />
                    <text x="77" y="53" textAnchor="middle">Your browser</text>
                    <path className="fa" d="M158 48h34m-8-6 8 6-8 6" />
                    <rect className="fb" x="198" y="23" width="244" height="50" rx="10" />
                    <text x="320" y="53" textAnchor="middle">decode → shift key → encode</text>
                    <path className="fa" d="M448 48h34m-8-6 8 6-8 6" />
                    <rect className="fb" x="488" y="23" width="150" height="50" rx="10" />
                    <text x="563" y="53" textAnchor="middle">saved file</text>
                  </svg>
                  <figcaption className="flow-none">No server, no upload: nothing leaves this device.</figcaption>
                </figure>
              ) : null}
              {section.id === "semitone-table" ? (
                <table className="key-chart">
                  <caption>Semitone chart: what each slider step does, starting from C</caption>
                  <thead>
                    <tr><th>Semitones</th><th>Interval</th><th>From C</th></tr>
                  </thead>
                  <tbody>
                    {SEMITONES.map((row) => (
                      <tr key={row[0]}>
                        <td>{row[0]}</td>
                        <td>{row[1]}</td>
                        <td>{row[2]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {section.id === "why-this-one" ? (
                <div className="listen-compare" role="group" aria-label="Before and after">
                  <div>
                    <h3>Before</h3>
                    <p>Original key. Original speed. Original length.</p>
                  </div>
                  <div>
                    <h3>After</h3>
                    <p>New key from the slider. Same speed. Same length. The file stays on this device.</p>
                  </div>
                </div>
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
              {section.qa && section.qa.length > 0 ? (
                <div className="faq-list">
                  {section.qa.map((qaItem, index) => (
                    <details key={qaItem.q} className="faq-item" {...(index === 0 ? { open: true } : {})}>
                      <summary>{qaItem.q}</summary>
                      <div className="faq-a">{renderCopy(qaItem.a)}</div>
                    </details>
                  ))}
                </div>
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
        <div className="band-inner">
          <p className="updated">
            Last updated <time dateTime="2026-12-09">9 December 2026</time>
          </p>
        </div>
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
