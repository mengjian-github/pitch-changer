import { PageShell } from "@/components/site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import { renderCopy } from "@/lib/render-copy";
import content from "@/content/pricing.json";

const page = content as PageContent;

const TIERS = [
  { id: "free", name: "Free", price: "$0", period: "", href: "/", checkout: false, cta: "Try it free", points: ["30-second exports", "Processed on this device", "No account"] },
  { id: "pro", name: "Pro", price: "$1", period: "first month, then $4.99/mo", href: "/api/pay/checkout?plan=pro", checkout: true, cta: "Get Pro — $1 first month", points: ["30 exports a month", "Up to 60 min / 200 MB", "MP3 320 and WAV"], recommended: true },
  { id: "studio", name: "Studio", price: "$12", period: "/mo", href: "/api/pay/checkout?plan=studio", checkout: true, cta: "Get Studio — $12/mo", points: ["120 exports a month", "Batch shifts", "Priority processing"] },
];

export function PricingPage({ config }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  return (
    <PageShell config={config} path="/pricing/">
      <section className="page-head">
        <h1>{page.h1}</h1>
        <p className="lede">{renderCopy(page.heroText)}</p>
      </section>
      <section className="tier-grid" aria-label={page.sections?.[0]?.title ?? "Plans"}>
        {TIERS.map((tier) => (
          <article key={tier.id} className={tier.recommended ? "tier recommended" : "tier"} data-shipsite-plan={tier.id}>
            {tier.recommended ? <span className="badge">{ui.recommended}</span> : null}
            <h2>{tier.name}</h2>
            <p className="price"><strong>{tier.price}</strong>{tier.period ? <span> {tier.period}</span> : null}</p>
            <ul>
              {tier.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            <a
              className="btn btn-primary"
              href={tier.href}
              {...(tier.checkout ? { "data-shipsite-checkout": true, "data-product": tier.id } : {})}
            >
              {tier.cta}
            </a>
          </article>
        ))}
      </section>
      <section className="packs">
        <h2>Export packs</h2>
        <p>
          <a href="/api/pay/checkout?plan=pack_3" data-shipsite-checkout data-product="pack_3">3-Export Pack — $3</a>
          {" · "}
          <a href="/api/pay/checkout?plan=pack_10" data-shipsite-checkout data-product="pack_10">10-Export Pack — $8</a>
        </p>
      </section>
      {(page.sections ?? []).map((section) => (
        <section key={section.id} id={section.id} className="prose-block">
          <h2>{section.title}</h2>
          {section.body ? <p>{renderCopy(section.body)}</p> : null}
          {section.items?.map((item) => (
            <div key={item.title} className="item">
              <h3>{item.title}</h3>
              <p>{renderCopy(item.body)}</p>
            </div>
          ))}
        </section>
      ))}
      {page.faq && page.faq.length > 0 ? (
        <section className="faq">
          <h2>Questions</h2>
          {page.faq.map((item) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{renderCopy(item.answer)}</p>
            </details>
          ))}
        </section>
      ) : null}
    </PageShell>
  );
}
