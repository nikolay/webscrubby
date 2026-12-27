const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const environment = "chrome-web-store-review";
const task = "chrome-review";
const versionPattern = /^\d+(\.\d+){0,3}$/;
const repo = "repos/nikolay/webscrubby";

function gh(args, body) {
  const output = execFileSync("gh", ["api", ...args, ...(body ? ["--input", "-"] : [])], {
    input: body && JSON.stringify(body), encoding: "utf8", maxBuffer: 8 * 1024 * 1024
  });
  return output.trim() ? JSON.parse(output) : null;
}

function readReview(deployment) {
  // GraphQL can return a JSON string containing the REST deployment's serialized payload.
  let payload = deployment.payload;
  for (let i = 0; i < 2 && typeof payload === "string"; i++) payload = JSON.parse(payload);
  const { version, run } = payload;
  assert.match(version, versionPattern, "Invalid review version");
  assert.match(run, /^\d+$/, "Invalid review run");
  assert.ok(Number.isSafeInteger(deployment.databaseId));
  const active = !deployment.latestStatus || deployment.latestStatus.state === "PENDING";
  return { id: deployment.databaseId, version, run, active };
}

function reviewHistory() {
  const query = `query($endCursor: String) {
    repository(owner: "nikolay", name: "webscrubby") {
      deployments(first: 100, after: $endCursor, environments: ["${environment}"]) {
        nodes { databaseId task payload latestStatus { state } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }`;
  const pages = gh(["graphql", "--paginate", "--slurp", "-f", "query=" + query]);
  return pages.flatMap(page => page.data.repository.deployments.nodes)
    .filter(d => d.task === task)
    .map(readReview);
}

function mark(id, state, description) {
  gh([repo + "/deployments/" + id + "/statuses"], { state, description, auto_inactive: false });
}

function dispatch() {
  gh([repo + "/actions/workflows/store.yml/dispatches"], {
    ref: "main", inputs: { store: "monitor", version: "active" }
  });
}

function watch(version) {
  assert.match(version, versionPattern);
  const run = process.env.GITHUB_RUN_ID;
  assert.match(run, /^\d+$/);
  if (!reviewHistory().some(review => review.version === version && (review.active || review.run === run))) {
    const { id } = gh([repo + "/deployments"], {
      ref: "extension-v" + version, task, environment, payload: { version, run },
      auto_merge: false, required_contexts: [], description: "WebScrubby " + version + " store review"
    });
    assert.ok(Number.isSafeInteger(id));
    mark(id, "pending", "Awaiting Chrome Web Store decision for " + version);
  }
  const schedule = repo + "/actions/workflows/reviews.yml";
  const { state } = gh([schedule]);
  if (state === "disabled_inactivity") gh(["--method", "PUT", schedule + "/enable"]);
  else assert.equal(state, "active", "Enable the review schedule before monitoring");
  dispatch();
}

function outcome(status, version) {
  const matches = revision => revision?.distributionChannels?.some(c => c.crxVersion === version);
  const published = status.publishedItemRevisionStatus;
  const submitted = status.submittedItemRevisionStatus;
  if (matches(submitted) && ["REJECTED", "CANCELLED"].includes(submitted.state)) return submitted.state;
  if (!status.takenDown && matches(published) && published.state === "PUBLISHED") return "PUBLISHED";
  if (matches(submitted) && ["PENDING_REVIEW", "STAGED"].includes(submitted.state)) return submitted.state;
  return "WAITING";
}

function notify(review, result, itemId, publisherId, api = gh) {
  const marker = "<!-- webscrubby-review:" + review.id + " -->";
  // A retry after creating the issue but before recording the outcome must not mention the owner twice.
  const pages = api([repo + "/issues?state=all&creator=github-actions%5Bbot%5D&per_page=100",
    "--paginate", "--slurp"]);
  if (pages.flat().some(issue => issue.body?.includes(marker))) return;
  const published = result === "PUBLISHED";
  const title = "WebScrubby " + review.version + (published ? " published" : " rejected") + " by the Chrome Web Store";
  const link = published
    ? "[Store listing](https://chromewebstore.google.com/detail/webscrubby/" + itemId + ")"
    : "[Review the decision in the publisher dashboard](https://chrome.google.com/webstore/devconsole/" +
      publisherId + "/" + itemId + "/edit/status)";
  const issue = api([repo + "/issues"], { title, body: "@nikolay " + title + ".\n\n" + link + "\n\n" + marker });
  console.log(issue.html_url);
}

async function monitor(reviews, env, send = notify, record = mark, request = fetch) {
  const { CWS_EXTENSION_ID: itemId, CWS_PUBLISHER_ID: publisherId, CWS_TOKEN: token } = env;
  assert.ok(itemId && publisherId && token, "Missing Chrome Web Store access");
  const url = "https://chromewebstore.googleapis.com/v2/publishers/" + publisherId + "/items/" + itemId;
  const response = await request(url + ":fetchStatus", {
    headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(60000)
  });
  if (!response.ok) throw Error("fetchStatus returned HTTP " + response.status);
  const status = await response.json();
  assert.equal(status.itemId, itemId, "Unexpected store item");
  for (const review of reviews) {
    const result = outcome(status, review.version);
    const message = "WebScrubby " + review.version + ": " + result;
    console.log(message);
    if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, message + "\n");
    if (["WAITING", "PENDING_REVIEW", "STAGED"].includes(result)) continue;
    if (result === "CANCELLED") {
      record(review.id, "inactive", message);
      continue;
    }
    send(review, result, itemId, publisherId);
    record(review.id, result === "PUBLISHED" ? "success" : "failure", message);
  }
}

async function run(command) {
  if (command === "watch") return watch(process.env.VERSION);
  const reviews = reviewHistory().filter(review => review.active);
  if (!reviews.length) return console.log("No active Chrome Web Store reviews");
  if (command === "schedule") return dispatch();
  assert.equal(command, "monitor");
  await monitor(reviews, process.env);
}

if (require.main === module) run(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { monitor, notify, outcome, readReview };
