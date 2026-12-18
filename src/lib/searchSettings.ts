import { supabase, type ProductResult } from "@/lib/supabase";

export interface SearchSource {
  id: string;
  name: string;
  url: string;
}

export function normalizeSourceUrl(value: string) {
  const address = value.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
        /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname)) return url.href;
  } catch {
    // Invalid addresses can be corrected in Settings.
  }
  return "";
}

export async function loadSearchSettings() {
  const [sources, limit] = await Promise.all([
    supabase.from("search_sources").select("id,name,url").order("created_at", { ascending: true }),
    supabase.from("app_settings").select("value").eq("key", "price_limit").maybeSingle(),
  ]);
  if (sources.error || limit.error) throw new Error("Couldn’t load the saved search settings. Try again.");
  const price = Number(limit.data?.value);
  const priceLimit = limit.data?.value?.trim() && Number.isFinite(price) && price >= 0 ? price : 300;
  const customSites = ((sources.data ?? []) as SearchSource[])
    .map(source => ({ ...source, url: normalizeSourceUrl(source.url) || source.url }));
  const sourceKey = JSON.stringify(customSites.map(({ name, url }) => [name, url]).sort());
  return { customSites, priceLimit, sourceKey };
}

export function applyPriceLimit(result: ProductResult, limit: number): ProductResult {
  if (result.photoMatch === "family" || !(result.highestPrice > 0)) return result;
  const reduce = result.highestPrice > limit;
  const finalPrice = reduce ? Number((result.highestPrice * 0.25).toFixed(2)) : result.highestPrice;
  const amount = `$${result.highestPrice.toFixed(2)}`;
  const threshold = `$${limit.toFixed(2)}`;
  const note = reduce
    ? `${amount} is above the ${threshold} limit. 25% = $${finalPrice.toFixed(2)}.`
    : `${amount} is at or below the ${threshold} limit.`;
  const condition = result.priceCondition && result.priceCondition !== "new"
    ? `Using a verified ${result.priceCondition} listing. ` : "";
  return { ...result, priceLimitApplied: limit, finalPrice, priceNote: condition + note };
}
