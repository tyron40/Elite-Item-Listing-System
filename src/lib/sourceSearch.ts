import type { ProductResult } from "@/lib/supabase";
import { formatWhatnotDescription } from "@/lib/formatListingResults";

export function sourceSearchDetails(result: ProductResult) {
  const title = result.title.trim();
  const input = result.lookupQuery?.trim() || result.photoQuery?.trim();
  const recognized = (result.photoText ?? []).slice(0, 8);
  const identitySpecs = result.specs.filter(spec => /^(brand|model|mpn|sku|part number|ordering part number|upc|ean|gtin|capacity|size|variant)\b/i.test(spec));
  const identifiers = formatWhatnotDescription(identitySpecs).split("\n")
    .map(spec => spec.replace(/^[^:]+:\s*/, "").trim()).filter(Boolean);
  const keywords = [...new Set([title, ...identifiers, ...(input ? [input] : []), ...recognized])]
    .filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 460);
  const instructions = [
    "Find the exact product and variant below using current listings. Match the model or UPC, capacity, condition, and package size where supplied.",
    `Item: ${title}`,
    input && `Search input: ${input}`,
    recognized.length > 0 && `Label text: ${recognized.join(" · ")}`,
    `Specifications:\n${formatWhatnotDescription(result.specs.slice(0, 12)).slice(0, 1200)}`,
    "Return direct listing links and their current in-stock USD prices. Exclude similar models, accessories, bundles, shipping, installments, auction bids, and sold or out-of-stock listings. Identify the highest verified price and link its source. If none can be verified, say so.",
    typeof result.priceLimitApplied === "number" &&
      `Elite pricing: If the verified price exceeds $${result.priceLimitApplied.toFixed(2)}, the listing price is 25% of it. Otherwise keep the verified price. For a Whatnot auction, start at $1 below the limit or 25% at or above it.`,
  ].filter(Boolean).join("\n\n");
  return { keywords, instructions };
}

export function sourceSearchUrl(address: string, keywords: string, instructions: string) {
  let site: URL;
  try {
    site = new URL(address);
    if (!["https:", "http:"].includes(site.protocol) || site.username || site.password) return "";
  } catch {
    return "";
  }
  const host = site.hostname.toLowerCase().replace(/^www\./, "");
  if (/^(chatgpt\.com|chat\.openai\.com)$/.test(host)) {
    return "https://chatgpt.com/?" + new URLSearchParams({ q: instructions });
  }
  if (/^(copilot\.microsoft\.com|bing\.com)$/.test(host) && (host !== "bing.com" || /(?:copilot|chat)/i.test(site.pathname))) {
    site.searchParams.set("q", instructions);
    return site.href;
  }
  if (/^amazon\./.test(host)) return site.origin + "/s?" + new URLSearchParams({ k: keywords });
  if (/^ebay\./.test(host)) return site.origin + "/sch/i.html?" + new URLSearchParams({ _nkw: keywords });
  if (host === "bing.com") return site.origin + "/search?" + new URLSearchParams({ q: keywords });
  const query = /^google\./.test(host) ? keywords + " price in stock" : `site:${host} ${keywords} price in stock`;
  const origin = /^google\./.test(host) ? site.origin : "https://www.google.com";
  return origin + "/search?" + new URLSearchParams({ q: query });
}
