// Steam renders its desktop in a separate document owned by the popup manager.
// Pass only the window reference across worlds, never extension messages or data.
(() => {
  if (location.protocol === "about:") {
    // Let the opener check Steam's popup manager after window.open returns.
    queueMicrotask(() => {
      if (
        window.opener &&
        !window.opener.closed &&
        window.opener.origin === origin
      )
        window.opener.document.dispatchEvent(
          new Event("steam-zh:find-desktop"),
        );
    });
    return;
  }
  // The desktop can render before the first full catalog scan.
  document.addEventListener("steam-zh:read-branch", ({ detail: id }) => {
    const app = window.appStore?.m_mapApps?.get(id);
    if (!app?.active_beta || !app.display_name) return;
    document.dispatchEvent(
      new CustomEvent("steam-zh:branch", {
        detail: JSON.stringify([app.display_name, app.active_beta]),
      }),
    );
  });
  let lastCatalog = "";
  function collectionMembership() {
    const store = window.collectionStore;
    const collections = store?.userCollections;
    if (!collections) return;
    const membership = new Map();
    for (const collection of collections) {
      // Steam includes generated type and installation shelves in userCollections.
      if (
        !collection ||
        collection.id === "uncategorized" ||
        collection.id === "local-install" ||
        collection.id.startsWith("type-")
      )
        continue;
      const name = collection.displayName?.trim();
      if (!name || !collection.apps) continue;
      const group = { id: collection.id, name };
      for (const appid of collection.apps) {
        if (!membership.has(appid)) membership.set(appid, []);
        membership.get(appid).push(group);
      }
    }
    return membership;
  }
  document.addEventListener("steam-zh:read-catalog", () => {
    const apps = window.appStore?.allApps;
    if (!apps?.length) return;
    const items = [];
    const membership = collectionMembership();
    for (const app of apps) {
      if (
        ![1, 2, 4, 8, 32, 64, 512, 2048, 8192, 16384, 65536].includes(
          app?.app_type,
        ) ||
        !Number.isSafeInteger(app.appid) ||
        app.appid <= 0 ||
        app.appid > 4294967295
      )
        continue;
      const original = app.display_name?.trim();
      if (original && original.length <= 512)
        items.push({
          id: String(app.appid),
          original,
          appType: app.app_type,
          groups: membership ? (membership.get(app.appid) ?? []) : undefined,
        });
    }
    if (!items.length) return;
    const detail = JSON.stringify(items);
    if (detail === lastCatalog) return;
    lastCatalog = detail;
    document.dispatchEvent(new CustomEvent("steam-zh:catalog", { detail }));
  });
  document.addEventListener("steam-zh:reset-catalog", () => {
    lastCatalog = "";
  });
  document.addEventListener("steam-zh:find-desktop", () => {
    const popups = window.g_PopupManager?.GetPopups?.();
    if (!popups) return;
    for (const popup of popups) {
      if (!/^SP Desktop(?:_|$)/.test(popup.m_strName)) continue;
      const view = popup.m_popup;
      if (!view || view.closed || view === window) continue;
      document.dispatchEvent(new UIEvent("steam-zh:desktop", { view }));
    }
  });
})();
