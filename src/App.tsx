import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Search, ScanLine, Loader2, AlertCircle, PackageSearch, History as HistoryIcon, X, RefreshCw, Camera, ImagePlus, Download, Tag, BookOpen, Settings as SettingsIcon, ArrowRight, TrendingUp, Award, FileText, LogOut, Users, ChevronDown, Menu, MessageSquare, LayoutTemplate, Home, Usb } from "lucide-react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { supabase, type ProductResult, type SearchRecord } from "@/lib/supabase";
import { applyPriceLimit, loadSearchSettings } from "@/lib/searchSettings";
import { useAuth } from "@/lib/auth";
import LoginPage from "@/components/LoginPage";
import AdminUsersPage from "@/components/AdminUsersPage";
import MessagesPage from "@/components/MessagesPage";
import CustomLoginPages from "@/components/CustomLoginPages";
import BarcodeScanner from "@/components/BarcodeScanner";
import ProductResults from "@/components/ProductResults";
import HistoryList from "@/components/HistoryList";
import ImageCapture from "@/components/ImageCapture";
import { MAX_PHOTO_DETAILS, MAX_PRODUCT_PHOTOS, preparePhotoSelection } from "@/components/PhotoFraming";
import PrintLabels from "@/components/PrintLabels";
import TrainingMaterials from "@/components/TrainingMaterials";
import SettingsPanel from "@/components/SettingsPanel";
import LabelQueue, { type QueueItem, type LabelGroup } from "@/components/LabelQueue";

const RecoveryPage = lazy(() => import("@/components/RecoveryPage"));

async function scanProductBarcodes(images: string[]) {
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.UPC_A, BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.ITF,
  ]]]);
  const reader = new BrowserMultiFormatReader(hints);
  const codes: string[] = [];
  for (const image of images) {
    try {
      const result = await reader.decodeFromImageUrl(image);
      if (result.getBarcodeFormat() !== BarcodeFormat.ITF || result.getText().length === 14) {
        codes.push(result.getText());
      }
    } catch {
      // A barcode is optional. The lookup can still read labels from the photos.
    }
  }
  return codes;
}

interface PhotoReading {
  photoEvidence?: unknown;
  photoQuery?: string;
  photoText?: string[];
}

function previousHighest(result: ProductResult | null, isRefresh: boolean, sourceKey: string) {
  if (!isRefresh || !result?.highestPriceSourceUrl || !(result.highestPrice > 0) ||
      (result.searchSourceKey && result.searchSourceKey !== sourceKey)) return;
  return { url: result.highestPriceSourceUrl, price: result.highestPrice };
}

function combinePhotoDetails(details: string, reading: PhotoReading) {
  const fields = [reading.photoQuery, ...(reading.photoText ?? []), ...details.split(" · ").map(part => part.trim())]
    .filter(Boolean) as string[];
  const unique: string[] = [];
  for (const field of fields) {
    if (!unique.some(previous => previous.toLowerCase().includes(field.toLowerCase()))) unique.push(field);
  }
  return unique.join(" · ").slice(0, MAX_PHOTO_DETAILS);
}

type QueryType = "model" | "barcode";
type Page = "home" | "search" | "labels" | "training" | "admin" | "messages" | "login-pages" | "recovery";

export default function App() {
  const { user, isAdmin, loading, signOut } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return <AuthenticatedApp isAdmin={isAdmin} userEmail={user.email || ""} username={null} onSignOut={signOut} />;
}

function AuthenticatedApp({ isAdmin, userEmail, username, onSignOut }: { isAdmin: boolean; userEmail: string; username: string | null; onSignOut: () => void }) {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [queryType, setQueryType] = useState<QueryType>("model");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedResult, setResult] = useState<ProductResult | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [showImageCapture, setShowImageCapture] = useState(false);
  const [draftPhotos, setDraftPhotos] = useState<string[]>([]);
  const [attachingPhotos, setAttachingPhotos] = useState(false);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [readablePhotoText, setReadablePhotoText] = useState<string[]>([]);
  const photoReading = useRef<{ photos: string[]; reading: PhotoReading; barcodes: string[] } | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<SearchRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const lastPhotoSearch = useRef<{ images: string[]; photoBarcodes: string[]; photoDetails: string } | null>(null);
  const [lastQuery, setLastQuery] = useState<{ query: string; type: QueryType } | null>(null);
  const [page, setPage] = useState<Page>(() => window.location.hash === "#recovery" ? "recovery" : "home");
  useEffect(() => {
    const update = () => { if (window.location.hash === "#recovery") setPage("recovery"); };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [labelProduct, setLabelProduct] = useState<ProductResult | null>(null);
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [searchSettings, setSearchSettings] = useState<Awaited<ReturnType<typeof loadSearchSettings>> | null>(null);
  const settingsRead = useRef(0);
  const result = savedResult && searchSettings ? applyPriceLimit(savedResult, searchSettings.priceLimit) : savedResult;
  const sourceSettingsChanged = Boolean(result && searchSettings && result.searchSourceKey !== searchSettings.sourceKey);
  const [labelGroups, setLabelGroups] = useState<LabelGroup[]>([]);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const fetchHistory = useCallback(async () => {
    const { data, error: fetchError } = await supabase
      .from("searches")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (!fetchError && data) setHistory(data as SearchRecord[]);
  }, []);

  const fetchSettings = useCallback(async () => {
    const read = ++settingsRead.current;
    const settings = await loadSearchSettings();
    if (read === settingsRead.current) setSearchSettings(settings);
    return settings;
  }, []);

  const reloadSettings = useCallback(() => {
    void fetchSettings().catch(() => {});
  }, [fetchSettings]);

  useEffect(() => {
    reloadSettings();
    window.addEventListener("focus", reloadSettings);
    return () => window.removeEventListener("focus", reloadSettings);
  }, [reloadSettings]);

  const fetchUnreadMessages = useCallback(async () => {
    const { count } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", user?.id || "")
      .is("read_at", null);
    setUnreadMessages(count || 0);
  }, [user]);

  useEffect(() => {
    fetchHistory();
    fetchUnreadMessages();
  }, [fetchHistory, fetchUnreadMessages]);

  const handleSearch = async (searchQuery: string, type: QueryType, isRefresh = false) => {
    if (!searchQuery.trim()) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    if (!isRefresh) setResult(null);
    try {
      const { customSites, priceLimit, sourceKey } = await fetchSettings();
      const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/product-lookup`;
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ query: searchQuery, queryType: type, customSites, priceLimit, previousHighest: previousHighest(result, isRefresh, sourceKey) }),
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        if (response.status === 404) throw new Error(errBody.error || "The exact product could not be verified. Try adding the brand or model number.");
        throw new Error(errBody.error || `Request failed (${response.status})`);
      }
      const data = await response.json() as ProductResult & { error?: string };
      if (data.error) throw new Error(data.error);
      data.searchSourceKey = sourceKey;
      data.lookupQuery = searchQuery;
      setResult(data);
      lastPhotoSearch.current = null;
      setLastQuery({ query: searchQuery, type });
      await supabase.from("searches").insert({ query: searchQuery, query_type: type, result: data });
      fetchHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const readPhotoText = async (images: string[]): Promise<PhotoReading> => {
    if (photoReading.current?.photos === images) return photoReading.current.reading;
    setReadingPhotos(true);
    try {
      const barcodes = await scanProductBarcodes(images);
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/product-lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ photoAction: "read", images, photoBarcodes: barcodes }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error("Photo text couldn't be read yet. You can still search using these photos.");
      const reading = await response.json() as PhotoReading;
      photoReading.current = { photos: images, reading, barcodes };
      setReadablePhotoText(reading.photoText ?? []);
      return reading;
    } finally {
      setReadingPhotos(false);
    }
  };

  const leavePhotoView = async (images: string[], details: string) => {
    setShowImageCapture(false);
    if (!images.length) return;
    setAttachmentError("");
    try {
      const reading = await readPhotoText(images);
      setQuery(current => combinePhotoDetails(current || details, reading));
      setQueryType("model");
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : "Photo text couldn't be read yet.");
    }
  };

  const handleImageSearch = async (images: string[], details: string, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    try {
      const { customSites, priceLimit, sourceKey } = await fetchSettings();
      const photoDetails = details.trim().slice(0, MAX_PHOTO_DETAILS);
      const reading = photoReading.current?.photos === images ? photoReading.current : null;
      const photoBarcodes = isRefresh && lastPhotoSearch.current
        ? lastPhotoSearch.current.photoBarcodes
        : reading?.barcodes ?? await scanProductBarcodes(images);
      const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/product-lookup`;
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ images, photoBarcodes, photoDetails, photoEvidence: reading?.reading.photoEvidence, customSites, priceLimit, previousHighest: previousHighest(result, isRefresh, sourceKey) }),
        signal: AbortSignal.timeout(140_000),
      });
      const data = await response.json().catch(() => null) as (ProductResult & { error?: string }) | null;
      if (!response.ok || !data || data.error) {
        throw new Error(data?.error || "Couldn't finish the photo search. Try again.");
      }
      setShowImageCapture(false);
      data.searchSourceKey = sourceKey;
      data.lookupQuery = combinePhotoDetails(photoDetails, data) || data.photoQuery;
      setResult(data);
      lastPhotoSearch.current = { images, photoBarcodes, photoDetails };
      if (!isRefresh && data.photoQuery) {
        setQuery(current => combinePhotoDetails(current, data));
        setQueryType("model");
        setReadablePhotoText(data.photoText ?? []);
      }
      setLastQuery(null);
      await supabase.from("searches").insert({ query: "[Photo] " + data.title, query_type: "image", result: data });
      fetchHistory();
    } catch (error) {
      if (!isRefresh) throw error;
      setError(error instanceof Error ? error.message : "Couldn't refresh the photo search.");
    } finally {
      if (isRefresh) setRefreshing(false);
    }
  };

  const attachImages = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || attachingPhotos || readingPhotos || loading) return;
    setAttachingPhotos(true);
    setAttachmentError("");
    try {
      const selected = await preparePhotoSelection(files, draftPhotos.length);
      setDraftPhotos(previous => [...previous, ...selected.photos].slice(0, MAX_PRODUCT_PHOTOS));
      setAttachmentError(selected.error);
    } finally {
      setAttachingPhotos(false);
    }
  };

  const submitCombinedSearch = async (details: string, images = draftPhotos) => {
    setShowImageCapture(false);
    setLoading(true);
    setError(null);
    setAttachmentError("");
    try {
      try {
        setQuery(combinePhotoDetails(details, await readPhotoText(images)));
        setQueryType("model");
      } catch {
        // The lookup can still identify photos if the separate text read fails.
      }
      await handleImageSearch(images, details);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn't finish the photo search.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || refreshing || attachingPhotos || readingPhotos) return;
    if (draftPhotos.length) void submitCombinedSearch(query);
    else void handleSearch(query, queryType);
  };
  const handleRefresh = () => {
    if (refreshing || loading) return;
    const previous = lastPhotoSearch.current;
    if (previous) void handleImageSearch(previous.images, previous.photoDetails, true);
    else if (lastQuery) void handleSearch(lastQuery.query, lastQuery.type, true);
    else if (result?.photoMatch) setShowImageCapture(true);
  };
  const handleBarcodeDetected = (code: string) => {
    setShowScanner(false);
    setQuery(code);
    setQueryType("barcode");
    if (draftPhotos.length) void submitCombinedSearch(code);
    else void handleSearch(code, "barcode");
  };
  const handleSelectHistory = (record: SearchRecord) => {
    setShowHistory(false);
    setDraftPhotos([]);
    photoReading.current = null;
    setReadablePhotoText([]);
    setAttachmentError("");
    const historyQuery = record.query_type === "image"
      ? record.result?.lookupQuery || record.result?.photoQuery || record.query.replace(/^\[Photo\]\s*/i, "")
      : record.query;
    setQuery(historyQuery);
    const type = record.query_type === "barcode" ? "barcode" : "model";
    setQueryType(type);
    lastPhotoSearch.current = null;
    setLastQuery(record.query_type === "image" && record.result?.photoMatch !== "exact"
      ? null : { query: historyQuery, type });
    setResult(record.result);
  };
  const handleDeleteHistory = async (id: string) => { await supabase.from("searches").delete().eq("id", id); setHistory((prev) => prev.filter((r) => r.id !== id)); };
  const handlePrintLabel = (product: ProductResult) => { setLabelProduct(product); setPage("labels"); };

  const navItems: Array<{ key: Page; label: string; icon: typeof Home; adminOnly?: boolean; badge?: number }> = [
    { key: "home", label: "Home", icon: Home },
    { key: "search", label: "Search", icon: Search },
    { key: "labels", label: "Labels", icon: Tag },
    { key: "training", label: "Training", icon: BookOpen },
    { key: "recovery", label: "Recovery", icon: Usb },
    { key: "messages", label: "Messages", icon: MessageSquare, badge: unreadMessages },
    ...(isAdmin ? [
      { key: "admin" as Page, label: "Users", icon: Users, adminOnly: true },
      { key: "login-pages" as Page, label: "Login Pages", icon: LayoutTemplate, adminOnly: true },
    ] : []),
  ];

  const [pageRevision, setPageRevision] = useState(0);
  const handleNavigate = (p: Page) => {
    window.history.replaceState(null, "", p === "recovery" ? "#recovery" : window.location.pathname + window.location.search);
    setPage(p);
    setPageRevision((previous) => previous + 1);
    setShowMobileMenu(false);
    setShowHistory(false);
    setShowUserMenu(false);
    fetchHistory();
    reloadSettings();
    fetchUnreadMessages();
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-emerald-50/30 to-teal-50/40">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-gray-200/60 bg-white/70 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
          <div className="relative flex min-w-0 items-center justify-between gap-4">
            {/* Logo */}
            <button onClick={() => handleNavigate("home")} className="flex h-10 w-10 shrink-0 items-center justify-center" aria-label="Go to home">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-lg shadow-emerald-500/20">
                <PackageSearch className="h-5 w-5 text-white" />
              </div>
            </button>
            <div className="pointer-events-none absolute left-1/2 max-w-[calc(100%-8rem)] -translate-x-1/2 text-center">
              <h1 className="truncate text-sm font-extrabold leading-tight tracking-tight text-gray-900 sm:text-base">Elite Item Listing</h1>
              <p className="truncate text-[11px] text-gray-500">{isAdmin ? "Admin Dashboard" : "Identify, price & list"}</p>
            </div>

            {/* Mobile menu button */}
            <div className="flex shrink-0 items-center gap-2">
              {unreadMessages > 0 && (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">{unreadMessages}</span>
              )}
              <button onClick={() => setShowMobileMenu(!showMobileMenu)}
                className="rounded-lg bg-gray-100 p-2 text-gray-600 transition hover:bg-gray-200" aria-label={showMobileMenu ? "Close navigation" : "Open navigation"} aria-expanded={showMobileMenu}>
                {showMobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {/* Organized navigation drawer on all screen sizes */}
          {showMobileMenu && (
            <div className="mt-3 border-t border-gray-100 pt-3" role="navigation" aria-label="Main navigation">
              <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Navigation</p>
              {navItems.filter((item) => !item.adminOnly).map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.key} onClick={() => handleNavigate(item.key)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      page === item.key ? "bg-emerald-50 text-emerald-700" : "text-gray-600 hover:bg-gray-100"
                    }`}>
                    <Icon className="h-4 w-4" />
                    {item.label}
                    {item.badge ? <span className="ml-auto flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">{item.badge}</span> : null}
                  </button>
                );
              })}
              {isAdmin && <>
                <p className="mt-3 border-t border-gray-100 px-3 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Administration</p>
                {navItems.filter((item) => item.adminOnly).map((item) => {
                  const Icon = item.icon;
                  return <button key={item.key} onClick={() => handleNavigate(item.key)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition ${page === item.key ? "bg-emerald-50 text-emerald-700" : "text-gray-600 hover:bg-gray-100"}`}><Icon className="h-4 w-4" />{item.label}</button>;
                })}
              </>}
              <p className="mt-3 border-t border-gray-100 px-3 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Tools & account</p>
              <a href={import.meta.env.BASE_URL + "whatnot/"}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100">
                <Download className="h-4 w-4" /> Whatnot Browser Agent
              </a>
              <button onClick={() => { setShowMobileMenu(false); setShowSettings(true); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100">
                <SettingsIcon className="h-4 w-4" /> Settings
              </button>
              <button onClick={() => { setShowMobileMenu(false); setShowHistory(!showHistory); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100">
                <HistoryIcon className="h-4 w-4" /> History
                {history.length > 0 && <span className="ml-auto flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">{history.length}</span>}
              </button>
              <div className="border-t border-gray-100 pt-2">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold text-gray-900">{username || userEmail}</p>
                  <p className="text-xs text-gray-400">{isAdmin ? "Administrator" : "Standard user"}</p>
                </div>
                <button onClick={() => { setShowMobileMenu(false); onSignOut(); }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50">
                  <LogOut className="h-4 w-4" /> Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      <main key={`${page}-${pageRevision}`} className="mx-auto max-w-6xl px-4 py-6">
        {page === "home" ? (
          <HomePage historyCount={history.length} onNavigate={handleNavigate} onOpenHistory={() => { setPage("search"); setShowHistory(true); }} unreadMessages={unreadMessages} />
        ) : page === "recovery" ? (
          <Suspense fallback={<div className="flex items-center gap-2 p-8 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading Recovery Studio…</div>}><RecoveryPage /></Suspense>
        ) : page === "admin" ? (
          isAdmin ? <AdminUsersPage onClose={() => setPage("home")} /> : <HomePage historyCount={history.length} onNavigate={handleNavigate} onOpenHistory={() => { setPage("search"); setShowHistory(true); }} unreadMessages={unreadMessages} />
        ) : page === "messages" ? (
          <MessagesPage isAdmin={isAdmin} onClose={() => setPage("home")} />
        ) : page === "login-pages" ? (
          isAdmin ? <CustomLoginPages onClose={() => setPage("home")} /> : <HomePage historyCount={history.length} onNavigate={handleNavigate} onOpenHistory={() => { setPage("search"); setShowHistory(true); }} unreadMessages={unreadMessages} />
        ) : page === "labels" ? (
          <div className="space-y-4">
            <PrintLabels productResult={labelProduct} onClose={() => setPage("home")} />
            <LabelQueue items={queueItems} onAdd={(item) => setQueueItems((prev) => [...prev, item])} onRemove={(id) => setQueueItems((prev) => prev.filter((i) => i.id !== id))} onClear={() => setQueueItems([])} onMoveItem={(id, groupId) => setQueueItems((prev) => prev.map((i) => (i.id === id ? { ...i, groupId } : i)))} widthIn={2.25} heightIn={1.25} groups={labelGroups} onAddGroup={(name) => setLabelGroups((prev) => [...prev, { id: `group-${Date.now()}`, name }])} onRenameGroup={(id, name) => setLabelGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name } : g)))} onDeleteGroup={(id) => { setLabelGroups((prev) => prev.filter((g) => g.id !== id)); setQueueItems((prev) => prev.map((i) => (i.groupId === id ? { ...i, groupId: undefined } : i))); }} />
          </div>
        ) : page === "training" ? (
          <TrainingMaterials isAdmin={isAdmin} />
        ) : (
        <>
        {/* Search card */}
        <div className="rounded-2xl border border-gray-200/80 bg-white/90 p-4 shadow-lg shadow-gray-200/50 backdrop-blur-sm sm:p-5">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} disabled={loading || readingPhotos}
                  placeholder={queryType === "model" ? "Enter product details or model number…" : "Enter or scan barcode…"}
                  aria-label="Product search details"
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-10 pr-4 text-sm text-gray-800 placeholder-gray-400 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-2 focus:ring-emerald-100" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => photoInputRef.current?.click()}
                  disabled={loading || attachingPhotos || readingPhotos || draftPhotos.length >= MAX_PRODUCT_PHOTOS}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50 sm:flex-none">
                  <ImagePlus className="h-4 w-4" /> {attachingPhotos ? "Adding…" : "Attach Images"}
                </button>
                <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={attachImages} />
                <button type="button" disabled={loading || attachingPhotos || readingPhotos} onClick={() => setShowImageCapture(true)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 sm:flex-none"
                  title="Take photos and add product details">
                  <Camera className="h-4 w-4" /><span>Photo</span>
                </button>
                <button type="button" disabled={loading || attachingPhotos || readingPhotos} onClick={() => setShowScanner(true)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 sm:flex-none"
                  title="Scan barcode">
                  <ScanLine className="h-4 w-4" /><span>Scan</span>
                </button>
              </div>
            </div>
            {draftPhotos.length > 0 && (
              <div aria-label="Attached product photos">
                <p className="mb-2 text-xs font-medium text-gray-600" aria-live="polite">
                  {draftPhotos.length} / {MAX_PRODUCT_PHOTOS} photos attached. Search will use the photos and your text together.
                </p>
                <ul className="flex flex-wrap gap-2">
                  {draftPhotos.map((photo, index) => (
                    <li key={index} className="relative h-16 w-16 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                      <img src={photo} alt={`Attached product photo ${index + 1}`} className="h-full w-full object-contain" />
                      <a href={photo} download={`product-photo-${index + 1}.jpg`}
                        aria-label={`Download photo ${index + 1}`} className="absolute bottom-0 left-0 rounded-tr-md bg-gray-900/80 p-1 text-white">
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <button type="button" disabled={loading || readingPhotos} aria-label={`Remove attached photo ${index + 1}`}
                        onClick={() => {
                          setDraftPhotos(previous => previous.filter((_, i) => i !== index));
                          photoReading.current = null;
                          setReadablePhotoText([]);
                        }}
                        className="absolute right-0 top-0 rounded-bl-md bg-gray-900/80 p-1 text-white">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {readingPhotos && <p role="status" className="flex items-center gap-2 text-xs text-gray-600">
              <Loader2 className="h-4 w-4 animate-spin" /> Reading product text from your photos…
            </p>}
            {readablePhotoText.length > 0 && draftPhotos.length > 0 && (
              <details className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700">
                <summary className="cursor-pointer font-medium">Text read from photos</summary>
                <ul className="mt-2 space-y-1">{readablePhotoText.map(line => <li key={line}>{line}</li>)}</ul>
              </details>
            )}
            {attachmentError && <p role="alert" className="text-sm text-red-700">{attachmentError}</p>}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button type="button" onClick={() => setQueryType("model")}
                className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${queryType === "model" ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" : "bg-gray-50 text-gray-500 hover:bg-gray-100"}`}>
                Model Number
              </button>
              <button type="button" onClick={() => setQueryType("barcode")}
                className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${queryType === "barcode" ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" : "bg-gray-50 text-gray-500 hover:bg-gray-100"}`}>
                Barcode
              </button>
              <button type="submit" disabled={loading || attachingPhotos || readingPhotos || (!query.trim() && !draftPhotos.length)}
                className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Search
              </button>
            </div>
          </form>
        </div>

        {showHistory && (
          <div className="mt-4 rounded-2xl border border-gray-200/80 bg-white/90 p-4 shadow-lg shadow-gray-200/50 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-700">Search History</h2>
              <button onClick={() => setShowHistory(false)} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100"><X className="h-4 w-4" /></button>
            </div>
            <HistoryList records={history} onSelect={handleSelectHistory} onDelete={handleDeleteHistory} />
          </div>
        )}

        {loading && (
          <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-gray-200/80 bg-white/90 py-20 shadow-lg shadow-gray-200/50">
            <Loader2 className="h-10 w-10 animate-spin text-emerald-500" />
            <p className="mt-4 text-sm font-medium text-gray-600">Searching the web for your product...</p>
            <p className="mt-1 text-xs text-gray-400">Live web search can take 15-30 seconds</p>
          </div>
        )}

        {error && !loading && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
            <div>
              <p className="text-sm font-medium text-red-800">Search failed</p>
              <p className="mt-0.5 text-sm text-red-600">{error}</p>
            </div>
          </div>
        )}

        {result && !loading && (
          <div className="mt-6">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">Product Details</h2>
            {sourceSettingsChanged ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm text-amber-900">Refresh this result to use the current saved search sources.</p>
                <button type="button" onClick={handleRefresh} disabled={refreshing}
                  className="mt-2 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-amber-900 disabled:opacity-50">
                  {refreshing ? "Refreshing…" : "Refresh Search"}
                </button>
              </div>
            ) : <ProductResults result={result} listingPhotos={lastPhotoSearch.current?.images} onRefresh={handleRefresh} refreshing={refreshing} onPrintLabel={handlePrintLabel} />}
          </div>
        )}

        {!result && !loading && !error && (
          <div className="mt-12 flex flex-col items-center justify-center text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-100 to-teal-100 shadow-lg shadow-emerald-100/50">
              <PackageSearch className="h-10 w-10 text-emerald-400" />
            </div>
            <p className="mt-4 text-sm font-semibold text-gray-600">Enter a model number, type detailed info, scan a barcode, or take a photo to begin</p>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-gray-400">The AI will search the web, find the exact product, and calculate your listing price automatically</p>
          </div>
        )}
        </>
        )}
      </main>

      {showScanner && <BarcodeScanner onDetected={handleBarcodeDetected} onClose={() => setShowScanner(false)} />}
      {showImageCapture && <ImageCapture
        photos={draftPhotos}
        setPhotos={setDraftPhotos}
        details={query}
        onDetailsChange={setQuery}
        onCapture={(images, details) => submitCombinedSearch(details, images)}
        onClose={() => void leavePhotoView(draftPhotos, query)}
      />}
      {showSettings && <SettingsPanel onSaved={reloadSettings} onClose={() => { setShowSettings(false); reloadSettings(); }} />}
    </div>
  );
}

function HomePage({ historyCount, onNavigate, onOpenHistory, unreadMessages }: {
  historyCount: number; onNavigate: (page: Page) => void; onOpenHistory: () => void; unreadMessages: number;
}) {
  const [stats, setStats] = useState({ courses: 0, materials: 0, bestScore: null as number | null });

  useEffect(() => {
    (async () => {
      const [matRes, courseRes, attemptRes] = await Promise.all([
        supabase.from("training_materials").select("id", { count: "exact", head: true }),
        supabase.from("training_courses").select("id", { count: "exact", head: true }),
        supabase.from("quiz_attempts").select("score").order("score", { ascending: false }).limit(1),
      ]);
      setStats({ materials: matRes.count || 0, courses: courseRes.count || 0, bestScore: attemptRes.data && attemptRes.data.length > 0 ? (attemptRes.data[0] as { score: number }).score : null });
    })();
  }, []);

  const features = [
    { title: "Recovery Studio", desc: "Pair a computer, identify its hardware, and prepare a verified recovery toolkit", icon: Usb, gradient: "from-slate-700 to-emerald-800", onClick: () => onNavigate("recovery") },
    { title: "Product Search", desc: "Identify, price, and list items using model numbers, barcodes, or photos", icon: Search, gradient: "from-emerald-500 to-teal-600", onClick: () => onNavigate("search") },
    { title: "Labels & Printing", desc: "Design and print custom price labels with templates and groups", icon: Tag, gradient: "from-blue-500 to-cyan-600", onClick: () => onNavigate("labels") },
    { title: "Training & Courses", desc: "Upload materials, build courses, and take quizzes with pass/fail scoring", icon: BookOpen, gradient: "from-amber-500 to-orange-600", onClick: () => onNavigate("training") },
    { title: "Messages", desc: "Send and receive messages with image attachments", icon: MessageSquare, gradient: "from-rose-500 to-pink-600", onClick: () => onNavigate("messages") },
  ];

  const statCards = [
    { label: "Searches", value: historyCount, icon: TrendingUp, color: "text-emerald-600" },
    { label: "Training Materials", value: stats.materials, icon: FileText, color: "text-blue-600" },
    { label: "Courses", value: stats.courses, icon: BookOpen, color: "text-amber-600" },
    { label: "Unread Messages", value: unreadMessages, icon: MessageSquare, color: "text-rose-600" },
  ];

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-gradient-to-br from-gray-900 via-gray-800 to-emerald-900 p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 sm:h-14 sm:w-14">
            <PackageSearch className="h-6 w-6 text-white sm:h-7 sm:w-7" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white sm:text-xl">Welcome back</h1>
            <p className="mt-0.5 text-sm text-gray-300">Identify, price, and list your products with AI-powered tools</p>
          </div>
        </div>
      </div>

      <a href={import.meta.env.BASE_URL + "whatnot/"}
        className="flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-white px-4 py-3 shadow-sm transition hover:border-emerald-400 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Download className="h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <p className="text-sm font-semibold text-gray-900">Whatnot Browser Agent</p>
            <p className="text-xs text-gray-600">Download the Chrome or Edge helper and set up automatic listing drafts.</p>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-emerald-700" />
      </a>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-xl border border-gray-200/80 bg-white/90 p-3 shadow-sm sm:p-4">
              <Icon className={`h-5 w-5 ${stat.color}`} />
              <p className="mt-2 text-xl font-bold text-gray-900 sm:text-2xl">{stat.value}</p>
              <p className="text-xs text-gray-400">{stat.label}</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {features.map((feature) => {
          const Icon = feature.icon;
          return (
            <button key={feature.title} onClick={feature.onClick}
              className="group relative overflow-hidden rounded-2xl border border-gray-200/80 bg-white/90 p-5 text-left shadow-lg shadow-gray-200/40 transition hover:shadow-xl hover:-translate-y-0.5 sm:p-6">
              <div className={`flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br ${feature.gradient} shadow-lg`}>
                <Icon className="h-6 w-6 text-white" />
              </div>
              <h3 className="mt-4 text-base font-bold text-gray-900">{feature.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-gray-500">{feature.desc}</p>
              <div className="mt-4 flex items-center gap-1 text-sm font-medium text-emerald-600 opacity-0 transition group-hover:opacity-100">
                Open <ArrowRight className="h-4 w-4" />
              </div>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-gray-200/80 bg-white/90 p-5 shadow-lg shadow-gray-200/40 sm:p-6">
        <h3 className="text-sm font-bold text-gray-900">Quick Actions</h3>
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={() => onNavigate("search")} className="flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800">
            <Search className="h-4 w-4" /> Search a Product
          </button>
          <button onClick={() => onNavigate("labels")} className="flex items-center gap-2 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50">
            <Tag className="h-4 w-4" /> Print Labels
          </button>
          <button onClick={() => onNavigate("training")} className="flex items-center gap-2 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50">
            <BookOpen className="h-4 w-4" /> View Training
          </button>
          {historyCount > 0 && (
            <button onClick={onOpenHistory} className="flex items-center gap-2 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50">
              <HistoryIcon className="h-4 w-4" /> History ({historyCount})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
