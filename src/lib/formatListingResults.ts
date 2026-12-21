import type { ProductResult } from "@/lib/supabase";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatListingResults(result: ProductResult): string {
  const hasPrice = result.photoMatch !== "family" && Number.isFinite(result.highestPrice) && result.highestPrice > 0;
  return [
    `TITLE: ${result.title}`,
    result.photoMatchNote ? `MATCH: ${result.photoMatchNote}` : "",
    result.specs.length ? ["DESCRIPTION & SPECS:", ...result.specs.map(spec => `- ${spec}`)].join("\n") : "",
    result.photoText?.length ? ["TEXT READ FROM PHOTOS:", ...result.photoText.map(line => `- ${line}`)].join("\n") : "",
    hasPrice
      ? `HIGHEST VERIFIED PRICE: ${currency.format(result.highestPrice)}${result.priceCondition ? ` (${result.priceCondition})` : ""}`
      : "HIGHEST VERIFIED PRICE: Unavailable",
    result.lowestPrice && result.lowestPriceSourceUrl
      ? `LOWEST VERIFIED PRICE: ${currency.format(result.lowestPrice)} — ${result.lowestPriceSourceUrl}` : "",
    hasPrice && result.highestPriceSourceUrl ? `PRICE SOURCE: ${result.highestPriceSourceUrl}` : "",
    hasPrice && Number.isFinite(result.finalPrice) ? `FINAL LISTING PRICE: ${currency.format(result.finalPrice)}` : "",
    result.priceNote ? `PRICE NOTE: ${result.priceNote}` : "",
    result.matchedSources?.length ? ["SOURCES THAT FOUND THE ITEM:", ...result.matchedSources.flatMap(source =>
      source.listings.map(listing => `- ${source.name}${listing.price ? ` · ${currency.format(listing.price)}` : ""} — ${listing.url}`))].join("\n") : "",
    result.productLinks.length ? ["PRODUCT LINKS:", ...result.productLinks.map(link => `- ${link}`)].join("\n") : "",
    result.productLinkLeads?.length ? ["PRODUCT LINK LEADS:", ...result.productLinkLeads.map(link => `- ${link}`)].join("\n") : "",
    result.visualListings?.length ? ["COMPARABLE LISTINGS:", ...result.visualListings.map(link =>
      `- ${typeof link.price === "number" ? currency.format(link.price) + " " : ""}${link.url}`)].join("\n") : "",
  ].filter(Boolean).join("\n\n");
}

export function formatWhatnotTitle(result: ProductResult): string {
  const title = result.title.trim();
  const price = result.highestPrice;
  if (result.photoMatch === "family" || !Number.isFinite(price) || price <= 0) return title;
  const prefix = Number.isInteger(price) ? "$" + price.toLocaleString("en-US") : currency.format(price);
  return `${prefix} ${title.replace(/^\$[\d,]+(?:\.\d{2})?\s+/, "")}`.trim();
}

export function formatWhatnotDescription(specs: string[]): string {
  return specs.map(spec => spec
    // Preserve link labels while stripping their destinations.
    .replace(/!?\[([^\]\n]*)\]\(\s*(?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/<\s*(?:(?:https?|ftp):\/\/|\/\/|www\.)[^>]*>/gi, "")
    .replace(/\b(?:https?|ftp):\/\/[^\s<>"']+|(?:^|\s)\/\/[^\s<>"']+/gi, "")
    .replace(/\b(?:www\.[a-z\d.-]+|(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+(?:com|net|org|edu|gov|io|dev|app|info|biz|shop|store|co|us|uk|ca|de|au|me|ly|tv))\b(?:[/?#][^\s<>"']*)?/gi, "")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim())
    .filter(spec => spec && !/^(?:[-•–—\s]*|(?:source|link|url|website|product page)\s*[:\-]?)$/i.test(spec))
    .join("\n");
}
