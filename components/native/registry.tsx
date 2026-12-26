import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import { ChartPage } from "./ChartPage";
import { MusicPitchChangerPage } from "./MusicPitchChangerPage";
import { VocalPitchChangerPage } from "./VocalPitchChangerPage";
import { ChangePitchHighQualityPage } from "./ChangePitchHighQualityPage";
import { HomePage } from "./HomePage";
import { ContactPage } from "./ContactPage";
import { CookiesPage } from "./CookiesPage";
import { PricingPage } from "./PricingPage";
import { PrivacyPage } from "./PrivacyPage";
import { RefundPage } from "./RefundPage";
import { TermsPage } from "./TermsPage";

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
  "/music-pitch-changer/": MusicPitchChangerPage,
  "/vocal-pitch-changer/": VocalPitchChangerPage,
  "/change-pitch-online-high-quality/": ChangePitchHighQualityPage,
  "/terms/": TermsPage,
};

