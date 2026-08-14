// netlify/edge-functions/shortener.ts
//
// Resolves short codes from a Netlify Blobs store and returns a 302.
// On a miss, returns undefined so the request continues down the chain and
// Hugo serves the real page -- /notes and /project keep working even though
// they match the code shape.
//
// The write side lives in a separate repo (nshort). Nothing here writes.
//
// Edge Functions are metered as web requests rather than compute, so this
// costs nothing beyond the request that was already being served.

import type { Config, Context } from "@netlify/edge-functions";
import { getStore } from "@netlify/blobs";

const STORE = "links";

export default async (request: Request, context: Context) => {
  const url = new URL(request.url);

  // config.pattern already guarantees the shape; lowercase so codes survive
  // being retyped from a phone screen.
  const code = url.pathname.slice(1).toLowerCase();

  let target: string | null = null;

  try {
    // Eventual consistency: reads come from the edge cache, with up to ~60s
    // of drift after a write. Fine for links you mint and then share.
    const store = getStore({ name: STORE, consistency: "eventual" });
    target = await store.get(code, { type: "text" });
  } catch (err) {
    // Store unreachable or misconfigured. Do not turn an infrastructure
    // problem into a 500 on real site pages -- fall through and let Hugo
    // answer. A genuinely missing code 404s normally.
    console.error("blobs lookup failed", err);
    return;
  }

  // Not a short code -- almost certainly a real page. Continue the chain.
  if (!target) {
    return;
  }

  // Carry inbound query through, unless the stored target has its own.
  const destination =
    url.search && !target.includes("?") ? target + url.search : target;

  return new Response(null, {
    status: 302,
    headers: {
      location: destination,
      // Short TTL so retargeting a link takes effect within a minute.
      "cache-control": "public, max-age=60",
      // Do not leak the referring page to the destination.
      "referrer-policy": "no-referrer",
    },
  });
};

// Regex matching so only code-shaped single-segment paths invoke the function.
// Lower bound of 2 makes vanity slugs like /cv work.
//
// excludedPattern must stay in sync with RESERVED in nshort/src/nshort/codes.py.
// Add a new top-level Hugo section? Add it to both.
export const config: Config = {
  pattern: "^/[a-z0-9_-]{2,10}$",
  excludedPattern:
    "^/(404|admin|api|categories|css|img|index|js|notes|post|project|publication|tags)$",
};
