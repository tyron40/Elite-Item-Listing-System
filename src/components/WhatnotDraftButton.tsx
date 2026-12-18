import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import type { ProductResult } from "@/lib/supabase";

export default function WhatnotDraftButton({ result, photos }: { result: ProductResult; photos: string[] }) {
  const pending = useRef<{ id: string; timer: number } | null>(null);
  const [message, setMessage] = useState("");
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const request = pending.current;
      if (!request || event.source !== window || event.origin !== window.location.origin ||
          event.data?.type !== "ELITE_WHATNOT_DRAFT_RESULT" || event.data.requestId !== request.id) return;
      window.clearTimeout(request.timer);
      pending.current = null;
      setOpening(false);
      setMessage(event.data.ok ? "Whatnot opened. Choose Create Product, then Fill from Elite."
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
      },
    }, window.location.origin);
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" aria-label="Whatnot draft">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={openDraft} disabled={opening}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          <ExternalLink className="h-4 w-4" /> {opening ? "Opening Whatnot…" : "Fill Whatnot Draft"}
        </button>
        <a href={import.meta.env.BASE_URL + "whatnot/Elite-Whatnot-Draft-Helper.zip"} download
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 hover:underline">
          <Download className="h-4 w-4" /> Download Chrome / Edge helper
        </a>
      </div>
      {message && <p role="status" className="mt-2 text-sm text-gray-600">{message}</p>}
    </section>
  );
}
