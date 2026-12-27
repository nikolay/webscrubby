const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const rules = require("../rules/query-params.json");

class FakeEventTarget {
  constructor() {
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatchEvent(event) {
    const listeners = this.listeners.get(event.type) || [];

    for (const listener of listeners) {
      listener(event);

      if (event.immediatePropagationStopped) {
        break;
      }
    }
  }
}

class FakeDocument extends FakeEventTarget {
  constructor() {
    super();
    this.referrer = "";
    this.title = "WebScrubby test";
  }
}

class FakeAnchor {
  constructor(href, parentNode) {
    this.attributes = new Map();
    this.href = href;
    this.parentNode = parentNode;
  }

  getAttribute(name) {
    return name === "href" ? this.href : this.attributes.get(name) || null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  setAttribute(name, value) {
    if (name === "href") this.href = value;
    this.attributes.set(name, String(value));
  }
}

class FakeMouseEvent {
  constructor(type, target, options = {}) {
    this.altKey = options.altKey === true;
    this.button = options.button || 0;
    this.ctrlKey = options.ctrlKey === true;
    this.defaultPrevented = false;
    this.immediatePropagationStopped = false;
    this.metaKey = options.metaKey === true;
    this.shiftKey = options.shiftKey === true;
    this.target = target;
    this.type = type;
  }

  composedPath() { return [this.target]; }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopImmediatePropagation() {
    this.immediatePropagationStopped = true;
  }
}

function createLocation(initialUrl, navigationState) {
  const parsedUrl = new URL(initialUrl);

  return {
    href: parsedUrl.href,
    origin: parsedUrl.origin,
    hostname: parsedUrl.hostname,
    assign(url) {
      const nextUrl = new URL(url);
      navigationState.assignedUrl = nextUrl.href;
      this.href = nextUrl.href;
      this.hostname = nextUrl.hostname;
    }
  };
}

async function harness(pageUrl, config = {}) {
  const window = new FakeEventTarget();
  const document = new FakeDocument();
  const location = createLocation(pageUrl, {});
  const messages = [];
  const history = { replaceState(_, __, url) { location.href = url; } };
  const context = vm.createContext({
    window, location, document, history, HTMLAnchorElement: FakeAnchor,
    setTimeout, URL, URLSearchParams, console,
    chrome: {
      storage: { onChanged: { addListener() {} } },
      runtime: {
        onMessage: { addListener() {} },
        async sendMessage(message) {
          if (message.type === "config") return {
            rules, settings: { enabled: true, excludedHosts: [] }, ...config
          };
          messages.push(message);
        }
      }
    }
  });
  for (const file of ["src/scrubber.js", "content.js"]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  }
  await new Promise(resolve => setImmediate(resolve));
  return { window, location, messages };
}

(async () => {
  const youtube = await harness("https://www.youtube.com/watch?v=abc");
  for (const href of ["https://nikolay.com/", "https://www.youtube.com/redirect?q=https%3A%2F%2Fnikolay.com%2F%3Ffbclid%3Dabc"]) {
    const anchor = new FakeAnchor(href);
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noreferrer");
    const event = new FakeMouseEvent("click", anchor);
    youtube.window.dispatchEvent(event);
    assert.equal(anchor.href, "https://nikolay.com/");
    assert.equal(anchor.getAttribute("rel"), "noreferrer");
    assert.equal(event.immediatePropagationStopped, true);
    assert.equal(event.defaultPrevented, false);
  }

  const site = await harness("https://example.org/");
  const href = "https://nikolay.com/?utm_medium=social";
  const link = new FakeAnchor(href);
  let ran = false;
  site.window.addEventListener("click", event => { ran = true; event.preventDefault(); });
  site.window.dispatchEvent(new FakeMouseEvent("click", link));
  assert.equal(link.href, "https://nikolay.com/");
  assert.ok(ran);
  assert.equal(site.messages[0].original, href);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(link.href, href);
  const download = new FakeAnchor(href);
  download.setAttribute("download", "file");
  site.window.dispatchEvent(new FakeMouseEvent("click", download));
  assert.equal(download.href, href);
  const middle = new FakeMouseEvent("auxclick", link, { button: 1 });
  site.window.dispatchEvent(middle);
  assert.equal(link.href, "https://nikolay.com/");
  assert.equal(middle.defaultPrevented, false);
  for (const config of [{ paused: true }, { settings: { enabled: false } },
    { settings: { enabled: true, excludedHosts: ["nikolay.com"] } }]) {
    const page = await harness("https://example.org/", config);
    const anchor = new FakeAnchor(href);
    page.window.dispatchEvent(new FakeMouseEvent("click", anchor));
    assert.equal(anchor.href, href);
  }
  const wrapper = "https://www.google.com/url?q=https://nikolay.com";
  assert.equal((await harness(wrapper, { direct: true })).location.href, wrapper);
  assert.equal((await harness(href)).location.href, href);
  assert.equal((await harness(href, { direct: true })).location.href, "https://nikolay.com/");
})();
