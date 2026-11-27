(() => {
  "use strict";

  const pickerSelector = '[role=combobox], [aria-haspopup=listbox]';
  const nativeInputs = 'input:not([type]), input:is([type=text],[type=number],[type=tel],[type=radio]), select, ' + pickerSelector;
  const personRow = '[data-pilgrim], [data-pilgrim-index], [data-pilgrim-row], .pilgrim-row, .pilgrim-card, .devotee-row, .devotee-card';
  const rowSelector = 'tr, [role=row], ' + personRow;
  const pilgrim = /\b(?:pilgrims?|devotees?|yatriks?|gruhasthas?)\b/;
  const unrelated = /\b(?:general details|contacts?|billing|payment|emergency|guardians?|nominee|shipping|login|address)\b/;
  const radioGroups = new WeakMap();
  const noPaste = new WeakSet();
  const cancelledPaste = new WeakSet();

  const modernPortal = location.origin === 'https://ttdevasthanams.ap.gov.in';

  function oldPilgrimPage() {
    return modernPortal && location.pathname.replace(/\/$/, '') === '/old-pilgrim-details';
  }

  const pilgrimRoutes = new Set([
    'srivaniPilgrim', 'edonationConfirmCurrentSrivani', 'accommodationPiligrim', 'sedPiligrim',
    'freeDarPilgrim', 'templeDarshanPilgrim', 'seva/DIP/Registration', 'darshanDIPRegistration',
    'sevaPiligrim', 'sevaVirPiligrim', 'sevaVirSriKalyanaPiligrim', 'PATsevaVirPiligrim',
    'patsevaPiligrim', 'sgtsevaPiligrim', 'vkstsevaPiligrim', 'pvstsevaPiligrim',
    'sntsevaPiligrim', 'ksvstsevaPiligrim', 'srvtsevaPiligrim', 'skvstsevaPiligrim',
    'kvstsevaPiligrim', 'vstsevaPiligrim', 'krtsevaPiligrim', 'ktsevaPiligrim'
  ]);

  function legacyPilgrimPage() {
    return location.origin === 'https://tirupatibalaji.ap.gov.in' && location.pathname === '/' &&
      pilgrimRoutes.has(location.hash.slice(2).split('?')[0].replace(/\/$/, '')) && location.hash.startsWith('#/');
  }

  function protectedPilgrimInput(element) {
    return modernPortal && element.matches('input.floating-input:is([name=name],[name=fname],[name=age],[name=gender],[name=idType],[name=photoIdType],[name=idNumber],[name=idProofNumber])');
  }

  function isPicker(element) {
    return element.matches(pickerSelector) || (oldPilgrimPage() && element.matches('button[role=menu]')) || (protectedPilgrimInput(element) &&
      element.readOnly && (element.name === "gender" || element.name === "idType" || element.name === "photoIdType"));
  }

  function words(value) {
    return String(value ?? "").replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase()
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  function visible(element) {
    if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    if (element.checkVisibility) return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    return element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
  }

  function header(element) {
    const cell = element.closest("td");
    const table = cell?.closest("table");
    if (!table || cell.colSpan !== 1) return "";
    const headings = table.tHead?.rows ?? table.rows;
    for (const row of Array.from(headings).reverse()) {
      if (row.cells.length !== cell.parentElement.cells.length) continue;
      const legacyHead = legacyPilgrimPage() && row.rowIndex === 0 && !row.querySelector(nativeInputs);
      if (!legacyHead && !Array.from(row.cells).every(th => th.tagName === "TH" && th.colSpan === 1)) continue;
      return row.cells[cell.cellIndex]?.textContent ?? "";
    }
    return "";
  }

  function floatingLabel(element) {
    for (let box = element.parentElement; box && !box.matches("form,fieldset,section,article,main,body"); box = box.parentElement) {
      if (Array.from(box.querySelectorAll(nativeInputs)).some(other => other !== element && !element.contains(other))) break;
      const label = Array.from(box.children).find(child => child !== element && !child.contains(element) &&
        !child.querySelector(nativeInputs) && child.matches("label:not([for]), span, div, p") && identify(child.textContent));
      if (label) return label.textContent;
    }
    return "";
  }

  function labels(element) {
    const labelledBy = (element.getAttribute("aria-labelledby") || "").split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || "");
    const text = Array.from(element.labels ?? [], label => Array.from(label.childNodes)
      .filter(node => !node.contains(element)).map(node => node.textContent).join(" ")).join(" ");
    const before = element.previousElementSibling;
    const adjacent = before?.matches("label:not([for])") && !before.querySelector(nativeInputs) ? before.textContent : "";
    return [element.getAttribute("aria-label"), element.getAttribute("label"), ...labelledBy, text,
      adjacent || (!text && !element.hasAttribute("label") && floatingLabel(element)), header(element),
      element.getAttribute("placeholder"), element.getAttribute("formcontrolname"),
      element.getAttribute("name"), element.id].filter(Boolean);
  }

  const documentWords = [
    ["aadhaar", /\baadhaa?r(?: card)?\b|\badhaa?r(?: card)?\b/],
    ["passport", /\bpassport\b/],
    ["voter", /\bvoter(?:s)?\b|\bepic\b/],
    ["driving", /\bdriv(?:ing|er s|er) licen[cs]e\b/],
    ["pan", /\bpan\b/],
    ["ration", /\bration\b/]
  ];

  function identify(label) {
    const key = words(label).replace(/\b(?:please|enter|select|choose|type your|your|the|required)\b/g, "")
      .replace(/\d+/g, "").replace(/\b(?:pilgrims?|devotees?|gruhasthas?)(?: details?)?\s+/g, "pilgrim ")
      .replace(/\s+/g, " ").trim();
    if (/^(?:(?:pilgrim|devotee) )?(?:full )?name(?: as (?:per|on) (?:id|aadhaar|aadhar)(?: proof| card)?)?$|^name of (?:pilgrim|devotee)$/.test(key)) return "name";
    if (/^(?:(?:pilgrim|devotee) )?age(?: (?:in )?(?:years|yrs))?$/.test(key)) return "age";
    if (/^(?:(?:pilgrim|devotee) )?(?:gender|sex)$/.test(key)) return "gender";
    if (/^(?:(?:pilgrim|devotee) )?(?:photo )?(?:id|identity|identification|document|proof)(?: proof| card)?(?: type)?$|^type of (?:id|identity)(?: proof)?$/.test(key)) return "idType";
    if (/^(?:(?:pilgrim|devotee) )?(?:photo )?(?:id|identity|identification|proof|document)(?: proof| card)? (?:number|no|num)$/.test(key)) return "idNumber";
    if (documentWords.some(([, re]) => re.test(key)) &&
      /\b(?:number|no|num)$/.test(key) && !/\b(?:confirm|verify|guardian|parent|father|mother|last)\b/.test(key)) return "idNumber";
    return "";
  }

  function kind(element, descriptions) {
    if (descriptions.some(label => /\b(?:father|mother|guardian|parent|nominee|contact|emergency|holder|confirm|reenter|re enter|last four|last 4|otp|mobile|login|password|payment)\b/.test(words(label)))) return "";
    const fields = new Set();
    for (const label of descriptions) {
      const field = identify(label);
      if (!field) continue;
      if (element.type === "radio" && field !== "gender") continue;
      if (field === "idType" && !(element.tagName === "SELECT" || isPicker(element))) continue;
      fields.add(field);
    }
    return fields.size === 1 ? fields.values().next().value : "";
  }

  function sectionKind(group) {
    for (let node = group; node && node !== document.body; node = node.parentElement) {
      const title = node.querySelector(":scope > :is(caption,legend,h1,h2,h3,h4,h5,h6,[role=heading],.section-title,th[scope=row]), :scope > header > :is(h1,h2,h3,h4)");
      const previous = node.previousElementSibling;
      const heading = previous?.matches("h1,h2,h3,h4,h5,h6,legend,[role=heading],.container-heading,[class*='_container-heading']") ? previous.textContent : "";
      const description = [node.id, node.className, node.getAttribute("aria-label"), node.getAttribute("data-testid"),
        ...node.getAttributeNames().filter(name => name.startsWith("data-")),
        title?.textContent, heading].map(words).join(" ");
      if (unrelated.test(description)) return "other";
      if (pilgrim.test(description)) return "pilgrim";
      if (node.matches("form,fieldset,section,article,table") && (title || heading)) break;
    }
    return "";
  }

  function pack(entries) {
    const row = {};
    for (const field of ["name", "age", "gender", "idType", "idNumber"]) {
      const elements = entries.filter(entry => entry.field === field).map(entry => entry.element);
      if (elements.length === 1) row[field] = elements[0];
      else if (field === "gender" && elements.length && elements.every(el =>
        el.type === "radio" && el.name && el.name === elements[0].name)) {
        row.gender = elements[0];
        radioGroups.set(row.gender, elements);
      }
    }
    return row;
  }

  function findRows() {
    if (oldPilgrimPage()) {
      const rows = [];
      for (const name of document.querySelectorAll('input[name=fname]')) {
        if (!visible(name)) continue;
        for (let container = name.parentElement; container && container !== document.body; container = container.parentElement) {
          if (container.querySelectorAll('input[name=fname]').length !== 1) break;
          const age = container.querySelector('input[name=age]');
          const idNumber = container.querySelector('input[name=idProofNumber]');
          const menus = container.querySelectorAll('button[role=menu]');
          if (age && idNumber && menus.length === 2) {
            rows.push({container, name, age, gender: menus[0], idType: menus[1], idNumber});
            break;
          }
        }
      }
      return rows;
    }
    const legacy = legacyPilgrimPage();
    if (location.hostname === 'tirupatibalaji.ap.gov.in' && !legacy) return [];
    const srivaniForms = 'form:is(#othersForm, #othersForm2)';
    if (legacy && document.querySelector(srivaniForms)) {
      return Array.from(document.querySelectorAll(srivaniForms + ' .table_tr:not(.table_th)')).filter(visible).map(container => ({
        container,
        name: container.querySelector('input[name^="fName"]'),
        age: container.querySelector('input[name^="age"]'),
        gender: container.querySelector('select[name^="gender"]'),
        idType: container.querySelector('select[name^="proofS"]'),
        idNumber: container.querySelector('input[placeholder="Enter ID Card Number"], input[name^="proofId"]')
      })).filter(row => row.name && row.age && row.idType);
    }
    const entries = Array.from(document.querySelectorAll(nativeInputs))
      .filter(element => visible(element) && !element.parentElement.closest(pickerSelector))
      .map(element => {
        const descriptions = labels(element);
        const field = sectionKind(element.parentElement) === "other" ? "" : kind(element, descriptions);
        return { element, descriptions, field, group: element.closest('tr, [role=row]') || element.closest(rowSelector) };
      });
    const groups = new Map();
    for (const group of document.querySelectorAll(rowSelector)) {
      if (!group.matches('tr, [role=row]') && group.parentElement.closest('tr, [role=row]')) continue;
      if (!visible(group) || group.closest("thead,tfoot") ||
          (group.matches("tr,[role=row]") && group.querySelector("th:not([scope=row]),[role=columnheader]") &&
           !group.querySelector("td,[role=cell]"))) continue;
      groups.set(group, []);
    }
    for (const entry of entries) {
      groups.get(entry.group)?.push(entry);
    }

    // Card-based forms have no table columns. Stop at another name or a form boundary.
    const loose = entries.filter(entry => !entry.group && entry.field);
    for (const name of loose.filter(entry => entry.field === "name")) {
      let candidate;
      let count = 0;
      for (let node = name.element.parentElement; node && node !== document.body; node = node.parentElement) {
        const within = loose.filter(entry => node.contains(entry.element));
        if (within.filter(entry => entry.field === "name").length > 1) break;
        const keys = new Set(within.map(entry => entry.field));
        if (keys.size >= 3 && keys.has("age") && keys.size > count) {
          candidate = [node, within];
          count = keys.size;
        }
        if (node.matches("fieldset, section, article, form, main")) break;
      }
      if (candidate) groups.set(...candidate);
    }

    const floatingLayout = entries.some(entry => entry.field === 'name' && protectedPilgrimInput(entry.element));
    const sets = new Map();
    for (const [group, members] of groups) {
      const collection = group.closest("table, [role=table], [role=grid]") ||
        (floatingLayout ? group.closest("form") || document.body : group.parentElement);
      const context = sectionKind(group);
      if (context === "other") continue;
      const row = pack(members);
      if (legacy && !(group.matches('tr') && row.name && row.age && row.gender && row.idType && row.idNumber)) continue;
      const eligible = legacy || context === "pilgrim" || members.some(({ descriptions }) => descriptions.some(label => pilgrim.test(words(label)))) ||
        (row.name && protectedPilgrimInput(row.name) && row.age && row.gender && row.idType && row.idNumber);
      if (!eligible && (floatingLayout || !group.matches(rowSelector))) continue;
      if (!sets.has(collection)) sets.set(collection, []);
      // This form requires a proof choice before its number belongs to Aadhaar.
      if (floatingLayout && !row.idType) delete row.idNumber;
      sets.get(collection).push({ group, members, row: eligible ? row : {} });
    }
    for (const rows of sets.values()) {
      const complete = ({ row }) => row.name && row.age && (row.gender || row.idType || row.idNumber);
      if (!rows.some(complete)) continue;
      const scope = rows[0].group.closest("main") || document.body;
      const blocked = /(?:past(?:e|ing)|copy\s*\/\s*paste)\s+(?:(?:is|are)\s+)?(?:not (?:allowed|permitted)|disabled|blocked)/i;
      const restricted = blocked.test(scope?.innerText || "");
      for (const { members } of rows) {
        for (const { element } of members) {
          if (restricted) noPaste.add(element);
          else noPaste.delete(element);
        }
      }
      const result = [];
      for (const item of rows) {
        // An unmarked, non-interactive row could be a person or a divider. Wait for the layout to settle.
        if (!item.members.some(entry => entry.field) && !item.group.matches(personRow) &&
            !/^\s*(?:(?:pilgrim|devotee)\s*)?#?\d+\s*$/i.test(item.group.querySelector('th[scope=row]')?.textContent || "")) break;
        result.push(complete(item) ? { ...item.row, container: item.group } : {});
      }
      return result;
    }
    return [];
  }

  function pasteBlocked(element) {
    if (legacyPilgrimPage() && element.getAttribute('ng-paste')?.includes('blockCopyPaste')) return true;
    const handler = element.closest("[onpaste]")?.getAttribute("onpaste") || "";
    return noPaste.has(element) || cancelledPaste.has(element) || /\breturn\s+false\b|\bpreventDefault\s*\(/i.test(handler);
  }

  function noteBlockedPaste(element) {
    cancelledPaste.add(element);
  }

  function manualOnly(element) {
    return element.matches(':disabled, [readonly], [aria-disabled=true], [aria-readonly=true]') ||
      (element.tagName !== 'SELECT' && isPicker(element)) ||
      !!element.closest("[onbeforeinput]");
  }

  function allowsDocument(element, type) {
    const descriptions = labels(element).map(words).join(" ");
    const documents = documentWords.filter(([, re]) => re.test(descriptions));
    return !documents.length || documents.some(([, re]) => re.test(words(type)));
  }

  function optionText(element) {
    if (element.type === "radio") {
      return Array.from(element.labels, label => label.textContent.trim()).join(" ") ||
        element.getAttribute("aria-label") || element.value;
    }
    return element.selectedOptions[0]?.label.trim() || "";
  }

  function read(element) {
    if (element.type === "radio") {
      const selected = (radioGroups.get(element) || [element]).find(radio => radio.checked);
      return selected ? optionText(selected) : "";
    }
    if (element.tagName === "SELECT") {
      const label = optionText(element);
      return element.value && !/^(?:(?:please )?(?:select|choose)\b|--)/i.test(label) && !identify(label) ? label : "";
    }
    const value = (element.getAttribute("aria-valuetext") ?? (element instanceof HTMLInputElement ? element.value : element.innerText) ?? "").replace(/\u200b/g, "");
    if (isPicker(element) && (/^(?:(?:please )?(?:select|choose)\b|--)/i.test(value.trim()) || identify(value))) return "";
    return value.trim();
  }

  function equivalent(field, actual, wanted) {
    if (field === "idNumber") {
      const number = val => String(val).replace(/\s/g, "").toUpperCase();
      return number(actual) === number(wanted);
    }
    if (field === "gender") {
      const gender = val => ({ m: "male", f: "female", t: "transgender", o: "other" })[words(val)] || words(val);
      return gender(actual) === gender(wanted);
    }
    if (field === "idType") {
      const proof = val => documentWords.find(([, re]) => re.test(words(val)))?.[0] || words(val);
      return proof(actual) === proof(wanted);
    }
    return String(actual).trim().replace(/\s+/g, " ").toLowerCase() === String(wanted).trim().replace(/\s+/g, " ").toLowerCase();
  }

  function matches(element, field, value) {
    const current = read(element);
    return !!current && equivalent(field, current, value);
  }

  function notifyChange(target) {
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function writeText(element, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, value);
  }

  function restoreEmpty(element, field, filledValue, originalValue, touched) {
    const group = radioGroups.get(element) || [element];
    if (!element.isConnected || group.some(control => touched.has(control)) ||
        manualOnly(element) || !matches(element, field, filledValue)) return;
    let target = element;
    if (element.type === "radio") {
      target = group.find(radio => radio.checked);
      target.checked = false;
    } else if (element.tagName === "SELECT") {
      element.value = originalValue;
    } else {
      writeText(element, originalValue);
    }
    notifyChange(target);
  }

  function setValue(element, field, value, typedPrefix = "", replaceDefaultGender = false) {
    if (!element.isConnected || !visible(element) || value == null || String(value).trim() === "") return false;
    const current = read(element);
    const completingName = field === "name" && typedPrefix && current === typedPrefix &&
      value.normalize().toLowerCase().startsWith(typedPrefix.normalize().toLowerCase());
    if (current && !completingName && !replaceDefaultGender) return matches(element, field, value);
    if (manualOnly(element)) return false;
    let target = element;
    if (element.type === "radio") {
      const candidates = radioGroups.get(element) || [element];
      if (element.name && Array.from(document.getElementsByName(element.name)).some(other =>
        other.type === "radio" && other.form === element.form && !candidates.includes(other))) return false;
      target = candidates.find(radio => !manualOnly(radio) && equivalent(field, optionText(radio), value));
      if (!target) return false;
      target.checked = true;
    } else if (element.tagName === "SELECT") {
      const option = Array.from(element.options).find(option => option.value && !option.disabled &&
        !option.parentElement?.matches("optgroup:disabled") && equivalent(field, option.label, value));
      if (!option) return false;
      element.value = option.value;
    } else {
      if (!(element instanceof HTMLInputElement) || (element.maxLength >= 0 && String(value).length > element.maxLength)) return false;
      writeText(element, String(value));
    }
    notifyChange(target);
    const accepted = matches(element, field, value);
    if (accepted && completingName && element === document.activeElement && ["text", "tel"].includes(element.type)) {
      element.setSelectionRange(typedPrefix.length, element.value.length);
    }
    return accepted;
  }

  globalThis.TTDPilgrimFields = { findRows, read, matches, setValue, restoreEmpty, allowsDocument, manualOnly,
    pasteBlocked, noteBlockedPaste, protectedPilgrimInput, isPicker, modernPortal, legacyPilgrimPage, oldPilgrimPage };
})();
