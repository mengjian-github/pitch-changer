"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/site/SiteChrome";
import { PriceView } from "./PriceView";
import { formatMessage, uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import { renderCopy } from "@/lib/render-copy";
import content from "@/content/pricing.json";

const page = content as PageContent;

const TIERS = [
  { id: "free", name: "Free", price: "$0", period: "", href: "/", cta: "Try it free", yearly: "", points: ["30-second exports", "Processed on this device", "No account"], monthly: null as string | null, annual: null as string | null },
  { id: "pro", name: "Pro", price: "$1", period: "first month, then $4.99/month", href: "/api/pay/checkout?plan=pro", cta: "Get Pro — $1 first month, then $4.99/month", yearly: "Pro yearly — $49/year", points: ["30 exports a month", "Whole song, up to 60 min / 200 MB", "MP3 320kbps and lossless WAV"], recommended: true, monthly: "pro", annual: "pro-annual" },
  { id: "studio", name: "Studio", price: "$12", period: "a month", href: "/api/pay/checkout?plan=studio", cta: "Get Studio — $12/month", yearly: "Get Studio — $119/year", points: ["120 exports a month", "Batch shifts", "Priority processing"], monthly: "studio", annual: "studio-annual" },
];

const PACKS = [
  { id: "pack-3", name: "3-Export Pack", price: "$3.99 once", note: "Three Pro-quality exports, no subscription, never expire.", cta: "Buy 3 exports — $3.99 once" },
  { id: "pack-10", name: "10-Export Pack", price: "$9.99 once", note: "Ten Pro-quality exports, no subscription, never expire.", cta: "Buy 10 exports — $9.99 once" },
];

function CheckoutLink({ plan, label, moment, terms }: { plan: string; label: string; moment: string; terms: string }) {
  return (
    <div className="plan-buy">
      <a className="btn btn-primary" href={`/api/pay/checkout?plan=${plan}`} data-shipsite-checkout data-shipsite-cta data-shipsite-moment={moment} data-shipsite-offer={plan} data-product={plan}>
        {label}
      </a>
      <p className="offer-terms">{terms}</p>
    </div>
  );
}

export function PricingPage({ config }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  const [weekResults, setWeekResults] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/_site/proof")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { results_7d?: number } | null) => {
        if (live && body && Number.isFinite(body.results_7d)) setWeekResults(Number(body.results_7d));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  const proof = weekResults !== null
    ? <p className="week-results" data-results-7d={weekResults}>{formatMessage(ui.resultsWeek, { n: weekResults })}</p>
    : null;
  return (
    <PageShell config={config} path="/pricing/">
      <section className="page-head">
        <h1>{page.h1}</h1>
        <p className="lede">{renderCopy(page.heroText)}</p>
      </section>
      <PriceView where="pricing_page" />
      <section className="plans band-edge" aria-label={page.sections?.[0]?.title ?? "Plans"} style={{ paddingLeft: 0, marginLeft: 0 }}>
        {TIERS.map((tier) => (
          <article key={tier.id} className={tier.recommended ? "tier recommended" : "tier"} data-shipsite-plan={tier.id}>
            {tier.recommended ? <span className="badge">{ui.recommended}</span> : null}
            <h2>{tier.name}</h2>
            <p className="price"><strong>{tier.price}</strong>{tier.period ? <span> {tier.period}</span> : null}</p>
            <ul>
              {tier.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            {tier.monthly ? (
              <>
                <CheckoutLink plan={tier.monthly} label={tier.cta} moment="page" terms={ui.offerTerms} />
                {tier.id === "pro" ? proof : null}
                {tier.annual ? <CheckoutLink plan={tier.annual} label={tier.yearly} moment="page" terms={ui.offerTerms} /> : null}
              </>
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
              <CheckoutLink plan={pack.id} label={pack.cta} moment="page" terms={ui.offerTerms} />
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
