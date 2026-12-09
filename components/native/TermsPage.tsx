import { LegalPage } from "./LegalPage";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import content from "@/content/terms.json";

export function TermsPage({ config }: NativeRouteProps) {
  return <LegalPage config={config} path="/terms/" page={content as PageContent} />;
}
