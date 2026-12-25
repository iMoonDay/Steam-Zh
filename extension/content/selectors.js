// Keep Steam-specific markup and build-dependent class names in this file.
globalThis.steamTitles = (() => {
  const library = location.hostname === "steamloopback.host";
  const community = location.hostname === "steamcommunity.com";
  function page() {
    if (library) return "library";
    if (community) return "community";
    return /^\/wishlist(?:\/|$)/.test(location.pathname) ? "wishlist" : "store";
  }
  // Each client title must stay within the card that owns its artwork.
  // Steam desktop build 11347972. Never scan an entire shelf for an AppID.
  const coverTitle = ".tzjnPisLJmE-";
  const headerTitle = ".jwmOqyEZJ3c- .vFsfSZsB8Sg- svg._6YJu921-BwU- > text";
  const album = ".CqRnzwEOE68-";
  const albumTitle = ".s4KB0-MlU8s-";
  const parentGame = ".U6y70iUTLHc-";
  const backToGame = "._70lOqn5GDEM- > .Q-Wa59T1iao-";
  const friends = "._9lhfreYH7b4- > .-rLUGeiOB5k-,.IdfuZLuribQ- .ayL7gitFbYs-";
  const dialogs = [
    "._2udqjZxUYZ8- .PageListColumn > div:first-child:not([role=tablist])", // properties
    "._3ZGAogR97jc- .fvQMzWsdSWQ-", // launch options
    "._9-bKjl64z24- .dXA6DGtk1Zk-", // overlay guides
    ".RdBSsYl-aoM- .h-b30y70-Qg-", // overlay without a logo
    ".f8AuxGEOH5E- .x8L7Y8vzyd4-", // game launcher
  ].join(",");
  const install = ".QMK6C-VoOIY-";
  const launch = ".YjH1FfkWJLs-";
  const gameListRow = ".UKRxXJKPRQ4-";
  const cards = [
    [gameListRow, ["> span", "._6ro9yCwxPkY- > span"]],
    ['[class*="gamelistentry_Container"]', ["> span[lang]"]],
    [".Gh-km6u37dw-", [".f8-kRcMQZDY-"]], // cover hover
    [".UkS643S252c-", [".wClSnbWsCHk- ._7binBMtXv2E- .mD402PM9LNI-"]], // recent games
    [".dJqzHJwwVZI-", [".QlMWzukoRRw-"]], // What's New
    ["._1uj4z7xKEdg-", [".wbFXqUtk850-"]], // recently completed
    ["._2uZJoGBh67w-", [".uW-1BQoyNPM- > span"]], // download queue
    [".w1NuuywxS1w-", ["> div:last-child"]], // download graph tooltip
    [album, [albumTitle, parentGame]],
    [install, ["._6GBp4WGks6g-"]],
    [launch, [".zfeLLe-2v7w-"]],
    [".contextMenuGameItem", [".contextMenuGameName"]],
  ];
  const libraryRow = [
    ...cards.map(([row]) => row),
    '[class*="gamelistentry_GameListEntry"]',
  ].join(",");
  const libraryNames = [
    ...cards.flatMap(([row, titles]) =>
      titles.map((title) => row + " " + title),
    ),
    '[class*="gamelistentry_GameName"]',
    coverTitle,
    headerTitle,
    friends,
    dialogs,
    backToGame,
    ".Ezmq8OwpUOM-", // recent games in the tray menu
  ];
  const mainTitle =
    "#appHubAppName,#appHubAppName_responsive,.page_header_ctn.more_like h2.pageheader";
  const purchase =
    '.game_area_purchase_game > h2[id^="game_area_purchase_section_"]';
  const demo = ".demo_above_purchase > h1";
  const preview = ".tab_preview .tab_preview_details .tab_title";
  const hover = '[id^="hover_app_"] .hover_title';
  const details = "#genresAndManufacturer";
  const pageLabels = [
    purchase,
    details,
    "head > title",
    ".recommendation_highlight .highlight_description > h4",
    ".morelikethis_block > h4",
  ].join(",");
  const cartRow = ".bKkQiLkI-vk-,._6R2xLnrhkc4-";
  const cartTitle = ".bKkQiLkI-vk- .fDgifICDL4M-,._6R2xLnrhkc4- .g0ewCCmscXQ-";
  const offer =
    '[class*="price" i],[class*="discount" i],[data-price],[itemprop="price"],button';
  const hub = ".apphub_AppDetails .apphub_AppName";
  const badge = ".badge_row .badge_title";
  const communityNames = [
    hub,
    '.sharedfiles_item_page_header .breadcrumbs > a:first-child[href*="/app/"]',
    'h1 > a[href*="store.steampowered.com/app/"]',
    'a[href*="/app/"] > h1',
    '.recent_game .game_name a[href*="/app/"]',
    '.favoritegame_showcase_game .showcase_item_detail_title a[href*="/app/"]',
    '.profile_in_game_name a[href*="/app/"]',
    ".gameListRow .gameListRowItemName",
    '.gameListRowItemName a[href*="/app/"]',
    badge,
    'a[href*="/gamecards/"] > .profile_small_header_location',
  ];
  const storeNames = [
    cartTitle,
    '.cart_item_name a[href*="/app/"]',
    'a[href*="/app/"] > .Mqd3yjra1cQ-',
    mainTitle,
    pageLabels,
    demo,
    preview,
    hover,
    '.breadcrumbs a[href*="/app/"] [itemprop="name"]',
    '.package_contents a[href*="/app/"]',
    '.glance_details a[href*="/app/"]',
    ".game_area_dlc_row .game_area_dlc_name",
    '.curator_name a[href*="/app/"]',
    ".recommendation_type_ctn .color_created",
    ".store_main_capsule .app_name > div",
    ".tab_row_item .tab_item_title",
    '[id^="searchSuggestions"] a[href*="/app/"] > div:nth-child(2) > div:first-child',
    'table td a[href*="/app/"] > .vGOJiIhBnNo-',
    'a[href*="/app/"] > .eT-MIEVrsB8- > div:first-child',
    '.search_results_filtered_warning a[href*="/app/"]',
    ".search_result_row .title",
    ".tab_item_name",
    ".home_content_item_title",
    ".wishlist_row .title",
    'a[href*="/app/"][class*="Title"]',
  ];
  const names = (
    community
      ? communityNames
      : [
          ...(library ? libraryNames : storeNames),
          "[data-appid] .game_name",
          "[data-app-id] .game_name",
        ]
  ).join(",");
  const valid = (id) =>
    /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 4294967295 ? id : undefined;
  const app = (url) =>
    valid(
      url
        ?.split(/[?#]/, 1)[0]
        .match(
          /\/(?:app|apps|appicon|appcache\/librarycache)\/(\d+)(?:[/.]|$)/i,
        )?.[1],
    );
  function artwork(src) {
    const cached = src.match(
      /^https:\/\/steamloopback\.host\/(?:assets|customimages)\/(\d+)(?:\/|p?\.)/i,
    );
    return valid(cached?.[1]) || app(src);
  }
  function unique(ids) {
    const found = new Set(ids.filter(Boolean));
    if (found.size === 1) return found.values().next().value;
  }
  function clientTitle(node, kind, name) {
    let result;
    const receive = (event) => {
      const [id, title] = JSON.parse(event.detail);
      if (valid(id)) result = { id, title };
    };
    node.addEventListener("steam-zh:title-id", receive);
    node.dispatchEvent(
      new CustomEvent("steam-zh:read-title-id", {
        detail: JSON.stringify([kind, name]),
      }),
    );
    node.removeEventListener("steam-zh:title-id", receive);
    return result;
  }
  const clientId = (node, kind = "artwork", name) =>
    clientTitle(node, kind, name)?.id;
  function cardId(row) {
    return unique(
      Array.from(row.querySelectorAll("img, a[href]"), (node) =>
        node.localName === "img" ? artwork(node.src) : app(node.href),
      ),
    );
  }
  const demoLink = '#demoGameBtn a[href*="steam://install/"]';
  function communityId(el) {
    if (el.matches(hub)) {
      return (
        app(location.pathname) ??
        app(
          el
            .closest(".apphub_HeaderTop")
            ?.querySelector('a[href*="store.steampowered.com/app/"]')?.href,
        )
      );
    }
    if (el.matches(badge + ",.profile_small_header_location")) {
      const link =
        el.closest("a") ??
        el.closest(".badge_row")?.querySelector("a.badge_row_overlay");
      return valid(link?.pathname.match(/\/gamecards\/(\d+)(?:\/|$)/)?.[1]);
    }
    const row = el.closest(".gameListRow");
    if (row) return valid(row.id.match(/^game_(\d+)$/)?.[1]) ?? cardId(row);
    const link = el.closest("a");
    if (
      link &&
      ["store.steampowered.com", "steamcommunity.com"].includes(link.hostname)
    )
      return app(link.pathname);
  }
  function identify(el, original) {
    if (community) return communityId(el);
    if (el.matches(cartTitle)) {
      const links = el.closest(cartRow).querySelectorAll('a[href*="/app/"]');
      return unique(Array.from(links, (link) => app(link.href)));
    }
    if (!library && el.matches(mainTitle + "," + pageLabels))
      return app(location.pathname);
    if (el.matches(demo)) {
      const link = el.parentElement.querySelector(demoLink);
      return valid(
        link?.getAttribute("href").match(/steam:\/\/install\/(\d+)\b/)?.[1],
      );
    }
    if (el.matches(hover))
      return valid(
        el.closest('[id^="hover_app_"]').id.slice("hover_app_".length),
      );
    if (el.matches(preview)) {
      const shots = el
        .closest(".tab_preview")
        .querySelectorAll("[data-background-image-url]");
      return unique(
        [...shots].map((shot) => app(shot.dataset.backgroundImageUrl)),
      );
    }
    if (library) {
      if (el.matches(backToGame))
        return clientId(el, "back", original ?? el.textContent);
      if (el.matches(friends + "," + dialogs)) {
        const name = original ?? readTitle(el)?.original;
        if (!name) return;
        return clientId(el, el.matches(friends) ? "friend" : "dialog", name);
      }
      if (el.matches(".Ezmq8OwpUOM-")) {
        const icon = el.parentElement.querySelector(":scope > .cpNvwFLWbho-");
        return icon && cardId(icon);
      }
      if (el.matches(headerTitle) || el.matches(coverTitle)) {
        const id = clientId(el);
        if (id) return id;
      }
      // The soundtrack cover and its parent game's icon have different AppIDs.
      if (el.matches(albumTitle)) {
        const art = el.closest(album)?.querySelector(":scope > .D6TCD6yn0aI-");
        if (art) return clientId(art) ?? cardId(art);
      }
      if (el.matches(parentGame)) return cardId(el);
    }
    const root = el.closest(
      '[data-appid],[data-app-id],[data-ds-appid],a[href*="/app/"]',
    );
    if (root) {
      const ids = [
        root.dataset.appid,
        root.dataset.appId,
        root.dataset.dsAppid,
        app(root.href),
      ];
      return valid(unique(ids));
    }
    if (!library) return;
    if (el.matches(coverTitle)) return cardId(el.parentElement);
    const row = el.closest(libraryRow);
    if (row?.matches(album)) return;
    if (row?.matches(install + "," + launch)) {
      const art = row.querySelector(
        "._6d-BXC-Gamc-,.MGdX4ctUPBs- .pkvzFzigwfA-",
      );
      if (art) return clientId(art) ?? cardId(art);
    }
    if (!row) return;
    const id = cardId(row);
    if (id || !row.matches(gameListRow)) return id;
    // Steam can hide list icons or use an inline placeholder without an AppID.
    const name = original ?? readTitle(el)?.original;
    if (name) return clientId(el, "list", name);
  }
  // Keep surrounding copy out of the original name sent to the dictionary.
  function readTitle(el, records) {
    const nodes = [...el.childNodes].filter(
      (node) => node.nodeType === 3 && node.data.trim(),
    );
    let text = nodes[0];
    if (!text) return;
    let original = text.data.trim();
    if (
      page() === "wishlist" &&
      (el.closest(offer) || globalThis.steamWishlistPrice(original))
    )
      return;
    if (library && el.matches(backToGame)) {
      const name = clientTitle(el, "back", original)?.title;
      if (!name || !original.includes(name)) return;
      original = name;
    } else if (community && el.matches(badge)) {
      original = original.replace(
        /\s+-\s+(?:闪亮徽章|閃亮徽章|Foil Badge)$/i,
        "",
      );
    } else if (!library && el.matches(pageLabels)) {
      const heading =
        el.ownerDocument.getElementById("appHubAppName") ||
        el.ownerDocument.querySelector(mainTitle);
      if (!heading) return;
      original = records.get(heading)?.original ?? heading.textContent.trim();
      if (!original) return;
      if (el.matches(details)) {
        text = nodes.find((node) => node.data.trim() === original);
        if (!text) return;
      } else if (el.matches(purchase)) {
        // Edition and bundle names are distinct products, even on /app/ pages.
        if (!text.data.trim().endsWith(original)) return;
        const action = text.data.trim().slice(0, -original.length).trim();
        if (
          !/^(购买|玩|聆听|下载|購買|遊玩|下載|Buy|Play|Listen to|Download)$/i.test(
            action,
          )
        )
          return;
      } else if (!text.data.includes(original)) return;
    } else if (el.matches(demo)) {
      const name = original.match(/^(?:下载|下載|Download)\s+(.+)$/i)?.[1];
      if (!name) return;
      original = name;
    }
    if (original.length > 512) return;
    const start = text.data.lastIndexOf(original);
    return { text, original, prefix: text.data.slice(0, start) };
  }
  function visible(el, observer) {
    // A client popup may close before its last mutation callback runs.
    const view = el.ownerDocument.defaultView;
    if (!view) return false;
    if (el.matches("head > title") || el.getClientRects().length) return true;
    // The carousel changes the slide class, which hides a descendant .info.
    // Elsewhere Steam toggles the hidden container itself (tabs, DLC lists).
    let container = el.closest(".store_main_capsule");
    if (!container) {
      container = el;
      while (container && view.getComputedStyle(container).display !== "none")
        container = container.parentElement;
    }
    if (container)
      observer.observe(container, {
        attributes: true,
        attributeFilter: ["class", "style", "hidden"],
      });
    return false;
  }
  function elements(root = document, found = new Set()) {
    // React validates server-rendered text before mounting the overlay.
    // Changing it earlier makes React discard the server-rendered list.
    if (
      !library &&
      (community
        ? document.getElementById("CommunityTemplate")
        : /^\/(charts|cart|wishlist)(?:\/|$)/.test(location.pathname) &&
          document.getElementById("StoreTemplate")) &&
      !document.querySelector("body > .FullModalOverlay")
    )
      return found;
    if (root.matches?.(names)) found.add(root);
    for (const el of root.querySelectorAll(names)) found.add(el);
    if (page() === "wishlist") {
      const selector = 'a[href*="/app/"]';
      const links = root.matches?.(selector)
        ? [root]
        : root.querySelectorAll(selector);
      for (const link of links) {
        // The price and the name have separate links to the same /app/ URL.
        // Do not descend into an arbitrary widget looking for its only text.
        if (link.closest(offer) || link.querySelector(offer)) continue;
        const leaf = link.childElementCount
          ? link.querySelector(":scope > :is(span,div,h2,h3):only-child")
          : link;
        if (!leaf || !link.textContent.trim()) continue;
        const title = leaf.childElementCount
          ? leaf.querySelector(":scope > :is(span,h2,h3,.title):only-child")
          : leaf;
        if (
          title &&
          !title.childElementCount &&
          title.textContent.trim() === link.textContent.trim()
        )
          found.add(title);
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
      if (!el?.isConnected || (el.ownerSVGElement && !el.matches(headerTitle)))
        continue;
      const record = records.get(el);
      if (text && record?.text === target && record.written === target.data)
        continue;
      // An icon or a link can supply the AppID for a sibling title.
      const row =
        el.closest?.(
          library
            ? libraryRow
            : community
              ? ".badge_row,.gameListRow,.apphub_HeaderTop"
              : ".tab_preview,.demo_above_purchase," + cartRow,
        ) ||
        (wishlist && el.closest?.('a[href*="/app/"]'));
      if (row) roots.add(row);
      else if (type === "attributes" || el.matches?.(names)) roots.add(el);
      else
        for (const node of addedNodes) {
          if (node.nodeType !== 1 || !node.isConnected) continue;
          if (!library && node.matches("body > .FullModalOverlay"))
            roots.add(document);
          else roots.add(node);
        }
    }
    const found = new Set();
    for (const root of roots) elements(root, found);
    // The tab title is parsed before the page heading is available.
    if (!library && [...found].some((el) => el.matches(mainTitle)))
      for (const el of document.querySelectorAll(pageLabels)) found.add(el);
    return found;
  }
  return { page, identify, elements, changedElements, readTitle, visible, clientId };
})();
