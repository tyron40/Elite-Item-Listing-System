(async () => {
  // The service worker only returns data to the Whatnot tab opened for this transfer.
  let draft = null;
  for (let attempt = 0; attempt < 8 && !draft; attempt++) {
    const response = await chrome.runtime.sendMessage({ type: "ELITE_GET_WHATNOT_DRAFT" }).catch(() => null);
    draft = response?.draft;
    if (!draft && attempt < 7) await new Promise(resolve => setTimeout(resolve, 300));
  }
  if (!draft || document.getElementById("elite-whatnot-helper")) return;

  const host = document.createElement("div");
  host.id = "elite-whatnot-helper";
  host.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;width:min(360px,calc(100vw - 32px));";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    aside { font: 14px system-ui,sans-serif; background:white; color:#111827; border:1px solid #d1d5db;
      padding:16px; border-radius:14px; box-shadow:0 6px 30px #0002; max-height:55vh; overflow:auto; }
    h2 { margin:0 0 8px; font-size:16px; } p { margin:8px 0; } button,a { font:inherit; cursor:pointer; }
    button { border:1px solid #d1d5db; border-radius:8px; background:#f9fafb; color:#111827; padding:6px 9px; }
    button.primary { background:#047857; border-color:#047857; color:white; font-weight:600; }
    .actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; align-items:center; }
    ul { margin:8px 0; padding-left:19px; } summary { cursor:pointer; }
    a { color:#047857; } strong { display:block; overflow-wrap:anywhere; }
    :focus-visible { outline:2px solid #047857; outline-offset:2px; }
  `;
  shadow.append(style);
  const panel = document.createElement("aside");
  panel.setAttribute("aria-label", "Elite Whatnot draft helper");
  const heading = document.createElement("h2");
  heading.textContent = "Elite Whatnot draft";
  const title = document.createElement("strong");
  title.textContent = draft.title;
  const instructions = document.createElement("p");
  instructions.textContent = "Opening and filling the Create Product form. Review any fields the helper cannot confirm.";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const fields = document.createElement("ul");
  const actions = document.createElement("div");
  actions.className = "actions";

  function button(label, onClick, className) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    if (className) element.className = className;
    element.addEventListener("click", onClick);
    return element;
  }

  let running = false;
  let photosSent = false;
  let bidFilled = false;
  const retry = button("Continue filling", () => void run(), "primary");

  const run = async () => {
    if (running) return;
    running = true;
    retry.disabled = true;
    status.textContent = "Preparing your Whatnot draft…";
    fields.replaceChildren();
    try {
      const outcome = await EliteWhatnotForm.fillAndSave({
        ...draft, photos: photosSent ? [] : draft.photos, saveDraft: !photosSent && draft.saveDraft,
        replaceStartingBid: !bidFilled,
      });
      if (!outcome) {
        status.textContent = "Open Create Product in Whatnot to continue.";
        return;
      }
      if (photosSent && outcome.states.Photos) outcome.states.Photos = "already sent to uploader";
      else if (outcome.states.Photos?.includes("sent to uploader")) photosSent = true;
      if (draft.saleFormat === "Auction" && outcome.states.Price === "filled") bidFilled = true;
      for (const [field, result] of Object.entries(outcome.states)) {
        const row = document.createElement("li");
        row.textContent = `${field} — ${result}`;
        fields.append(row);
      }
      status.textContent = outcome.reason;
    } catch {
      status.textContent = "Some Whatnot controls could not be filled. Review the form or use the copy options.";
    } finally {
      running = false;
      retry.disabled = false;
    }
  };

  actions.append(retry, button("Dismiss", async () => {
    if (running) return;
    await chrome.runtime.sendMessage({ type: "ELITE_DISMISS_WHATNOT_DRAFT" }).catch(() => {});
    host.remove();
  }));

  const manual = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Copy fields or download photos";
  manual.append(summary);
  const manualActions = document.createElement("div");
  manualActions.className = "actions";
  const copy = (label, value) => button(label, async () => {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = `${label.replace("Copy ", "")} copied.`;
    } catch {
      status.textContent = "Clipboard access is unavailable. You can select and copy the text below.";
      const text = document.createElement("p");
      text.textContent = value;
      manual.append(text);
    }
  });

  manualActions.append(copy("Copy title", draft.title));
  if (draft.description) manualActions.append(copy("Copy description", draft.description));
  if (draft.price) manualActions.append(copy(draft.saleFormat === "Auction" ? "Copy starting bid" : "Copy price", draft.price));
  if (draft.fullResults) manualActions.append(copy("Copy full results", draft.fullResults));
  manual.append(manualActions);
  if (draft.photos.length) {
    const downloads = document.createElement("div");
    downloads.className = "actions";
    draft.photos.forEach((photo, index) => {
      const anchor = document.createElement("a");
      anchor.href = photo;
      anchor.download = `elite-product-${index + 1}.${photo.startsWith("data:image/png") ? "png" : photo.startsWith("data:image/webp") ? "webp" : "jpg"}`;
      anchor.textContent = `Photo ${index + 1}`;
      downloads.append(anchor);
    });
    manual.append(downloads);
  }

  panel.append(heading, title, instructions, actions, status, fields, manual);
  shadow.append(panel);
  document.body.append(host);
  void run();
})();
