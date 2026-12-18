import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import type { ProductResult } from "@/lib/supabase";

export default function WhatnotDraftButton({ result, photos }: { result: ProductResult; photos: string[] }) {
  const pending = useRef<{ id: string; timer: number } | null>(null);
  const [message, setMessage] = useState("");
  const [opening, setOpening] = useState(false);
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState("");
  const [shipping, setShipping] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [saleFormat, setSaleFormat] = useState("Buy It Now");
  const [saveDraft, setSaveDraft] = useState(true);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const request = pending.current;
      if (!request || event.source !== window || event.origin !== window.location.origin ||
          event.data?.type !== "ELITE_WHATNOT_DRAFT_RESULT" || event.data.requestId !== request.id) return;
      window.clearTimeout(request.timer);
      pending.current = null;
      setOpening(false);
      setMessage(event.data.ok ? "Whatnot opened. The helper will open Create Product and fill the draft."
        : typeof event.data.error === "string" ? event.data.error : "The Whatnot helper could not open the draft.");
    };
    window.addEventListener("message", receive);
    return () => {
      window.removeEventListener("message", receive);
      if (pending.current) window.clearTimeout(pending.current.timer);
    };
  }, []);

  const openDraft = () => {
    if (pending.current) return;
    const id = crypto.randomUUID();
    setOpening(true);
    setMessage("");
    const timer = window.setTimeout(() => {
      pending.current = null;
      setOpening(false);
      setMessage("Install the Chrome or Edge helper below, then reload Elite and try again.");
    }, 3500);
    pending.current = { id, timer };
    window.postMessage({
      type: "ELITE_REQUEST_WHATNOT_DRAFT",
      requestId: id,
      draft: {
        title: result.title,
        description: result.specs.join("\n"),
        price: result.photoMatch === "family" || !result.highestPrice ? null : result.finalPrice,
        photos,
        category: category.trim(),
        condition: condition.trim(),
        shipping: shipping.trim(),
        quantity: Number(quantity),
        saleFormat,
        saveDraft,
      },
    }, window.location.origin);
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" aria-label="Whatnot draft">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setEditing(value => !value)} disabled={opening}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          <ExternalLink className="h-4 w-4" /> {opening ? "Opening Whatnot…" : "Send to Whatnot"}
        </button>
        <a href={import.meta.env.BASE_URL + "whatnot/Elite-Whatnot-Draft-Helper.zip?v=2"} download
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 hover:underline">
          <Download className="h-4 w-4" /> Download Chrome / Edge helper
        </a>
      </div>
      {editing && (
        <div className="mt-3 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-sm text-gray-700">Use the names shown in your Whatnot menus. Leave any unknown fields blank.</p>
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
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" checked={saveDraft} onChange={event => setSaveDraft(event.target.checked)} />
            Save a private draft automatically when all supplied details match
          </label>
          <button type="button" onClick={openDraft} disabled={opening || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 9999}
            className="rounded-md bg-gray-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {opening ? "Opening Whatnot…" : "Open Whatnot and Fill"}
          </button>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-sm text-gray-600">{message}</p>}
    </section>
  );
}
