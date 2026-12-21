import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Package,
  ListChecks,
  Link2,
  Tag,
  TrendingUp,
  Calculator,
  DollarSign,
  BadgeCheck,
  Printer,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Search,
  MessageSquare,
} from "lucide-react";
import type { ProductResult } from "@/lib/supabase";

import WhatnotDraftButton from "./WhatnotDraftButton";
import { sourceSearchDetails, sourceSearchUrl } from "@/lib/sourceSearch";
import { formatListingResults } from "@/lib/formatListingResults";

interface ProductResultsProps {
  result: ProductResult;
  listingPhotos?: string[];
  onRefresh: () => void;
  refreshing: boolean;
  onPrintLabel: (result: ProductResult) => void;
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // clipboard not available
    }
  };

  return { copied, copy };
}

function CopyButton({
  copiedKey,
  onCopy,
  label = "Copy",
}: {
  copiedKey: boolean;
  onCopy: () => void;
  label?: string;
}) {
  return (
    <button
      onClick={onCopy}
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
        copiedKey
          ? "bg-emerald-100 text-emerald-700"
          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
      }`}
    >
      {copiedKey ? (
        <>
          <Check className="h-3.5 w-3.5" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          {label}
        </>
      )}
    </button>
  );
}

export default function ProductResults({
  result,
  listingPhotos = [],
  onRefresh,
  refreshing,
  onPrintLabel,
}: ProductResultsProps) {
  const { copied, copy } = useCopy();
  const hasPrice = result.highestPrice > 0;
  const linkLeads = new Set(result.productLinkLeads);
  const productLinks = [...new Set([...result.productLinks, ...linkLeads])];

  const confidenceColor =
    result.confidence === "high"
      ? "bg-emerald-100 text-emerald-700"
      : result.confidence === "medium"
      ? "bg-amber-100 text-amber-700"
      : "bg-gray-100 text-gray-600";

  const formatPrice = (price: number) =>
    `${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const authenticityConfig = {
    genuine: { icon: ShieldCheck, color: "text-emerald-600", bg: "bg-emerald-50", ring: "ring-emerald-200", label: "Genuine Product" },
    likely_genuine: { icon: ShieldCheck, color: "text-emerald-600", bg: "bg-emerald-50", ring: "ring-emerald-200", label: "Likely Genuine" },
    uncertain: { icon: ShieldQuestion, color: "text-amber-600", bg: "bg-amber-50", ring: "ring-amber-200", label: "Authenticity Uncertain" },
    likely_fake: { icon: ShieldAlert, color: "text-red-600", bg: "bg-red-50", ring: "ring-red-200", label: "Likely Fake / Counterfeit" },
    fake: { icon: ShieldAlert, color: "text-red-600", bg: "bg-red-50", ring: "ring-red-200", label: "Fake / Counterfeit" },
  } as const;

  const authKey = (result.authenticity || "uncertain") as keyof typeof authenticityConfig;
  const auth = authenticityConfig[authKey] || authenticityConfig.uncertain;
  const AuthIcon = auth.icon;

  const searchQuery = result.title || "";
  const crossReference = sourceSearchDetails(result);
  const recallQuery = encodeURIComponent(result.title || "product");
  const cpscRecallUrl = `https://www.cpsc.gov/Recalls?search_combined=${recallQuery}`;
  const nhtsaRecallUrl = "https://www.nhtsa.gov/recalls";
  const [showRecall, setShowRecall] = useState(false);
  const [recallLoading, setRecallLoading] = useState(false);
  const [recallError, setRecallError] = useState('');
  const [recallResults, setRecallResults] = useState<Array<{id:number;title:string;date:string;description:string;url:string}>>([]);
  const [recallChecked, setRecallChecked] = useState(false);
  const checkRecalls = async () => {
    setShowRecall(true);
    setRecallLoading(true);
    setRecallError('');
    setRecallChecked(false);
    setRecallResults([]);
    try {
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/recall-lookup`, {
        method: 'POST',
        headers: {'Content-Type':'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY},
        body: JSON.stringify({query:result.title}),
        signal: AbortSignal.timeout(25000),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Recall lookup failed');
      setRecallResults(payload.results || []);
      setRecallChecked(true);
    } catch (e) {
      setRecallError(e instanceof Error ? e.message : 'Recall lookup unavailable');
    } finally {setRecallLoading(false);}
  };
  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`;
  const chatGptUrl = `https://chat.openai.com/?q=${encodeURIComponent(searchQuery)}`;

  return (
    <div className="space-y-4">
      {/* Header row: confidence + refresh */}
      <div className="flex items-center justify-between">
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${confidenceColor}`}
        >
          {result.photoMatch === "family" ? "Product family match" : `${result.confidence || "unknown"} confidence`}
        </span>
        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-200 disabled:opacity-50"
        >
          {refreshing ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
              Refreshing...
            </>
          ) : (
            <>
              <span className="text-base leading-none">↻</span>
              Refresh Search
            </>
          )}
        </button>
      </div>

      {/* Title */}
      <div className="group rounded-xl border border-gray-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-md">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <Package className="h-4 w-4" />
            Product Title
          </div>
          <CopyButton
            copiedKey={copied === "title"}
            onCopy={() => copy("title", result.title)}
          />
        </div>
        <p className="text-base font-semibold text-gray-900">{result.title}</p>
        {result.photoMatchNote && <p className="mt-1 text-sm text-gray-600">{result.photoMatchNote}</p>}
      </div>

      {/* Authenticity */}
      <div className={`flex items-start gap-3 rounded-xl border p-4 ${auth.bg} ring-1 ${auth.ring}`}>
        <AuthIcon className={`mt-0.5 h-5 w-5 shrink-0 ${auth.color}`} />
        <div className="flex-1">
          <p className={`text-sm font-semibold ${auth.color}`}>{auth.label}</p>
          {result.authenticityNote && (
            <p className="mt-1 text-sm text-gray-600">{result.authenticityNote}</p>
          )}
        </div>
      </div>

      {/* Cross-reference links */}
      {!result.sourceChecks && <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-medium text-gray-500">
          <Search className="h-4 w-4" />
          Cross-Reference
        </div>
        <p className="mb-3 text-xs text-gray-400">Want to verify on another platform? Click to search with the product name pre-filled:</p>
        <div className="flex flex-wrap gap-2">
          <a
            href={googleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-200"
          >
            <Search className="h-4 w-4 text-blue-500" />
            Search on Google
          </a>
          <a
            href={chatGptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-lg bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-200"
          >
            <MessageSquare className="h-4 w-4 text-emerald-500" />
            Ask ChatGPT
          </a>
        </div>
      </div>}

      {/* Specs & Description as bullet list */}
      <div className="group rounded-xl border border-gray-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-md">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <ListChecks className="h-4 w-4" />
            Description & Specifications
          </div>
          <CopyButton
            copiedKey={copied === "specs"}
            onCopy={() => copy("specs", result.specs.join("\n"))}
          />
        </div>
        <ul className="space-y-1.5">
          {result.specs.map((spec, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-gray-800">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span className="leading-relaxed">{spec}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Price cards */}
      <div className={result.lowestPrice ? "grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>
        {result.lowestPrice && result.lowestPriceSourceUrl ? (
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-medium text-gray-500">
                <BadgeCheck className="h-4 w-4" /> Lowest Verified Price
              </p>
              <CopyButton copiedKey={copied === "lowestPrice"}
                onCopy={() => copy("lowestPrice", formatPrice(result.lowestPrice!))} />
            </div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{formatPrice(result.lowestPrice)}</p>
            <a href={result.lowestPriceSourceUrl} target="_blank" rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:underline">
              View lowest-priced listing <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : null}
        {/* Highest price */}
        <div className="group rounded-xl border border-gray-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-md">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
              <TrendingUp className="h-4 w-4" />
              Highest Verified Price
              {result.priceCondition && <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs capitalize text-gray-600">{result.priceCondition}</span>}
            </div>
            {hasPrice && <CopyButton
              copiedKey={copied === "highestPrice"}
              onCopy={() => copy("highestPrice", formatPrice(result.highestPrice))}
            />}
          </div>
          <p className="text-2xl font-bold text-gray-900">
            {hasPrice ? formatPrice(result.highestPrice) : "Not verified"}
          </p>
          {result.highestPriceSourceUrl && (
            <a
              href={result.highestPriceSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200 transition hover:bg-amber-100"
            >
              <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="truncate">Proof: {result.highestPriceSourceUrl}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          )}
        </div>

        {/* Final price */}
        <div className="group rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 transition hover:shadow-md">
          <div className="mb-1 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
              <Calculator className="h-4 w-4" />
              Final Price (25% if above limit)
            </div>
            {hasPrice && <CopyButton
              copiedKey={copied === "finalPrice"}
              onCopy={() => copy("finalPrice", formatPrice(result.finalPrice))}
            />}
          </div>
          <p className="text-2xl font-bold text-emerald-700">
            {hasPrice ? formatPrice(result.finalPrice) : "Awaiting verified price"}
          </p>
        </div>
      </div>

      {/* Price note */}
      {result.priceNote && (
        <div className="flex items-start gap-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
          <DollarSign className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
          <span>{result.priceNote}</span>
        </div>
      )}

      {result.priceRefreshNote && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{result.priceRefreshNote}</p>
      )}

      {Boolean(result.matchedSources?.length) && (
        <section aria-label="Sources that found the item" className="rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-gray-800">Sources that found the item ({result.matchedSources?.length})</h3>
          <ul className="mt-3 space-y-3">
            {result.matchedSources?.map(source => (
              <li key={source.host} className="rounded-lg bg-gray-50 px-3 py-2.5">
                <p className="text-sm font-medium text-gray-900">{source.name}</p>
                <ul className="mt-1 space-y-1.5">
                  {source.listings.map(listing => (
                    <li key={listing.url} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                      <a href={listing.url} target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-emerald-700 hover:underline">
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{listing.url}</span>
                      </a>
                      <span className={listing.price ? "font-semibold text-gray-900" : "text-xs text-gray-600"}>
                        {listing.price ? `$${formatPrice(listing.price)}${listing.condition ? ` · ${listing.condition}` : ""}` : "Product page"}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      {Boolean(result.sourceChecks?.length) && (
        <details className="rounded-xl border border-gray-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium text-gray-700">
            Saved search sources ({result.sourceChecks?.length})
          </summary>
          <div className="mt-3">
            <CopyButton label="Copy search instructions" copiedKey={copied === "source-instructions"}
              onCopy={() => void copy("source-instructions", crossReference.instructions)} />
            <ul className="mt-3 space-y-2 text-sm">
              {result.sourceChecks?.map(source => (
                <li key={source.url} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2">
                  <a href={sourceSearchUrl(source.url, crossReference.keywords, crossReference.instructions) || undefined}
                    target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-emerald-700 hover:underline">
                    <ExternalLink className="h-3.5 w-3.5" />Search {source.name}
                  </a>
                  {source.candidateUrl && (source.status === "no-match" || source.status === "unavailable") && (
                    <a href={source.candidateUrl} target="_blank" rel="noopener noreferrer"
                      className="text-xs font-medium text-emerald-800 underline">
                      Open product page lead
                    </a>
                  )}
                  <span className="text-xs text-gray-600">
                    {{ priced: "Verified price", matched: "Listing found · price unverified", "no-match": "Couldn’t verify a listing", similar: "Similar listings found",
                      unavailable: "Store check incomplete", "needs-id": "Needs a clearer view or description", "cross-check": "Open to cross-check" }[source.status]}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}

      {Boolean(result.visualListings?.length) && (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h3 className="mb-2 text-sm font-medium text-gray-700">Visually similar listings</h3>
          <ul className="space-y-2">
            {result.visualListings?.map(listing => (
              <li key={listing.url} className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2 text-sm">
                <a href={listing.url} target="_blank" rel="noopener noreferrer"
                  className="flex min-w-0 items-center gap-2 truncate text-emerald-700 hover:underline">
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  <span className="truncate">{listing.url}</span>
                </a>
                {typeof listing.price === "number" && <span className="shrink-0 text-gray-700">
                  ${formatPrice(listing.price)}{listing.condition ? ` (${listing.condition})` : ""}
                </span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Product links */}
      <div className="group rounded-xl border border-gray-200 bg-white p-4 transition hover:border-emerald-300 hover:shadow-md">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <Link2 className="h-4 w-4" />
            Product Links
          </div>
          {productLinks.length > 0 && <CopyButton
            copiedKey={copied === "links"}
            onCopy={() => copy("links", productLinks.join("\n"))}
          />}
        </div>
        {productLinks.length === 0 && <p className="text-sm text-gray-600">No matching product links found.</p>}
        <div className="space-y-2">
          {productLinks.map((link, i) => (
            <div
              key={i}
              className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2"
            >
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-emerald-600 hover:text-emerald-700 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{link}</span>
              </a>
              {linkLeads.has(link) && <span className="shrink-0 text-xs text-gray-600">Unverified lead</span>}
              <button
                onClick={() => copy(`link-${i}`, link)}
                className={`shrink-0 rounded-md p-1 transition ${
                  copied === `link-${i}`
                    ? "text-emerald-600"
                    : "text-gray-400 hover:text-gray-600"
                }`}
              >
                {copied === `link-${i}` ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}
        </div>
      </div>

      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <button type="button" onClick={() => { if (!showRecall && !recallChecked) void checkRecalls(); else setShowRecall(value => !value); }} className="flex w-full items-center justify-between gap-3 text-left font-semibold text-amber-900">
          <span className="flex items-center gap-2"><ShieldAlert className="h-5 w-5" /> Check Product Recalls</span>
          <span className="text-xs">{showRecall ? "Hide" : "Check recalls"}</span>
        </button>
        {showRecall && <div className="mt-3 space-y-2 text-sm text-amber-950">
          <p>Search official recall records for <strong>{result.title}</strong>. Match the exact brand, model and serial or date range before making a decision. No match does not guarantee the item is recall-free.</p>
          {recallLoading && <p role="status" className="rounded-lg bg-white p-3">Checking the CPSC recall database…</p>}
          {recallError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">Unable to check recalls: {recallError}. Try again.</p>}
          {recallChecked && <p role="status" className="rounded-lg bg-white p-3 font-semibold">{recallResults.length ? `${recallResults.length} potential recall matches found. Verify the exact model.` : 'No matching CPSC recall records found in this search. This does not confirm the product is recall-free.'}</p>}
          {recallResults.map(item => <article key={item.id} className="rounded-lg border border-amber-200 bg-white p-3">
            <h4 className="font-semibold">{item.title}</h4>
            <p className="mt-1 text-xs text-gray-600">{item.date ? new Date(item.date).toLocaleDateString() : 'Date unavailable'}</p>
            <p className="mt-2 line-clamp-3 text-sm">{item.description}</p>
            {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 font-semibold text-emerald-700 underline">View official recall <ExternalLink className="h-3 w-3" /></a>}
          </article>)}
          <button type="button" onClick={() => void checkRecalls()} disabled={recallLoading} className="rounded-lg bg-white px-3 py-2 font-semibold disabled:opacity-50">Refresh recall results</button>
          <a className="flex items-center gap-2 rounded-lg bg-white p-3 font-semibold text-amber-900 underline" href={cpscRecallUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Search CPSC recalls</a>
          <a className="flex items-center gap-2 rounded-lg bg-white p-3 font-semibold text-amber-900 underline" href={nhtsaRecallUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Vehicle recalls (NHTSA)</a>
        </div>}
      </section>

      <WhatnotDraftButton result={result} photos={listingPhotos} />

      {/* Copy all */}
      <CopyAllButton result={result} />

      {/* Print Label button */}
      {(!result.photoMatch || hasPrice) && <button
        onClick={() => onPrintLabel(result)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gray-900 py-3 font-medium text-white transition hover:bg-gray-800"
      >
        <Printer className="h-4 w-4" />
        Print Label
      </button>}
    </div>
  );
}

function CopyAllButton({ result }: { result: ProductResult }) {
  const [copied, setCopied] = useState(false);

  const handleCopyAll = async () => {
    const text = formatListingResults(result);

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard not available
    }
  };

  return (
    <button
      onClick={handleCopyAll}
      className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 font-medium transition ${
        copied
          ? "bg-emerald-600 text-white"
          : "bg-gray-900 text-white hover:bg-gray-800"
      }`}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4" />
          All Details Copied!
        </>
      ) : (
        <>
          <Tag className="h-4 w-4" />
          Copy All Details
        </>
      )}
    </button>
  );
}
