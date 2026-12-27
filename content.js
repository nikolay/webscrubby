(function setupWebScrubbyContentScript() {
  const scrubber = WebScrubbyScrubber;
  const youtube = ["youtube.com", "youtu.be"];
  const source = scrubber.normalizeHost(location.hostname);
  const initialUrl = location.href;
  let settings;
  let rules;
  let paused;
  let topHost;
  let revision = 0;

  function enabled() {
    return rules && settings?.enabled && !paused &&
      !scrubber.hostMatches(source, settings.excludedHosts) &&
      !scrubber.hostMatches(topHost, settings.excludedHosts);
  }

  function notify(message) {
    chrome.runtime.sendMessage(message).catch(() => {});
  }

  function onClick(event) {
    if (!enabled() || event.defaultPrevented || event.altKey ||
        event.button !== (event.type === "auxclick" ? 1 : 0)) return;
    const anchor = event.composedPath().find(node => node instanceof HTMLAnchorElement);
    if (!anchor?.href || anchor.hasAttribute("download")) return;
    const original = anchor.href;
    const result = scrubber.scrubUrl(original, {
      rules, referrerHostname: source, excludedHosts: settings.excludedHosts
    });
    let target;
    try {
      target = new URL(result.url, location.href);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(target.protocol) ||
        scrubber.hostMatches(target.hostname, settings.excludedHosts)) return;

    if (result.changed) {
      const attribute = anchor.getAttribute("href");
      anchor.href = result.url;
      // Let Chrome follow the actual anchor (target, modifiers, referrer policy).
      // Restore the page's own href after activation unless its script changed it.
      setTimeout(() => {
        if (anchor.getAttribute("href") === result.url) anchor.setAttribute("href", attribute);
      }, 0);
      notify({ type: "link", original, clean: result.url });
    }
    if (scrubber.hostMatches(source, youtube) && !scrubber.hostMatches(target.hostname, youtube)) {
      event.stopImmediatePropagation();
    }
  }

  window.addEventListener("click", onClick, true);
  window.addEventListener("auxclick", onClick, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      revision++;
      settings = changes.settings.newValue;
    }
  });

  const ready = chrome.runtime.sendMessage({ type: "config" }).then(config => {
    if (!config?.rules) return;
    rules = config.rules;
    if (!revision) settings = config.settings;
    paused = config.paused;
    topHost = config.topHost;
    if (config.direct) cleanDisplay();
  }).catch(() => {});

  function cleanDisplay() {
    if (!enabled() || location.href !== initialUrl) return;
    const result = scrubber.scrubUrl(initialUrl, {
      rules, allowNoReferrer: true, excludedHosts: settings.excludedHosts
    });
    // History edits cannot prevent an earlier request or follow a redirect.
    if (!result.changed || result.unwrapped || new URL(result.url).origin !== location.origin) return;
    history.replaceState(history.state, document.title, result.url);
    notify({ type: "display", original: initialUrl, clean: result.url });
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message.type === "resume") paused = false;
    if (message.type !== "direct" || message.url !== initialUrl) return;
    ready.then(cleanDisplay).catch(() => {});
  });
})();
