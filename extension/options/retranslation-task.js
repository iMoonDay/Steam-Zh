// A connection owns just one batch. Disconnecting also cancels background work.
function request(message, signal) {
  return new Promise((resolve) => {
    const port = chrome.runtime.connect({ name: "retranslate" });
    const abort = () => finish({ stop: true });
    function finish(result) {
      signal.removeEventListener("abort", abort);
      port.disconnect();
      resolve(result);
    }
    signal.addEventListener("abort", abort, { once: true });
    port.onMessage.addListener(finish);
    port.onDisconnect.addListener(() =>
      finish({
        stop: true,
        error: chrome.runtime.lastError?.message || "重译连接已断开",
      }),
    );
    port.postMessage(message);
  });
}

export async function runBatches({
  items,
  source,
  prompt,
  prefs,
  signal,
  update,
  report,
}) {
  const pending = items.slice();
  let cursor = 0,
    stopped = false;
  async function worker() {
    while (!signal.aborted && !stopped && cursor < pending.length) {
      const batch = pending.slice(cursor, cursor + prefs.aiBatchSize);
      cursor += batch.length;
      for (const item of batch) {
        item.busy = true;
        item.error = "";
      }
      update();
      const result = await request(
        {
          library: source.id,
          revision: source.revision,
          prompt,
          items: batch.map(({ id, revision }) => ({ id, revision })),
        },
        signal,
      );
      if (signal.aborted) return;
      if (result.stop) {
        stopped = true;
        report(result.error);
      }
      const rows = new Map(result.rows?.map((r) => [r.id, r]));
      for (const item of batch) {
        item.busy = false;
        const row = rows.get(item.id);
        item.baseTranslation = row?.baseTranslation;
        if (row?.name) {
          item.ai = row.name;
          if (!item.edited) item.name = row.name;
        } else item.error = result.error || row?.error || "AI 未返回译名";
      }
      update();
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(prefs.aiConcurrency, items.length) }, worker),
  );
}
