"use strict";

const profiles = document.querySelector("#profiles");
const template = document.querySelector("#profile");
const workspace = document.querySelector("#workspace");
const add = document.querySelector("#add-pilgrim");
const save = document.querySelector("#save");
const enabled = document.querySelector("#enabled");
const statusLine = document.querySelector("#status");
const editor = document.querySelector("#editor");
const settings = document.querySelector(".settings");
const viewAll = document.querySelector("#view-all");
const savedView = document.querySelector("#saved-view");
const backToEditor = document.querySelector("#back-to-editor");
const savedList = document.querySelector("#saved-list");
const savedMessage = document.querySelector("#saved-message");
const profileKeys = ["name", "age", "gender", "idType", "idNumber"];
const previousIds = new WeakMap();
const savedCards = new WeakMap();
let lastSaved;
let savedReadVersion = 0;

async function refreshSavedView() {
  const version = ++savedReadVersion;
  const {pilgrims} = await chrome.storage.local.get({pilgrims: []}).catch(() => ({}));
  if (savedView.hidden || version !== savedReadVersion) return;
  savedList.replaceChildren();
  if (!Array.isArray(pilgrims)) {
    savedMessage.textContent = "Couldn’t load saved pilgrims. Return to the editor and try again.";
    return;
  }
  savedMessage.textContent = pilgrims.length ? "" : "No pilgrims saved yet.";
  const rowTemplate = document.querySelector("#saved-pilgrim");
  pilgrims.forEach((pilgrim, index) => {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    row.querySelector("h3").textContent = pilgrim?.name || "Pilgrim " + (index + 1);
    row.querySelector(".saved-age").textContent = String(pilgrim?.age ?? "") || "—";
    row.querySelector(".saved-gender").textContent = pilgrim?.gender || "—";
    const type = pilgrim?.idType || "ID";
    const number = String(pilgrim?.idNumber ?? "");
    row.querySelector(".saved-id-label").textContent = type + " number";
    row.querySelector(".saved-id-number").textContent = (type === "Aadhaar" ? globalThis.formatAadhaar(number) : number) || "—";
    savedList.append(row);
  });
}

viewAll.addEventListener("click", () => {
  settings.hidden = editor.hidden = true;
  savedView.hidden = false;
  backToEditor.focus();
  savedMessage.textContent = "Loading saved pilgrims…";
  void refreshSavedView();
});

backToEditor.addEventListener("click", () => {
  savedView.hidden = true;
  savedList.replaceChildren();
  settings.hidden = editor.hidden = false;
  viewAll.focus();
});

function rememberSavedCard(card, pilgrim) {
  const values = Array.from(card.querySelectorAll("[name]"), field => field.value);
  savedCards.set(card, {pilgrim, values});
}

function updateHeadings() {
  Array.from(profiles.children).forEach((card, index) => {
    const number = index + 1;
    const name = card.querySelector("[name=name]").value.trim();
    card.querySelector(".number").textContent = number;
    card.querySelector(".summary-name").textContent = name || "Pilgrim " + number;
    card.querySelector("summary").setAttribute("aria-label", name ? "Pilgrim " + number + ", " + name : "Pilgrim " + number);
    card.querySelector("[data-action=up]").hidden = index === 0;
  });
  document.querySelector("#empty").hidden = profiles.childElementCount > 0;
}

function addCard(pilgrim, open = true) {
  const card = template.content.firstElementChild.cloneNode(true);
  for (const field of card.querySelectorAll("[name]")) {
    const stored = pilgrim?.[field.name];
    if (typeof stored !== "string" && typeof stored !== "number") continue;
    if (field.name === "gender" && stored !== "Male" && stored !== "Female") continue;
    if (field.name === "idNumber" && pilgrim.idType !== "Aadhaar") continue;
    field.value = String(stored);
  }
  if (pilgrim && pilgrim.idType !== "Aadhaar") {
    previousIds.set(card, {idType: pilgrim.idType, idNumber: pilgrim.idNumber});
    const input = card.querySelector("[name=idNumber]");
    input.required = false;
    const note = card.querySelector(".id-note");
    note.textContent = pilgrim.idType || pilgrim.idNumber
      ? "This profile uses a different ID. Enter an Aadhaar number to replace it."
      : "This saved profile has no ID. Enter an Aadhaar number to add one.";
    note.hidden = false;
  }
  card.open = open;
  profiles.append(card);
  if (pilgrim) rememberSavedCard(card, pilgrim);
  return card;
}

add.addEventListener("click", () => {
  for (const card of profiles.children) card.open = false;
  const card = addCard();
  updateHeadings();
  card.querySelector("[name=name]").focus();
  statusLine.textContent = "Pilgrim " + profiles.childElementCount + " added. Enter their details, then choose Save pilgrim.";
});

profiles.addEventListener("input", event => {
  if (event.target.name === "name") updateHeadings();
  event.target.setCustomValidity("");
  statusLine.textContent = "Choose Save pilgrim to keep your changes.";
});

profiles.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const card = button.closest("details");
  switch (button.dataset.action) {
    case "up":
      if (card.previousElementSibling) profiles.insertBefore(card, card.previousElementSibling);
      card.querySelector("summary").focus();
      break;
    case "remove": {
      const neighbor = card.nextElementSibling || card.previousElementSibling;
      card.remove();
      (neighbor?.querySelector("summary") || add).focus();
      break;
    }
  }
  updateHeadings();
  statusLine.textContent = "Choose Save pilgrim to keep your changes.";
});

function readProfile(card) {
  const fields = Object.fromEntries(Array.from(card.querySelectorAll("[name]"), field => [field.name, field]));
  const {name, age, gender, idNumber} = fields;
  name.value = name.value.trim();
  const digits = idNumber.value.replace(/[\s-]/g, "");
  if (/^[0-9]{12}$/.test(digits)) idNumber.value = digits;
  idNumber.setCustomValidity(idNumber.validity.patternMismatch ? "Enter the 12 digits on the Aadhaar card." : "");
  for (const field of Object.values(fields)) {
    if (field.validity.valid) continue;
    card.open = true;
    field.focus();
    field.reportValidity();
    const label = field.labels[0].firstChild.textContent.trim();
    statusLine.textContent = "Check “" + label + "” for pilgrim " + card.querySelector(".number").textContent + ".";
    return null;
  }
  const id = idNumber.value ? {idType: "Aadhaar", idNumber: idNumber.value} : previousIds.get(card);
  return {name: name.value, age: String(age.valueAsNumber), gender: gender.value, ...id};
}

editor.addEventListener("submit", async event => {
  event.preventDefault();
  if (save.disabled) return;
  const pilgrims = [];
  const unusedCards = [];
  for (const card of profiles.children) {
    const fields = Array.from(card.querySelectorAll("[name]"));
    const saved = savedCards.get(card);
    if (!saved && fields.every(field => !field.value.trim() && !field.validity.badInput)) {
      unusedCards.push(card);
      continue;
    }
    // An untouched older profile can contain values the current editor cannot represent.
    const unchanged = saved && fields.every((field, index) => field.value === saved.values[index] && !field.validity.badInput);
    const pilgrim = unchanged ? saved.pilgrim : readProfile(card);
    if (!pilgrim) return;
    pilgrims.push(pilgrim);
  }
  workspace.disabled = add.disabled = save.disabled = true;
  try {
    await navigator.locks.request("darshan-profile-editor", async () => {
      const current = await chrome.storage.local.get({pilgrims: []});
      if (JSON.stringify(current.pilgrims, profileKeys) !== lastSaved) {
        statusLine.textContent = "Profiles changed in another editor. Reopen or reload this editor, then reapply your edits.";
        return;
      }
      await chrome.storage.local.set({pilgrims});
      lastSaved = JSON.stringify(pilgrims, profileKeys);
      for (const card of unusedCards) card.remove();
      updateHeadings();
      for (const [index, card] of Array.from(profiles.children).entries()) {
        rememberSavedCard(card, pilgrims[index]);
        const input = card.querySelector("[name=idNumber]");
        if (input.value && previousIds.delete(card)) {
          input.required = true;
          card.querySelector(".id-note").hidden = true;
        }
      }
      statusLine.textContent = pilgrims.length === 1 ? "1 pilgrim saved." : pilgrims.length + " pilgrims saved.";
    });
  } catch {
    statusLine.textContent = "Couldn’t save your profiles. Try saving again.";
  } finally {
    workspace.disabled = add.disabled = save.disabled = false;
  }
});

enabled.addEventListener("change", async () => {
  enabled.disabled = true;
  try {
    await chrome.storage.local.set({enabled: enabled.checked});
  } catch {
    enabled.checked = !enabled.checked;
    statusLine.textContent = "Couldn’t update autofill. Try the switch again.";
  } finally {
    enabled.disabled = false;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.enabled) enabled.checked = changes.enabled.newValue !== false;
  if (changes.pilgrims && !savedView.hidden) void refreshSavedView();
});

async function loadProfiles() {
  try {
    const saved = await chrome.storage.local.get({pilgrims: [], enabled: true});
    if (!Array.isArray(saved.pilgrims)) throw new Error("Invalid pilgrim list");
    lastSaved = JSON.stringify(saved.pilgrims, profileKeys);
    enabled.checked = saved.enabled !== false;
    if (saved.pilgrims.length) {
      saved.pilgrims.forEach((pilgrim, index) => addCard(pilgrim, index === 0));
    } else {
      addCard();
    }
    updateHeadings();
    workspace.disabled = add.disabled = save.disabled = enabled.disabled = false;
  } catch {
    statusLine.textContent = "Couldn’t load your profiles. Close and reopen the extension.";
  }
}

loadProfiles();
