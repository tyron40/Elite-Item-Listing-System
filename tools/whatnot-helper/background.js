const ELITE_ORIGIN = "https://eliteitemlisting.pages.dev";
const INVENTORY_URL = "https://www.whatnot.com/dashboard/inventory";
const DRAFT_KEY = "eliteWhatnotDraft";
const DRAFT_LIFETIME = 30 * 60 * 1000;
let opening = false;

function senderUrl(sender) {
  try {
    return new URL(sender.url);
  } catch {
    return null;
  }
}

function normalizeDraft(draft) {
  if (!draft || typeof draft.title !== "string" || !draft.title.trim()) {
    throw new Error("The Elite result does not have a product title.");
  }
  const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
  return {
    id: crypto.randomUUID(),
    category: text(draft.category, 100),
    condition: text(draft.condition, 80),
    shipping: text(draft.shipping, 120),
    quantity: Number.isInteger(draft.quantity) && draft.quantity >= 1 && draft.quantity <= 9999
      ? String(draft.quantity) : "",
    saleFormat: ["Buy It Now", "Auction"].includes(draft.saleFormat) ? draft.saleFormat : "",
    saveDraft: draft.saveDraft === true,
    title: draft.title.trim().slice(0, 250),
    description: typeof draft.description === "string" ? draft.description.trim().slice(0, 4000) : "",
    price: typeof draft.price === "number" && Number.isFinite(draft.price) && draft.price > 0
      ? draft.price.toFixed(2)
      : "",
    photos: (Array.isArray(draft.photos) ? draft.photos : []).slice(0, 6).filter(photo =>
      typeof photo === "string" && photo.length <= 750_000 &&
      /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo)),
  };
}

async function openDraft(draftInput) {
  if (opening) throw new Error("A draft is already opening.");
  const draft = normalizeDraft(draftInput);
  opening = true;
  try {
    // Open a blank tab first so the pending draft is available before the seller page loads.
    const tab = await chrome.tabs.create({ url: "about:blank", active: true });
    try {
      if (typeof tab.id !== "number") throw new Error("Whatnot's tab could not be opened.");
      await chrome.storage.session.set({ [DRAFT_KEY]: { tabId: tab.id, expires: Date.now() + DRAFT_LIFETIME, draft } });
      await chrome.tabs.update(tab.id, { url: INVENTORY_URL });
      return { ok: true };
    } catch (error) {
      if (typeof tab.id === "number") await chrome.tabs.remove(tab.id).catch(() => {});
      throw error;
    }
  } finally {
    opening = false;
  }
}

async function activeDraft(tabId) {
  const values = await chrome.storage.session.get(DRAFT_KEY);
  const pending = values[DRAFT_KEY];
  if (!pending) return null;
  if (Date.now() >= pending.expires) {
    await chrome.storage.session.remove(DRAFT_KEY);
    return null;
  }
  return pending.tabId === tabId ? pending.draft : null;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.frameId !== 0) return false;
  const url = senderUrl(sender);
  if (message?.type === "ELITE_OPEN_WHATNOT_DRAFT" && url?.origin === ELITE_ORIGIN) {
    openDraft(message.draft).then(respond, error => respond({ ok: false, error: error.message }));
    return true;
  }
  if (url?.protocol !== "https:" || !["www.whatnot.com", "whatnot.com"].includes(url.hostname) ||
      !url.pathname.startsWith("/dashboard/")) return false;
  if (message?.type === "ELITE_GET_WHATNOT_DRAFT") {
    activeDraft(sender.tab?.id).then(draft => respond({ draft }), () => respond({ draft: null }));
    return true;
  }
  if (message?.type === "ELITE_DISMISS_WHATNOT_DRAFT") {
    activeDraft(sender.tab?.id)
      .then(draft => draft ? chrome.storage.session.remove(DRAFT_KEY) : undefined)
      .then(() => respond({ ok: true }), () => respond({ ok: false }));
    return true;
  }
  return false;
});

chrome.tabs.onRemoved.addListener(tabId => {
  void activeDraft(tabId).then(draft => {
    if (draft) return chrome.storage.session.remove(DRAFT_KEY);
  }).catch(() => {});
});
