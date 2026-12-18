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
      if (!isNewForm) continue;
      const categoryControl = Array.from(candidate.querySelectorAll("select,[role='combobox'],button[aria-haspopup='listbox']"))
        .some(element => visible(element) && fieldNames(element).some(name =>
          ["category", "product category", "select category"].includes(name)));
      if (field(candidate, titleNames) || categoryControl) return candidate;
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

  function action(scope, names) {
    const matches = Array.from(scope.querySelectorAll("button, a, [role='button']")).filter(element =>
      visible(element) && !element.disabled && element.getAttribute("aria-disabled") !== "true" &&
      names.includes(normalize(element.getAttribute("aria-label") || element.textContent)));
    return matches.length === 1 ? matches[0] : null;
  }

  const pause = (milliseconds = 100) => new Promise(resolve => setTimeout(resolve, milliseconds));

  async function waitFor(find, timeout = 6000) {
    const deadline = Date.now() + timeout;
    do {
      const result = find();
      if (result) return result;
      await pause();
    } while (Date.now() < deadline);
    return null;
  }

  async function openCreateProduct() {
    const entry = await waitFor(() => {
      const scope = createScope();
      if (scope) return { scope };
      if (!/^\/dashboard\/inventory\/?$/.test(location.pathname)) return null;
      const trigger = action(document, ["create product", "create new product", "create a product", "create listing", "add product"]);
      return trigger ? { trigger } : null;
    }, 8000);
    if (!entry) return null;
    if (entry.scope) return entry.scope;
    entry.trigger.click();
    return waitFor(createScope, 8000);
  }

  async function choose(scope, names, target) {
    if (!target) return "enter manually";
    const wanted = normalize(target);
    const controls = Array.from(scope.querySelectorAll(
      "select, [role='combobox'], button[aria-haspopup='listbox'], [role='radiogroup']"
    )).filter(control => visible(control) && !control.disabled &&
      control.getAttribute("aria-disabled") !== "true" && fieldNames(control).some(name => names.includes(name)));
    if (controls.length !== 1) return "select manually";
    const control = controls[0];

    if (control instanceof HTMLSelectElement) {
      const options = Array.from(control.options).filter(option => !option.disabled && normalize(option.textContent) === wanted);
      if (options.length !== 1 || !options[0].value) return "option not found";
      if (control.value === options[0].value) return "filled";
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(control, options[0].value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
      await pause(100);
      return control.value === options[0].value ? "filled" : "check selected option";
    }

    if (control.getAttribute("role") === "radiogroup") {
      const options = Array.from(control.querySelectorAll('[role="radio"],input[type="radio"]'))
        .filter(option => visible(option) && !option.disabled && option.getAttribute("aria-disabled") !== "true" &&
          [...fieldNames(option), normalize(option.textContent)].includes(wanted));
      if (options.length !== 1) return "option not found";
      if (!options[0].checked && options[0].getAttribute("aria-checked") !== "true") options[0].click();
      await pause(100);
      return options[0].checked || options[0].getAttribute("aria-checked") === "true" ? "filled" : "check selected option";
    }

    if ([normalize(control.textContent), normalize(control.value)].includes(wanted)) return "filled";
    control.click();
    const option = await waitFor(() => {
      const listId = control.getAttribute("aria-controls") || control.getAttribute("aria-owns");
      const list = listId && document.getElementById(listId);
      const menus = list ? [list] : Array.from(document.querySelectorAll('[role="listbox"]')).filter(visible);
      if (menus.length !== 1 || !visible(menus[0])) return null;
      const matches = Array.from(menus[0].querySelectorAll('[role="option"]')).filter(element =>
        visible(element) && element.getAttribute("aria-disabled") !== "true" &&
        normalize(element.textContent) === wanted);
      return matches.length === 1 ? matches[0] : null;
    }, 1500);
    if (!option) {
      control.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return "option not found";
    }
    option.click();
    await pause(150);
    return [normalize(control.textContent), normalize(control.value)].includes(wanted) ||
      option.getAttribute("aria-selected") === "true" ? "filled" : "check selected option";
  }

  const menuChoices = [
    ["Category", ["category", "product category", "select category"], "category"],
    ["Sale format", ["sale format", "selling format", "listing format", "listing type", "sale type"], "saleFormat"],
    ["Condition", ["condition", "item condition", "product condition", "select condition"], "condition"],
    ["Shipping profile", ["shipping profile", "shipping", "select shipping profile"], "shipping"],
  ];

  function readyPhotoPreviews(scope) {
    return Array.from(scope.querySelectorAll("img")).filter(image =>
      visible(image) && image.complete && image.naturalWidth > 0 && /^(blob:|data:image\/)/.test(image.currentSrc || image.src)).length;
  }

  async function fillAndSave(draft) {
    const key = `elite-whatnot-save:${draft.id}`;
    if (sessionStorage.getItem(key)) {
      return { states: {}, saved: false, reason: "A draft save was already requested. Check Whatnot’s Drafts tab." };
    }
    let scope = await openCreateProduct();
    if (!scope) return null;
    const states = {};
    for (const [label, names, key] of menuChoices) {
      scope = createScope();
      if (!scope) return null;
      states[label] = await choose(scope, names, draft[key]);
      await pause(160);
    }
    scope = createScope();
    if (!scope) return null;
    const photosBefore = readyPhotoPreviews(scope);
    Object.assign(states, fill(draft));
    if (!draft.saveDraft) return { states, saved: false, reason: "Automatic draft saving is off." };
    if (!["Category", "Sale format", "Condition", "Shipping profile", "Title", "Description", "Quantity", "Price"]
      .every(label => states[label] === "filled")) {
      return { states, saved: false, reason: "Review the fields the helper couldn’t confirm before saving." };
    }
    if (draft.photos.length) {
      if (states.Photos !== `${draft.photos.length} of ${draft.photos.length} sent to uploader` ||
          !await waitFor(() => {
            const current = createScope();
            return current && readyPhotoPreviews(current) >= photosBefore + draft.photos.length;
          })) return { states, saved: false, reason: "Confirm the photos finished uploading before saving." };
    }
    const save = await waitFor(() => {
      const current = createScope();
      return current && action(current, ["save draft", "save as draft"]);
    }, 2500);
    if (!save) return { states, saved: false, reason: "Whatnot’s Save Draft control isn’t ready." };

    sessionStorage.setItem(key, "requested");
    save.click();
    const confirmed = await waitFor(() => Array.from(document.querySelectorAll('[role="status"],[role="alert"]'))
      .some(element => visible(element) && /^(product |listing )?draft (successfully )?saved|^saved (as )?(a )?draft/i.test(element.textContent.trim())), 3500);
    return { states, saved: Boolean(confirmed), reason: confirmed ? "Whatnot confirmed the draft was saved."
      : "Save Draft was clicked. Check Whatnot’s Drafts tab to confirm it was saved." };
  }

  function fill(draft) {
    const scope = createScope();
    if (!scope) return null;
    const title = field(scope, titleNames);
    const description = field(scope, descriptionNames);
    const price = field(scope, ["price", "listing price", "buy it now price", "starting bid", "starting price", "auction starting price", "bin price"]);
    const quantity = field(scope, ["quantity", "quantity available", "inventory quantity", "available quantity"]);
    return {
      Title: setText(title, draft.title),
      Description: setText(description, draft.description),
      Price: draft.price ? setText(price, draft.price) : "enter manually",
      Quantity: setText(quantity, draft.quantity),
      Photos: setPhotos(scope, draft.photos),
    };
  }

  globalThis.EliteWhatnotForm = { fill, fillAndSave, imageFiles };
})();
