const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

function versionParts(version) {
  assert.match(version, /^\d+(\.\d+){0,3}$/, "Invalid Chrome version");
  return version.split(".").map(Number);
}

function isNewer(version, current) {
  const next = versionParts(version);
  const old = versionParts(current);
  for (let i = 0; i < 4; i++) {
    const diff = (next[i] ?? 0) - (old[i] ?? 0);
    if (diff) return diff > 0;
  }
  return false;
}

async function submit({ request, wait = delay, store, version, itemId }) {
  assert.ok(["verify", "upload", "DEFAULT_PUBLISH", "STAGED_PUBLISH"].includes(store));
  const check = async action => {
    const data = await request(action);
    assert.equal(data.itemId, itemId, "Unexpected store item");
    return data;
  };
  const status = await check("fetchStatus");
  assert.ok(!status.takenDown, "Item is unavailable");
  assert.ok(!status.warned, "Resolve the store policy warning before submitting");
  const published = status.publishedItemRevisionStatus;
  const submitted = status.submittedItemRevisionStatus;
  if (store === "verify") {
    return "Verified store access. Published: " + (published?.state ?? "none") +
      "; submitted: " + (submitted?.state ?? "none") + ". No upload or submission.";
  }
  assert.ok(!submitted || ["REJECTED", "CANCELLED"].includes(submitted.state),
    "A store submission already exists; check the dashboard");
  assert.ok(!["IN_PROGRESS", "UPLOAD_IN_PROGRESS"].includes(status.lastAsyncUploadState),
    "Another upload is in progress");
  for (const revision of [published, submitted]) {
    if (!revision) continue;
    assert.ok(revision.distributionChannels?.length, "Missing store version");
    for (const channel of revision.distributionChannels) {
      assert.ok(isNewer(version, channel.crxVersion), "Release must be newer than the previous store version");
    }
  }
  const upload = await check("upload");
  let state = upload.uploadState;
  if (upload.crxVersion || state === "SUCCEEDED") {
    assert.equal(upload.crxVersion, version, "Unexpected package version");
  }
  for (let i = 0; i < 60 && ["IN_PROGRESS", "UPLOAD_IN_PROGRESS"].includes(state); i++) {
    await wait(5000);
    state = (await check("fetchStatus")).lastAsyncUploadState;
  }
  assert.equal(state, "SUCCEEDED", "Store upload failed or timed out: " + state);
  if (store === "upload") return "Uploaded only";
  const result = await check("publish");
  assert.ok(["PENDING_REVIEW", "PUBLISHED", "STAGED", "PUBLISHED_TO_TESTERS"].includes(result.state),
    "Unexpected submission state: " + result.state);
  return "Submission state: " + result.state;
}

async function run() {
  const { CWS_PUBLISHER_ID, CWS_EXTENSION_ID, CWS_TOKEN, PACKAGE, STORE, VERSION } = process.env;
  assert.ok(CWS_TOKEN && CWS_PUBLISHER_ID && CWS_EXTENSION_ID && PACKAGE && VERSION, "Missing store configuration");
  const crx = fs.readFileSync(PACKAGE);
  assert.ok(PACKAGE.endsWith(".crx") && crx.toString("ascii", 0, 4) === "Cr24" &&
    crx.readUInt32LE(4) === 3 && crx.readUInt32LE(8) > 0 && crx.length > 12 + crx.readUInt32LE(8),
    "Expected a signed CRX3 package");
  const item = "/v2/publishers/" + CWS_PUBLISHER_ID + "/items/" + CWS_EXTENSION_ID;
  async function request(action) {
    const headers = { Authorization: "Bearer " + CWS_TOKEN };
    const options = { headers, signal: AbortSignal.timeout(60000) };
    let url = "https://chromewebstore.googleapis.com";
    if (action === "upload") {
      url += "/upload";
      options.method = "POST";
      options.body = crx;
      headers["X-Goog-Upload-Protocol"] = "raw";
      headers["X-Goog-Upload-File-Name"] = path.basename(PACKAGE);
    } else if (action === "publish") {
      options.method = "POST";
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify({ publishType: STORE, blockOnWarnings: true });
    }
    const response = await fetch(url + item + ":" + action, options);
    if (!response.ok) throw Error(action + " returned HTTP " + response.status);
    return response.json();
  }
  console.log(await submit({ request, version: VERSION, itemId: CWS_EXTENSION_ID, store: STORE }));
}

if (require.main === module) run().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { submit };
