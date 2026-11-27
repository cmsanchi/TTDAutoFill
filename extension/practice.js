"use strict";

const bodyRows = document.querySelector("tbody");
const typing = document.querySelector("#typing");
const practiceForm = document.querySelector("#practice-form");
const setup = document.querySelector("#setup");

function addRow() {
  const row = document.querySelector("#row").content.cloneNode(true);
  row.querySelector("th").textContent = bodyRows.rows.length + 1;
  bodyRows.append(row);
}

function renderMode() {
  typing.checked = location.hash === "#typing";
  document.querySelector("#restriction").hidden = !typing.checked;
  const count = Math.max(1, bodyRows.rows.length);
  bodyRows.replaceChildren();
  for (let i = 0; i < count; i++) addRow();
}

async function showSetup() {
  try {
    const {enabled, pilgrims} = await chrome.storage.local.get({enabled: true, pilgrims: []});
    const message = !Array.isArray(pilgrims) || !pilgrims.length
      ? "Open Edit saved pilgrims and save a profile to try autofill here."
      : enabled === false ? "Autofill is off. Open Edit saved pilgrims to turn it on." : "";
    setup.hidden = !message;
    setup.textContent = message;
  } catch {
    setup.hidden = false;
    setup.textContent = "Couldn’t read your saved profiles. Open the practice form from the installed extension.";
  }
}

document.querySelector("#add-row").addEventListener("click", addRow);
typing.addEventListener("change", () => { location.hash = typing.checked ? "typing" : "auto"; });
window.addEventListener("hashchange", renderMode);
practiceForm.addEventListener("submit", event => event.preventDefault());
practiceForm.addEventListener("paste", event => {
  if (typing.checked) event.preventDefault();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && ("pilgrims" in changes || "enabled" in changes)) void showSetup();
});
renderMode();
void showSetup();
