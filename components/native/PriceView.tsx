"use client";

import { useEffect } from "react";
import { recordEvent } from "@/lib/events";

/** Reports price_view once, when the visitor actually sees the prices. */
export function PriceView({ where }: { where: string }) {
  useEffect(() => {
    recordEvent("price_view", { where });
  }, [where]);
  return null;
}
