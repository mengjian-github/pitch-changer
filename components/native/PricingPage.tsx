import { PageShell } from "@/components/site/SiteChrome";
import { PriceView } from "./PriceView";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import { renderCopy } from "@/lib/render-copy";
import content from "@/content/pricing.json";

const page = content as PageContent;

const TIERS = [
  { id: "free", name: "Free", price: "$0", period: "", href: "/", cta: "Try it free", points: ["30-second exports", "Processed on this device", "No account"], monthly: null as string | null, annual: null as string | null },
  { id: "pro", name: "Pro", price: "$1", period: "first month, then $4.99/month", href: "/api/pay/checkout?plan=pro", cta: "Get Pro — $1 first month, then $4.99/month", points: ["30 exports a month", "Whole song, up to 60 min / 200 MB", "MP3 320kbps and lossless WAV"], recommended: true, monthly: "pro", annual: "pro-annual" },
  { id: "studio", name: "Studio", price: "$12", period: "a month", href: "/api/pay/checkout?plan=studio", cta: "Get Studio — $12/month", points: ["120 exports a month", "Batch shifts", "Priority processing"], monthly: "studio", annual: "studio-annual" },
];
const ENTRY = "Get Pro — $1 first month, then $4.99/month";

const PACKS = [
  { id: "pack-3", name: "3-Export Pack", price: "$3.99 once", note: "Three Pro-quality exports, no subscription, never expire.", cta: "Buy 3 exports — $3.99 once" },
  { id: "pack-10", name: "10-Export Pack", price: "$9.99 once", note: "Ten Pro-quality exports, no subscription, never expire.", cta: "Buy 10 exports — $9.99 once" },
];

function CheckoutLink({ plan, label }: { plan: string; label: string }) {
  return (
    <a className="btn btn-primary" href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-product={plan}>
      {label}
    </a>
  );
}

export function PricingPage({ config }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  return (
    <PageShell config={config} path="/pricing/">
      <section className="page-head">
        <h1>{page.h1}</h1>
        <p className="lede">{renderCopy(page.heroText)}</p>
      </section>
      <PriceView where="pricing_page" />
      <section className="plans band-edge" aria-label={page.sections?.[0]?.title ?? "Plans"}>
        {TIERS.map((tier) => (
          <article key={tier.id} className={tier.recommended ? "tier recommended" : "tier"} data-shipsite-plan={tier.id}>
            {tier.recommended ? <span className="badge">{ui.recommended}</span> : null}
            <h2>{tier.name}</h2>
            <p className="price"><strong>{tier.price}</strong>{tier.period ? <span> {tier.period}</span> : null}</p>
            <ul>
              {tier.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            {tier.monthly ? (
              <div className="plan-buy">
                {tier.id === "pro" ? <CheckoutLink plan="pro" label={ENTRY} /> : <CheckoutLink plan={tier.monthly} label={tier.cta} />}
                {tier.id === "pro" ? <p className="offer-terms">{ui.offerTerms}</p> : null}
                {tier.annual === "pro-annual" ? (
                  <>
                    <CheckoutLink plan="pro-annual" label="Pro yearly — $4.08/mo" />
                    <p className="save-note">save 18% · billed $49 yearly</p>
                  </>
                ) : tier.annual ? (
                  <CheckoutLink plan={tier.annual} label={`${tier.name} yearly`} />
                ) : null}
              </div>
            ) : (
              <a className="btn btn-primary" href={tier.href}>{tier.cta}</a>
            )}
          </article>
        ))}
      </section>
      <section className="packs">
        <h2>Export packs</h2>
        <p>One-time export packs sit beside the plans. Each pack has its own checkout. The free tool works today.</p>
        <div className="pack-row">
          {PACKS.map((pack) => (
            <article key={pack.id} data-shipsite-plan={pack.id}>
              <h3>{pack.name}</h3>
              <p className="price"><strong>{pack.price}</strong></p>
              <p>{pack.note}</p>
              <CheckoutLink plan={pack.id} label={pack.cta} />
            </article>
          ))}
        </div>
      </section>
      <section className="band" id="manage">
        <h2>Manage or cancel</h2>
        <p>
          Subscribers cancel or update a card in the billing portal. Cancelling stops the next charge and keeps the plan until the period already paid for ends.
        </p>
        <a className="btn btn-line" href="/api/pay/portal" data-shipsite-billing-portal>
          Manage or cancel subscription
        </a>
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
