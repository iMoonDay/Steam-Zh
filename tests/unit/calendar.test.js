import test from "node:test";
import assert from "node:assert/strict";
import {dayKey,shiftDay} from "../../extension/shared/ui/calendar.js";

test("calendar builds local day keys and carries dates across months and years",()=>{
  assert.equal(dayKey(new Date(2025,0,2,0,1)), "2025-01-02");
  assert.equal(shiftDay("2024-03-01",-1),"2024-02-29");
  assert.equal(shiftDay("2023-12-31",1),"2024-01-01");
  assert.equal(shiftDay("2026-01-01",-6),"2025-12-26");
  assert.equal(shiftDay("2026-03-08",1),"2026-03-09");
});
test("calendar clamps month and year navigation to the last valid day",()=>{
  assert.equal(shiftDay("2024-01-31",0,1),"2024-02-29");
  assert.equal(shiftDay("2024-02-29",0,12),"2025-02-28");
  assert.equal(shiftDay("2026-03-31",0,-1),"2026-02-28");
  assert.equal(shiftDay("0001-01-01",-1),"0001-01-01");
  assert.equal(shiftDay("9999-12-31",1),"9999-12-31");
});
