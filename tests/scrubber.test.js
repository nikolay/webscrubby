const assert = require("node:assert/strict");
const rules = require("../rules/query-params.json");
const scrubber = require("../src/scrubber.js");

function scrub(url, options = {}) {
  return scrubber.scrubUrl(url, {
    rules,
    ...options
  }).url;
}

assert.equal(
  scrub("https://example.com/article?utm_source=newsletter&utm_medium=email&id=42"),
  "https://example.com/article?id=42"
);

assert.equal(
  scrub("https://example.com/?HSA_ACC=123&keep=yes"),
  "https://example.com/?keep=yes"
);

assert.equal(
  scrub("https://example.com/?ref=producthunt&id=42", {
    referrerHostname: "www.producthunt.com"
  }),
  "https://example.com/?id=42"
);

assert.equal(
  scrub("https://example.com/?ref=producthunt&id=42", {
    referrerHostname: "example.org"
  }),
  "https://example.com/?ref=producthunt&id=42"
);

assert.equal(
  scrub("https://example.com/?ref=producthunt&id=42", {
    allowNoReferrer: true
  }),
  "https://example.com/?id=42"
);

assert.equal(
  scrub("https://example.com/?fbclid=abc&fbclid=def&id=42#comments"),
  "https://example.com/?id=42#comments"
);

const amazonProductUrl = scrubber.scrubUrl(
  "https://www.amazon.com/Osmo-Polyx-Oil-Clear-Satin-Liter/dp/B07FQTMTGL/ref=as_li_ss_tl?crid=3GZEFDGN9T5BA&keywords=osmo+polyx&qid=1583552117&sprefix=osmo+poly,aps,245&sr=8-1-spons&psc=1&spLa=ZW5jcnlwdGVkUXVhbGlmaWVyPUExTU5PQlNSNjBaTVY3JmVuY3J5cHRlZElkPUEwNTkzNTU2M0RUWExLTFE5MlhNMCZlbmNyeXB0ZWRBZElkPUEwNjg2MDAzM0gxV0FESlozSFZFJndpZGdldE5hbWU9c3BfYXRmJmFjdGlvbj1jbGlja1JlZGlyZWN0JmRvTm90TG9nQ2xpY2s9dHJ1ZQ==&linkCode=sl1&tag=mychefrehou-20&linkId=c0b834dc054021f7caa76da716687e90&language=en_US",
  {
    rules
  }
);

assert.equal(amazonProductUrl.changed, true);
assert.equal(
  amazonProductUrl.url,
  "https://www.amazon.com/Osmo-Polyx-Oil-Clear-Satin-Liter/dp/B07FQTMTGL?language=en_US"
);
assert.deepEqual(amazonProductUrl.removed, [
  "amazon_product_ref_path",
  "crid",
  "keywords",
  "qid",
  "sprefix",
  "sr",
  "psc",
  "spLa",
  "linkCode",
  "tag",
  "linkId"
]);

assert.equal(
  scrub("https://www.amazon.com/Osmo-Polyx-Oil-Clear-Satin-Liter/dp/B07FQTMTGL/ref=sr_1_1"),
  "https://www.amazon.com/Osmo-Polyx-Oil-Clear-Satin-Liter/dp/B07FQTMTGL"
);

assert.equal(
  scrub("https://www.amazon.com/dp/B07FQTMTGL?tag=mychefrehou-20&th=1"),
  "https://www.amazon.com/dp/B07FQTMTGL?th=1"
);

assert.equal(
  scrub("https://example.com/?tag=mychefrehou-20&id=42"),
  "https://example.com/?tag=mychefrehou-20&id=42"
);

const facebookRedirect = scrubber.scrubUrl(
  "https://l.facebook.com/l.php?u=https%3A%2F%2Fnikolay.com%2F%3Ffbclid%3Dabc&h=token",
  {
    rules
  }
);

assert.equal(facebookRedirect.changed, true);
assert.equal(facebookRedirect.unwrapped, "u");
assert.deepEqual(facebookRedirect.removed, ["fbclid"]);
assert.equal(facebookRedirect.url, "https://nikolay.com/");

assert.equal(
  scrub(
    "https://l.facebook.com/l.php?u=https%3A%2F%2Fnikolay.com%2Farticle%3Fid%3D42&h=token"
  ),
  "https://nikolay.com/article?id=42"
);

assert.equal(
  scrub(
    "https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F%3Futm_source%3Dsearch%26id%3D42&sa=D"
  ),
  "https://example.com/?id=42"
);

const youtubeRedirect = scrubber.scrubUrl(
  "https://www.youtube.com/redirect?event=video_description&redir_token=token&q=https%3A%2F%2Fnikolay.com%2F%3Ffbclid%3Dabc&v=abc",
  {
    rules
  }
);

assert.equal(youtubeRedirect.changed, true);
assert.equal(youtubeRedirect.unwrapped, "q");
assert.deepEqual(youtubeRedirect.removed, ["fbclid"]);
assert.equal(youtubeRedirect.url, "https://nikolay.com/");

assert.equal(
  scrub(
    "https://example.com/redirect?u=https%3A%2F%2Fnikolay.com%2F%3Ffbclid%3Dabc&id=42"
  ),
  "https://example.com/redirect?u=https%3A%2F%2Fnikolay.com%2F%3Ffbclid%3Dabc&id=42"
);

assert.equal(
  scrub("mailto:test@example.com?utm_source=x"),
  "mailto:test@example.com?utm_source=x"
);

const network = scrubber.getUnrestrictedExactParameters(rules);
for (const name of ["gclid", "gclsrc", "dclid", "utm_source", "fbclid"]) assert.ok(network.includes(name));
for (const name of ["tag", "ad_id", "ref", "utm_", "keywords", "campaign_id"]) assert.ok(!network.includes(name));

for (const url of [
  "https://www.amazon.com/s?keywords=osmo+polyx",
  "https://amazon.co.uk/s?keywords=osmo&sr=3",
  "https://notamazon.com/dp/B07FQTMTGL/ref=test?keywords=a&tag=x",
  "https://example.org/view?ref=release-1.2",
  "https://example.org/edit?campaign_id=42&ad_id=17&adset_id=13&cmpid=x&spm=4",
  "https://example.org/get?X-Amz-Signature=x&utm_source=tracker",
  "https://example.org/get?sig=abc&fbclid=t",
  "https://example.org/path?pk_key=12&_hsv=4",
  "https://www.google.com/url?q=javascript%3Aalert(1)",
  "https://www.google.com/url?q=https://example.com&q=https://example.org",
  "https://www.instagram.com/?u=https://example.com",
  "https://example.org/?flag&folder=a%20b&&key=%2f&key=~#frag"
]) assert.equal(scrub(url, { allowNoReferrer: true }), url);
assert.equal(scrub("https://example.org/?flag&folder=a%20b&&key=%2f&key=~&%75tm_source=x#frag"),
  "https://example.org/?flag&folder=a%20b&&key=%2f&key=~#frag");
assert.equal(scrub("https://example.org/?utm_source=a&flag&k=%FF%2f&x=a+b"),
  "https://example.org/?flag&k=%FF%2f&x=a+b");
assert.equal(scrub("https://amazon.de/gp/product/B07FQTMTGL/ref=xyz?language=de_DE&tag=x&th=1"),
  "https://amazon.de/gp/product/B07FQTMTGL?language=de_DE&th=1");
assert.equal(scrub("https://out.reddit.com/?url=https%253A%252F%252Fexample.org%252F%253Ffbclid%253Dx"), "https://example.org/");
const safe = "https://emea01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.org%2F";
assert.equal(scrub(safe), safe);
assert.equal(scrub(safe, { manual: true }), "https://example.org/");
const excluded = "https://sub.example.org/?utm_medium=social";
assert.equal(scrub(excluded, { excludedHosts: ["example.org"] }), excluded);

console.log("WebScrubby scrubber tests passed.");
