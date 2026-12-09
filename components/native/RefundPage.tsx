import { LegalPage } from "./LegalPage";
import type { NativeRouteProps } from "./registry";
import type { PageContent } from "@/lib/content";
import content from "@/content/refund.json";

export function RefundPage({ config }: NativeRouteProps) {
  return <LegalPage config={config} path="/refund/" page={content as PageContent} />;
}
