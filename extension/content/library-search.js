(() => {
  // Preserve suggestions from Steam. The native filter still applies all other restrictions.
  let filter,
    previousText,
    additions = new Set(),
    sortNames = {},
    stopped = false;
  const overrides = new Map();
  function suggest(ids) {
    if (
      typeof filter?.SetSearchSuggestions !== "function" ||
      !filter.searchSuggestions
    )
      return;
    const native = new Set(
      [...filter.searchSuggestions].filter((id) => !additions.has(id)),
    );
    const extra = ids.filter((id) => !native.has(id));
    if (
      extra.length === additions.size &&
      extra.every(
        (id) => additions.has(id) && filter.searchSuggestions.has(id),
      )
    )
      return;
    additions = new Set(extra);
    filter.SetSearchSuggestions([...native, ...extra]);
  }
  function search(force = false) {
    const current = window.uiStore?.currentAppFilter;
    if (filter !== current) {
      if (additions.size) suggest([]);
      filter = current;
      previousText = undefined;
      additions = new Set();
    }
    const text = filter?.searchText || "";
    // Steam may replace its suggestion set while the query stays unchanged
    // (notably when a newly registered game finishes loading). Reapply our
    // matches when that replacement dropped an extension suggestion.
    if (
      !force &&
      text === previousText &&
      (!additions.size ||
        [...additions].every((id) => filter.searchSuggestions?.has(id)))
    )
      return;
    previousText = text;
    if (!text) {
      if (additions.size) suggest([]);
      return;
    }
    document.dispatchEvent(
      new CustomEvent("steam-zh:search", { detail: text }),
    );
  }
  document.addEventListener("steam-zh:matches", (event) => {
    if (typeof event.detail !== "string" || stopped) return;
    const { raw, ids } = JSON.parse(event.detail);
    if (raw === filter?.searchText && Array.isArray(ids))
      suggest(ids.filter(Number.isSafeInteger));
  });

  // Replace the in-memory overview as Steam does to invalidate its sorted list.
  // Never call SetCustomSortAs, which persists the setting to Steam.
  function updateSort(changed) {
    const apps = window.appStore?.m_mapApps;
    if (!apps?.get || !apps.set) return;
    const ids =
      changed ?? new Set([...overrides.keys(), ...Object.keys(sortNames)]);
    const updates = [];
    for (const id of ids) {
      const app = apps.get(Number(id));
      const old = overrides.get(id);
      const desired = sortNames[id]?.toLocaleLowerCase();
      if (!app || typeof app.sort_as !== "string") {
        overrides.delete(id);
        continue;
      }
      const ours = old?.view === app && old.applied === app.sort_as;
      if (ours && desired === old.applied) continue;
      const original = ours ? old.original : app.sort_as;
      overrides.delete(id);
      const next = desired || original;
      if (next === app.sort_as) continue;
      const view = Object.assign(new app.constructor(), app, { sort_as: next });
      updates.push([Number(id), view]);
      if (desired) overrides.set(id, { view, original, applied: next });
    }
    // MobX merge runs in one transaction. Individual writes can recompute
    // Steam's entire sorted library once per translated game at startup.
    if (!updates.length) return;
    if (typeof apps.merge === "function") apps.merge(updates);
    else for (const [id, view] of updates) apps.set(id, view);
  }
  let poll, sortPoll, searchEnabled, sortEnabled;
  function schedule() {
    clearInterval(poll);
    clearInterval(sortPoll);
    if (searchEnabled)
      poll = setInterval(() => search(), document.hidden ? 750 : 150);
    if (sortEnabled)
      sortPoll = setInterval(updateSort, document.hidden ? 6000 : 250);
  }
  document.addEventListener("visibilitychange", () => {
    if (stopped) return;
    schedule();
    if (!document.hidden && searchEnabled) search(true);
    if (!document.hidden && sortEnabled) updateSort();
  });
  document.addEventListener("steam-zh:sort", (event) => {
    if (typeof event.detail !== "string" || stopped) return;
    const data = JSON.parse(event.detail);
    const entries = data.sort;
    if (!data.ids) sortNames = {};
    else for (const id of data.ids) delete sortNames[id];
    Object.assign(
      sortNames,
      Object.fromEntries(
        Object.entries(entries).filter(
          ([id, v]) =>
            /^[1-9]\d*$/.test(id) && typeof v === "string" && v.length <= 512,
        ),
      ),
    );
    if (
      data.searchEnabled !== searchEnabled ||
      data.sortEnabled !== sortEnabled
    ) {
      searchEnabled = data.searchEnabled;
      sortEnabled = data.sortEnabled;
      schedule();
    }
    if (sortEnabled || overrides.size) updateSort(data.ids);
    if (searchEnabled) search(true);
    else if (additions.size) suggest([]);
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    stopped = true;
    clearInterval(poll);
    clearInterval(sortPoll);
    if (additions.size) suggest([]);
    sortNames = {};
    updateSort();
  });
})();
