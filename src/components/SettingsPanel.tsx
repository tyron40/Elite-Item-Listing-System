import { useEffect, useState } from "react";
import { Settings, Plus, Trash2, Globe, DollarSign, Check, X, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";

import { loadSearchSettings, normalizeSourceUrl, type SearchSource } from "@/lib/searchSettings";

export default function SettingsPanel({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { isAdmin } = useAuth();
  const [sources, setSources] = useState<SearchSource[]>([]);
  const [priceLimit, setPriceLimit] = useState("300");
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void loadSearchSettings().then(settings => {
      if (!active) return;
      setSources(settings.customSites);
      setPriceLimit(String(settings.priceLimit));
    }).catch((error: Error) => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const save = async (action: () => Promise<void>, success: string) => {
    if (!isAdmin || saving) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await action();
      setMessage(success);
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t save settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddSource = () => {
    const url = normalizeSourceUrl(newUrl);
    if (!url || !newName.trim()) {
      setError("Enter a name and a public website address.");
      return;
    }
    void save(async () => {
      const { data, error } = await supabase.from("search_sources")
        .insert({ name: newName.trim(), url }).select("id,name,url").single();
      if (error || !data) throw new Error("Couldn’t add the search source. Try again.");
      setSources(previous => [...previous, data]);
      setNewName("");
      setNewUrl("");
    }, "Search source added.");
  };

  const handleDeleteSource = (id: string) => {
    void save(async () => {
      const { data, error } = await supabase.from("search_sources").delete().eq("id", id).select("id").single();
      if (error || !data) throw new Error("Couldn’t remove the search source. Try again.");
      setSources(previous => previous.filter(source => source.id !== id));
    }, "Search source removed.");
  };

  const handleSavePrice = () => {
    const price = Number(priceLimit);
    if (!priceLimit.trim() || !Number.isFinite(price) || price < 0) {
      setError("Enter a price limit of $0 or more.");
      return;
    }
    void save(async () => {
      const { error } = await supabase.from("app_settings")
        .upsert({ key: "price_limit", value: String(price), updated_at: new Date().toISOString() });
      if (error) throw new Error("Couldn’t save the price limit. Try again.");
    }, "Price limit saved.");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="mt-8 w-full max-w-lg rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-gray-700" />
            <h2 className="text-base font-bold text-gray-900">Settings</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-5">
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          {message && <p className="text-sm text-emerald-700" role="status">{message}</p>}
          {/* Price limit */}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-gray-500" />
              <h3 className="text-sm font-semibold text-gray-700">Price Limit</h3>
            </div>
            <p className="mb-3 text-xs text-gray-400">Items above this limit list at 25% of the verified price. Whatnot auctions start at $1 below the limit and at 25% when the price meets or exceeds it.</p>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">$</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={!isAdmin || loading || saving}
                  value={priceLimit}
                  onChange={(e) => setPriceLimit(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pl-7 pr-3 text-sm outline-none focus:border-gray-400 focus:bg-white"
                />
              </div>
              <button
                onClick={handleSavePrice}
                disabled={saving || loading || !isAdmin}
                className="flex items-center gap-1.5 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Save
              </button>
            </div>
          </div>

          {/* Custom search sources */}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Globe className="h-4 w-4 text-gray-500" />
              <h3 className="text-sm font-semibold text-gray-700">Search Sources</h3>
            </div>
            <p className="mb-3 text-xs text-gray-400">Saved stores supply price evidence. Search results also include matching product pages from other stores and manufacturers. Google helps find product pages. ChatGPT and Copilot open as cross-check links.</p>

            {/* Existing sources */}
            {loading ? (
              <div className="flex items-center justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
            ) : sources.length > 0 ? (
              <div className="mb-3 space-y-2">
                {sources.map((source) => (
                  <div key={source.id} className="group flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                    <Globe className="h-4 w-4 shrink-0 text-gray-400" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-700">{source.name}</p>
                      <p className="truncate text-xs text-gray-400">{source.url}</p>
                    </div>
                    {!isAdmin && <span className="ml-auto text-xs text-gray-400">Admin only</span>}
                    {isAdmin && (
                      <button
                        onClick={() => handleDeleteSource(source.id)}
                        disabled={saving}
                        aria-label={`Remove ${source.name}`}
                        className="rounded-md p-1 text-gray-300 transition hover:bg-red-50 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : <p className="mb-3 text-xs text-gray-600">Add a store to check prices for search results.</p>}

            {/* Add new source */}
            {isAdmin && (
              <div className="space-y-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Site name (e.g. Mercari, OfferUp)..."
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400"
                />
                <input
                  type="text"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="Website URL (e.g. https://mercari.com)..."
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400"
                />
                <button
                  onClick={handleAddSource}
                  disabled={saving || loading || !newName.trim() || !newUrl.trim()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gray-900 py-2 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Add Search Source
                </button>
              </div>
            )}
            {!isAdmin && (
              <p className="text-xs text-gray-400">Only admin accounts can modify search sources and price settings.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
