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
