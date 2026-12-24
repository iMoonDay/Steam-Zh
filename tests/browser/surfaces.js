import assert from "node:assert/strict";

function expectTitle(page, selector, title) {
  return page.waitForFunction(
    ([selector, title]) =>
      document.querySelector(selector)?.textContent === title,
    [selector, title],
  );
}

export async function testClientWindows(context, api) {
  const launcher = await context.newPage();
  await launcher.goto("https://steamloopback.host/index.html");
  await launcher.evaluate(() => {
    window.popups = [];
    window.g_PopupManager = { GetPopups: () => popups };
    window.appStore = {
      m_mapApps: new Map([[400, { appid: 400, display_name: "Portal" }]]),
    };
  });
  const windows = [];
  async function open(name, html) {
    const opened = launcher.waitForEvent("popup");
    await launcher.evaluate(
      ([name, html]) => {
        const view = window.open("about:blank");
        view.document.body.innerHTML = html;
        const props = (selector, data) => {
          const el = view.document.querySelector(selector);
          if (el) el.__reactFiber$test = { return: { memoizedProps: data } };
        };
        props(".PageListColumn > div", { appId: 400 });
        props(".fvQMzWsdSWQ-", { appid: 400 });
        props(".dXA6DGtk1Zk-", {
          app: { appid: 620, display_name: "Portal 2" },
        });
        props(".Q-Wa59T1iao-", { appid: 400 });
        const persona = {
          is_ingame: true,
          m_unGamePlayedAppID: 400,
          GetCurrentGameName: () => "Portal",
          HasCurrentGameRichPresence: () => true,
          GetCurrentGameRichPresence() {
            return this.rich;
          },
          rich: "In Main Menu",
        };
        props("#game", { persona });
        props("#rich", { persona });
        props("#notRich", { persona });
        props("#externalRich", {
          persona: { ...persona, is_in_nonsteam_game: true },
        });
        props("#status", { persona });
        props("#shortcut", {
          persona: { ...persona, is_in_nonsteam_game: true },
        });
        popups.push({ m_strName: name, m_popup: view });
        document.dispatchEvent(new Event("steam-zh:find-desktop"));
      },
      [name, html],
    );
    const view = await opened;
    windows.push(view);
    return view;
  }
  try {
    const install = await open(
      "PopupWindow_InstallModal_1",
      `
      <div class="QMK6C-VoOIY-"><div class="_6d-BXC-Gamc-"><img src="https://steamloopback.host/assets/220/header.jpg"></div><div class="_6GBp4WGks6g-">Half-Life 2</div></div>
      <div class="QMK6C-VoOIY-"><img src="https://steamloopback.host/apps/400/a.jpg"><div id="second" class="_6GBp4WGks6g-">Portal</div></div>`,
    );
    await expectTitle(install, "._6GBp4WGks6g-", "半条命2");
    await expectTitle(install, "#second", "传送门");
    const properties = await open(
      "PopupWindow_2",
      `<div class="_2udqjZxUYZ8-"><div class="PageListColumn"><div>Portal</div><div role="tablist">常规</div></div></div>`,
    );
    await expectTitle(properties, ".PageListColumn", "传送门常规");
    const launch = await open(
      "PopupWindow_3",
      `
      <div class="YjH1FfkWJLs-"><img src="https://steamloopback.host/assets/220/header.jpg"><div class="zfeLLe-2v7w-">Half-Life 2</div></div>
      <div class="_3ZGAogR97jc-"><div class="fvQMzWsdSWQ-">Portal</div></div>`,
    );
    await expectTitle(launch, ".zfeLLe-2v7w-", "半条命2");
    await expectTitle(launch, ".fvQMzWsdSWQ-", "传送门");
    const overlay = await open(
      "desktopoverlay_uid3",
      `<div class="_9-bKjl64z24-"><div class="dXA6DGtk1Zk-">Portal 2</div></div>
      <div class="_70lOqn5GDEM-"><div class="Q-Wa59T1iao-">返回「Portal」</div><div>(Shift+Tab)</div></div>`,
    );
    await expectTitle(overlay, ".dXA6DGtk1Zk-", "传送门2");
    await expectTitle(overlay, "._70lOqn5GDEM-", "返回「传送门」(Shift+Tab)");
    const friends = await open(
      "friendslist_uid1",
      `<div class="_9lhfreYH7b4-">
      <div class="-rLUGeiOB5k-" id="game">Portal</div>
      <div class="KzNkmPbkAaI-" id="rich">In Main Menu </div>
      <div class="KzNkmPbkAaI-" id="notRich">In lobby</div>
      <div class="UxdrnEX3kUU-" id="externalRich">In Main Menu</div>
      <div class="-rLUGeiOB5k-" id="status">Playing a custom map</div>
      <div class="-rLUGeiOB5k-" id="shortcut">Portal</div></div>`,
    );
    await expectTitle(friends, "#game", "传送门");
    await expectTitle(friends, "#rich", "In Main Menu ");
    await expectTitle(friends, "#notRich", "In lobby");
    await expectTitle(friends, "#externalRich", "In Main Menu");
    await friends.keyboard.down("AltRight");
    await expectTitle(friends, "#rich", "In Main Menu ");
    await friends.keyboard.up("AltRight");
    await expectTitle(friends, "#rich", "In Main Menu ");
    await friends.evaluate(() => {
      const el = document.querySelector("#rich");
      const data = el.__reactFiber$test.return.memoizedProps.persona;
      data.rich = "Map: Valley | Mode: Survival";
      el.textContent = data.rich;
    });
    await expectTitle(friends, "#rich", "Map: Valley | Mode: Survival");
    assert.ok(!JSON.stringify(await api("textList")).includes("Valley"));
    assert.equal(
      await friends.locator("#status").textContent(),
      "Playing a custom map",
    );
    assert.equal(await friends.locator("#shortcut").textContent(), "Portal");
    await friends.evaluate(() => {
      const el = document.querySelector("#game");
      el.__reactFiber$test.return.memoizedProps.persona.is_ingame = false;
      el.textContent = "在线";
    });
    await expectTitle(friends, "#game", "在线");
    await expectTitle(properties, ".PageListColumn", "传送门常规");
    console.log(
      "Client dialogs, simultaneous popups, overlay and friend status OK",
    );
  } finally {
    for (const view of windows) await view.close();
    await launcher.close();
  }
}

export async function testCommunity(context, api) {
  const page = await context.newPage();
  let body;
  await page.route("**/*", (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body }),
  );
  try {
    body = `<div class="apphub_AppDetails"><div class="apphub_AppName">Half-Life 2</div></div>
      <div class="recent_game"><div class="game_name"><a href="https://store.steampowered.com/app/400/">Portal</a></div></div>
      <div class="badge_row"><a class="badge_row_overlay" href="/id/example/gamecards/620/"></a><div class="badge_title">Portal 2 - 闪亮徽章 <span>查看详情</span></div></div>
      <div class="badge_row"><div class="badge_title">社区大使</div></div>
      <div class="forum_post"><a href="/app/400/" class="Title">Portal discussion</a></div>
      <a href="/app/400/">商店页面</a>`;
    await page.goto("https://steamcommunity.com/app/220/discussions/");
    await expectTitle(page, ".apphub_AppName", "半条命2");
    await expectTitle(page, ".game_name", "传送门");
    await expectTitle(page, ".badge_title", "传送门2 - 闪亮徽章 查看详情");
    assert.equal(
      await page.locator(".badge_title").last().textContent(),
      "社区大使",
    );
    assert.equal(
      await page.locator(".forum_post").textContent(),
      "Portal discussion",
    );
    await api("set", { key: "community", value: false });
    await expectTitle(page, ".badge_title", "Portal 2 - 闪亮徽章 查看详情");
    await api("set", { key: "community", value: true });
    await expectTitle(page, ".apphub_AppName", "半条命2");
    body = `<div id="CommunityTemplate"><a href="/app/620/"><h1>Portal 2</h1></a></div><div class="FullModalOverlay"></div>`;
    await page.goto("https://steamcommunity.com/app/620/workshop/");
    await expectTitle(page, "h1", "传送门2");
    await page.keyboard.down("AltRight");
    await expectTitle(page, "h1", "Portal 2");
    await page.keyboard.up("AltRight");
    await expectTitle(page, "h1", "传送门2");
    body = `<title>推荐 - 相似物品 - Portal</title>
      <div class="page_header_ctn more_like">
        <span class="pageheader breadcrumb_current_page">相似物品</span>
        <h2 class="pageheader">Portal</h2>
      </div>
      <div class="morelikethis_block"><h4>和 Portal 相似</h4></div>`;
    await page.goto(
      "https://store.steampowered.com/recommended/morelike/app/400/",
    );
    await expectTitle(page, "title", "推荐 - 相似物品 - 传送门");
    await expectTitle(page, "h4", "和 传送门 相似");
    await expectTitle(page, ".breadcrumb_current_page", "相似物品");
    const { rows } = await api("snapshot");
    assert.equal(rows.find((row) => row.id === "400").original, "Portal");
    body = `<div class="bKkQiLkI-vk-"><a href="/app/400/"></a><div class="fDgifICDL4M-">Portal</div></div>
      <div class="_6R2xLnrhkc4-"><a href="/app/220/"></a><div class="g0ewCCmscXQ-">Half-Life 2</div></div>
      <div class="bKkQiLkI-vk-"><a href="/sub/400/"></a><div class="fDgifICDL4M-">Collection</div></div>`;
    await page.goto("https://store.steampowered.com/cart/");
    await expectTitle(page, ".fDgifICDL4M-", "传送门");
    await expectTitle(page, ".g0ewCCmscXQ-", "半条命2");
    assert.equal(
      await page.locator(".fDgifICDL4M-").last().textContent(),
      "Collection",
    );
    // Reopening a wishlist must replace stale originals with the actual title.
    await api("query", {
      page: "wishlist",
      items: [{ id: "400", original: "Old Portal title" }],
    });
    body = `<a href="/app/400/"><div><span>Portal</span></div></a>
      <a id="mixed" href="/app/220/"><div><span>Half-Life 2</span><span>¥ 35</span></div></a>
      <a id="price" href="/app/400/"><div><span>¥ 35</span></div></a>
      <a id="offer" href="/app/400/"><div class="StoreSalePriceWidgetContainer"><div><span>35</span></div></div></a>
      <a class="GameTitle" href="/app/400/">-75%</a>
      <a id="free" href="/app/9999999/">免费开玩</a>`;
    await page.goto("https://store.steampowered.com/wishlist/");
    await expectTitle(page, "a", "传送门");
    assert.equal(await page.locator("#mixed").textContent(), "Half-Life 2¥ 35");
    await expectTitle(page, "#price", "¥ 35");
    await expectTitle(page, "#offer", "35");
    await expectTitle(page, ".GameTitle", "-75%");
    await expectTitle(page, "#free", "免费开玩");
    await page.evaluate(() => {
      document.querySelector("#price span").textContent = "￥19.99";
      document.body.insertAdjacentHTML(
        "beforeend",
        '<a href="/app/400/">$4.99</a><a id="next" href="/app/620/">Portal 2</a>',
      );
    });
    await expectTitle(page, "#next", "传送门2");
    await expectTitle(page, "#price", "￥19.99");
    await page.keyboard.down("AltRight");
    await expectTitle(page, "a", "Portal");
    await page.keyboard.up("AltRight");
    await expectTitle(page, "a", "传送门");
    const reply = await api("query", {
      page: "wishlist",
      items: [
        { id: "400", original: "¥ 19.99" },
        { id: "9999999", original: "₩ 11,000" },
        { id: "620", original: "Portal 2" },
      ],
    });
    assert.deepEqual(Object.keys(reply), ["620"]);
    const games = (await api("snapshot")).rows;
    assert.equal(games.find((row) => row.id === "400").original, "Portal");
    assert.ok(!games.some((row) => row.id === "9999999"));
    console.log("Community scope, user content, badges, carts and wishlist OK");
  } finally {
    await page.close();
  }
}
