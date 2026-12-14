// Keep Steam-specific markup and build-dependent class names in this file.
globalThis.steamTitles = (() => {
  const library = location.hostname === "steamloopback.host";
  const page = () =>
    library
      ? "library"
      : /\/wishlist(?:\/|$)/.test(location.pathname)
        ? "wishlist"
        : "store";
  const libraryRow =
    '.UKRxXJKPRQ4-,[class*="gamelistentry_Container"],[class*="gamelistentry_GameListEntry"]';
  const names = [
    "#appHubAppName",
    "#appHubAppName_responsive",
    ".search_result_row .title",
    ".tab_item_name",
    ".home_content_item_title",
    ".wishlist_row .title",
    'a[href*="/app/"][class*="Title"]',
    "[data-appid] .game_name",
    "[data-app-id] .game_name",
    '[class*="gamelistentry_GameName"]',
    ".UKRxXJKPRQ4- > span",
    ".UKRxXJKPRQ4- ._6ro9yCwxPkY- > span",
    '[class*="gamelistentry_Container"] > span[lang]',
  ].join(",");
  const app = (url) =>
    url?.match(
      /\/(?:app|apps|steamcommunity\/public\/images\/apps|appicon|appcache\/librarycache)\/([1-9]\d*)(?:[/?#.]|$)/i,
    )?.[1];
  function identify(el) {
    if (el.matches("#appHubAppName,#appHubAppName_responsive"))
      return app(location.pathname);
    const root = el.closest(
      '[data-appid],[data-app-id],[data-ds-appid],a[href*="/app/"]',
    );
    if (root) {
      const id =
        root.dataset.appid ||
        root.dataset.appId ||
        root.dataset.dsAppid ||
        app(root.href);
      if (/^[1-9]\d{0,9}$/.test(id)) return id;
    }
    const row = el.closest(libraryRow);
    if (row) {
      for (const img of row.querySelectorAll("img")) {
        const id =
          app(img.src) ||
          img.src.match(
            /^https:\/\/steamloopback\.host\/.*\/([1-9]\d{0,9})\/[a-f0-9]+\.jpg\?c=\d+/i,
          )?.[1];
        if (id) return id;
      }
      return app(row.querySelector("a[href]")?.href);
    }
  }
  function elements(root = document, found = new Set()) {
    if (root.matches?.(names)) found.add(root);
    for (const el of root.querySelectorAll(names)) found.add(el);
    if (page() === "wishlist") {
      const selector = 'a[href*="/app/"]';
      const links = root.matches?.(selector)
        ? [root]
        : root.querySelectorAll(selector);
      for (const link of links) {
        if (!link.childElementCount && link.textContent.trim()) found.add(link);
        else if (
          link.children.length === 1 &&
          !link.firstElementChild.childElementCount &&
          link.textContent.trim()
        )
          found.add(link.firstElementChild);
      }
    }
    return found;
  }
  function changedElements(changes, records) {
    const roots = new Set();
    const wishlist = page() === "wishlist";
    for (const { type, target, addedNodes } of changes) {
      const text = type === "characterData";
      const el = text ? target.parentElement : target;
      if (!el?.isConnected) continue;
      const record = records.get(el);
      if (text && record?.text === target && record.written === target.data)
        continue;
      // An icon or a link can supply the AppID for a sibling title.
      const row =
        el.closest?.(libraryRow) ||
        (wishlist && el.closest?.('a[href*="/app/"]'));
      if (row) roots.add(row);
      else if (type === "attributes" || el.matches?.(names)) roots.add(el);
      else
        for (const node of addedNodes)
          if (node.nodeType === 1 && node.isConnected) roots.add(node);
    }
    const found = new Set();
    for (const root of roots) elements(root, found);
    return found;
  }
  return { page, identify, elements, changedElements };
})();
