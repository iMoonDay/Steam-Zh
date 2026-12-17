import test from "node:test";
import assert from "node:assert/strict";
import { sourceOptions, localEntries } from "../../extension/background/sources.js";
import { queryProvider } from "../../extension/background/providers.js";

const json = {
  platform: "json",
  endpoint: "https://names.example.org/{appid}?q={name}",
  field: "{appid}.name",
};
test("JSON source restricts placeholders to HTTPS paths and queries", () => {
  for (const endpoint of [
    "http://names.example.org/{appid}",
    "https://{name}.example.org/data",
    "https://user:pass@example.org/{appid}",
    "https://names.example.org/{unknown}",
    "https://names.example.org/data",
  ])
    assert.throws(() => sourceOptions({ ...json, endpoint }));
  for (const field of ["", "a..b", "__proto__.name"])
    assert.throws(() => sourceOptions({ ...json, field }));
  for (const cacheDays of [0, -1, 366, 1.5])
    assert.throws(() => sourceOptions({ ...json, cacheDays }));
});
test("JSON source encodes game names and selects the matching AppID", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ 220: { name: "半条命2" }, 400: { name: "传送门" } }),
  );
  const result = await queryProvider(
    "json",
    "220",
    "A & B",
    null,
    new AbortController().signal,
    sourceOptions(json),
  );
  assert.equal(result.name, "半条命2");
  assert.equal(
    fetch.mock.calls[0].arguments[0],
    "https://names.example.org/220?q=A%20%26%20B",
  );
});
test("local dictionary edits preserve aliases and reject invalid records", () => {
  const old = { 220: { name: "旧名", aliases: ["别名"] } };
  const entries = localEntries({ 220: "新名" }, old);
  assert.deepEqual(entries[220].aliases, ["别名"]);
  assert.equal(entries[220].name, "新名");
  for (const names of [{ 0: "名字" }, { 220: " " }, [], null])
    assert.throws(() => localEntries(names));
});
