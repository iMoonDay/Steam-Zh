import { check, validId } from "../shared/model.js";
import { categories, kinds, origins } from "../shared/log-diff.js";

// Derive a short result from the first matching detail, including for old logs.
function preview({ fields, object, fromName, toName }) {
  const preferred = [
    "错误",
    "指定来源",
    "生效译名",
    "名称",
    "翻译来源",
    "选择模式",
    "状态",
  ];
  const change =
    preferred
      .map((name) => fields.find((f) => f.field === name))
      .find((f) => f && f.kind !== "删除" && f.after !== "空值") ??
    fields.find((f) => !/时间$|标识$|^最新记录$|^via$/.test(f.field));
  if (!change) return "";
  const { field, kind } = change;
  const before = (field === "指定来源" && fromName) || change.before;
  const after = (field === "指定来源" && toName) || change.after;
  const label = object === "翻译源优先级"
    ? field.replace(/^优先级 (?:›|·) 第 (\d+) 项$/, "第 $1 位")
    : field === "名称" && object === "手动翻译" ? object : field;
  const short = (s) => {
    if (object === "翻译源优先级") s = s.replace(/ \([^)]+\)$/, "");
    return s.length > 60 ? s.slice(0, 59) + "…" : s;
  };
  if (kind === "删除") return "删除" + label + "：" + short(before);
  if (kind === "修改")
    return label + "：" + short(before) + " → " + short(after);
  return label + "：" + short(after);
}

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
      : category && category !== "翻译源"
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
      // Read pre-v18 categories without rewriting stored audit records.
      if (row.category === "译名库") row.category = "翻译源";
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
              ...(row.fields.some((f) => f.field === "指定来源")
                ? [row.fromName, row.toName]
                : []),
              ...row.fields.flatMap((f) => [f.field, f.before, f.after]),
            ]
              .join("\n")
              .toLowerCase()
              .includes(search))
        ) {
          if (summary) {
            const { fields, ...header } = row;
            const bulk = row.gameCount > 1 && !appId;
            if (
              category ||
              kind ||
              search ||
              (appId && row.gameCount > 1) ||
              !header.preview
            )
              header.preview = bulk ? "" : preview(row);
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
