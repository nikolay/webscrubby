const assert = require("node:assert/strict");
const { test } = require("node:test");
const { monitor, notify, outcome, readReview } = require("../scripts/review");

const env = { CWS_EXTENSION_ID: "extension", CWS_PUBLISHER_ID: "publisher", CWS_TOKEN: "test" };
const review = { id: 5123000123, version: "0.3.0" };
const revision = (state, crxVersion) => ({ state, distributionChannels: [{ crxVersion }] });
const response = data => async () => Response.json({ itemId: "extension", ...data });

test("read REST review payloads returned as nested JSON by GitHub GraphQL", () => {
  const original = { version: "0.3.0", run: "52079873700" };
  const encoded = JSON.stringify(original);
  for (const payload of [original, encoded, JSON.stringify(encoded)]) {
    const deployment = { databaseId: review.id, payload, latestStatus: { state: "PENDING" } };
    assert.deepEqual(readReview(deployment), { ...review, run: original.run, active: true });
    for (const state of ["SUCCESS", "FAILURE", "INACTIVE"]) {
      assert.equal(readReview({ ...deployment, latestStatus: { state } }).active, false);
    }
  }
  assert.throws(() => readReview({ databaseId: review.id, payload: { ...original, version: "@someone" } }));
});

test("only a version-matched public release or rejection is a decision", () => {
  for (const status of [
    {}, { submittedItemRevisionStatus: { state: "REJECTED" } },
    { submittedItemRevisionStatus: revision("REJECTED", "0.2.0") },
    { publishedItemRevisionStatus: revision("PUBLISHED", "0.3.1") },
    { publishedItemRevisionStatus: revision("PUBLISHED_TO_TESTERS", "0.3.0") },
    { publishedItemRevisionStatus: revision("PUBLISHED", "0.3.0"), takenDown: true },
    ...["PUBLISHED", "UNKNOWN"].map(state => ({
      publishedItemRevisionStatus: revision("PUBLISHED", "0.1.0"),
      submittedItemRevisionStatus: revision(state, "0.3.0")
    }))
  ]) assert.equal(outcome(status, review.version), "WAITING");

  assert.equal(outcome({ publishedItemRevisionStatus: {
    state: "PUBLISHED", distributionChannels: [{ crxVersion: "0.1.0" }, { crxVersion: "0.3.0" }]
  } }, review.version), "PUBLISHED");
});

test("pending and staged versions remain active without notifications", async () => {
  for (const state of ["PENDING_REVIEW", "STAGED"]) {
    const status = { submittedItemRevisionStatus: revision(state, review.version) };
    assert.equal(outcome(status, review.version), state);
    await monitor([review], env, assert.fail, assert.fail, response(status));
  }
});

test("a single GET checks all watches, without announcing unmatched or cancelled reviews", async () => {
  const calls = [];
  const reviews = [review, { id: 2, version: "0.1.0" }, { id: 3, version: "0.2.0" }];
  await monitor(reviews, env, (r, result) => calls.push([r.id, result]),
    (id, state) => calls.push([id, state]), async (url, options) => {
      assert.equal(url, "https://chromewebstore.googleapis.com/v2/publishers/publisher/items/extension:fetchStatus");
      assert.equal(options.method ?? "GET", "GET");
      calls.push("GET");
      return response({
        publishedItemRevisionStatus: revision("PUBLISHED", "0.1.0"),
        submittedItemRevisionStatus: revision("CANCELLED", "0.3.0")
      })();
    });
  assert.deepEqual(calls, ["GET", [review.id, "inactive"], [2, "PUBLISHED"], [2, "success"]]);
});

test("a failed request or unexpected item cannot resolve a review", async () => {
  for (const request of [response({ itemId: "other" }), async () => new Response(null, { status: 403 })]) {
    const calls = [];
    await assert.rejects(monitor([review], env, () => calls.push("issue"), () => calls.push("mark"), request),
      /Unexpected store item|HTTP 403/);
    assert.deepEqual(calls, []);
  }
});

test("retry after a failed status write finds the existing issue, even if closed", async () => {
  const issues = [];
  const api = (args, body) => {
    if (!body) {
      assert.match(args[0], /state=all/);
      return [[{ body: null }], issues];
    }
    issues.push({ ...body, state: "closed" });
    return { html_url: "https://example.com/1" };
  };
  const send = (...args) => notify(...args, api);
  const rejected = response({ submittedItemRevisionStatus: revision("REJECTED", "0.3.0"),
    reason: "private policy details" });
  await assert.rejects(monitor([review], env, send, () => { throw Error("retry"); }, rejected), /retry/);
  const recorded = [];
  await monitor([review], env, send, (id, state) => recorded.push([id, state]), rejected);
  assert.deepEqual(recorded, [[review.id, "failure"]]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].body, /@nikolay WebScrubby 0\.3\.0 rejected/);
  assert.match(issues[0].body, /devconsole\/publisher\/extension\/edit\/status/);
  assert.doesNotMatch(issues[0].body, /private policy details/);

  // A corrected submission of the same version has a different review ID.
  send({ ...review, id: 4 }, "PUBLISHED", "extension", "publisher");
  assert.equal(issues.length, 2);
  assert.match(issues[1].body, /@nikolay WebScrubby 0\.3\.0 published/);
  assert.match(issues[1].body, /chromewebstore\.google\.com\/detail\/webscrubby\/extension/);
});
