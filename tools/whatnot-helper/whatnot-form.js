(() => {
  const normalize = value => (value || "").trim()
    .replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    .replace(/[()*:_$-]+/g, " ").replace(/\b(required|optional|usd)\b/g, "").replace(/\s+/g, " ").trim();

  function visible(element) {
    return element.getClientRects().length > 0 && !element.closest("[hidden],[aria-hidden='true'],[inert]") &&
      getComputedStyle(element).visibility !== "hidden";
  }

  function labelText(label) {
    if (!label) return "";
    const copy = label.cloneNode(true);
    copy.querySelectorAll("input,select,textarea,button,[role='combobox']").forEach(control => control.remove());
    return copy.textContent;
  }

  function fieldNames(field) {
    const referenced = (field.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => labelText(document.getElementById(id))).join(" ");
    return [
      field.getAttribute("aria-label"), referenced, ...Array.from(field.labels || [], labelText),
      field.getAttribute("placeholder"), field.getAttribute("data-placeholder"), field.getAttribute("data-testid"),
      field.closest("fieldset")?.querySelector(":scope > legend")?.textContent,
      field.previousElementSibling?.matches("label,[data-slot='label']") ? field.previousElementSibling.textContent : "",
      labelText(field.closest("label")), field.name, field.id,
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
  const categoryNames = ["category", "categories", "product category", "select category", "select a category", "choose a category", "choose category", "category selector"];
  const conditionNames = ["condition", "item condition", "product condition", "select condition", "select a condition", "choose a condition", "choose condition"];
  const formatNames = ["format", "sale format", "selling format", "listing format", "listing type", "sale type", "selling type"];
  const auctionPriceNames = ["starting bid", "start bid", "auction price", "starting price", "auction starting bid", "auction starting price", "minimum bid"];
  const fixedPriceNames = ["price", "listing price", "buy it now price", "bin price"];
  const selectors = "select,[role='combobox'],button,[role='button'],[aria-haspopup='listbox'],[aria-haspopup='dialog'],[role='radiogroup']";
  const isEnabled = element => visible(element) && !element.disabled && element.getAttribute("aria-disabled") !== "true";
  const labels = element => [...fieldNames(element), normalize(element.textContent)];

  function choiceControl(scope, names) {
    const matching = Array.from(scope.querySelectorAll(selectors)).filter(control =>
      isEnabled(control) && (fieldNames(control).some(name => names.includes(name)) ||
        (control.matches("button,[role='button']") && names.includes(normalize(control.textContent)))));
    const semantic = matching.filter(control => control.matches("select,[role='combobox'],[role='radiogroup'],[aria-haspopup]"));
    if (semantic.length === 1) return semantic[0];
    return matching.length === 1 ? matching[0] : null;
  }

  function createScope() {
    const routes = /^\/dashboard\/inventory\/(?:new|create|draft)(?:\/|$)/;
    const heading = /^(create|add) (a )?(new )?(product|listing)$|^(new|draft) (product|listing)$/;
    const candidates = Array.from(document.querySelectorAll("[role='dialog'], dialog[open], main, [role='main']"))
      .filter(visible);
    if (routes.test(location.pathname)) candidates.push(document);
    for (const candidate of candidates) {
      const isNewForm = routes.test(location.pathname) ||
        Array.from(candidate.querySelectorAll("h1,h2,h3,[role='heading']")).some(
          element => visible(element) && heading.test(normalize(element.textContent)));
      if (!isNewForm) continue;
      if (field(candidate, titleNames) || choiceControl(candidate, categoryNames)) return candidate;
    }
    return null;
  }

  function setText(input, value, replaceExisting = false) {
    if (!input || !value) return "not found";
    const current = input.isContentEditable ? input.textContent : input.value;
    const matches = actual => actual?.trim() === value ||
      ((replaceExisting || input.type === "number") && /^\d+(?:\.\d+)?$/.test(actual?.trim() || "") && Number(actual) === Number(value));
    if (matches(current)) return "filled";
    if (current?.trim() && !replaceExisting) return "kept existing value";
    if (input.maxLength > 0 && value.length > input.maxLength) return "too long for this field";
    if (input.isContentEditable) {
      input.textContent = value;
    } else {
      const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, value);
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return matches(input.isContentEditable ? input.textContent : input.value) ? "filled" : "check entered value";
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

  const selected = option => option.checked || ["aria-checked", "aria-selected", "aria-pressed"]
    .some(attribute => option.getAttribute(attribute) === "true") ||
    ["active", "checked", "on", "selected"].includes(option.dataset.state);

  function choiceOption(scope, wanted, selector) {
    const matches = Array.from(scope.querySelectorAll(selector)).filter(option =>
      isEnabled(option) && labels(option).some(label => wanted.includes(label)));
    const controls = new Set(matches.map(option => option.control || option));
    return controls.size === 1 ? matches[0] : null;
  }

  const popupSelector = '[role="listbox"],[role="menu"],[role="dialog"],dialog[open]';
  const menuOptionSelector = '[role="option"],[role="menuitem"],[role="menuitemradio"],[role="treeitem"],button,[role="button"]';

  async function choose(names, target, nested = false) {
    if (!target) return "enter manually";
    const path = (nested ? target.split(">") : [target]).map(normalize).filter(Boolean);
    if (!path.length) return "enter manually";
    const last = path.at(-1);
    const control = await waitFor(() => {
      const scope = createScope();
      return scope && choiceControl(scope, names);
    }, 2000);
    if (!control) return "select manually";
    const wanted = [last];

    if (control instanceof HTMLSelectElement) {
      const options = Array.from(control.options).filter(option => !option.disabled &&
        [last, path.join(" > ")].includes(normalize(option.textContent)));
      if (options.length !== 1 || !options[0].value) return "option not found";
      if (control.value === options[0].value) return "filled";
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(control, options[0].value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
      return await waitFor(() => {
        const scope = createScope();
        const current = scope && choiceControl(scope, names);
        return current?.value === options[0].value;
      }, 900) ? "filled" : "check selected option";
    }

    if (control.getAttribute("role") === "radiogroup") {
      const option = choiceOption(control, wanted, '[role="radio"],input[type="radio"],label');
      if (!option) return "option not found";
      if (!selected(option)) option.click();
      return await waitFor(() => {
        const scope = createScope();
        const group = scope && choiceControl(scope, names);
        const current = group && choiceOption(group, wanted, '[role="radio"],input[type="radio"],label');
        return current && selected(current.control || current);
      }, 900) ? "filled" : "check selected option";
    }

    const showsTarget = element => {
      const displayed = [normalize(element?.textContent), normalize(element?.value),
        normalize(element?.getAttribute("aria-valuetext"))];
      return displayed.some(value => value === last || value === path.join(" > ") ||
        names.some(name => value === `${name} ${last}`));
    };
    if (showsTarget(control)) return "filled";
    const openBefore = new Set(Array.from(document.querySelectorAll(popupSelector)).filter(visible));
    const findMenus = () => {
      const listId = control.getAttribute("aria-controls") || control.getAttribute("aria-owns");
      const list = listId && document.getElementById(listId);
      if (list && visible(list)) return [list];
      const visibleMenus = Array.from(document.querySelectorAll(popupSelector)).filter(visible);
      const freshMenus = visibleMenus.filter(menu => !openBefore.has(menu));
      if (freshMenus.length) return freshMenus.filter(menu => !freshMenus.some(child => child !== menu && menu.contains(child)));
      const scope = createScope();
      const expanded = scope && choiceControl(scope, names);
      return expanded?.getAttribute("aria-expanded") === "true" ? [scope] : [];
    };
    if (control.getAttribute("aria-expanded") !== "true") control.click();
    for (const [index, level] of path.entries()) {
      const findOption = () => {
        const options = findMenus().map(menu => choiceOption(menu, [level], menuOptionSelector)).filter(Boolean);
        return options.length === 1 ? options[0] : null;
      };
      let option = await waitFor(findOption, 900);
      if (!option && nested) {
        const menus = findMenus();
        const search = menus.length === 1 && field(menus[0], ["search", "search category", "search categories", "search for a category", "search for categories"]);
        if (search) {
          setText(search, level, true);
          option = await waitFor(findOption, 1600);
        }
      }
      if (!option) {
        (document.activeElement || control).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        return "option not found";
      }
      option.click();
      await pause(160);
      if (index === path.length - 1) {
        return await waitFor(() => {
          const scope = createScope();
          const current = scope && choiceControl(scope, names);
          return showsTarget(current) || (control.isConnected && showsTarget(control)) || selected(option);
        }, 1000) ? "filled" : "check selected option";
      }
    }
    return "check selected option";
  }

  async function chooseFormat(format) {
    if (!format) return "enter manually";
    const auction = format === "Auction";
    const priceNames = auction ? auctionPriceNames : fixedPriceNames;
    const wanted = auction ? ["auction"] : ["buy it now", "buy now", "fixed price", "bin"];
    const findActivePrice = () => {
      const scope = createScope();
      if (!scope) return null;
      if (!auction && field(scope, auctionPriceNames)) return null;
      return field(scope, priceNames);
    };
    if (auction && findActivePrice()) return "filled";
    const option = await waitFor(() => {
      const scope = createScope();
      if (!scope) return null;
      const group = choiceControl(scope, formatNames) || scope;
      const input = choiceOption(group, wanted, '[role="tab"],[role="radio"],input[type="radio"],button,[role="button"],label');
      return input || (findActivePrice() && !choiceControl(scope, formatNames) ? "active" : null);
    }, 1200);
    if (option === "active") return "filled";
    if (option) {
      const control = option.control || option;
      if (!selected(control)) option.click();
    } else {
      const status = await choose(formatNames, format);
      if (status !== "filled" && status !== "check selected option") return status;
    }
    return await waitFor(findActivePrice, 3500) ? "filled" : "check selected option";
  }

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
    const states = {
      Category: await choose(categoryNames, draft.category, true),
      Condition: await choose(conditionNames, draft.condition),
      "Sale format": await chooseFormat(draft.saleFormat),
      "Shipping profile": await choose(["shipping profile", "shipping", "select shipping profile", "choose a shipping profile"], draft.shipping),
    };
    scope = createScope();
    if (!scope) return null;
    const photosBefore = readyPhotoPreviews(scope);
    Object.assign(states, fill(draft, states["Sale format"] === "filled"));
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

  function fill(draft, formatConfirmed) {
    const scope = createScope();
    if (!scope) return null;
    const title = field(scope, titleNames);
    const description = field(scope, descriptionNames);
    const auction = draft.saleFormat === "Auction";
    const price = field(scope, auction ? auctionPriceNames : fixedPriceNames);
    const quantity = field(scope, ["quantity", "quantity available", "inventory quantity", "available quantity"]);
    return {
      Title: setText(title, draft.title),
      Description: setText(description, draft.description),
      Price: !draft.price ? "enter manually"
        : !formatConfirmed ? "confirm the sale format first"
        : setText(price, draft.price, auction && draft.replaceStartingBid !== false),
      Quantity: setText(quantity, draft.quantity),
      Photos: setPhotos(scope, draft.photos),
    };
  }

  globalThis.EliteWhatnotForm = { fill, fillAndSave, imageFiles };
})();
