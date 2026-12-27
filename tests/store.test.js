const assert = require("node:assert/strict");
const { test } = require("node:test");
const { submit } = require("../scripts/store");

function fixture(responses, store = "STAGED_PUBLISH") {
  const calls = [];
  const result = submit({
    itemId: "example", version: "0.3.0", store, wait: async () => {},
    request: async action => {
      calls.push(action);
      assert.ok(responses.length);
      return { itemId: "example", ...responses.shift() };
    }
  });
  return { calls, result };
}

test("wait for asynchronous upload before submitting", async () => {
  const { calls, result } = fixture([{}, { uploadState: "IN_PROGRESS" },
    { lastAsyncUploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "SUCCEEDED" },
    { state: "PENDING_REVIEW" }]);
  assert.match(await result, /PENDING_REVIEW/);
  assert.deepEqual(calls, ["fetchStatus", "upload", "fetchStatus", "fetchStatus", "publish"]);
});
test("reject an unknown, failed, mismatched or timed out upload", async () => {
  for (const response of [
    [{ uploadState: "FAILED" }], [{}], [{ uploadState: "SUCCEEDED", crxVersion: "0.1.0" }],
    [{ uploadState: "IN_PROGRESS" }, { lastAsyncUploadState: "FAILED" }],
    [{ uploadState: "IN_PROGRESS" }, ...Array(60).fill({ lastAsyncUploadState: "IN_PROGRESS" })]
  ]) {
    const { calls, result } = fixture([{}, ...response]);
    await assert.rejects(result);
    assert.ok(!calls.includes("publish"));
  }
});
test("upload-only does not submit", async () => {
  const { calls, result } = fixture([{}, { uploadState: "SUCCEEDED", crxVersion: "0.3.0" }], "upload");
  assert.equal(await result, "Uploaded only");
  assert.deepEqual(calls, ["fetchStatus", "upload"]);
});

test("verification checks identity without modifying a pending submission", async () => {
  const { calls, result } = fixture([{ submittedItemRevisionStatus: { state: "PENDING_REVIEW" } }], "verify");
  assert.match(await result, /PENDING_REVIEW.*No upload/);
  assert.deepEqual(calls, ["fetchStatus"]);
  await assert.rejects(fixture([{ itemId: "wrong" }], "verify").result, /Unexpected store item/);
});

test("stop before upload for unsafe store states and non-increasing versions", async () => {
  for (const status of [
    { takenDown: true }, { warned: true },
    { submittedItemRevisionStatus: { state: "PENDING_REVIEW" } },
    { submittedItemRevisionStatus: { state: "STAGED" } },
    { submittedItemRevisionStatus: { state: "REJECTED", distributionChannels: [{ crxVersion: "0.3.0" }] } },
    { submittedItemRevisionStatus: { state: "UNKNOWN" } },
    { lastAsyncUploadState: "UPLOAD_IN_PROGRESS" },
    { publishedItemRevisionStatus: {} },
    ...["0.3", "0.3.0", "0.3.0.0", "0.10.0", "1.0"].map(crxVersion => ({
      publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: "0.1" }, { crxVersion }] }
    }))
  ]) {
    const { calls, result } = fixture([status], "DEFAULT_PUBLISH");
    await assert.rejects(result);
    assert.deepEqual(calls, ["fetchStatus"]);
  }
});

test("submit newer releases for automatic publication after approval", async () => {
  const { calls, result } = fixture([
    { publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: "0.2.19" }] } },
    { uploadState: "SUCCEEDED", crxVersion: "0.3.0" },
    { state: "PENDING_REVIEW" }
  ], "DEFAULT_PUBLISH");
  assert.match(await result, /PENDING_REVIEW/);
  assert.deepEqual(calls, ["fetchStatus", "upload", "publish"]);
});

test("a newer package may replace a rejected or cancelled revision", async () => {
  for (const state of ["REJECTED", "CANCELLED"]) {
    const { calls, result } = fixture([
      { publishedItemRevisionStatus: { distributionChannels: [{ crxVersion: "0.1.0" }] },
        submittedItemRevisionStatus: { state, distributionChannels: [{ crxVersion: "0.2.0" }] } },
      { uploadState: "SUCCEEDED", crxVersion: "0.3.0" },
      { state: "PENDING_REVIEW" }
    ], "DEFAULT_PUBLISH");
    assert.match(await result, /PENDING_REVIEW/);
    assert.deepEqual(calls, ["fetchStatus", "upload", "publish"]);
  }
});
