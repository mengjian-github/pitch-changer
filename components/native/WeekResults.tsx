"use client";

import { useEffect, useState } from "react";
import { formatMessage } from "@/lib/ui-strings";

/** Real 7-day result count from the Worker. Never a placeholder. */
export function WeekResults({ template }: { template: string }) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    fetch("/api/_site/proof")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { results_7d?: number } | null) => {
        if (!gone && body && typeof body.results_7d === "number") setN(body.results_7d);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  if (n === null) return null;
  return (
    <p className="week-results" data-results-7d={n}>
      {formatMessage(template, { n })}
    </p>
  );
}
