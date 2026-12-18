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
    hasPrice && result.highestPriceSourceUrl ? `PRICE SOURCE: ${result.highestPriceSourceUrl}` : "",
    hasPrice && Number.isFinite(result.finalPrice) ? `FINAL LISTING PRICE: ${currency.format(result.finalPrice)}` : "",
    result.priceNote ? `PRICE NOTE: ${result.priceNote}` : "",
    result.productLinks.length ? ["PRODUCT LINKS:", ...result.productLinks.map(link => `- ${link}`)].join("\n") : "",
    result.visualListings?.length ? ["COMPARABLE LISTINGS:", ...result.visualListings.map(link =>
      `- ${typeof link.price === "number" ? currency.format(link.price) + " " : ""}${link.url}`)].join("\n") : "",
  ].filter(Boolean).join("\n\n");
}
