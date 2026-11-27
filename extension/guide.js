(() => {
  const labels = { name: 'Full name', age: 'Age', gender: 'Gender', idType: 'ID proof', idNumber: 'ID number' };
  let host, panel, active, dismissed = false;
  let pending = [], note = '';
  let choices = null, dismissedChoice = null;
  let copyState = '';
  let savedPilgrims = [], pasteRestricted = false, rosterPreference = null, renderedRoster = null;
  let guidedSelection = null, dismissedSelection = null;
  let autoCopy = false;
  const skipped = new Set();

  function pasteable(item) {
    // The portal's shared numeric Age control filters Ctrl/Cmd+V, including on accommodation forms.
    if (item?.field === 'age' &&
        globalThis.TTDPilgrimFields.protectedPilgrimInput(item.element) && item.element.type === 'number') return false;
    return item && !['gender', 'idType'].includes(item.field) &&
      !globalThis.TTDPilgrimFields.manualOnly(item.element) && !globalThis.TTDPilgrimFields.pasteBlocked(item.element);
  }

  function canAutoCopy(item) {
    const fields = globalThis.TTDPilgrimFields;
    return guidedSelection && item && (fields.legacyPilgrimPage() || fields.protectedPilgrimInput(item.element));
  }

  async function copyValue(item) {
    if (!pasteable(item)) return;
    let result;
    try {
      await navigator.clipboard.writeText(item.value);
      result = 'copied';
    } catch {
      result = 'denied';
    }
    if (active === item) { copyState = result; render(); }
  }

  function selectNamePrefix({ field, element, value }) {
    if (field !== 'name' || !(element instanceof HTMLInputElement) || element.selectionStart === null) return;
    const prefix = globalThis.TTDPilgrimFields.read(element).normalize().toLowerCase();
    if (prefix && value.normalize().toLowerCase().startsWith(prefix)) element.select();
  }

  function selectField(target) {
    active?.element.removeAttribute('data-ttd-guide-field');
    active = target;
    copyState = '';
    if (active) {
      active.element.setAttribute('data-ttd-guide-field', '');
      active.element.focus({ preventScroll: true });
      active.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (!guidedSelection || autoCopy) {
        selectNamePrefix(active);
        void copyValue(active);
      }
    }
  }

  function closeChoices() {
    const { element } = choices;
    updateChoices(null);
    dismissedChoice = { element, value: element.value };
    element.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', event => {
    if (!choices || !event.isTrusted || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    const inName = event.target === choices.element;
    const buttons = panel.getElementById('choices').children;
    const index = Array.from(buttons).indexOf(panel.activeElement);
    if (!inName && index === -1) return;
    if (event.key === 'Escape') closeChoices();
    else if (event.key === 'ArrowDown' || (inName && event.key === 'Tab' && !event.shiftKey)) {
      buttons[Math.min(index + 1, buttons.length - 1)].focus();
    } else if (index >= 0 && event.key === 'ArrowUp') {
      (buttons[index - 1] || choices.element).focus();
    } else if (index === 0 && event.key === 'Tab' && event.shiftKey) {
      choices.element.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  function placeGuide(left, top) {
    const viewport = document.documentElement;
    host.style.right = 'auto';
    host.style.left = Math.max(0, Math.min(left, viewport.clientWidth - host.offsetWidth)) + 'px';
    host.style.top = Math.max(0, Math.min(top, viewport.clientHeight - host.offsetHeight)) + 'px';
  }

  function keepGuideVisible() {
    if (!host?.style.left) return;
    const { left, top } = host.getBoundingClientRect();
    placeGuide(left, top);
  }
  const guideResize = new ResizeObserver(keepGuideVisible);
  window.addEventListener('resize', keepGuideVisible);

  function enableDragging(header) {
    let drag;
    header.onpointerdown = event => {
      if (drag || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
      const { left, top } = host.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX - left, y: event.clientY - top };
      header.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    header.onpointermove = event => {
      if (drag?.id === event.pointerId) placeGuide(event.clientX - drag.x, event.clientY - drag.y);
    };
    header.onlostpointercapture = event => {
      if (drag?.id === event.pointerId) drag = null;
    };
    header.onkeydown = event => {
      if (event.target !== header || event.altKey || event.ctrlKey || event.metaKey) return;
      const { left, top } = host.getBoundingClientRect();
      const step = 16;
      switch (event.key) {
        case 'ArrowLeft': placeGuide(left - step, top); break;
        case 'ArrowRight': placeGuide(left + step, top); break;
        case 'ArrowUp': placeGuide(left, top - step); break;
        case 'ArrowDown': placeGuide(left, top + step); break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
  }

  function mount() {
    host = document.createElement('aside');
    host.setAttribute('data-ttd-pilgrim-guide', '');
    host.setAttribute('aria-label', 'chandra_ttd_auto_fill');
    panel = host.attachShadow({ mode: 'closed' });
    panel.innerHTML = `
      <style>
        :host { all: initial; position: fixed; inset: 16px 0 auto; margin: 0 auto; z-index: 2147483647;
          display: block; width: min(295px, calc(100vw - 32px)); color-scheme: light; }
        section { box-sizing: border-box; padding: 16px; border: 1px solid #d9cbbd; border-radius: 14px;
          color: #322c27; background: #fffcf7; box-shadow: 0 8px 32px #35230d29;
          font: 14px/1.45 Arial, sans-serif; text-align: left;
          max-height: calc(100dvh - 32px); overflow-y: auto; overscroll-behavior: contain; }
        header, footer { display: flex; align-items: center; gap: 8px; }
        header { position: sticky; top: 0; z-index: 1; background: #fffcf7; justify-content: space-between;
          font-weight: bold; cursor: grab; user-select: none; touch-action: none; }
        header:active { cursor: grabbing; }
        button { font: inherit; cursor: pointer; border-radius: 7px; border: 1px solid #ab9586;
          background: transparent; color: #49392d; padding: 5px 10px; }
        header:focus-visible, button:focus-visible { outline: 2px solid #954318; outline-offset: 2px; }
        #dismiss { border: 0; font-size: 20px; padding: 0 5px; line-height: 1.2; }
        #start, #copy { background: #843b1c; border-color: #843b1c; color: white; }
        p { margin: 6px 0 0; }
        output { display: block; margin-top: 4px; font-size: 19px; font-weight: bold;
          user-select: all; overflow-wrap: anywhere; }
        output.id-number { white-space: nowrap; overflow-x: auto; }
        :host([data-roster]) { width: min(590px, calc(100vw - 32px)); }
        #view-pilgrims, #roster { margin-top: 10px; }
        #roster { max-height: min(36vh, 19rem); overflow: auto; }
        table { width: 100%; border-collapse: separate; border-spacing: 0; text-align: left; }
        caption { text-align: left; font-weight: bold; padding-bottom: 4px; }
        th, td { border-bottom: 1px solid #e3dace; padding: 5px; vertical-align: top; }
        thead th { position: sticky; top: 0; background: #fffcf7; color: #655244; font-size: 12px; }
        tbody th, tbody td { font-weight: bold; }
        tbody th { overflow-wrap: anywhere; }
        td:last-child { white-space: nowrap; font-variant-numeric: tabular-nums; }
        @media (max-width: 560px) {
          table, tbody { display: block; }
          thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
          tbody tr { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; padding: 5px 1px; border-bottom: 1px solid #e3dace; }
          tbody th, td { padding: 0; border: 0; }
          tbody th { grid-column: 1 / -1; }
          td::before { content: attr(data-label); display: block; font-size: 11px; font-weight: normal; color: #655244; }
        }
        #choices { display: grid; gap: 5px; margin-top: 8px; max-height: min(45vh, 16rem); overflow-y: auto; padding: 3px; }
        #choices button { text-align: left; overflow-wrap: anywhere; }
        footer { margin-top: 10px; flex-wrap: wrap; }
        [hidden] { display: none !important; }
      </style>
      <section>
        <header tabindex="0" role="group" aria-label="Move guide with arrow keys" title="Drag to move the guide, or focus here and use the arrow keys">
          chandra_ttd_auto_fill <button id="dismiss" aria-label="Dismiss guide" title="Dismiss guide">×</button>
        </header>
        <p id="status" role="status"></p><div id="choices" role="group" aria-labelledby="status" hidden></div>
        <output id="value" aria-live="off"></output><p id="hint"></p>
        <footer><button id="start">Start guide</button>
          <button id="auto-copy" title="Copy the name, age and Aadhaar as each field is highlighted" hidden>Auto-copy this pilgrim</button>
          <button id="copy">Copy value</button><button id="skip">Skip field</button></footer>
        <button id="view-pilgrims" type="button" aria-controls="roster" aria-expanded="false" hidden>View all pilgrims</button>
        <div id="roster" hidden><table><caption>Saved pilgrims</caption>
          <thead><tr><th scope="col">Full name</th><th scope="col">Age</th><th scope="col">Gender</th><th scope="col">ID proof</th><th scope="col">Aadhaar number</th></tr></thead>
          <tbody></tbody></table></div>
      </section>`;
    panel.getElementById('dismiss').onclick = () => {
      if (choices) closeChoices();
      else {
        const selection = guidedSelection;
        reset();
        dismissed = true;
        dismissedSelection = selection;
      }
    };
    panel.getElementById('start').onclick = event => {
      if (!event.isTrusted) return;
      skipped.clear();
      selectField(pending[0]);
      render();
    };
    panel.getElementById('skip').onclick = () => {
      if (active) skipped.add(active.key);
      selectField(pending.find(item => !skipped.has(item.key)));
      render();
    };
    panel.getElementById('copy').onclick = event => {
      if (!active || !event.isTrusted) return;
      active.element.focus();
      selectNamePrefix(active);
      void copyValue(active);
    };
    panel.getElementById('auto-copy').onclick = event => {
      if (!event.isTrusted || !active?.element.isConnected || !canAutoCopy(active)) return;
      autoCopy = !autoCopy;
      active.element.focus({ preventScroll: true });
      if (autoCopy && pasteable(active)) {
        selectNamePrefix(active);
        void copyValue(active);
      }
      render();
    };
    panel.getElementById('view-pilgrims').onclick = event => {
      if (!event.isTrusted) return;
      rosterPreference = !(rosterPreference ?? pasteRestricted);
      render();
    };
    enableDragging(panel.querySelector('header'));
    document.body.append(host);
    guideResize.observe(host);
  }

  function updateChoices(next) {
    if (host && !host.isConnected) reset();
    if (next && !next.element.isConnected) next = null;
    if (dismissedChoice && next?.element === dismissedChoice.element &&
        next.element.value === dismissedChoice.value) next = null;
    else dismissedChoice = null;
    if (next === choices) return;
    choices = next;
    if (choices) {
      dismissed = false;
      selectField(null);
      if (!host) mount();
    }
    const list = panel.getElementById('choices');
    list.replaceChildren();
    list.hidden = !choices;
    if (choices) {
      const descriptions = choices.people.map(person =>
        [person.name, person.age && `Age ${person.age}`, person.gender].filter(Boolean).join(' · '));
      const seen = new Set(), duplicates = new Set();
      const keys = descriptions.map(label => label.normalize().trim().replace(/\s+/g, ' ').toLowerCase());
      for (const key of keys) {
        if (seen.has(key)) duplicates.add(key);
        seen.add(key);
      }
      choices.people.forEach((person, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        const number = String(person.idNumber || '').replace(/\s/g, '');
        const suffix = duplicates.has(keys[index]) && number.length > 4 ? ` · ID ending ${number.slice(-4)}` : '';
        button.textContent = descriptions[index] + suffix;
        button.onclick = event => {
          if (!event.isTrusted || choices !== next) return;
          closeChoices();
          next.choose(person);
        };
        list.append(button);
      });
    }
    render();
  }

  function render() {
    if (dismissed) return;
    if (!host) mount();
    const roster = (rosterPreference ?? pasteRestricted) && savedPilgrims.length ? savedPilgrims : null;
    const toggle = panel.getElementById('view-pilgrims');
    toggle.hidden = !savedPilgrims.length;
    toggle.textContent = roster ? 'Hide pilgrims' : 'View all pilgrims';
    toggle.setAttribute('aria-expanded', String(!!roster));
    if (roster !== renderedRoster) {
      const region = panel.getElementById('roster');
      const body = region.querySelector('tbody');
      const numberLabel = roster?.every(person => person.idType === 'Aadhaar') ? 'Aadhaar number' : 'ID number';
      region.querySelector('thead th:last-child').textContent = numberLabel;
      body.replaceChildren();
      for (const person of roster || []) {
        const row = body.insertRow();
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = person.name;
        row.append(name);
        for (const field of ['age', 'gender', 'idType', 'idNumber']) {
          const cell = row.insertCell();
          cell.dataset.label = field === 'idNumber' ? numberLabel : labels[field];
          cell.textContent = field === 'idNumber' && person.idType === 'Aadhaar'
            ? globalThis.formatAadhaar(person.idNumber) : person[field];
        }
      }
      host.toggleAttribute('data-roster', !!roster);
      region.hidden = !roster;
      renderedRoster = roster;
    }
    const choose = active && ['gender', 'idType'].includes(active.field);
    const canPaste = pasteable(active);
    let hint = !guidedSelection && pending.some(pasteable) ? 'Starting the guide copies each pasteable value to your clipboard.' : '';
    if (active) {
      const partial = globalThis.TTDPilgrimFields.read(active.element);
      if (choose) hint = 'Choose this option on the page.';
      else if (partial && !active.value.normalize().toLowerCase().startsWith(partial.normalize().toLowerCase())) hint = 'Check your entry against the saved value.';
      else if (!canPaste) hint = 'Type this value in the highlighted field.';
      else if (copyState === 'copied') hint = 'Copied. Paste into the highlighted field.';
      else if (copyState === 'denied') hint = active.field === 'idNumber'
        ? 'Use Copy value again, or type the 12 digits in the highlighted field.'
        : 'Use Copy value, or select the value above and copy it yourself.';
      else if (autoCopy) hint = 'Preparing the clipboard…';
      else hint = guidedSelection ? 'Choose Copy value and paste it, or type in the highlighted field.' : 'Paste or type this value in the highlighted field.';
    }
    let message = note;
    if (active) {
      const person = guidedSelection ? ` · ${guidedSelection.person.name}` : '';
      message = `Pilgrim ${active.index + 1}${person} · ${labels[active.field]}`;
    }
    if (choices) {
      message = `${choices.people.length} saved pilgrims match. Keep typing or press the down arrow to choose.`;
      hint = '';
    }
    const status = panel.getElementById('status');
    if (status.textContent !== message) status.textContent = message;
    const value = panel.getElementById('value');
    value.textContent = active?.field === 'idNumber' ? globalThis.formatAadhaar(active.value) : active?.value || '';
    value.classList.toggle('id-number', active?.field === 'idNumber');
    panel.getElementById('hint').textContent = hint;
    value.hidden = !active;
    panel.getElementById('hint').hidden = !hint;
    panel.getElementById('start').hidden = !!guidedSelection || !!active || !pending.length;
    const autoButton = panel.getElementById('auto-copy');
    autoButton.hidden = !canAutoCopy(active) ||
      (!autoCopy && !canPaste && !(choose && !pasteRestricted));
    autoButton.textContent = autoCopy ? 'Stop auto-copy' : 'Auto-copy this pilgrim';
    panel.getElementById('copy').hidden = !canPaste || (autoCopy && copyState !== 'denied');
    panel.getElementById('skip').hidden = !active;
    panel.querySelector('footer').hidden = !!choices || !pending.length;
  }

  function update(fields, message, people, pasteBlocked, selection, waitingForField) {
    pending = fields;
    note = message;
    savedPilgrims = people;
    pasteRestricted = pasteBlocked;
    if (guidedSelection !== selection) {
      skipped.clear();
      autoCopy = false;
      copyState = '';
    }
    if (!fields.length && !waitingForField) autoCopy = false;
    guidedSelection = selection;
    if (selection && selection !== dismissedSelection) dismissed = false;
    if (!dismissed && !choices && (active || guidedSelection)) {
      const next = pending.find(item => item.element === active?.element) || pending.find(item => !skipped.has(item.key));
      if (active?.element !== next?.element || active?.value !== next?.value) selectField(next);
    }
    render();
  }

  function reset() {
    selectField(null);
    choices = dismissedChoice = null;
    guideResize.disconnect();
    host?.remove();
    host = panel = null;
    pending = [];
    savedPilgrims = [];
    pasteRestricted = false;
    guidedSelection = dismissedSelection = null;
    autoCopy = false;
    rosterPreference = renderedRoster = null;
    skipped.clear();
    dismissed = false;
  }

  globalThis.TTDPilgrimGuide = { update, updateChoices, reset, get active() { return active; } };
})();
