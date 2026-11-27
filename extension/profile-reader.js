"use strict";

const portals = new Set(["https://ttdevasthanams.ap.gov.in", "https://tirupatibalaji.ap.gov.in"]);

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "pilgrims.read" || sender.id !== chrome.runtime.id || !sender.tab ||
      sender.frameId !== 0 || !portals.has(sender.origin) || !sender.url?.startsWith(sender.origin + "/")) return;

  // Chrome can retain trusted-context-only access to local storage after an in-place downgrade.
  chrome.storage.local.get(["enabled", "pilgrims"]).then(({enabled = true, pilgrims}) => {
    respond({enabled, pilgrims: enabled && Array.isArray(pilgrims) ? pilgrims : []});
  }, () => respond({enabled: false, pilgrims: []}));
  return true;
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !("pilgrims" in changes || "enabled" in changes)) return;
  // Send only an invalidation signal to our own top-frame content scripts. They request fresh profiles.
  void chrome.tabs.query({}).then(tabs => Promise.all(tabs.filter(tab => tab.id >= 0).map(tab =>
    chrome.tabs.sendMessage(tab.id, {type: "pilgrims.changed"}, {frameId: 0}).catch(() => {}))));
});
