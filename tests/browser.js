// Exercise the unpacked release ZIP in a disposable extension-capable Chromium.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { version } = require("../manifest.json");

async function run() {
  const requests = [];
  const errors = [];
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "webscrubby-check-"));
  const zip = process.argv[2] || "dist/webscrubby-chrome-extension-" + version + ".zip";
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, method: req.method, body, referrer: req.headers.referer });
    res.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
    res.end(`<!doctype html><title>WebScrubby check</title>
      <a href="/cancel?utm_source=x" onclick="event.preventDefault();this.textContent='Canceled'">Cancel</a>
      <a rel="noreferrer" href="/article?utm_test=a&amp;flag&amp;name=a%20b#part">Article</a>
      <form method="post" action="/submit?utm_source=form">
        <input name="message" value="hello"><button>Send</button>
      </form>`);
  });
  let context;
  try {
    execFileSync("unzip", ["-q", zip, "-d", folder]);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true,
      args: ["--disable-extensions-except=" + folder, "--load-extension=" + folder]
    });
    context.setDefaultTimeout(60000);
    context.on("console", message => {
      if (message.type() === "error") console.error(message.text());
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const base = new URL(worker.url()).href.replace(/background\.js$/, "");
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    const popup = await context.newPage();
    await popup.goto(base + "popup.html");
    await popup.waitForFunction(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length === 2);
    console.log("Testing network cleanup");
    await page.goto(origin + "/?utm_source=x&fbclid=abc&id=42", { waitUntil: "domcontentloaded" });
    assert.equal(page.url(), origin + "/?id=42");
    assert.ok(requests.some(r => r.url === "/?id=42"));
    assert.ok(!requests.some(r => r.url.includes("fbclid")));
    await page.goto(origin + "/signed?sig=abc&utm_source=x");
    assert.equal(page.url(), origin + "/signed?sig=abc&utm_source=x");
    await page.getByText("Cancel", { exact: true }).click();
    await page.getByText("Canceled", { exact: true }).waitFor();
    await page.getByText("Article").click();
    await page.waitForURL(origin + "/article?flag&name=a%20b#part");
    assert.equal(requests.find(r => r.url.startsWith("/article")).referrer, undefined);

    const tab = await worker.evaluate(async origin =>
      (await chrome.tabs.query({})).find(t => t.url?.startsWith(origin)).id, origin);
    const message = data => popup.evaluate(msg => chrome.runtime.sendMessage(msg), { ...data, tabId: tab });
    console.log("Testing original recovery");
    const info = await message({ type: "status" });
    assert.equal(info.original, origin + "/article?utm_test=a&flag&name=a%20b#part");
    assert.deepEqual(await message({ type: "restore", original: info.original }), {});
    await popup.waitForFunction(async original =>
      (await chrome.tabs.query({})).some(t => t.url === original && t.status === "complete"),
      info.original);
    assert.ok(requests.some(r => r.url === "/article?utm_test=a&flag&name=a%20b"));

    console.log("Testing POST and preferences");
    await page.bringToFront();
    await page.getByText("Send").click();
    await page.waitForURL(origin + "/submit?utm_source=form");
    assert.deepEqual(requests.filter(r => r.url.startsWith("/submit")).map(r => [r.method, r.body]),
      [["POST", "message=hello"]]);
    for (const fields of [{ host: "127.0.0.1", disabled: true }, { enabled: false }]) {
      assert.ok((await message({ type: "settings", ...fields })).settings);
      await page.goto(origin + "/paused?fbclid=x");
      assert.equal(page.url(), origin + "/paused?fbclid=x");
      assert.ok((await message({ type: "settings", host: "127.0.0.1", disabled: false })).settings);
    }
    assert.ok((await message({ type: "settings", enabled: true })).settings.enabled);
    await page.goto(origin + "/resume?fbclid=x");
    assert.equal(page.url(), origin + "/resume");
    await page.bringToFront();
    await popup.reload();
    await popup.waitForFunction(() => !document.querySelector("#site").disabled);
    assert.equal(await popup.locator("#host").textContent(), "127.0.0.1");
    assert.ok(await popup.locator("#enabled").isChecked());
    assert.equal(await popup.locator("#status").textContent(), "");
    if (process.env.CAPTURE_POPUP) {
      await popup.locator("body").screenshot({ path: "store-assets/webscrubby-popup.png" });
    }
    console.log("Testing responsive website");
    const site = await context.newPage();
    for (const width of [320, 375, 821, 1280]) {
      await site.setViewportSize({ width, height: 800 });
      await site.goto(pathToFileURL(path.resolve("site/index.html")).href);
      assert.ok(await site.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        Array.from(document.images).every(img => img.naturalWidth > 0)));
      assert.match(await site.getByRole("link", { name: "Add to Chrome" }).getAttribute("href"),
        /^https:\/\/chromewebstore\.google\.com\/detail\/webscrubby\//);
      if (process.env.CAPTURE_POPUP && [375, 1280].includes(width)) {
        await site.screenshot({ path: "dist/site-" + width + ".png", fullPage: true });
      }
      await site.getByText("Features", { exact: true }).click();
      const first = await site.getByText("Scrubs as you browse").boundingBox();
      assert.ok(first.y >= (width > 820 ? 69 : 0));
    }
    assert.deepEqual(errors, []);
    console.log("Chromium extension checks passed.");
  } catch (error) {
    console.error("Fixture requests:", requests);
    throw error;
  } finally {
    await context?.close();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
