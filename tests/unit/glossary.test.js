import assert from "node:assert/strict";
import test from "node:test";
import {
  matchTerms,
  validateGlossary,
  seriesName,
} from "../../extension/shared/glossary.js";
import { isRecent, sortGames, nextExpiry } from "../../extension/options/list-order.js";
import { queryProvider } from "../../extension/background/providers.js";
const glossary = validateGlossary([
  { original: "Resident Evil", preferred: "生化危机", old: "恶灵古堡" },
  { original: "Evil", preferred: "邪恶" },
]);
test("longer terms win, no partial word matches or duplicate terms", () => {
  assert.deepEqual(matchTerms("RESIDENT EVIL™ 2", glossary), [glossary[0]]);
  assert.deepEqual(matchTerms("Devil", glossary), []);
  assert.throws(() =>
    validateGlossary([...glossary, { original: " evil ", preferred: "测试" }]),
  );
});
test("series unification respects personal rules and preserves suffixes", () => {
  const row = {
    original: "Resident Evil II Deluxe Edition",
    mode: "auto",
    choice: { name: "恶灵古堡 II 豪华版" },
  };
  assert.equal(seriesName(row, glossary), "生化危机 II 豪华版");
  for (const mode of ["locked", "original", "source"])
    assert.equal(seriesName({ ...row, mode }, glossary), "");
  assert.equal(
    seriesName({ ...row, manualName: row.choice.name }, glossary),
    "",
  );
});
test("24-hour boundary and numeric sorting", () => {
  const rows = [
    { id: "20", addedAt: 10 },
    { id: "3", addedAt: 11 },
  ];
  assert.ok(isRecent(10, 86400009));
  assert.ok(!isRecent(10, 86400010));
  assert.equal(nextExpiry(rows, 86400010), 86400011);
  assert.equal(sortGames(rows, { key: "id" })[0].id, "3");
  assert.equal(sortGames(rows, { key: "addedAt" })[0].id, "20");
  assert.equal(
    sortGames(rows, { key: "addedAt", descending: true })[0].id,
    "3",
  );
});
test("AI receives only relevant preferred terms", async (t) => {
  let input;
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    input = JSON.parse(JSON.parse(opts.body).messages[1].content);
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({ appid: "20", name: "生化危机2" }),
          },
        },
      ],
    });
  });
  await queryProvider(
    "ai",
    "20",
    "Resident Evil 2",
    { model: "demo", endpoint: "https://ai.test/v1", key: "mock" },
    new AbortController().signal,
    {},
    glossary,
  );
  assert.deepEqual(input.glossary, [
    { original: "Resident Evil", preferred: "生化危机" },
  ]);
});
