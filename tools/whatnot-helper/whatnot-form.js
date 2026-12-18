(() => {
  const normalize = value => (value || "").trim()
    .replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .replace(/[()*:_$-]+/g, " ").replace(/\b(required|optional|usd)\b/g, "").replace(/\s+/g, " ").trim();

  function visible(element) {
    return element.getClientRects().length > 0 && !element.closest("[hidden],[aria-hidden='true'],[inert]") &&
      getComputedStyle(element).visibility !== "hidden";
  }

  function fieldNames(field) {
    const referenced = (field.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || "").join(" ");
    return [
      field.getAttribute("aria-label"), referenced, ...Array.from(field.labels || [], label => label.textContent),
      field.getAttribute("placeholder"), field.name, field.id,
    ].map(normalize).filter(Boolean);
  }

  function field(scope, names) {
    const matches = Array.from(scope.querySelectorAll("input, textarea, [contenteditable='true'][role='textbox']"))
      .filter(input => (!("type" in input) || ["text", "search", "number", "textarea"].includes(input.type)) &&
        !input.disabled && !input.readOnly && visible(input) && fieldNames(input).some(name => names.includes(name)));
    return matches.length === 1 ? matches[0] : null;
  }

  const titleNames = ["title", "product title", "listing title", "product name", "enter a title", "enter product title", "item title"];
  const descriptionNames = ["description", "product description", "listing description", "item description", "enter a description"];

  function createScope() {
    const routes = /^\/dashboard\/inventory\/(?:new|create)(?:\/|$)/;
    const heading = /^(create|add) (a )?(new )?(product|listing)$|^new (product|listing)$/;
    const candidates = Array.from(document.querySelectorAll("[role='dialog'], dialog[open], main, [role='main']"))
      .filter(visible);
    if (routes.test(location.pathname)) candidates.push(document);
    for (const candidate of candidates) {
      const isNewForm = routes.test(location.pathname) ||
        Array.from(candidate.querySelectorAll("h1,h2,h3,[role='heading']")).some(
          element => visible(element) && heading.test(normalize(element.textContent)));
      if (isNewForm && field(candidate, titleNames)) return candidate;
    }
    return null;
  }

  function setText(input, value) {
    if (!input || !value) return "not found";
    const current = input.isContentEditable ? input.textContent : input.value;
    if (current?.trim() === value) return "filled";
    if (current?.trim()) return "kept existing value";
    if (input.maxLength > 0 && value.length > input.maxLength) return "too long for this field";
    if (input.isContentEditable) {
      input.textContent = value;
    } else {
      const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, value);
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return "filled";
  }

  function imageFiles(photos) {
    return photos.map((photo, index) => {
      const [header, data] = photo.split(",");
      const format = header.match(/^data:image\/(jpeg|png|webp);base64$/)?.[1];
      if (!format) throw new Error("Unsupported photo format.");
      const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
      return new File([bytes], `elite-product-${index + 1}.${format === "jpeg" ? "jpg" : format}`,
        { type: `image/${format}` });
    });
  }

  function setPhotos(scope, photos) {
    if (!photos.length) return "no Elite photos";
    const uploaders = Array.from(scope.querySelectorAll('input[type="file"]')).filter(input =>
      !input.disabled && /image\//i.test(input.accept || ""));
    if (uploaders.length !== 1) return "add photos manually";
    const input = uploaders[0];
    if (input.files?.length) return "kept existing photos";
    try {
      const selected = imageFiles(photos).slice(0, input.multiple ? photos.length : 1);
      const transfer = new DataTransfer();
      for (const file of selected) transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return `${selected.length} of ${photos.length} sent to uploader`;
    } catch {
      return "add photos manually";
    }
  }

  function fill(draft) {
    const scope = createScope();
    if (!scope) return null;
    const title = field(scope, titleNames);
    const description = field(scope, descriptionNames);
    const price = field(scope, ["price", "listing price", "buy it now price", "starting bid", "starting price", "auction starting price", "bin price"]);
    return {
      Title: setText(title, draft.title),
      Description: setText(description, draft.description),
      Price: draft.price ? setText(price, draft.price) : "enter manually",
      Photos: setPhotos(scope, draft.photos),
    };
  }

  globalThis.EliteWhatnotForm = { fill, imageFiles };
})();
