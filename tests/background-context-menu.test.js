const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function createChromeHarness() {
  const menuIds = new Set();
  const removeAllCallbacks = [];
  let createCount = 0;
  let runtimeError = null;
  let runtimeLastErrorReads = 0;

  const chrome = {
    contextMenus: {
      create(item, callback) {
        createCount += 1;

        if (menuIds.has(item.id)) {
          runtimeError = {
            message: "Cannot create item with duplicate id " + item.id
          };
        } else {
          menuIds.add(item.id);
          runtimeError = null;
        }

        if (callback) {
          callback();
        }

        runtimeError = null;
      },
      onClicked: {
        addListener() {}
      },
      removeAll(callback) {
        removeAllCallbacks.push(callback);
      }
    },
    declarativeNetRequest: {
      updateDynamicRules() {
        return Promise.resolve();
      }
    },
    offscreen: {},
    runtime: {
      onMessage: { addListener() {} },
      get lastError() {
        runtimeLastErrorReads += 1;
        return runtimeError;
      },
      getURL(path) {
        return "chrome-extension://webscrubby/" + path;
      },
      onInstalled: {
        addListener() {}
      },
      onStartup: {
        addListener() {}
      },
      sendMessage() {}
    },
    tabs: {
      onRemoved: { addListener() {} },
      update() {
        return Promise.resolve();
      }
    },
    webNavigation: {
      onBeforeNavigate: { addListener() {} },
      onCreatedNavigationTarget: { addListener() {} },
      onCommitted: {
        addListener() {}
      }
    }
  };

  return {
    chrome,
    get createCount() {
      return createCount;
    },
    get runtimeLastErrorReads() {
      return runtimeLastErrorReads;
    },
    get menuIds() {
      return menuIds;
    },
    flushRemoveAllCallbacksWithoutRemovingMenus() {
      for (const callback of removeAllCallbacks.splice(0)) {
        runtimeError = null;
        callback();
        runtimeError = null;
      }
    }
  };
}

const harness = createChromeHarness();
let click;
let copyResult = false;
const copied = [];
const badges = [];
const titles = [];
harness.chrome.contextMenus.onClicked.addListener = listener => { click = listener; };
harness.chrome.runtime.getContexts = async () => [{ contextType: "OFFSCREEN_DOCUMENT" }];
harness.chrome.runtime.sendMessage = async message => {
  assert.equal(message.type, "copy-to-clipboard");
  assert.equal(message.target, "offscreen");
  copied.push(message.text);
  return { ok: copyResult };
};
harness.chrome.action = {
  async setBadgeBackgroundColor() {},
  async setBadgeText({ tabId, text }) { badges.push([tabId, text]); },
  async setTitle({ title }) { titles.push(title); }
};
const context = vm.createContext({
  chrome: harness.chrome,
  console,
  URL,
  URLSearchParams,
  async fetch() {
    return { ok: true, json: async () => require("../rules/query-params.json") };
  },
  importScripts(path) {
    vm.runInContext(fs.readFileSync(path, "utf8"), context, {
      filename: path
    });
  },
  self: {
    clients: {
      matchAll() {
        return Promise.resolve([]);
      }
    }
  }
});

vm.runInContext(fs.readFileSync("background.js", "utf8"), context, {
  filename: "background.js"
});

context.createContextMenu();
context.createContextMenu();
harness.flushRemoveAllCallbacksWithoutRemovingMenus();

assert.equal(harness.createCount, 2);
assert.deepEqual(Array.from(harness.menuIds), ["copy-scrubbed-link"]);
assert.ok(harness.runtimeLastErrorReads >= 3);

require("node:test").test("context menu copies the cleaned link and clears failure feedback on retry", async () => {
  const info = {
    menuItemId: "copy-scrubbed-link",
    pageUrl: "https://example.org/",
    linkUrl: "https://www.amazon.ca/dp/B07FQTMTGL?tag=affiliate&th=1"
  };
  click({ ...info, menuItemId: "unrelated" }, { id: 42 });
  click(info, { id: 42 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(badges, [[42, "!"]]);
  assert.match(titles[0], /copy failed/i);
  copyResult = true;
  click(info, { id: 42 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(copied, Array(2).fill("https://www.amazon.ca/dp/B07FQTMTGL?th=1"));
  assert.deepEqual(badges, [[42, "!"], [42, ""]]);
  assert.equal(titles[1], "WebScrubby");
});
