const allowedTypes = new Set(["ELITE_WHATNOT_PING", "ELITE_REQUEST_WHATNOT_DRAFT"]);

window.addEventListener("message", event => {
  const { type, requestId, draft } = event.data || {};
  if (event.source !== window || event.origin !== location.origin ||
      !allowedTypes.has(type) || typeof requestId !== "string") return;

  const version = chrome.runtime.getManifest().version;
  if (type === "ELITE_WHATNOT_PING") {
    window.postMessage({ type: "ELITE_WHATNOT_READY", requestId, version }, location.origin);
    return;
  }

  // The page sends this after the user clicks its transfer button. The
  // posted message may arrive after Chrome clears transient activation.
  chrome.runtime.sendMessage({ type: "ELITE_OPEN_WHATNOT_DRAFT", draft })
    .then(result => {
      window.postMessage({
        type: "ELITE_WHATNOT_DRAFT_RESULT",
        requestId,
        ok: result?.ok === true,
        error: result?.error,
      }, location.origin);
    })
    .catch(() => {
      window.postMessage({
        type: "ELITE_WHATNOT_DRAFT_RESULT", requestId, ok: false,
        error: "Reload the Elite page after installing or updating the helper.",
      }, location.origin);
    });
});
