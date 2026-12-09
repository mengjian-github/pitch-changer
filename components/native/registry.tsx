import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import { ChartPage } from "./ChartPage.tsx";
import { HomePage } from "./HomePage.tsx";
import { ContactPage } from "./ContactPage.tsx";
import { CookiesPage } from "./CookiesPage.tsx";
import { PricingPage } from "./PricingPage.tsx";
import { PrivacyPage } from "./PrivacyPage.tsx";
import { RefundPage } from "./RefundPage.tsx";
import { TermsPage } from "./TermsPage.tsx";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/contact/": ContactPage,
  "/cookies/": CookiesPage,
  "/pricing/": PricingPage,
  "/privacy/": PrivacyPage,
  "/refund/": RefundPage,
  "/semitone-key-chart/": ChartPage,
  "/terms/": TermsPage,
};

