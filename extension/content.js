(() => {
  const fields = globalThis.TTDPilgrimFields;
  const guide = globalThis.TTDPilgrimGuide;
  const fieldOrder = ['name', 'age', 'gender', 'idType', 'idNumber'];
  const touched = new WeakSet();
  let selections = new WeakMap(), choosing = null, currentRow = null;
  let savedPilgrims = [], pilgrims = [], enabled = null, timer, loadVersion = 0;
  let pendingName = null;
  let previousURL = location.href;
  const observer = new MutationObserver(schedule);

  function schedule() {
    if (!enabled || timer) return;
    timer = setTimeout(() => { timer = null; scan(); }, 50);
  }

  function syncRoute() {
    if (previousURL === location.href) return;
    previousURL = location.href;
    selections = new WeakMap();
    currentRow = choosing = null;
    guide.reset();
  }

  function forgetPerson(row) {
    const selection = selections.get(row.container);
    if (!selection) return;
    selections.delete(row.container);
    // Restore the ID number before changing the proof selector can replace the ID input.
    for (const [field, entry] of [...selection.filled].reverse()) {
      if (row[field] === entry.element) {
        fields.restoreEmpty(entry.element, field, selection.person[field], entry.originalValue, touched);
      }
    }
  }

  function selectPerson(row, person, prefix) {
    currentRow = row.container;
    const previous = selections.get(row.container);
    if (previous?.person === person) {
      previous.prefix = prefix;
    } else {
      forgetPerson(row);
      selections.set(row.container, { person, prefix, attempts: new Map(), filled: new Map() });
    }
    choosing = null;
  }

  function matchName(row, event) {
    syncRoute();
    currentRow = row.container;
    choosing = null;
    const prefix = fields.read(row.name);
    const folded = prefix.normalize().toLowerCase();
    const selection = selections.get(currentRow);
    if (guide.active?.element === row.name && selection && folded && !event.inputType?.startsWith('delete') &&
        selection.person.name.normalize().toLowerCase().startsWith(folded)) {
      selection.prefix = prefix;
      return;
    }
    if (!/^\p{L}/u.test(folded) || event.inputType?.startsWith('delete')) {
      forgetPerson(row);
      return;
    }
    const people = pilgrims.filter(person => person.name.normalize().toLowerCase().startsWith(folded));
    if (people.length === 1) {
      selectPerson(row, people[0], prefix);
      return;
    }
    forgetPerson(row);
    if (people.length > 1) {
      const choice = { element: row.name, people, choose(person) {
        if (!enabled || choosing !== choice || !row.name.isConnected || fields.read(row.name) !== prefix) return;
        selectPerson(row, person, prefix);
        schedule();
      } };
      choosing = choice;
    }
  }

  // Typing over the highlighted suffix accepts another letter of the same suggestion.
  document.addEventListener('beforeinput', event => {
    const input = event.target;
    if (!enabled || !event.isTrusted || !event.inputType?.startsWith('insert') ||
        !(input instanceof HTMLInputElement) || input.selectionStart === input.selectionEnd) return;
    const row = fields.findRows().find(item => item.name === input);
    const selection = row && selections.get(row.container);
    if (selection && fields.matches(input, 'name', selection.person.name)) selection.attempts.delete('name');
  }, true);

  for (const type of ['input', 'change', 'compositionend']) {
    document.addEventListener(type, event => {
      if (enabled === false || !event.isTrusted || event.isComposing || !event.target.matches?.('input, select, [role="combobox"]')) return;
      touched.add(event.target);
      if (type !== 'change' && event.target instanceof HTMLInputElement) {
        const row = fields.findRows().find(item => item.name === event.target);
        if (row && enabled) matchName(row, event);
        if (row && enabled === null) {
          pendingName = { element: row.name, value: row.name.value, inputType: event.inputType, url: location.href };
        }
      }
      schedule();
    }, true);
  }
  document.addEventListener('focusin', event => {
    if (!enabled || event.target.matches?.('[data-ttd-pilgrim-guide]')) return;
    if (choosing && event.target !== choosing.element) choosing = null;
    const row = fields.findRows().find(row => row.container?.contains(event.target));
    currentRow = row?.container ?? null;
    schedule();
  });
  for (const event of ['pageshow', 'popstate', 'hashchange', 'focus']) window.addEventListener(event, schedule);

  document.addEventListener('paste', event => {
    if (!enabled || !event.isTrusted) return;
    const target = event.target;
    // A page may cancel paste in a listener without displaying a notice.
    setTimeout(() => {
      if (!enabled || !event.defaultPrevented || !target.isConnected) return;
      const onPilgrimField = fields.findRows().some(row => fieldOrder.some(field => row[field] === target));
      if (onPilgrimField) {
        fields.noteBlockedPaste(target);
        schedule();
      }
    }, 0);
  }, true);

  function scan() {
    if (!enabled || !document.body) return;
    syncRoute();
    if (!savedPilgrims.length && !fields.modernPortal && !fields.legacyPilgrimPage()) return;
    const rows = fields.findRows();
    if (!rows.length) { currentRow = choosing = null; guide.reset(); return; }
    if (choosing && !rows.some(row => row.name === choosing.element)) choosing = null;
    const hasPasteBlock = rows.some(row => fieldOrder.some(field => row[field] && fields.pasteBlocked(row[field])));
    // The portal's floating inputs accept edits and option selections made by the user.
    const followRow = hasPasteBlock || fields.legacyPilgrimPage() || fields.oldPilgrimPage() || rows.some(row => row.name && fields.protectedPilgrimInput(row.name));
    const currentIndex = rows.findIndex(row => row.container === currentRow);
    const currentSelection = followRow && currentIndex >= 0 ? selections.get(currentRow) : null;
    const pending = [], conflicts = [];
    let locked = false;
    let wrote = false;
    let selectedRows = 0;
    for (const [index, row] of rows.entries()) {
      const selection = selections.get(row.container);
      if (!selection) continue;
      selectedRows++;
      const { person, prefix, attempts } = selection;
      const completingName = fields.read(row.name) === prefix;
      const identityConflict = ['name', 'idNumber'].find(field => {
        const element = row[field];
        if (field === 'name' && completingName) return false;
        return element && fields.read(element) && !fields.matches(element, field, person[field]);
      });
      const editingIdentity = identityConflict && (guide.active?.element === row[identityConflict] ||
        (identityConflict === 'idNumber' && selection === currentSelection && touched.has(row.idNumber) &&
          String(person.idNumber).startsWith(fields.read(row.idNumber))));
      if (identityConflict && !editingIdentity) { conflicts.push(index + 1); continue; }

      for (const field of fieldOrder) {
        const element = row[field];
        const value = String(person[field] ?? '').trim();
        if (!element?.isConnected || !value || fields.matches(element, field, value)) continue;
        const picker = fields.isPicker(element);
        if (element.matches(':disabled, [aria-disabled="true"]') ||
            (!picker && element.matches('[readonly], [aria-readonly="true"]'))) {
          if ((!followRow || index === currentIndex) && !fields.read(element)) locked = true;
          continue;
        }
        if (editingIdentity && field !== identityConflict) continue;
        if (field === 'idNumber') {
          if (!fields.allowsDocument(element, person.idType)) { conflicts.push(index + 1); continue; }
          if (row.idType && !fields.matches(row.idType, 'idType', person.idType)) {
            if (fields.read(row.idType)) conflicts.push(index + 1);
            continue;
          }
        }
        const key = `${index}.${field}`;
        const completePrefix = field === 'name' && completingName;
        const replaceDefaultGender = field === 'gender' && fields.legacyPilgrimPage() &&
          element.tagName === 'SELECT' && !touched.has(element) && fields.matches(element, field, 'Male');
        if (fields.read(element) && !completePrefix && !replaceDefaultGender) {
          if (editingIdentity || guide.active?.element === element || (fields.legacyPilgrimPage() && field === 'gender')) pending.push({ index, field, key, element, value });
          continue;
        }
        // A site may clear or remount a field after change. Try once per row and offer the guide.
        const options = element.options ? Array.from(element.options, o => [o.value, o.text]) : [];
        const signature = JSON.stringify([value, options]);
        if ((!touched.has(element) || completePrefix) && !fields.manualOnly(element) && !fields.protectedPilgrimInput(element) &&
            attempts.get(field) !== signature && !element.readOnly) {
          attempts.set(field, signature);
          const originalValue = element.value;
          const accepted = fields.setValue(element, field, value, completePrefix ? prefix : '', replaceDefaultGender);
          if (accepted && field !== 'name') selection.filled.set(field, { element, originalValue });
          wrote = true;
        }
        if (!fields.matches(element, field, value)) pending.push({ index, field, key, element, value });
      }
    }
    if (wrote) {
      // Frameworks can clear the value property without mutating the DOM.
      for (const delay of [200, 900, 2500]) setTimeout(schedule, delay);
    }
    const guideFields = followRow ? pending.filter(item => item.index === currentIndex) : pending;
    const guideConflicts = [...new Set(conflicts)].filter(number => !followRow || number === currentIndex + 1);
    const messages = [];
    if (guideFields.length) messages.push(`${guideFields.length} ${guideFields.length === 1 ? 'field needs' : 'fields need'} your input.`);
    if (guideConflicts.length) messages.push(`Check the existing identity in pilgrim row ${guideConflicts.join(', ')}.`);
    if (locked) messages.push('Some fields are locked. Complete the preceding steps on the page.');
    if (!messages.length && (followRow ? currentSelection : selectedRows)) messages.push('Review the details on the page before continuing.');
    if (currentSelection) messages.unshift(`Pilgrim ${currentIndex + 1} · ${currentSelection.person.name}.`);
    if (!savedPilgrims.length) messages.push('Open the extension and choose Save pilgrim to use the guide here.');
    else if (!pilgrims.length) messages.push('Open the extension and update a saved pilgrim’s details to enable autofill.');
    else if (rows.some(row => row.name && !selections.has(row.container))) messages.push('Type the first letter of a saved pilgrim’s name in their row.');
    guide.updateChoices(choosing);
    guide.update(guideFields, messages.join(' '), savedPilgrims, hasPasteBlock, currentSelection, locked);
  }

  const onPracticePage = location.origin === new URL(chrome.runtime.getURL('/')).origin;
  const onLegacyHost = location.hostname === 'tirupatibalaji.ap.gov.in';

  async function load() {
    const version = ++loadVersion;
    let settings;
    try {
      if (!onLegacyHost || fields.legacyPilgrimPage()) {
        settings = onPracticePage ? await chrome.storage.local.get(['pilgrims', 'enabled'])
          : await chrome.runtime.sendMessage({type: 'pilgrims.read'});
      }
    } catch { settings = null; }
    settings ??= {enabled: false};
    if (version !== loadVersion) return;
    savedPilgrims = (Array.isArray(settings.pilgrims) ? settings.pilgrims : []).filter(person =>
      typeof person?.name === 'string' && person.name.trim());
    pilgrims = savedPilgrims.filter(person => ['Male', 'Female'].includes(person.gender) &&
      person.idType === 'Aadhaar' && /^[0-9]{12}$/.test(person.idNumber));
    enabled = settings.enabled !== false;
    observer.disconnect();
    selections = new WeakMap();
    choosing = null;
    currentRow = null;
    guide.reset();
    const typed = pendingName;
    pendingName = null;
    if (!enabled) return;
    if (typed && typed.url === location.href && document.activeElement === typed.element && typed.element.value === typed.value) {
      const row = fields.findRows().find(item => item.name === typed.element);
      if (row) matchName(row, typed);
    }
    observer.observe(document, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'disabled', 'readonly', 'aria-hidden',
        'aria-disabled', 'aria-selected', 'aria-expanded', 'aria-valuetext', 'aria-label', 'placeholder', 'value', 'onpaste']
    });
    schedule();
  }

  if (onPracticePage) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && ('enabled' in changes || 'pilgrims' in changes)) void load();
    });
  } else {
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id === chrome.runtime.id && message?.type === 'pilgrims.changed') void load();
    });
  }
  if (onLegacyHost) {
    let onForm = fields.legacyPilgrimPage();
    function checkPage() {
      if (onForm === fields.legacyPilgrimPage()) return;
      onForm = !onForm;
      enabled = null;
      void load();
    }
    window.addEventListener('hashchange', checkPage);
    window.navigation?.addEventListener('currententrychange', checkPage);
  }
  void load();
})();
