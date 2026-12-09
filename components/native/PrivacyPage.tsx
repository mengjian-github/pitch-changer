import { LegalPage } from "./LegalPage";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import content from "@/content/privacy.json";

export function PrivacyPage({ config }: NativeRouteProps) {
  return <LegalPage config={config} path="/privacy/" page={content as PageContent} />;
}
