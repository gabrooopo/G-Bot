"use strict";
// ---------- helpers: DOM is built with textContent only (Discord names are never parsed as HTML)
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k.startsWith("aria-")) el.setAttribute(k, String(v));
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $app = document.getElementById("app");
const fmt = n => Number(n).toLocaleString("en-US");

function toast(msg, bad) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, msg);
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  let r;
  try { r = await fetch(path, opt); } catch { throw new Error("ما قدرت أوصل للوحة. تأكد انها شغالة بالتيرمنال"); }
  let data = {};
  try { data = await r.json(); } catch {}
  if (r.status === 401 && path !== "/api/login") { showLogin(); throw new Error("انتهت الجلسة، سجّل دخول من جديد"); }
  if (!r.ok) throw new Error(data.error || "صار خطأ");
  return data;
}
const bot = (path, body) => api("/api/b" + path, body);
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e.message, true); return null; }
}

// ---------- state
const S = { tab: "control", state: null, since: 0, lines: [], eco: null, admins: null, members: null, channels: null, selected: null, mode: "msg" };
let pollTimer = null;

// ---------- login
function showLogin() {
  clearInterval(pollTimer);
  const pw = h("input", { type: "password", autocomplete: "current-password", dir: "ltr", placeholder: "الباسوورد" });
  const err = h("p", { class: "muted", style: "color:var(--bad);min-height:1.5em" });
  const go = async () => {
    try { await api("/api/login", { password: pw.value }); startApp(); }
    catch (e) { err.textContent = e.message; }
  };
  pw.addEventListener("keydown", e => e.key === "Enter" && go());
  $app.replaceChildren(h("div", { class: "login" }, h("div", { class: "section" },
    h("h1", { style: "font-size:1.4rem;margin-bottom:6px" }, "لوحة تحكم البوت"),
    h("p", { class: "muted" }, "الباسوورد يظهر بالتيرمنال وموجود بملف panel_config.json"),
    h("div", { class: "field" }, pw), err,
    h("button", { class: "btn primary", style: "width:100%", onclick: go }, "دخول"))));
  pw.focus();
}

// ---------- shell
const TABS = [["control", "التحكم"], ["money", "الفلوس"], ["admins", "الأدمنز"], ["msgs", "الرسائل"]];
let $main;
function startApp() {
  S.since = 0; S.lines = [];
  const rail = h("nav", { class: "rail", role: "tablist" },
    h("div", { class: "brand" }, "لوحة البوت"),
    TABS.map(([id, label]) => h("button", { class: "tab", role: "tab", "data-tab": id, "aria-selected": id === S.tab, onclick: () => setTab(id) }, label)),
    h("div", { class: "spacer" }),
    h("button", { class: "btn small logout", onclick: async () => { await act(() => api("/api/logout", {})); showLogin(); } }, "خروج"));
  $main = h("main");
  $app.replaceChildren(h("div", { class: "shell" }, rail, $main));
  render();
  poll();
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, 2000);
}
function setTab(id) {
  S.tab = id;
  document.querySelectorAll(".rail .tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === id));
  render();
}
const online = () => !!(S.state && S.state.api_online);

async function poll() {
  try {
    const st = await api("/api/state?since=" + S.since);
    const was = online();
    S.state = st; S.since = st.next;
    if (st.lines.length) { S.lines.push(...st.lines.map(l => l.t)); S.lines = S.lines.slice(-1500); }
    if (S.tab === "control") updateControl();
    if (online() !== was) render();   // bot went up/down: reload the data tabs
  } catch (e) { /* login screen or panel down is handled in api() */ }
}

function render() {
  if (!$main) return;
  $main.replaceChildren();
  ({ control: renderControl, money: renderMoney, admins: renderAdmins, msgs: renderMsgs })[S.tab]();
}
function offline(what) {
  return h("div", { class: "empty" }, `شغّل البوت حتى تظهر ${what} هنا`,
    h("div", { style: "margin-top:12px" }, h("button", { class: "btn primary", onclick: () => { setTab("control"); } }, "روح للتحكم")));
}

// ---------- control tab
let ui = {};
function renderControl() {
  ui.lamp = h("div", { class: "lamp" });
  ui.title = h("h1"); ui.sub = h("div", { class: "muted" }); ui.facts = h("div", { class: "facts" });
  ui.start = h("button", { class: "btn primary big", onclick: () => doBot("start", "انشغّل البوت") }, "شغّل البوت");
  ui.restart = h("button", { class: "btn", onclick: () => doBot("restart", "انعاد تشغيل البوت") }, "أعد التشغيل");
  ui.stop = h("button", { class: "btn danger", onclick: () => doBot("stop", "وقف البوت") }, "أوقف البوت");
  ui.console = h("div", { class: "console", role: "log", tabindex: "0" });
  ui.rendered = 0;
  $main.append(
    h("section", { class: "section" }, h("div", { class: "hero" }, ui.lamp, h("div", { class: "grow" }, ui.title, ui.sub, ui.facts)),
      h("div", { class: "row", style: "margin-top:16px" }, ui.start, ui.restart, ui.stop)),
    h("section", { class: "section" }, h("div", { class: "row", style: "justify-content:space-between;margin-bottom:10px" },
      h("h2", null, "الكونسول"), h("button", { class: "btn small", onclick: () => { S.lines = []; ui.rendered = 0; ui.console.replaceChildren(); } }, "مسح")), ui.console));
  updateControl();
}
async function doBot(what, msg) {
  [ui.start, ui.restart, ui.stop].forEach(b => b.disabled = true);
  await act(() => api("/api/bot/" + what, {}), msg);
  await poll();
}
function duration(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return d ? `${d} يوم ${hh} ساعة` : hh ? `${hh} ساعة ${m} دقيقة` : m ? `${m} دقيقة` : `${sec} ثانية`;
}
function updateControl() {
  const st = S.state; if (!st || !ui.lamp) return;
  const ready = st.bot && st.bot.ready;
  const state = st.api_online && ready ? "on" : st.running || st.api_online ? "mid" : "off";
  ui.lamp.className = "lamp " + state;
  ui.title.textContent = state === "on" ? "البوت شغال" : state === "mid" ? "البوت يشتغل..." : "البوت واقف";
  ui.sub.textContent = st.external ? "هذا البوت شغال برا اللوحة" : state === "off" && st.exit_code ? `وقف برمز خروج ${st.exit_code}، شوف الكونسول تحت` : (st.bot && st.bot.name) || "";
  const facts = [];
  if (st.bot && st.bot.ready) {
    facts.push(["الاسم", st.bot.name], ["السيرفرات", st.bot.guilds], ["البنغ", st.bot.latency_ms == null ? "-" : st.bot.latency_ms + "ms"],
      ["الكومندات", `${st.bot.prefix_commands} + ${st.bot.slash_commands} slash`]);
    if (st.bot.started_at) facts.push(["مدة التشغيل", duration(st.server_time - st.bot.started_at)]);
  }
  ui.facts.replaceChildren(...facts.map(([k, v]) => h("div", null, h("span", { class: "muted" }, k), h("b", null, v))));
  const up = st.running || st.api_online;
  ui.start.classList.toggle("hidden", up); ui.restart.classList.toggle("hidden", !up); ui.stop.classList.toggle("hidden", !up);
  ui.start.disabled = ui.restart.disabled = ui.stop.disabled = false;
  const box = ui.console, atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  for (; ui.rendered < S.lines.length; ui.rendered++) {
    const t = S.lines[ui.rendered];
    box.append(h("div", { class: t.startsWith("[panel]") ? "panel-line" : /error|traceback|FAILED/i.test(t) ? "err" : "" }, t || " "));
  }
  while (box.childElementCount > 1500) box.firstChild.remove();
  if (atEnd) box.scrollTop = box.scrollHeight;
}

// ---------- money tab
async function loadEco() { S.eco = await bot("/economy"); }
async function renderMoney() {
  if (!online()) return $main.append(offline("الفلوس"));
  const box = h("div"); $main.append(box);
  try { await loadEco(); } catch (e) { box.append(h("div", { class: "empty" }, e.message)); return; }
  drawMoney(box);
}
function drawMoney(box) {
  const e = S.eco, sel = e.users.find(u => u.id === S.selected);
  const luck = h("input", { class: "num", type: "number", min: "0", max: "100", step: "any", value: e.luck_percent });
  const filter = h("input", { type: "search", placeholder: "ابحث باسم أو ID" });
  const amount = h("input", { class: "num", type: "number", min: "0", placeholder: "المبلغ" });
  const flips = h("input", { class: "num", type: "number", min: "0", placeholder: "عدد المحاولات" });
  const manual = h("input", { class: "num", inputmode: "numeric", placeholder: "ID الشخص" });
  const quick = h("div", { class: "row field" }, [100, 500, 1000, 10000, 100000].map(n => h("button", { class: "btn small", onclick: () => { amount.value = n; } }, fmt(n))));
  const luckQuick = h("div", { class: "row", style: "margin-top:10px" }, [25, 50, 60, 75, 100].map(n => h("button", { class: "btn small", onclick: () => { luck.value = n; } }, n + "%")));
  const target = () => sel ? sel.id : manual.value.trim();
  const refresh = async () => { await loadEco(); drawMoney(box); };
  const money = mode => async () => {
    if (!target()) return toast("اختر شخص من القائمة أول", true);
    if (await act(() => bot("/economy/money", { user_id: target(), mode, amount: amount.value }), "تم")) refresh();
  };
  const flipAct = mode => async () => {
    if (!target()) return toast("اختر شخص من القائمة أول", true);
    if (await act(() => bot("/economy/flips", { user_id: target(), mode, amount: flips.value }), "تم")) refresh();
  };
  const tbody = h("tbody");
  const fill = () => {
    const q = filter.value.trim().toLowerCase();
    tbody.replaceChildren(...e.users.filter(u => !q || (u.name || "").toLowerCase().includes(q) || u.id.includes(q)).slice(0, 200).map(u =>
      h("tr", { class: u.id === S.selected ? "sel" : "", tabindex: "0", onclick: () => { S.selected = u.id === S.selected ? null : u.id; drawMoney(box); if (S.selected) box.querySelector("[data-editor]").scrollIntoView({ behavior: "smooth", block: "start" }); },
        onkeydown: ev => ev.key === "Enter" && ev.target.click() },
        h("td", null, u.name || ("ID " + u.id)), h("td", { class: "num" }, fmt(u.balance)), h("td", { class: "num" }, `${u.cf_used}/${e.flips_max}` + (u.cf_bonus ? ` +${u.cf_bonus}` : "")))));
  };
  filter.addEventListener("input", fill); fill();
  box.replaceChildren(
    h("section", { class: "section" },
      h("div", { class: "stats" }, h("div", null, h("span", { class: "muted" }, "اللاعبين"), h("b", null, e.users.length)),
        h("div", null, h("span", { class: "muted" }, "مجموع الفلوس"), h("b", { class: "num" }, fmt(e.total)))),
      h("label", null, "نسبة الحظ بالمراهنة (%)"),
      h("div", { class: "row" }, h("div", { class: "grow" }, luck),
        h("button", { class: "btn primary", onclick: async () => { if (await act(() => bot("/economy/luck", { percent: luck.value }), "انحفظت النسبة")) refresh(); } }, "حفظ"),
        h("button", { class: "btn", onclick: () => { luck.value = e.luck_default; } }, `الافتراضي ${e.luck_default}%`)), luckQuick),
    h("section", { class: "section" }, h("h2", null, "اللاعبين"), h("div", { class: "field" }, filter),
      e.users.length ? h("div", { class: "tablewrap" }, h("table", null,
        h("thead", null, h("tr", null, h("th", null, "الاسم"), h("th", null, "الرصيد"), h("th", null, "مراهنات (مستخدم/حد + إضافية)"))), tbody))
        : h("div", { class: "empty" }, "ما أحد استخدم نظام الفلوس للحين")),
    h("section", { class: "section", "data-editor": "1" }, h("h2", null, sel ? `تعديل: ${sel.name || sel.id}` : "تعديل لاعب"),
      sel ? h("p", { class: "muted num" }, `الرصيد ${fmt(sel.balance)} · محاولات إضافية ${sel.cf_bonus}`)
        : h("div", { class: "empty", style: "margin-bottom:12px" }, "اضغط على اسم لاعب من القائمة فوق", h("details", { style: "margin-top:8px" }, h("summary", null, "أو اكتب ID شخص ما يظهر بالقائمة"), h("div", { style: "margin-top:8px" }, manual))),
      h("div", { class: "field" }, h("label", null, "المبلغ"), amount), quick,
      h("div", { class: "row field" }, h("button", { class: "btn primary", onclick: money("add") }, "أعطِ"),
        h("button", { class: "btn", onclick: money("remove") }, "اسحب"), h("button", { class: "btn", onclick: money("set") }, "حدد الرصيد")),
      h("details", { style: "margin-top:6px" }, h("summary", null, "محاولات مراهنة إضافية"),
        h("div", { class: "field", style: "margin-top:10px" }, flips),
        h("div", { class: "row" }, h("button", { class: "btn primary", onclick: flipAct("add") }, "إضافة"),
          h("button", { class: "btn", onclick: flipAct("remove") }, "إنقاص"), h("button", { class: "btn", onclick: flipAct("set") }, "تحديد")))),
    h("section", { class: "section" }, h("h2", null, "القرعات الشغالة"),
      e.lotteries.length ? h("div", { class: "tablewrap" }, h("table", null, h("tbody", null, e.lotteries.map(l =>
        h("tr", { style: "cursor:default" }, h("td", null, "رسوم " + fmt(l.fee)), h("td", null, l.players + " لاعب"), h("td", null, "الجائزة " + fmt(l.pot)))))))
        : h("div", { class: "empty" }, "ما فيه قرعة شغالة هسة")));
}

// ---------- admins tab
const TIER_INFO = [["owner", "اونرز", "var(--t-owner)"], ["high", "أدمن عالي", "var(--t-high)"], ["mid", "أدمن متوسط", "var(--t-mid)"], ["low", "أدمن عادي", "var(--t-low)"]];
async function loadMembers() { if (!S.members) S.members = (await bot("/members")).members; }
async function renderAdmins() {
  if (!online()) return $main.append(offline("الأدمنز"));
  const box = h("div"); $main.append(box);
  try { S.admins = await bot("/admins"); await loadMembers(); } catch (e) { box.append(h("div", { class: "empty" }, e.message)); return; }
  drawAdmins(box);
}
function drawAdmins(box) {
  const manual = h("input", { class: "num", inputmode: "numeric", placeholder: "أو اكتب ID" });
  const picker = h("select", null, h("option", { value: "" }, "اختر شخص من السيرفر"), S.members.map(m => h("option", { value: m.id }, `${m.name} (${m.user})`)));
  const tierSel = h("select", null, TIER_INFO.map(([id, label]) => h("option", { value: id }, label)));
  const refresh = async () => { S.admins = await bot("/admins"); drawAdmins(box); };
  const add = async () => {
    const id = picker.value || manual.value.trim();
    if (!id) return toast("اختر شخص أو اكتب ID", true);
    if (await act(() => bot("/admins/add", { user_id: id, tier: tierSel.value }), "انضاف")) refresh();
  };
  box.replaceChildren(
    h("section", { class: "section" }, h("h2", null, "إضافة"),
      h("div", { class: "row" }, h("div", { class: "grow" }, picker), h("div", { class: "grow" }, tierSel),
        h("button", { class: "btn primary", onclick: add }, "إضافة")),
      h("details", { style: "margin-top:10px" }, h("summary", null, "الشخص مو بالقائمة؟ اكتب ID"), h("div", { style: "margin-top:8px" }, manual))),
    h("section", { class: "section" }, TIER_INFO.map(([id, label, color]) => {
      const list = S.admins[id] || [];
      return h("div", { class: "tier", style: `--tc:${color}` }, h("h3", null, `${label} (${list.length})`),
        list.length ? h("div", { class: "chips" }, list.map(p => h("span", { class: "chip" }, p.name || ("ID " + p.id),
          h("button", { title: "إزالة", "aria-label": "إزالة " + (p.name || p.id), onclick: async () => {
            if (!confirm(`إزالة ${p.name || p.id} من ${label}؟`)) return;
            if (await act(() => bot("/admins/remove", { user_id: p.id, tier: id }), "انشال")) refresh();
          } }, "×"))))
          : h("p", { class: "muted" }, "ما فيه أحد"));
    })));
}

// ---------- messages tab
async function renderMsgs() {
  if (!online()) return $main.append(offline("القنوات"));
  const box = h("div"); $main.append(box);
  try { if (!S.channels) S.channels = (await bot("/channels")).guilds; } catch (e) { box.append(h("div", { class: "empty" }, e.message)); return; }
  const chan = h("select", null, S.channels.map(g => h("optgroup", { label: g.name }, g.channels.map(c => h("option", { value: c.id }, "# " + c.name)))));
  const text = h("textarea", { maxlength: "2000", placeholder: "اكتب الرسالة" });
  const etitle = h("input", { maxlength: "256", placeholder: "العنوان" });
  const edesc = h("textarea", { maxlength: "4096", placeholder: "الوصف" });
  const eurl = h("input", { dir: "ltr", placeholder: "https://..." });
  const ecolor = h("input", { type: "color", value: "#2a4fd6", style: "padding:2px;width:70px" });
  const ebox = h("div", { class: S.mode === "embed" ? "" : "hidden" },
    h("div", { class: "field" }, h("label", null, "العنوان"), etitle), h("div", { class: "field" }, h("label", null, "الوصف"), edesc),
    h("div", { class: "row" }, h("div", { class: "grow" }, h("label", null, "رابط (اختياري)"), eurl), h("div", null, h("label", null, "اللون"), ecolor)));
  const pm = h("div", { class: "pmsg" }), pe = h("div", { class: "pembed" }, h("b"), h("span"));
  const preview = h("div", { class: "preview" }, pm, pe);
  const upd = () => {
    pm.textContent = text.value; pm.classList.toggle("hidden", !text.value);
    const emb = S.mode === "embed" && (etitle.value || edesc.value);
    pe.classList.toggle("hidden", !emb);
    pe.firstChild.textContent = etitle.value; pe.lastChild.textContent = edesc.value; pe.style.setProperty("--ec", ecolor.value);
    if (!text.value && !emb) pm.classList.remove("hidden"), pm.textContent = "هنا تظهر معاينة الرسالة";
  };
  [text, etitle, edesc, ecolor].forEach(i => i.addEventListener("input", upd));
  const seg = h("div", { class: "seg" });
  const segBtn = (id, label) => h("button", { "aria-pressed": S.mode === id, onclick: () => { S.mode = id; ebox.classList.toggle("hidden", id !== "embed"); seg.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.m === id)); upd(); } }, label);
  seg.append(...[["msg", "رسالة"], ["embed", "Embed"]].map(([id, l]) => { const b = segBtn(id, l); b.dataset.m = id; return b; }));
  const send = h("button", { class: "btn primary", onclick: async () => {
    send.disabled = true;
    const r = S.mode === "embed"
      ? await act(() => bot("/embed", { channel_id: chan.value, text: text.value, title: etitle.value, description: edesc.value, url: eurl.value, color: ecolor.value }), "انرسل")
      : await act(() => bot("/send", { channel_id: chan.value, content: text.value }), "انرسلت");
    send.disabled = false;
    if (r) { text.value = ""; etitle.value = ""; edesc.value = ""; upd(); }
  } }, "إرسال");
  box.append(h("section", { class: "section" }, seg, h("div", { class: "field" }, h("label", null, "القناة"), chan),
    h("div", { class: "field" }, h("label", null, S.mode === "embed" ? "نص قبل الـ embed (اختياري)" : "الرسالة"), text), ebox,
    h("div", { class: "field" }, h("label", null, "المعاينة"), preview), send));
  if (!S.channels.length) box.prepend(h("div", { class: "empty" }, "البوت مو موجود بأي سيرفر"));
  upd();
}

// ---------- boot
api("/api/state?since=0").then(startApp).catch(() => showLogin());
