import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing Supabase environment variables");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage,
    storageKey: "elite-item-listing-auth",
  },
});

export interface ProductResult {
  title: string;
  searchSourceKey?: string;
  lookupQuery?: string;
  priceLimitApplied?: number;
  specs: string[];
  highestPrice: number;
  highestPriceSourceUrl: string;
  finalPrice: number;
  priceNote: string;
  productLinks: string[];
  productLinkLeads?: string[];
  lowestPrice?: number;
  lowestPriceSourceUrl?: string;
  priceRefreshNote?: string;
  matchedSources?: Array<{
    name: string;
    host: string;
    listings: Array<{ url: string; price?: number; condition?: string }>;
  }>;
  confidence: string;
  authenticity: string;
  authenticityNote: string;
  photoMatch?: "exact" | "family";
  photoMatchNote?: string;
  photoQuery?: string;
  photoText?: string[];
  priceCondition?: string;
  visualListings?: Array<{ url: string; price?: number; condition?: string }>;
  sourceChecks?: Array<{
    name: string;
    url: string;
    candidateUrl?: string;
    status: "priced" | "matched" | "no-match" | "similar" | "needs-id" | "unavailable" | "cross-check";
  }>;
}

export interface SearchRecord {
  id: string;
  query: string;
  query_type: string;
  result: ProductResult | null;
  created_at: string;
}
