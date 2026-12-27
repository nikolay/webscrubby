const get = id => document.getElementById(id);
const statusLine = get("status");
let tabId;
let site;
let original;

async function request(type, fields = {}) {
  const result = await chrome.runtime.sendMessage({ type, tabId, ...fields });
  if (!result || result.error) throw Error("Action failed");
  return result;
}

function render(settings) {
  const excluded = settings.excludedHosts.find(host => WebScrubbyScrubber.hostMatches(site, [host]));
  get("enabled").checked = settings.enabled;
  get("enabled").disabled = false;
  get("site").checked = !!excluded;
  get("site").disabled = !site || !settings.enabled;
  get("host").textContent = excluded || site || "this site";
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab.id;
  site = /^https?:/.test(tab.url) ? WebScrubbyScrubber.hostnameFromUrl(tab.url) : "";
  const info = await request("status");
  original = info.original;
  render(info.settings);
  get("copy").disabled = !site;
  get("restore").hidden = !original;
  get("resume").hidden = !info.paused;
  if (info.failed) statusLine.textContent = "Copy failed. Please try again.";
}

for (const id of ["enabled", "site"]) {
  const toggle = get(id);
  toggle.onchange = async () => {
    toggle.disabled = true;
    try {
      const fields = id === "enabled" ? { enabled: toggle.checked }
        : { host: get("host").textContent, disabled: toggle.checked };
      render((await request("settings", fields)).settings);
      statusLine.textContent = "";
    } catch {
      toggle.checked = !toggle.checked;
      toggle.disabled = false;
      statusLine.textContent = "Could not save settings.";
    }
  };
}

for (const id of ["copy", "restore", "resume"]) {
  get(id).onclick = async () => {
    try {
      await request(id, id === "restore" ? { original } : {});
      if (id === "resume") get(id).hidden = true;
      statusLine.textContent = id === "copy" ? "Copied." : id === "resume" ? "Cleanup resumed." : "Opened.";
    } catch {
      statusLine.textContent = id === "copy" ? "Copy failed. Please try again." : "Could not update this tab.";
    }
  };
}
start().catch(() => { statusLine.textContent = "Could not load settings."; });
