window.addEventListener("message", event => {
  if (event.source !== window || event.origin !== location.origin ||
      event.data?.type !== "ELITE_REQUEST_WHATNOT_DRAFT" ||
      typeof event.data.requestId !== "string" || !navigator.userActivation.isActive) return;
  const { requestId, draft } = event.data;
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
