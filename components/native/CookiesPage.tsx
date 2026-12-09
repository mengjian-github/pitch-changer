import { LegalPage } from "./LegalPage";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import content from "@/content/cookies.json";

export function CookiesPage({ config }: NativeRouteProps) {
  return <LegalPage config={config} path="/cookies/" page={content as PageContent} />;
}
