importScripts("src/scrubber.js");

const RULES_URL = chrome.runtime.getURL("rules/query-params.json");
const CONTEXT_MENU_ID = "copy-scrubbed-link";
const scrubber = WebScrubbyScrubber;
const defaults = { enabled: true, excludedHosts: [] };
const dnr = chrome.declarativeNetRequest;
let rulesPromise;
let creatingDocument;
let queue = Promise.resolve();

function serialize(action) {
  const result = queue.then(action);
  queue = result.catch(error => {
    if (!/browser is shutting down/i.test(error.message)) console.error("WebScrubby:", error.message);
  });
  return result;
}

function runtimeLastErrorMessage() {
  const error = chrome.runtime.lastError;
  return error ? error.message || String(error) : "";
}

function logContextMenuError(action) {
  const message = runtimeLastErrorMessage();

  if (!message || /duplicate id/i.test(message)) {
    return;
  }

  console.error("WebScrubby could not " + action + " context menu:", message);
}

function loadRules() {
  if (!rulesPromise) {
    rulesPromise = fetch(RULES_URL).then(function parseRules(response) {
      if (!response.ok) {
        throw new Error("Could not load WebScrubby rules.");
      }

      return response.json();
    });
  }

  return rulesPromise;
}

function createContextMenu() {
  chrome.contextMenus.removeAll(function recreateContextMenu() {
    logContextMenuError("reset");

    chrome.contextMenus.create({
      contexts: ["link"],
      id: CONTEXT_MENU_ID,
      title: "Copy scrubbed link"
    }, function handleContextMenuCreated() {
      logContextMenuError("create");
    });
  });
}

async function preferences() {
  return (await chrome.storage.local.get("settings")).settings || defaults;
}

async function installDeclarativeRules(settings) {
  const addRules = [];
  if (settings.enabled) {
    const rules = await loadRules();
    const condition = { resourceTypes: ["main_frame"], requestMethods: ["get"] };
    if (settings.excludedHosts.length) {
      condition.excludedRequestDomains = settings.excludedHosts;
      condition.excludedInitiatorDomains = settings.excludedHosts;
    }
    const removeParams = scrubber.getUnrestrictedExactParameters(rules);
    addRules.push({
      id: 1, priority: 1,
      condition: { ...condition, regexFilter: "^https?://.*[?&]" },
      action: { type: "redirect", redirect: { transform: { queryTransform: { removeParams } } } }
    }, {
      id: 2, priority: 2,
      condition: { ...condition, regexFilter: "[?&](" + rules.protectedParameters.join("|") + ")(=|&|$)" },
      action: { type: "allow" }
    });
  }
  await dnr.updateDynamicRules({ removeRuleIds: [1, 2], addRules });
}

async function saveSettings(message) {
  const previous = await preferences();
  const excluded = new Set(previous.excludedHosts);
  if (message.host) {
    const host = scrubber.normalizeHost(message.host);
    if (!host || new URL("https://" + host).hostname !== host) throw Error("Invalid site");
    if (message.disabled) excluded.add(host);
    else excluded.delete(host);
  }
  const settings = {
    enabled: typeof message.enabled === "boolean" ? message.enabled : previous.enabled,
    excludedHosts: [...excluded]
  };
  await installDeclarativeRules(settings);
  try {
    await chrome.storage.local.set({ settings });
  } catch (error) {
    await installDeclarativeRules(previous);
    throw error;
  }
  return { settings };
}

async function ensureOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (!contexts.length) {
    await chrome.offscreen.createDocument({
      justification: "Copy links chosen by the user.",
      reasons: ["CLIPBOARD"],
      url: "offscreen.html"
    });
  }
}

async function copyToClipboard(text) {
  creatingDocument ||= ensureOffscreenDocument().finally(() => { creatingDocument = null; });
  await creatingDocument;

  const response = await chrome.runtime.sendMessage({
    target: "offscreen",
    text: text,
    type: "copy-to-clipboard"
  });

  if (!response || response.ok !== true) {
    throw new Error((response && response.error) || "Clipboard copy failed.");
  }
}

async function copyLink(url, pageUrl) {
  const result = scrubber.scrubUrl(url, {
    rules: await loadRules(), manual: true,
    referrerHostname: scrubber.hostnameFromUrl(pageUrl), allowNoReferrer: !pageUrl
  });
  await copyToClipboard(result.url);
}

async function feedback(tabId, error) {
  if (!Number.isInteger(tabId)) return;
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#a52622" });
  await chrome.action.setBadgeText({ tabId, text: error ? "!" : "" });
  await chrome.action.setTitle({ tabId, title: error ? "WebScrubby: copy failed. Try again." : "WebScrubby" });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !info.linkUrl) return;
  copyLink(info.linkUrl, info.frameUrl || info.pageUrl)
    .then(() => feedback(tab?.id, false), () => feedback(tab?.id, true))
    .catch(() => {});
});

function initialize() {
  serialize(async () => installDeclarativeRules(await preferences()));
}
chrome.runtime.onInstalled.addListener(() => {
  createContextMenu();
  initialize();
});
chrome.runtime.onStartup.addListener(initialize);

// Keep only the last matching original per tab, never a persistent URL log.
const tabKey = id => "tab:" + id;
async function state(id) {
  const key = tabKey(id);
  return (await chrome.storage.session.get(key))[key] || {};
}
function storeTab(id, data) {
  return chrome.storage.session.set({ [tabKey(id)]: data });
}

async function remember(id, original, clean) {
  if (!original || !clean || original === clean || original.length > 16384) return;
  const data = await state(id);
  if (data.paused) return;
  const rules = await loadRules();
  const result = scrubber.scrubUrl(original, { rules, allowNoReferrer: true });
  if (result.url !== clean && scrubber.scrubUrl(original, { rules }).url !== clean) {
    // A network transform can be only the first part of the final cleanup.
    const networkOnly = { parameters: scrubber.getUnrestrictedExactParameters(rules)
      .map(name => ({ name, match: "exact", caseSensitive: true })) };
    if (scrubber.scrubUrl(original, { rules: networkOnly }).url !== clean) return;
  }
  const prior = data.last?.clean === original ? data.last.original : original;
  await storeTab(id, { ...data, last: { original: prior, clean } });
}

const mainFrames = { url: [{ schemes: ["http", "https"] }] };
chrome.webNavigation.onBeforeNavigate.addListener(details => {
  if (details.frameId || details.tabId < 0) return;
  serialize(async () => {
    const data = await state(details.tabId);
    if (data.paused) return;
    const { enabled, excludedHosts } = await preferences();
    if (!enabled) return;
    const candidate = scrubber.scrubUrl(details.url, { rules: await loadRules(), excludedHosts });
    const pending = candidate.changed && details.url.length <= 16384 ? details.url : "";
    await storeTab(details.tabId, { ...data, pending });
  });
}, mainFrames);

chrome.webNavigation.onCommitted.addListener(details => {
  const { tabId, url, documentId, frameId, transitionType, transitionQualifiers } = details;
  if (frameId || tabId < 0) return;
  serialize(async () => {
    const data = await state(tabId);
    if (data.paused) return;
    const direct = ["typed", "auto_bookmark", "generated", "keyword", "keyword_generated"].includes(transitionType)
      && !transitionQualifiers.some(q => ["server_redirect", "client_redirect", "forward_back"].includes(q));
    const next = { direct: direct ? documentId : undefined };
    if (data.last?.clean === url) next.last = data.last;
    await storeTab(tabId, next);
    if (data.pending && data.pending !== url) await remember(tabId, data.pending, url);
    if (direct) {
      chrome.tabs.sendMessage(tabId, { type: "direct", url }, { documentId }).catch(() => {});
    }
  });
}, mainFrames);

chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId, url }) => {
  serialize(async () => {
    const { last } = await state(sourceTabId);
    if (last?.clean === url) await remember(tabId, last.original, url);
  });
});

async function pauseTab(tabId, paused) {
  await dnr.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: paused ? [{
      id: tabId, priority: 3, action: { type: "allow" },
      condition: { tabIds: [tabId], resourceTypes: ["main_frame"] }
    }] : []
  });
  await storeTab(tabId, { paused });
  if (!paused) chrome.tabs.sendMessage(tabId, { type: "resume" }).catch(() => {});
}

chrome.tabs.onRemoved.addListener(id => {
  serialize(async () => {
    if ((await state(id)).paused) await dnr.updateSessionRules({ removeRuleIds: [id] });
    await chrome.storage.session.remove(tabKey(id));
  });
});

async function handleMessage(message, sender) {
  if (sender.tab && message.type === "config") {
    const data = await state(sender.tab.id);
    return {
      rules: await loadRules(), settings: await preferences(), paused: !!data.paused,
      direct: !!data.direct && sender.documentId === data.direct,
      topHost: scrubber.hostnameFromUrl(sender.tab.url)
    };
  }
  if (sender.tab && ["link", "display"].includes(message.type)) {
    await remember(sender.tab.id, message.original, message.clean);
    return {};
  }
  if (sender.url !== chrome.runtime.getURL("popup.html")) throw Error("Unknown request");
  if (message.type === "settings") return saveSettings(message);
  const tab = await chrome.tabs.get(message.tabId);
  const data = await state(tab.id);
  const original = data.last && data.last.clean === tab.url ? data.last.original : null;
  if (message.type === "status") {
    return {
      settings: await preferences(), original, paused: !!data.paused,
      failed: (await chrome.action.getBadgeText({ tabId: tab.id })) === "!"
    };
  }
  if (message.type === "resume") {
    await pauseTab(tab.id, false);
  } else if (message.type === "copy" && /^https?:/.test(tab.url)) {
    await copyLink(tab.url);
    await feedback(tab.id, false);
  } else if (message.type === "restore" && original && original === message.original) {
    const fresh = await chrome.tabs.create({ url: "about:blank", active: false });
    try {
      await pauseTab(fresh.id, true);
      await chrome.tabs.update(fresh.id, { url: original, active: true });
    } catch (error) {
      await chrome.tabs.remove(fresh.id);
      throw error;
    }
  } else {
    throw Error("Page changed");
  }
  return {};
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target === "offscreen") return false;
  serialize(() => handleMessage(message, sender)).then(respond, () => respond({ error: true }));
  return true;
});
