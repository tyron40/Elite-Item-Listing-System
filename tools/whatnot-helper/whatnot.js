(async () => {
  // The service worker only returns data to the Whatnot tab opened for this transfer.
  const response = await chrome.runtime.sendMessage({ type: "ELITE_GET_WHATNOT_DRAFT" }).catch(() => null);
  const draft = response?.draft;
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
  instructions.textContent = "Open Create Product and choose your category and sale format. Then fill the visible listing fields.";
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

  let photosSent = false;
  actions.append(button("Fill from Elite", () => {
    const filled = EliteWhatnotForm.fill({ ...draft, photos: photosSent ? [] : draft.photos });
    fields.replaceChildren();
    if (!filled) {
      status.textContent = "Open Whatnot’s Create Product form before filling.";
      return;
    }
    if (photosSent) filled.Photos = "already sent to uploader";
    else if (filled.Photos.includes("sent to uploader")) photosSent = true;
    for (const [field, outcome] of Object.entries(filled)) {
      const row = document.createElement("li");
      row.textContent = `${field} — ${outcome}`;
      fields.append(row);
    }
    status.textContent = "Review the fields and confirm condition, quantity, and shipping details in Whatnot.";
  }, "primary"), button("Dismiss", async () => {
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
  if (draft.price) manualActions.append(copy("Copy price", draft.price));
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
})();
