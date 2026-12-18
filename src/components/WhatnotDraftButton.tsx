import { useEffect, useRef, useState } from "react";
import { Clipboard, Download, ExternalLink } from "lucide-react";
import type { ProductResult } from "@/lib/supabase";
import { applyPriceLimit, loadSearchSettings } from "@/lib/searchSettings";
import { formatListingResults, formatWhatnotDescription, formatWhatnotTitle } from "@/lib/formatListingResults";

const HELPER_VERSION = "2.3.0";

function draftListingPrice(result: ProductResult, isAuction: boolean) {
  if (result.photoMatch === "family" || !(result.highestPrice > 0)) return null;
  if (!isAuction) return result.finalPrice;
  return result.highestPrice < (result.priceLimitApplied ?? 300)
    ? 1 : Number((result.highestPrice * 0.25).toFixed(2));
}

export default function WhatnotDraftButton({ result, photos }: { result: ProductResult; photos: string[] }) {
  const pending = useRef<{ id: string; timer: number } | null>(null);
  const [message, setMessage] = useState("");
  const [helperVersion, setHelperVersion] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [manualCopy, setManualCopy] = useState(false);
  const fullResults = formatListingResults(result);
  const [opening, setOpening] = useState(false);
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState("");
  const [shipping, setShipping] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [saleFormat, setSaleFormat] = useState("Buy It Now");
  const [saveDraft, setSaveDraft] = useState(true);
  const isAuction = saleFormat === "Auction";
  const outdatedHelper = /^(?:[01]\.|2\.[012](?:\.|$))/.test(helperVersion);
  const draftPrice = draftListingPrice(result, isAuction);

  useEffect(() => {
    const ping = crypto.randomUUID();
    const receive = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === "ELITE_WHATNOT_READY" && event.data.requestId === ping) {
        setHelperVersion(typeof event.data.version === "string" ? event.data.version : "connected");
        return;
      }
      const request = pending.current;
      if (!request || event.data?.type !== "ELITE_WHATNOT_DRAFT_RESULT" || event.data.requestId !== request.id) return;
      window.clearTimeout(request.timer);
      pending.current = null;
      setOpening(false);
      setMessage(event.data.ok ? "Whatnot opened. The helper will open Create Product and fill the draft."
        : typeof event.data.error === "string" ? event.data.error : "The Whatnot helper could not open the draft.");
    };
    window.addEventListener("message", receive);
    const checkHelper = () => window.postMessage({ type: "ELITE_WHATNOT_PING", requestId: ping }, window.location.origin);
    checkHelper();
    const retry = window.setTimeout(checkHelper, 800);
    return () => {
      window.clearTimeout(retry);
      window.removeEventListener("message", receive);
      if (pending.current) window.clearTimeout(pending.current.timer);
    };
  }, []);

  const copyFullResults = async (text = fullResults) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage("Full Elite results copied.");
      setManualCopy(false);
    } catch {
      setCopyMessage("Select and copy the results below.");
      setManualCopy(true);
    }
  };

  const openDraft = async () => {
    if (opening || pending.current || outdatedHelper) return;
    setOpening(true);
    setMessage("");
    let current: ProductResult;
    try {
      const settings = await loadSearchSettings();
      if (result.searchSourceKey !== settings.sourceKey) {
        setMessage("Refresh Search to apply the current saved sources before sending to Whatnot.");
        setOpening(false);
        return;
      }
      current = applyPriceLimit(result, settings.priceLimit);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn’t verify the saved settings.");
      setOpening(false);
      return;
    }
    const currentResults = formatListingResults(current);
    const id = crypto.randomUUID();
    const timer = window.setTimeout(() => {
      pending.current = null;
      setOpening(false);
      setMessage(`No reply from the helper. Update to version ${HELPER_VERSION}, enable its site access, and reload Elite.`);
    }, 6500);
    pending.current = { id, timer };
    window.postMessage({
      type: "ELITE_REQUEST_WHATNOT_DRAFT",
      requestId: id,
      draft: {
        title: formatWhatnotTitle(current),
        description: formatWhatnotDescription(result.specs),
        fullResults: currentResults,
        price: draftListingPrice(current, isAuction),
        photos,
        category: category.trim(),
        condition: condition.trim(),
        shipping: shipping.trim(),
        quantity: Number(quantity),
        saleFormat,
        saveDraft,
      },
    }, window.location.origin);
    void copyFullResults(currentResults);
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" aria-label="Whatnot draft">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setEditing(value => !value)} disabled={opening}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          <ExternalLink className="h-4 w-4" /> {opening ? "Opening Whatnot…" : "Send to Whatnot"}
        </button>
        <a href={import.meta.env.BASE_URL + `whatnot/Elite-Whatnot-Draft-Helper.zip?v=${HELPER_VERSION}`} download
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 hover:underline">
          <Download className="h-4 w-4" /> Download Chrome / Edge helper
        </a>
        <button type="button" onClick={() => void copyFullResults()}
          className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
          <Clipboard className="h-4 w-4" /> Copy Full Results
        </button>
        <a href="https://www.whatnot.com/dashboard/inventory" target="_blank" rel="noopener noreferrer"
          className="text-xs font-medium text-emerald-800 underline">Open Whatnot Inventory</a>
      </div>
      {editing && (
        <div className="mt-3 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-sm text-gray-700">Use the names shown in Whatnot. For nested categories, enter the path with &gt; between levels.</p>
          <p className="text-xs text-gray-600" role="status">{outdatedHelper
            ? `Helper ${helperVersion} is out of date. Install ${HELPER_VERSION} to fill draft prices.`
            : helperVersion ? `Helper connected · ${helperVersion}`
              : "Helper not detected yet. Update it, allow site access on Elite and Whatnot, then reload this page."}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-medium text-gray-700">Category
              <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" value={category} maxLength={100} onChange={event => setCategory(event.target.value)} />
            </label>
            <label className="text-xs font-medium text-gray-700">Condition
              <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" value={condition} maxLength={80} onChange={event => setCondition(event.target.value)} />
            </label>
            <label className="text-xs font-medium text-gray-700">Shipping profile
              <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" value={shipping} maxLength={120} onChange={event => setShipping(event.target.value)} />
            </label>
            <label className="text-xs font-medium text-gray-700">Quantity
              <input className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" type="number" min="1" max="9999" value={quantity} onChange={event => setQuantity(event.target.value)} />
            </label>
            <label className="text-xs font-medium text-gray-700">Sale format
              <select className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5" value={saleFormat} onChange={event => setSaleFormat(event.target.value)}>
                <option>Buy It Now</option><option>Auction</option>
              </select>
            </label>
          </div>
          <p className="text-sm text-gray-700"><span className="font-semibold">Whatnot title</span> {formatWhatnotTitle(result)}</p>
          {isAuction && <p className="text-sm text-gray-700">
            {draftPrice === null
              ? "Set the starting bid in Whatnot when Elite has no verified price."
              : `Starting bid ${draftPrice.toLocaleString("en-US", { style: "currency", currency: "USD" })} · ${result.highestPrice < (result.priceLimitApplied ?? 300) ? "Under the saved price limit" : "25% of the highest verified price"}`}
          </p>}
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" checked={saveDraft} onChange={event => setSaveDraft(event.target.checked)} />
            Save a private draft automatically when all supplied details match
          </label>
          <button type="button" onClick={openDraft} disabled={opening || outdatedHelper || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 9999}
            className="rounded-md bg-gray-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {opening ? "Opening Whatnot…" : "Open Whatnot and Fill"}
          </button>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-sm text-gray-600">{message}</p>}
      {copyMessage && <p role="status" className="mt-2 text-xs text-gray-600">{copyMessage}</p>}
      {manualCopy && <textarea readOnly value={fullResults} rows={7} onFocus={event => event.currentTarget.select()}
        aria-label="Full Elite results" className="mt-2 w-full rounded-md border border-gray-300 p-2 text-xs text-gray-800" />}
    </section>
  );
}
