"use client";

import { useState } from "react";
import { PageShell } from "@/components/site/SiteChrome";
import { uiStringsFor, type UiStrings } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import content from "@/content/contact.json";
import { renderCopy } from "@/lib/render-copy";

const page = content as PageContent;

export function ContactPage({ config }: NativeRouteProps) {
  const ui = uiStringsFor(config.language);
  return (
    <PageShell config={config} path="/contact/">
      <section className="page-head">
        <h1>{page.h1}</h1>
        <p className="updated">Last updated <time dateTime="2026-12-09">9 December 2026</time></p>
        <p className="lede">{page.heroText}</p>
        <figure className="media">
          <img src="/images/rehearsal-mic.png" alt="Rehearsal microphone ready for a question" width={880} height={586} />
        </figure>
      </section>
      <ContactForm ui={ui} />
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
    </PageShell>
  );
}

function ContactForm({ ui }: { ui: UiStrings }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus(ui.contactSending);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: String(data.get("name") ?? ""),
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
          path: "/contact/",
        }),
      });
      setStatus(response.ok ? ui.contactStored : ui.contactFailed);
      if (response.ok) form.reset();
    } catch {
      setStatus(ui.contactFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="contact-form" data-shipsite-contact onSubmit={onSubmit}>
      <label>
        {ui.contactName}
        <input name="name" type="text" autoComplete="name" />
      </label>
      <label>
        {ui.contactEmail}
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        {ui.contactMessage}
        <textarea name="message" required rows={6} />
      </label>
      <button type="submit" className="btn btn-primary" aria-busy={busy} disabled={busy}>{busy ? ui.contactSending : ui.contactSend}</button>
      <p data-shipsite-status role="status" aria-live="polite">{status}</p>
    </form>
  );
}
