import assert from "node:assert/strict";

export async function testLibraryListIcons(desktop) {
  await desktop.evaluate(() => {
    const list = document.createElement("div");
    list.id = "no-icons";
    for (const [name, shortcut] of [
      ["Portal", false],
      ["Different game", false],
      ["Portal", true],
    ]) {
      const row = document.createElement("div");
      row.className = "UKRxXJKPRQ4-";
      row.innerHTML = `<div><img src="data:image/png;base64,AA=="></div><span>${name}</span>`;
      const item = {
        appid: 400,
        display_name: "Portal",
        BIsModOrShortcut: () => shortcut,
      };
      row.querySelector("span").__reactFiber$test = {
        return: { memoizedProps: { item } },
      };
      list.append(row);
    }
    document.body.append(list);
  });
  const titles = desktop.locator("#no-icons span");
  const expect = (name) =>
    desktop.waitForFunction(
      (value) => document.querySelector("#no-icons span").textContent === value,
      name,
    );
  await expect("传送门");
  assert.deepEqual(await titles.allTextContents(), [
    "传送门",
    "Different game",
    "Portal",
  ]);
  await desktop.keyboard.down("AltRight");
  await expect("Portal");
  await desktop.keyboard.up("AltRight");
  await expect("传送门");
  await titles.first().evaluate((el) => {
    el.parentElement.querySelector("img").remove();
    el.__reactFiber$test.return.alternate = {
      memoizedProps: { item: { appid: 620, display_name: "Portal 2" } },
    };
    el.firstChild.data = "Portal 2";
  });
  await expect("传送门2");
  console.log("Library rows with placeholder or hidden icons and reuse OK");
}

export async function testDefaultCovers(desktop) {
  await desktop.evaluate(() => {
    const grid = document.createElement("div");
    grid.innerHTML = `<div><img src="/images/default.png"><span class="tzjnPisLJmE-">Portal</span></div>
      <div><span class="tzjnPisLJmE-">Unidentified</span></div>
      <div class="jwmOqyEZJ3c-"><div class="vFsfSZsB8Sg-">
        <svg class="_6YJu921-BwU-"><text y="14">Half-Life 2</text></svg>
      </div></div>`;
    // Steam's component instances live in the main world of the popup.
    const owner = (props) => ({ return: { stateNode: { props } } });
    grid.querySelector("span").__reactFiber$test = owner({
      eAssetType: 0,
      app: { appid: 400 },
    });
    grid.querySelector("text").__reactFiber$test = owner({
      haslogo: false,
      overview: { appid: 220 },
    });
    document.body.append(grid);
  });
  const expect = (name) =>
    desktop.waitForFunction(
      (value) => document.querySelector(".tzjnPisLJmE-").textContent === value,
      name,
    );
  await expect("传送门");
  await desktop.waitForFunction(
    () => document.querySelector("svg text").textContent === "半条命2",
  );
  assert.equal(
    await desktop.locator(".tzjnPisLJmE-").last().textContent(),
    "Unidentified",
  );
  await desktop.evaluate(() => {
    const title = document.querySelector(".tzjnPisLJmE-");
    title.__reactFiber$test.return.stateNode.props = {
      eAssetType: 3,
      app: { appid: 620 },
    };
    title.firstChild.data = "Portal 2";
  });
  await expect("传送门2");
  await desktop.keyboard.down("AltRight");
  await expect("Portal 2");
  await desktop.keyboard.up("AltRight");
  await expect("传送门2");
  console.log("Default cover ownership, no-logo header and popup reuse OK");
}

export async function testTitles(context, api) {
  const page = await context.newPage();
  let body;
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body })
      : route.abort(),
  );
  const expect = (selector, text) =>
    page.waitForFunction(
      ([selector, text]) =>
        document.querySelector(selector)?.textContent === text,
      [selector, text],
    );
  try {
    body = `<title>Steam 上的 Half-Life 2</title>
      <div class="breadcrumbs"><a href="/app/220/"><span itemprop="name">Half-Life 2</span></a></div>
      <div id="appHubAppName">Half-Life 2</div>
      <div id="genresAndManufacturer"><b>名称:</b> Half-Life 2<br><b>类型:</b> 动作</div>
      <div class="game_area_purchase_game">
        <h2 id="game_area_purchase_section_add_to_cart_title_36"> 购买 Half-Life 2 </h2>
        <h2 id="game_area_purchase_section_add_to_cart_title_469">购买 The Orange Box</h2>
        <p class="package_contents"><a href="/app/400/">Portal</a></p>
      </div>
      <div class="demo_above_purchase"><h1>下载 Portal</h1>
        <div id="demoGameBtn"><a href="javascript:ShowGotSteamModal('steam://install/400', 'Portal')">下载</a></div>
      </div>
      <a class="game_area_dlc_row" data-ds-appid="620" href="/app/620/">
        <div class="game_area_dlc_name"><span>精选</span> Portal 2 </div>
      </a>
      <div class="tab_item" data-ds-appid="220,400"><div class="tab_item_name">Bundle</div></div>`;
    await page.goto("https://store.steampowered.com/app/220/");
    await expect("title", "Steam 上的 半条命2");
    await expect(".breadcrumbs", "半条命2");
    await expect("#genresAndManufacturer", "名称: 半条命2类型: 动作");
    await expect("h2", " 购买 半条命2 ");
    await expect(".package_contents", "传送门");
    await expect("h1", "下载 传送门");
    await expect(".game_area_dlc_name", "精选 传送门2 ");
    assert.equal(
      await page.locator("h2").last().textContent(),
      "购买 The Orange Box",
    );
    assert.equal(await page.locator(".tab_item_name").textContent(), "Bundle");
    await page.keyboard.down("AltRight");
    await expect("title", "Steam 上的 Half-Life 2");
    await expect("h2", " 购买 Half-Life 2 ");
    await page.keyboard.up("AltRight");
    await expect("h2", " 购买 半条命2 ");
    await api("set", { key: "store", value: false });
    await expect("#genresAndManufacturer", "名称: Half-Life 2类型: 动作");
    await expect("h1", "下载 Portal");
    await api("set", { key: "store", value: true });
    await expect("title", "Steam 上的 半条命2");
    const { rows } = await api("snapshot");
    assert.equal(rows.find((row) => row.id === "220").original, "Half-Life 2");
    assert.equal(rows.find((row) => row.id === "400").original, "Portal");

    body = `<style>.store_main_capsule.hidden .info {display:none}</style>
      <a class="store_main_capsule hidden" href="/app/220/"><div class="info"><div class="app_name"><div>Half-Life 2</div></div></div></a>
      <div class="home_tab_content" style="display:none">
        <a class="tab_row_item" data-ds-appid="400"><div class="tab_item_title">Portal</div></a>
      </div>
      <div class="tab_preview"><div class="tab_preview_details"><span class="tab_title">Portal</span></div></div>
      <div id="game_area_dlc_expanded" style="display:none">
        <a class="game_area_dlc_row" href="/app/620/"><div class="game_area_dlc_name">Portal 2</div></a>
      </div>
      <div id="searchSuggestions_1"><a href="/app/400/"><div></div><div><div>Portal</div><div>¥ 35</div></div></a></div>
      <div id="hover_app_400"><h4 class="hover_title">Portal</h4></div>
      <a href="/app/400/"><div class="eT-MIEVrsB8-"><div>Portal</div><div>热销</div></div></a>
      <table><tr><td><a href="/app/220/"><div class="vGOJiIhBnNo-">Half-Life 2<span>（在您的地区不可用）</span></div></a></td></tr></table>
      <h2 class="curator_name"><a href="/app/400/">Portal</a></h2>
      <div data-ds-appid="620" class="recommendation_type_ctn"><span class="color_created">Portal 2</span></div>
      <div class="glance_details"><a href="/app/220/">Half-Life 2</a></div>`;
    await page.goto("https://store.steampowered.com/");
    await expect(".hover_title", "传送门");
    await expect("#searchSuggestions_1", "传送门¥ 35");
    await expect(".eT-MIEVrsB8-", "传送门热销");
    await expect("td", "半条命2（在您的地区不可用）");
    await expect(".curator_name", "传送门");
    await expect(".color_created", "传送门2");
    await expect(".glance_details", "半条命2");
    await page.evaluate(() => {
      document.querySelector(".store_main_capsule").classList.remove("hidden");
      document.querySelector(".home_tab_content").style.display = "";
      document.querySelector("#game_area_dlc_expanded").style.display = "";
      const shot = document.createElement("div");
      shot.dataset.backgroundImageUrl =
        "https://shared.steamstatic.com/apps/400/shot.jpg";
      document.querySelector(".tab_preview").append(shot);
      document.querySelector("#hover_app_400").id = "hover_app_620";
      document.querySelector(".hover_title").textContent = "Portal 2";
    });
    await expect(".app_name", "半条命2");
    await expect(".tab_item_title", "传送门");
    await expect(".tab_title", "传送门");
    await expect(".game_area_dlc_name", "传送门2");
    await expect(".hover_title", "传送门2");
    body = `<div id="StoreTemplate"><table><tr><td><a href="/app/400/"><div class="vGOJiIhBnNo-">Portal</div></a></td></tr></table></div>`;
    await page.goto("https://store.steampowered.com/charts/mostplayed");
    await page.evaluate(() => {
      if (document.querySelector("td").textContent !== "Portal")
        throw Error("Chart changed before hydration");
      const overlay = document.createElement("div");
      overlay.className = "FullModalOverlay";
      document.body.append(overlay);
    });
    await expect("td", "传送门");
    console.log(
      "Store titles, hidden tabs, preview, search, charts and DLC OK",
    );

    body = `<div class="Gh-km6u37dw-"><img src="/assets/220/library_600x900.jpg?c=3"><div class="f8-kRcMQZDY-">Half-Life 2</div></div>
      <div class="UkS643S252c-"><img src="/assets/400/abc/header.jpg?c=8">
        <div class="wClSnbWsCHk-"><div class="_7binBMtXv2E-"><div class="mD402PM9LNI-">Portal</div></div></div>
      </div>
      <div class="dJqzHJwwVZI-"><img src="/assets/620/a.jpg?c=1"><div class="QlMWzukoRRw-">Portal 2</div></div>
      <div class="_1uj4z7xKEdg-"><img src="/apps/220/icon.jpg"><div class="wbFXqUtk850-">Half-Life 2</div></div>
      <div class="_2uZJoGBh67w-"><img><div class="uW-1BQoyNPM-"><span>Portal</span><div>50%</div></div></div>
      <div class="w1NuuywxS1w-"><img src="/apps/400/icon.jpg"><div>Portal</div></div>
      <div class="CqRnzwEOE68-">
        <div class="D6TCD6yn0aI-"><img src="/assets/620/a.jpg?c=1"></div>
        <div><div class="s4KB0-MlU8s-">Portal 2</div>
          <div class="U6y70iUTLHc-"><div><img src="/apps/400/icon.jpg"></div>Portal</div>
        </div>
      </div>
      <div class="CqRnzwEOE68-">
        <div class="D6TCD6yn0aI-"><img src="/images/default_album.png"></div>
        <div id="unidentified" class="s4KB0-MlU8s-">Unknown album</div>
        <div class="U6y70iUTLHc-"><img src="/apps/220/icon.jpg">Half-Life 2</div>
      </div>
      <div class="Gh-km6u37dw-"><img src="/apps/400/a"><img src="/apps/220/b"><div id="ambiguous" class="f8-kRcMQZDY-">Uncertain</div></div>`;
    await page.goto("https://steamloopback.host/library");
    await expect(".f8-kRcMQZDY-", "半条命2");
    await expect(".mD402PM9LNI-", "传送门");
    await expect(".QlMWzukoRRw-", "传送门2");
    await expect(".wbFXqUtk850-", "半条命2");
    await expect(".w1NuuywxS1w-", "传送门");
    await expect(".s4KB0-MlU8s-", "传送门2");
    await expect(".U6y70iUTLHc-", "传送门");
    await expect("#unidentified", "Unknown album");
    await page.evaluate(() => {
      const art = document.querySelector(".CqRnzwEOE68- .D6TCD6yn0aI-");
      art.__reactFiber$test = {
        return: {
          stateNode: {
            props: {
              eAssetType: 7,
              app: { appid: 620 },
            },
          },
        },
      };
      art.querySelector("img").src = "/images/default_album.png";
    });
    await page.keyboard.down("AltRight");
    await expect(".s4KB0-MlU8s-", "Portal 2");
    await page.keyboard.up("AltRight");
    await expect(".s4KB0-MlU8s-", "传送门2");
    const library = (await api("snapshot")).rows;
    assert.equal(
      library.find((row) => row.id === "220").original,
      "Half-Life 2",
    );
    await expect("#ambiguous", "Uncertain");
    const queue = page.locator("._2uZJoGBh67w-");
    await queue.evaluate(
      (el) => (el.querySelector("img").src = "/apps/400/a.jpg"),
    );
    await expect(".uW-1BQoyNPM-", "传送门50%");
    await queue.evaluate((el) => {
      el.querySelector("img").src = "/assets/620/library.jpg?c=8";
      el.querySelector("span").textContent = "Portal 2";
    });
    await expect(".uW-1BQoyNPM-", "传送门250%");
    await page.keyboard.down("AltRight");
    await expect(".uW-1BQoyNPM-", "Portal 250%");
    await page.keyboard.up("AltRight");
    await expect(".uW-1BQoyNPM-", "传送门250%");
    console.log("Library hover, recent games, news and download titles OK");
  } finally {
    await page.close();
  }
}
