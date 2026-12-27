const assert = require("node:assert/strict");
const Ajv = require("ajv/dist/2020");
const schema = require("../rules.schema.json");
const db = require("../rules/query-params.json");
const validate = new Ajv({ allErrors: true }).compile(schema);
assert.ok(validate(db), JSON.stringify(validate.errors));
assert.ok(!validate({ ...db, typo: true }));
assert.equal(require("../manifest.json").version, require("../package.json").version);
for (const group of Object.values(db.groups)) new RegExp(group.pathPattern);
for (const rule of db.pathCleanups) {
  new RegExp(rule.pattern);
  assert.ok(db.groups[rule.group]);
}
for (const rule of db.parameters) {
  if (rule.match === "regex") new RegExp(rule.pattern || rule.name);
  if (rule.removeWhen?.group) assert.ok(db.groups[rule.removeWhen.group]);
}
for (const prefix of Object.keys(db.networkPrefixes)) {
  assert.ok(db.parameters.some(rule => rule.name === prefix && rule.match === "prefix" && !rule.removeWhen));
}
