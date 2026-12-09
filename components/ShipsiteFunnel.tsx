"use client";

import { useEffect, useState } from "react";
import { installShipsiteFunnel, recordEvent } from "@/lib/events";

/**
 * Renders nothing until a tool has been working for 15 seconds, then the wait
 * card (data-shipsite-wait-offer). The funnel watcher is installed once.
 */
export function ShipsiteFunnel() {
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const w = window as Window & { __shipsiteFunnel?: unknown };
    if (!w.__shipsiteFunnel) w.__shipsiteFunnel = installShipsiteFunnel(recordEvent);
  }, []);

  useEffect(() => {
    let since = 0;
    const timer = window.setInterval(() => {
      const tool = document.querySelector("[data-tool-state]");
      const working = tool?.getAttribute("data-tool-state") === "working";
      if (!working) {
        since = 0;
        setWaiting(false);
        return;
      }
      if (!since) since = Date.now();
      if (Date.now() - since >= 15000) setWaiting(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!waiting) return null;
  return (
    <aside className="wait-offer" data-shipsite-wait-offer="" role="status">
      <p>Still shifting. Long files take a little longer, and the result stays on this device.</p>
    </aside>
  );
}
