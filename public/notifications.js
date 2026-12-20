(function (root) {
  "use strict";
  var ctx,
    owner = "",
    rows = [],
    busy = false,
    opened = false,
    sort = "desc",
    lastFocus,
    roots = [],
    expanded = new Set(),
    viewEpoch = 0,
    readTimer = 0,
    pollSerial = 0,
    listExpanded = false,
    readBusy = false;
  root.addEventListener("pongy-products-updated",()=>{void poll();});
  var VISIBLE_LIMIT = 5;
  var $ = (id) => document.getElementById(id),
    tr = (ru, en) => (ctx?.lang() === "ru" ? ru : en);
  var esc = (value) => String(value ?? "").replace(/[&<>\"']/g, (ch) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'\"':"&quot;","'":"&#39;"})[ch]);
  var icons = {
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>',
    filter:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 5h18M6 12h12M9 19h6"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  };
  function short(e) {
    if(e.kind === "subscription") return (e.product === "plus" ? "Plus" : tr("Умный ПК", "Smart PC")) + (e.revoked ? tr(" — доступ завершён", " — access ended") : tr(" — подписка обновлена", " — subscription updated"));
    if (e.kind === "ready") return tr("Ответ готов", "Answer ready");
    if (e.kind === "error") return tr("Ошибка ответа", "Response failed");
    return (
      String(e.text || "")
        .trim()
        .split(/\s+/)
        .slice(0, 3)
        .join(" ") || tr("Напоминание", "Reminder")
    );
  }
  function labels() {
    if (!ctx) return;
    $("notificationsBtn").title = tr("Уведомления", "Notifications");
    $("notificationsBtn").setAttribute(
      "aria-label",
      $("notificationsBtn").title,
    );
    $("notificationsTitle").textContent = tr("Уведомления", "Notifications");
    $("notificationsClose").setAttribute("aria-label", tr("Закрыть", "Close"));
    $("notificationsFilterBtn").setAttribute(
      "aria-label",
      tr("Фильтр", "Filter"),
    );
    $("notificationFilterTitle").textContent = tr("Фильтр", "Filter");
    $("notificationFilterHint").textContent = tr(
      "Сортировать уведомления",
      "Sort notifications",
    );
    $("noticeDateGroup").textContent = tr("Дата и время", "Date and time");
    $("noticeSystemGroup").textContent = tr("Система", "System");
    [
      ["asc", "По возрастанию", "Oldest first"],
      ["desc", "По убыванию", "Newest first"],
      ["important", "Сначала важные", "Important first"],
    ].forEach((v) => {
      $("noticeSort-" + v[0]).lastChild.textContent = tr(v[1], v[2]);
      $("noticeSort-" + v[0]).setAttribute(
        "aria-pressed",
        String(sort === v[0]),
      );
    });
    permissionLabels();
    render();
  }
  function importanceOf(e) {
    return Number.isFinite(e.importance)
      ? e.importance
      : e.kind === "error"
        ? 3
        : e.kind === "ready"
          ? 1
          : 2;
  }
  function render() {
    if (!$("notificationList")) return;
    var box = $("notificationList"),
      scroll = $("notificationsModal"),
      scrollTop = scroll?.scrollTop || 0,
      focused =
        document.activeElement?.closest(".notification-row")?.dataset.id;
    box.textContent = "";
    $("notificationsBtn").classList.toggle(
      "has-unread",
      rows.some((e) => !e.readAt),
    );
    if (!opened) return;
    var list = rows
      .slice()
      .sort((a, b) =>
        sort === "asc"
          ? a.createdAt - b.createdAt
          : sort === "important"
            ? importanceOf(b) - importanceOf(a) || b.createdAt - a.createdAt
            : b.createdAt - a.createdAt,
      );
    var shown = listExpanded ? list : list.slice(0, VISIBLE_LIMIT);
    for (const e of shown) {
      let row = document.createElement("button");
      row.type = "button";
      row.className = "notification-row";
      row.dataset.id = e.id;
      row.title = e.text;
      var icon = document.createElement("span");
      icon.className = "notice-icon";
      icon.innerHTML = icons.bell;
      var middle = document.createElement("span");
      middle.className = "notice-copy";
      var title = document.createElement("strong");
      title.textContent = short(e);
      let full = document.createElement("span");
      full.className = "notice-full";
      full.hidden = !expanded.has(e.id);
      full.textContent = e.kind === "subscription" ? [e.revoked ? tr("Доступ завершён", "Access ended") : tr("Активна до ", "Active until ") + new Date(e.until).toLocaleString(ctx.lang()), tr("Отправитель: ", "From: ")+String(e.sender||"Pongy AI")].join("\n") : e.text;
      middle.append(title, full);
      var time = document.createElement("time");
      time.dateTime = new Date(e.createdAt).toISOString();
      time.textContent = new Intl.DateTimeFormat(
        ctx.lang() === "ru" ? "ru-RU" : "en-GB",
        {
          day: "2-digit",
          month: "2-digit",
          year: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        },
      ).format(e.createdAt);
      time.title = new Date(e.createdAt).toLocaleString(ctx.lang());
      var arrow = document.createElement("span");
      arrow.className = "notice-chevron";
      arrow.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="m7 10 5 5 5-5"/></svg>';
      row.append(icon, middle, time, arrow);
      if (!e.readAt) {
        var dot = document.createElement("span");
        dot.className = "notice-unread";
        dot.setAttribute("aria-label", tr("Новое", "New"));
        row.append(dot);
      }
      row.onclick = () => {
        full.hidden = !full.hidden;
        if (full.hidden) expanded.delete(e.id);
        else {
          expanded.add(e.id);
          markRead([e.id]);
        }
        row.setAttribute("aria-expanded", String(!full.hidden));
      };
      row.setAttribute("aria-expanded", String(!full.hidden));
      box.append(row);
      if (focused === e.id) row.focus({ preventScroll: true });
    }
    if (!list.length) {
      var empty = document.createElement("p");
      empty.className = "notice-empty";
      empty.textContent = tr("Уведомлений пока нет", "No notifications yet");
      box.append(empty);
    } else if (list.length > VISIBLE_LIMIT) {
      var more = document.createElement("button");
      more.type = "button";
      more.id = "notificationsExpand";
      more.className = "notice-expand";
      more.setAttribute("aria-expanded", String(listExpanded));
      var moreLabel = listExpanded
        ? tr("Свернуть", "Collapse")
        : tr("Развернуть", "Show all");
      more.innerHTML =
        "<span>" +
        esc(moreLabel) +
        " (" +
        esc(list.length) +
        ')</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
      more.onclick = function () {
        listExpanded = !listExpanded;
        saveCache();
        render();
        position();
      };
      box.append(more);
    }
    if (scroll) {position();scroll.scrollTop = scrollTop;}
    $("notificationsBtn").classList.toggle(
      "has-unread",
      rows.some((e) => !e.readAt),
    );
  }
  // Opening the notification centre marks everything as read after a short beat;
  // expanding a single row still marks that row read immediately.
  function pendingReads(account = owner) {
    try {
      const list = JSON.parse(
        localStorage.getItem("pongy_notification_reads:" + account) || "[]",
      );
      return Array.isArray(list)
        ? [
            ...new Set(
              list.filter((id) => typeof id === "string" && id.length <= 100),
            ),
          ].slice(-200)
        : [];
    } catch {
      return [];
    }
  }
  function writeReads(account, ids) {
    try {
      if (ids.length)
        localStorage.setItem(
          "pongy_notification_reads:" + account,
          JSON.stringify(ids),
        );
      else localStorage.removeItem("pongy_notification_reads:" + account);
    } catch {}
  }
  async function flushReads() {
    if (readBusy || !ctx.ready() || !owner) return;
    const account = owner,
      ids = pendingReads(account);
    if (!ids.length) return;
    readBusy = true;
    try {
      await ctx.api("/api/notifications/read", {
        method: "POST",
        body: { ids },
      });
      writeReads(
        account,
        pendingReads(account).filter((id) => !ids.includes(id)),
      );
    } catch {
    } finally {
      readBusy = false;
    }
  }
  async function markRead(ids) {
    if (!Array.isArray(ids) || !ids.length || !opened || !ctx.ready()) return;
    writeReads(owner, [...new Set(pendingReads().concat(ids))].slice(-200));
    const at = Date.now();
    rows.forEach((e) => {
      if (ids.includes(e.id)) e.readAt = e.readAt || at;
    });
    saveCache();
    document.querySelectorAll('.notification-row').forEach(row=>{if(ids.includes(row.dataset.id))row.querySelector('.notice-unread')?.remove();});
    $('notificationsBtn').classList.toggle('has-unread',rows.some(e=>!e.readAt));
    await flushReads();
  }
  function scheduleRead() {
    clearTimeout(readTimer);
    readTimer = setTimeout(function () {
      if (!opened) return;
      var unread = rows
        .filter(function (e) {
          return !e.readAt;
        })
        .map(function (e) {
          return e.id;
        });
      if (unread.length) markRead(unread);
    }, 400);
  }

  // The list is mirrored into localStorage per account so the bell still shows the
  // last known notifications after a reload while the API is unreachable (offline start,
  // server restart, captive portal). The service worker intentionally never caches
  // private API payloads, so this client-side mirror is the only offline source.
  var CACHE_PREFIX = "pongy_notifications_cache:";
  function saveCache() {
    if (!owner) return;
    try {
      localStorage.setItem(
        CACHE_PREFIX + owner,
        JSON.stringify({
          savedAt: Date.now(),
          sort: sort,
          listExpanded: listExpanded,
          rows: rows.slice(0, 200),
        }),
      );
    } catch (e) {}
  }
  function loadCache() {
    if (!owner) return [];
    try {
      var raw = localStorage.getItem(CACHE_PREFIX + owner),
        list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) list = { rows: list };
      if (!list || !Array.isArray(list.rows)) return [];
      listExpanded=list.listExpanded===true;
      if (["asc", "desc", "important"].includes(list.sort)) sort = list.sort;
      return list.rows
        .filter(
          (e) =>
            e &&
            typeof e.id === "string" &&
            typeof e.text === "string" &&
            Number.isFinite(e.createdAt) &&
            e.createdAt > 0 &&
            e.createdAt <= 8640000000000000,
        )
        .slice(0, 200);
    } catch (e) {
      return [];
    }
  }
  // The saved mirror is restored synchronously when the account becomes known, before
  // any fetch: a slow or aborted request (offline reload, loaded CI runner) must never
  // leave the bell empty while the last known notifications are available.
  async function poll() {
    if (!ctx?.ready() || busy) return;
    var account = ctx.account();
    if (owner !== account) {
      owner = account;
      sort = "desc";
      rows = loadCache();
      expanded.clear();
      render();
    }
    busy = true;
    var serial = ++pollSerial;
    try {
      var value = await ctx.api("/api/notifications");
      if (serial !== pollSerial || account !== ctx.account() || !ctx.ready())
        return; // There is no notification-delete API: an empty/partial snapshot after a
      // server restart must not erase the account's last known notification history.
      if (!Array.isArray(value.notifications))
        throw Error("Invalid notification list");
      const merged = new Map(rows.map((e) => [e.id, e])),
        pending = new Set(pendingReads());
      for (const e of value.notifications) {
        if (
          !e ||
          typeof e.id !== "string" ||
          typeof e.text !== "string" ||
          !Number.isFinite(e.createdAt) ||
          e.createdAt <= 0 ||
          e.createdAt > 8640000000000000
        )
          continue;
        const old = merged.get(e.id);
        merged.set(e.id, {
          ...e,
          readAt:
            e.readAt || old?.readAt || (pending.has(e.id) ? Date.now() : null),
        });
      }
      rows = [...merged.values()]
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
        .slice(0, 200);
      saveCache();
      render();
      void flushReads();
      if (opened) scheduleRead();
    } catch (e) {
      if (serial !== pollSerial || account !== ctx.account() || !ctx.ready())
        return;
      if (!rows.length) {
        rows = loadCache();
        render();
      }
    } finally {
      if (serial === pollSerial) busy = false;
    }
  }
  function position() {
    if (!opened) return;
    const modal = $("notificationsModal"),
      b = $("notificationsBtn").getBoundingClientRect(),
      w = Math.min(410, innerWidth - 16);
    modal.style.width = w + "px";
    modal.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.left)) + "px";
    modal.style.top =
      Math.max(8, Math.min(b.bottom + 8, innerHeight - 160)) + "px";
    modal.style.maxHeight =
      Math.max(120, innerHeight - parseFloat(modal.style.top) - 8) + "px";
    const f = $("notificationFilter"),
      r = $("notificationsFilterBtn").getBoundingClientRect();
    f.style.left =
      Math.max(
        8,
        Math.min(innerWidth - Math.min(260, innerWidth - 16) - 8, r.right + 8),
      ) + "px";
    f.style.top = Math.max(8, Math.min(innerHeight - 300, r.bottom + 6)) + "px";
  }
  function close() {
    if (!opened) return;
    ++viewEpoch;
    clearTimeout(readTimer);
    opened = false;
    $("notificationList").textContent = "";
    $("notificationsModal").classList.remove("open");
    $("notificationsModal").inert = true;
    $("notificationFilter").hidden = true;
    roots.forEach((v) => (v.el.inert = v.inert));
    roots = [];
    if (lastFocus?.isConnected) lastFocus.focus();
  }
  async function open() {
    if (!ctx.ready()) return;
    if (opened) { close(); return; }
    root.PongyModalManager?.closeAll($("notificationsModal"));
    ++viewEpoch;
    lastFocus = document.activeElement;
    opened = true;
    roots = [];
    $("notificationsModal").inert = false;
    $("notificationsModal").classList.add("open");
    $("notificationFilter").hidden = true;
    labels();
    position();
    $("notificationsClose").focus();
    await poll();
  }
  function reset() {
    ++pollSerial;
    busy = false;
    clearTimeout(readTimer);
    owner = "";
    rows = [];
    expanded.clear();
    listExpanded = false;
    if (opened) close();
    if ($("notificationsBtn")) {
      $("notificationsBtn").hidden = true;
      render();
    }
  }
  var permissionBusy = false,
    permissionWatch = null;
  function permissionLabels() {
    var button = $("enableNotifications"),
      status = $("notificationPermissionStatus");
    if (!button) return;
    var supported =
        !!root.PongyAndroid?.notificationPermission ||
        ("Notification" in root && root.isSecureContext !== false),
      permission = root.PongyAndroid?.notificationPermission
        ? root.PongyAndroid.notificationPermission()
        : supported
          ? Notification.permission
          : "unsupported";
    button.hidden = !supported || permission === "granted";
    button.disabled =
      permissionBusy || (permission === "denied" && !root.PongyAndroid);
    button.innerHTML =
      icons.bell +
      "<span>" +
      esc(tr(
        permission === "denied"
          ? "Уведомления заблокированы"
          : "Разрешить уведомления",
        permission === "denied"
          ? "Notifications blocked"
          : "Enable notifications",
      )) +
      "</span>";
    if (permission === "denied" && root.PongyAndroid)
      status.textContent = tr(
        "Разрешите уведомления в системных настройках приложения Android.",
        "Allow notifications in the Android app’s system settings.",
      );
    else if (permission === "denied")
      status.textContent = tr(
        "Разрешите уведомления в настройках этого сайта в браузере.",
        "Allow notifications in your browser’s settings for this site.",
      );
    else if (!supported)
      status.textContent = tr(
        "Уведомления браузера здесь не поддерживаются. Почтовые уведомления работают независимо.",
        "Browser notifications are not supported here. Email notifications work independently.",
      );
    else if (permission === "granted" && !permissionBusy)
      status.textContent = "";
  }
  async function enable() {
    if (permissionBusy) return;
    if (root.PongyAndroid?.requestNotifications) {
      ctx.enableAnswers?.();
      root.PongyAndroid.requestNotifications();
      setTimeout(permissionLabels, 500);
      return;
    }
    var status = $("notificationPermissionStatus");
    if (!("Notification" in root)) {
      permissionLabels();
      return;
    }
    permissionBusy = true;
    try {
      // Call the browser prompt directly in the click gesture, before any network/Push work.
      var permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") return;
      ctx.enableAnswers?.();
      permissionLabels();
      var ok = await root.PongyReminders?.enablePush();
      status.textContent = ok
        ? tr("Уведомления подключены", "Notifications connected")
        : tr(
            "Разрешение получено. Доставка в фоне зависит от поддержки Push на устройстве.",
            "Permission granted. Background delivery depends on Push support on this device.",
          );
    } catch (e) {
      status.textContent = tr(
        "Не удалось подключить уведомления. Проверьте разрешения браузера.",
        "Could not connect notifications. Check browser permissions.",
      );
    } finally {
      permissionBusy = false;
      permissionLabels();
    }
  }
  function init(options) {
    ctx = options;
    var b = document.createElement("button");
    b.id = "notificationsBtn";
    b.type = "button";
    b.className = "sidebar-head-action tb-btn";
    b.setAttribute("aria-label", "Notifications");
    b.hidden = true;
    b.innerHTML = icons.bell;
    b.onclick = () => (opened ? close() : open());
    $("sidebar").querySelector(".sb-head").append(b);
    var modal = document.createElement("div");
    modal.id = "notificationsModal";
    modal.className = "notification-popover";
    modal.inert = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "false");
    modal.setAttribute("aria-labelledby", "notificationsTitle");
    modal.innerHTML =
      '<section class="modal-box notifications-box"><header class="notice-head"><h2 id="notificationsTitle"></h2><button id="notificationsFilterBtn" type="button" class="icon-btn">' +
      icons.filter +
      '</button><button id="notificationsClose" type="button" class="icon-btn">' +
      icons.close +
      '</button></header><section id="notificationFilter" hidden><h3 id="notificationFilterTitle"></h3><p id="notificationFilterHint"></p><h4 id="noticeDateGroup"></h4><button id="noticeSort-asc" type="button"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 20V4m-6 6 6-6 6 6"/></svg><span></span></button><button id="noticeSort-desc" type="button"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 4v16m-6-6 6 6 6-6"/></svg><span></span></button><h4 id="noticeSystemGroup"></h4><button id="noticeSort-important" type="button"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5"/><circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/></svg><span></span></button></section><div id="notificationList"></div><button id="enableNotifications" type="button" class="app-settings-button"></button><p id="notificationPermissionStatus" role="status"></p></section>';
    document.body.append(modal);
    var filter = $("notificationFilter"),
      filterButton = $("notificationsFilterBtn");
    document.body.append(filter);
    root.addEventListener("resize", position);
    root.addEventListener("online", () => {
      void poll();
      void flushReads();
    });
    root.addEventListener("focus", () => {
      void poll();
      void flushReads();
    });
    document.addEventListener("pointerdown", (e) => {
      if (
        opened &&
        !modal.contains(e.target) &&
        !filter.contains(e.target) &&
        !b.contains(e.target)
      )
        close();
      if (
        opened &&
        !filter.hidden &&
        !filter.contains(e.target) &&
        !filterButton.contains(e.target)
      )
        filter.hidden = true;
    });
    document.addEventListener("keydown", (e) => {
      if (opened && e.key === "Escape") {
        e.preventDefault();
        close();
      }
    });
    modal.addEventListener("scroll", () => {}, { passive: true });
    $("notificationsClose").onclick = close;
    $("notificationsModal")
      .querySelector(".notifications-box")
      .addEventListener("scroll", () => {}, { passive: true });
    filterButton.onclick = () => {
      filter.hidden = !filter.hidden;
      position();
    };
    ["asc", "desc", "important"].forEach(
      (value) =>
        ($("noticeSort-" + value).onclick = () => {
          const old = new Map(
            [...$("notificationList").children].map((n) => [
              n.dataset.id,
              n.getBoundingClientRect(),
            ]),
          );
          sort = value;
          saveCache();
          labels();
          filter.hidden = true;
          if (document.documentElement.dataset.motion !== "reduced")
            requestAnimationFrame(() => {
              for (const n of $("notificationList").children) {
                const r = old.get(n.dataset.id);
                if (r && n.animate) {
                  const dy = r.top - n.getBoundingClientRect().top;
                  if (dy)
                    n.animate(
                      [
                        { transform: "translateY(" + dy + "px)" },
                        { transform: "translateY(0)" },
                      ],
                      { duration: 650, easing: "cubic-bezier(.2,.8,.2,1)" },
                    );
                }
              }
            });
        }),
    );
    $("enableNotifications").onclick = enable;
    root.addEventListener("focus", permissionLabels);
    root.addEventListener("pongy-notification-permission", permissionLabels);
    root.addEventListener("pongy-native-ready", permissionLabels);
    if (navigator.permissions?.query)
      navigator.permissions
        .query({ name: "notifications" })
        .then(function (v) {
          permissionWatch = v;
          v.onchange = permissionLabels;
          permissionLabels();
        })
        .catch(function () {});
    modal.onclick = (e) => {
      if (e.target === modal) close();
    };
    modal.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "Tab") {
        var controls = [
          ...modal.querySelectorAll("button:not([disabled])"),
        ].filter((el) => el.getClientRects().length);
        var first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    labels();
    setInterval(() => {
      b.hidden = !ctx.ready();
      if (!ctx.ready()) {
        if (owner) reset();
        return;
      }
      if (!document.hidden) poll();
    }, 30000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) poll();
    });
  }
  root.PongyNotifications = {
    init,
    labels,
    poll,
    reset,
    close,
    sync() {
      if (ctx) {
        $("notificationsBtn").hidden = !ctx.ready();
        if (ctx.ready()) poll();
      }
    },
  };
})(window);
