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
  { id: "pack-3", name: "3-Export Pack", price: "$3.99 once", cta: "Buy 3 exports — $3.99 once" },
  { id: "pack-10", name: "10-Export Pack", price: "$9.99 once", cta: "Buy 10 exports — $9.99 once" },
];

function CheckoutLink({ plan, label }: { plan: string; label: string }) {
  return (
    <a className="btn btn-primary" href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-product={plan}>
      {label}
    </a>
  );
}

function SectionBlock({ section }: { section: PageContent["sections"] extends (infer S)[] | undefined ? S : never }) {
  return (
    <section key={section.id} id={section.id} className="prose-block">
      <h2>{section.title}</h2>
      {section.table ? (
        <div className="chart-scroll">
          <table className="key-chart">
            <caption>{section.table.caption}</caption>
            <thead>
              <tr>{section.table.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {section.table.rows.map((row, index) => (
                <tr key={index}>
                  {row.cells.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {section.body ? <p>{renderCopy(section.body)}</p> : null}
      {section.items?.map((item) => (
        <div key={item.title} className="item">
          <h3>{item.title}</h3>
          <p>{renderCopy(item.body)}</p>
        </div>
      ))}
    </section>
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
                <CheckoutLink plan="pro" label={ENTRY} />
                {tier.id === "pro" ? <details className="offer-terms"><summary>Offer terms and limits</summary><p>{ui.offerTerms}</p></details> : null}
                {tier.annual ? <CheckoutLink plan={tier.annual} label={`${tier.name} yearly`} /> : null}
                {tier.id === "pro" ? <p className="offer-terms">About $4.08/mo · save 18% · billed $49 yearly</p> : null}
                {tier.id !== "pro" ? <CheckoutLink plan={tier.monthly} label={tier.cta} /> : null}
              </div>
            ) : (
              <a className="btn btn-primary" href={tier.href}>{tier.cta}</a>
            )}
          </article>
        ))}
      </section>
      {(page.sections ?? []).filter((section) => section.id === "compare").map((section) => (
        <SectionBlock key={section.id} section={section} />
      ))}
      <section className="packs">
        <h2>Export packs</h2>
        <p>One-time export packs sit beside the plans: no subscription, and pack exports never expire. Each pack has its own checkout. The free tool works today.</p>
        <div className="pack-row">
          {PACKS.map((pack) => (
            <article key={pack.id} data-shipsite-plan={pack.id}>
              <h3>{pack.name}</h3>
              <p className="price"><strong>{pack.price}</strong></p>
              <CheckoutLink plan="pro" label={ENTRY} />
              <CheckoutLink plan={pack.id} label={pack.cta} />
            </article>
          ))}
        </div>
      </section>
      <section className="band" id="manage">
        <h2>Manage or cancel</h2>
        <p>
          Subscribers cancel or update a card in the billing portal; the question below explains what cancelling changes.
          Bought without signing in? Your plan is saved against the email you paid with — sign in with that email (Google) on any device and your purchase comes back.
        </p>
        <figure className="no-upload-flow">
          <svg viewBox="0 0 640 96" role="img" aria-label="Pay with your email, and sign in with that email later on any device to bring the plan back">
            <rect className="fb" x="2" y="23" width="170" height="50" rx="10" />
            <text x="87" y="53" textAnchor="middle">pay with your email</text>
            <path className="fa" d="M178 48h40m-8-6 8 6-8 6" />
            <rect className="fb" x="224" y="23" width="180" height="50" rx="10" />
            <text x="314" y="53" textAnchor="middle">plan saved to that email</text>
            <path className="fa" d="M410 48h40m-8-6 8 6-8 6" />
            <rect className="fb" x="456" y="23" width="182" height="50" rx="10" />
            <text x="547" y="53" textAnchor="middle">sign in → plan returns</text>
          </svg>
          <figcaption className="flow-none">Bought without an account? The payment email is your account.</figcaption>
        </figure>
        <a className="btn btn-line" href="/api/pay/portal" data-shipsite-billing-portal>
          Manage or cancel subscription
        </a>
      </section>
      {(page.sections ?? []).filter((section) => section.id !== "compare").map((section) => (
        <SectionBlock key={section.id} section={section} />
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
