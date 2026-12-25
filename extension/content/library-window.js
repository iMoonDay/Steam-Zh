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
  // Match the exact game or rich presence field, never a nickname or free-form status.
  function titleId(props, kind, name) {
    if (kind === "list") {
      const item = props.item;
      const title = item?.display_name?.trim();
      if (!title || item.BIsModOrShortcut?.()) return;
      if (
        name === title ||
        (item.active_beta && name === `${title} [${item.active_beta}]`)
      )
        return item.appid;
      return;
    }
    if (kind === "friend") {
      const persona = props.persona;
      if (
        persona?.is_ingame &&
        !persona.is_in_nonsteam_game &&
        persona.GetCurrentGameName?.()?.trim() === name
      )
        return persona.m_unGamePlayedAppID;
      return;
    }
    if (kind === "artwork") {
      const cover = [0, 3, 7].includes(props.eAssetType);
      if (!cover && !("haslogo" in props)) return;
      const app = cover ? props.app : props.overview;
      if (!app?.BIsModOrShortcut?.()) return app?.appid ?? props.appid;
      return;
    }
    const id = props.appId ?? props.appid ?? props.app?.nAppID;
    if (kind === "back") {
      const app = id && window.appStore?.m_mapApps?.get(id);
      const title = app?.display_name?.trim();
      if (title && name.includes(title) && !app.BIsModOrShortcut?.()) return id;
      return;
    }
    const app = props.app?.appid
      ? props.app
      : (props.overview ?? (id && window.appStore?.m_mapApps?.get(id)));
    if (app?.display_name?.trim() === name && !app.BIsModOrShortcut?.())
      return app.appid;
  }
  function readTitleId({ target: node, detail }) {
    if (typeof detail !== "string") return;
    const [kind, name] = JSON.parse(detail);
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
    if (!key) return;
    for (let fiber = node[key]; fiber; fiber = fiber.return) {
      // A reused function component may have its current props on the alternate.
      const instance = fiber.stateNode?.props;
      const candidates = instance
        ? [instance]
        : [fiber.memoizedProps, fiber.alternate?.memoizedProps];
      const ids = new Set();
      for (const props of candidates) {
        if (!props || typeof props !== "object") continue;
        const id = titleId(props, kind, name);
        if (Number.isSafeInteger(id) && id > 0 && id <= 4294967295) ids.add(id);
      }
      if (!ids.size) continue;
      if (ids.size === 1) {
        const [id] = ids;
        const title =
          kind === "back"
            ? window.appStore.m_mapApps.get(id).display_name.trim()
            : undefined;
        node.dispatchEvent(
          new CustomEvent("steam-zh:title-id", {
            detail: JSON.stringify([String(id), title]),
          }),
        );
      }
      return;
    }
  }
  function achievementInfo({target,detail}){
    const key=Object.keys(target).find(k=>k.startsWith("__reactFiber$"));
    if(typeof detail!=="string")return;
    const [field,original]=JSON.parse(detail);
    if(!["strName","strDescription"].includes(field))return;
    const keyName=field==="strName"?"name":"description";
    let achievement;
    for(let f=target[key];f;f=f.return){
      const props=f.stateNode?.props??f.memoizedProps;
      if(!props)continue;
      const a=props.achievement??props.achievementInfo;
      if(a){
        if(props.hidden || (a[field]??a[keyName])?.trim()!==original)return;
        achievement=a;
      }
      if(!achievement)continue;
      const appId=props.appid??props.appId??props.unAppID??props.app?.appid??achievement.strImage?.match(/\/apps\/(\d+)\//)?.[1];
      if(!appId)continue;
      target.dispatchEvent(new CustomEvent("steam-zh:achievement",{detail:JSON.stringify({appId:String(appId),apiName:achievement.strID??achievement.api_name})}));
      return;
    }
  }
  document.addEventListener("steam-zh:read-achievement",achievementInfo,true);
  document.addEventListener("steam-zh:read-title-id", readTitleId, true);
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
  document.addEventListener("steam-zh:read-installation",()=>{
    const apps=window.appStore?.allApps;
    if(!apps)return;
    const ids=apps.filter(a=>a?.app_type===1&&a.local_per_client_data?.installed===true&&!a.BIsModOrShortcut?.()&&Number.isSafeInteger(a.appid)&&a.appid>0&&a.appid<=4294967295).map(a=>String(a.appid));
    document.dispatchEvent(new CustomEvent("steam-zh:installed",{detail:JSON.stringify(ids)}));
  });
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
          parentAppId: app.optional_parent_app_id || undefined,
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
      if (
        !/^(?:Achievements|SP Desktop|SP BPM|PopupWindow|ModalDialog|friendslist|ChatWindow|desktopoverlay|gamepadoverlay|contextmenu)(?:_|$)/i.test(
          popup.m_strName,
        )
      )
        continue;
      const view = popup.m_popup;
      if (!view || view.closed || view === window) continue;
      if (view.opener !== window) continue;
      try {
        if (view.origin !== location.origin) continue;
        view.document.addEventListener("steam-zh:read-achievement",achievementInfo,true);
        view.document.addEventListener(
          "steam-zh:read-title-id",
          readTitleId,
          true,
        );
      } catch (error) {
        if (error.name !== "SecurityError") throw error;
        continue;
      }
      document.dispatchEvent(new UIEvent("steam-zh:desktop", { view }));
    }
  });
})();
