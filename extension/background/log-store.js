import { check, validId } from "../shared/model.js";
import { categories, kinds, origins } from "../shared/log-diff.js";

export function createLogStore(db) {
  const store = db.createObjectStore("operationLogs", {
    keyPath: "seq",
    autoIncrement: true,
  });
  store.createIndex("time", ["time", "seq"]);
  for (const key of ["appId", "category", "operation"])
    store.createIndex(key, [key, "time", "seq"]);
}

// The compound index ends each AppID's range with its newest entry.
export function readLogTimes(db) {
  return new Promise((resolve, reject) => {
    const times = new Map();
    const tx = db.transaction("operationLogs");
    const index = tx.objectStore("operationLogs").index("appId");
    const req = index.openKeyCursor(null, "prev");
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(times);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const [id, time] = cursor.key;
      times.set(id, time);
      cursor.continue([id]);
    };
  });
}

export function findLogs(
  db,
  {
    appId,
    category,
    origin,
    kind,
    summary = false,
    operation,
    keyword = "",
    from = 0,
    to = Number.MAX_SAFE_INTEGER,
    cursor,
    limit = 60,
  },
) {
  check(!appId || validId(appId), "AppID 无效");
  check(
    !operation || (typeof operation === "string" && !summary),
    "操作编号无效",
  );
  check(
    (!category || categories.includes(category)) &&
      (!origin || origins.includes(origin)) &&
      (!kind || kinds.includes(kind)) &&
      typeof keyword === "string",
    "筛选条件无效",
  );
  check(
    Number.isFinite(from) && Number.isFinite(to) && from <= to,
    "时间范围无效",
  );
  check(Number.isInteger(limit) && limit >= 1 && limit <= 100, "日志条数无效");
  check(
    !cursor ||
      (Array.isArray(cursor) &&
        cursor.length === 2 &&
        cursor.every(Number.isSafeInteger) &&
        cursor[0] >= from &&
        cursor[0] <= to),
    "日志位置无效",
  );
  const search = keyword.trim().toLowerCase();
  const index = appId
    ? "appId"
    : operation
      ? "operation"
      : category
        ? "category"
        : "time";
  const prefix = index === "time" ? [] : [appId || operation || category];
  const range = IDBKeyRange.bound(
    [...prefix, from, 0],
    [...prefix, ...(cursor || [to, Infinity])],
    false,
    !!cursor,
  );
  return new Promise((resolve, reject) => {
    const tx = db.transaction("operationLogs");
    const store = tx.objectStore("operationLogs");
    const req = store.index(index).openCursor(range, "prev");
    const rows = [];
    let scanned = 0,
      next = null;
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve({ rows, cursor: next });
    req.onsuccess = () => {
      const item = req.result;
      if (!item) return;
      const row = item.value;
      scanned++;
      function advance(first) {
        // Rows of a commit have contiguous keys. Resume below the entire
        // operation even if the first matching detail is in its middle.
        if (scanned >= 800 || rows.length >= limit)
          next = [row.time, first ?? row.seq];
        else if (first != null && first < row.seq)
          item.continue([...prefix, row.time, first - 1]);
        else item.continue();
      }
      if (
        (!operation || row.operation === operation) &&
        (!category || row.category === category) &&
        (!origin || row.origin === origin)
      ) {
        if (kind) row.fields = row.fields.filter((f) => f.kind === kind);
        if (
          row.fields.length &&
          (!search ||
            [
              row.action,
              row.object,
              row.game,
              row.appId,
              ...row.fields.flatMap((f) => [f.field, f.before, f.after]),
            ]
              .join("\n")
              .toLowerCase()
              .includes(search))
        ) {
          if (summary) {
            const { fields, ...header } = row;
            rows.push(header);
            const first = store
              .index("operation")
              .getKey(
                IDBKeyRange.bound(
                  [row.operation, row.time, 0],
                  [row.operation, row.time, Infinity],
                ),
              );
            first.onsuccess = () => advance(first.result);
            return;
          }
          rows.push(row);
        }
      }
      // Yield between scans even when a restrictive filter has very few matches.
      advance();
    };
  });
}
