// AutoApply – veřejný statický frontend (GitHub Pages). Žádná osobní data ani tajemství:
// vše se načítá z Edge Function „api“ po přihlášení (Supabase Auth). Anon key je veřejný.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://ouzuftoafrwfwcxpknjj.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im91enVmdG9hZnJ3ZndjeHBrbmpqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NTMxOTgsImV4cCI6MjExMjEyOTE5OH0.-HVqCYA0uaLtwaH7gcvaywd72SpZXpB4-t4fOp0ngIc";
const API_URL = `${SUPABASE_URL}/functions/v1/api`;

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "#");

const STATUS_CZ = { new: "nové", drafted: "koncept", draft: "koncept", sent: "odesláno", applied: "podáno", applied_form: "podáno formulářem", skipped: "přeskočeno", filtered: "vyřazeno", sending: "odesílá se" };
const TABS = [["active", "K práci"], ["new", "Nové"], ["drafted", "Koncepty"], ["applied_form", "Podáno formulářem"], ["sent", "Odesláno"], ["applied", "Podáno"], ["skipped", "Přeskočeno"], ["filtered", "Vyřazeno"], ["", "Vše"]];
const SPONT_TABS = [["active", "K práci"], ["new", "Nové"], ["draft", "Koncepty"], ["sent", "Odesláno"], ["skipped", "Přeskočeno"], ["", "Vše"]];
const AM_LABEL = { email: "E-mail", form: "Formulář u zaměstnavatele", unknown: "Nejasné" };

const REPLY_STATUS_CZ = { sent: "odesláno", acknowledged: "potvrzeno", replied: "odpověď", info_requested: "doplnit", interview: "pohovor", rejected: "zamítnuto", offer: "nabídka" };
const REPLY_CLASS_CZ = { reply: "odpověď", interview: "pozvánka na pohovor", rejection: "zamítnutí", info_request: "žádost o doplnění", auto_ack: "automatická potvrzenka", offer: "nabídka", other: "jiné" };
const GMAIL_ACCOUNT = "munteanuberenika@gmail.com";
// Verze frontendu = ?v=… za app.js v index.html. Otevřená záložka se jednou za pár minut zeptá, jestli není venku novější,
// a nabídne načtení – aby nikdo neseděl na staré verzi (bez náhledu CV, vlastního CV apod.).
const APP_VERSION = (() => { try { return new URL(import.meta.url).searchParams.get("v") || "dev"; } catch { return "dev"; } })();
async function checkForNewVersion() {
  if (APP_VERSION === "dev" || $("#newver")) return;
  try {
    const r = await fetch(`./index.html?_=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const m = /app\.js\?v=([\w.-]+)/.exec(await r.text());
    if (!m || m[1] === APP_VERSION) return;
    const b = document.createElement("div");
    b.id = "newver";
    b.innerHTML = `Je dostupná nová verze aplikace. <button type="button" class="primary">Načíst novou verzi</button>`;
    b.querySelector("button").onclick = () => location.replace(`${location.pathname}?r=${Date.now()}`);
    document.body.prepend(b);
  } catch { /* offline – příště */ }
}
setInterval(checkForNewVersion, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForNewVersion(); });
setTimeout(checkForNewVersion, 3000);

let META = null, VIEW = "offers", TAB = "active", WF = "", AM = "", STAB = "active", SLANG = "", CUR = null, SCUR = null, checkTimer = null;

// ------------------------------------------------------------------ API

async function token() {
  const { data } = await sb.auth.getSession();
  return data.session?.access_token || null;
}

async function call(action, params = {}, { blob = false } = {}) {
  const t = await token();
  if (!t) { showLogin(); throw new Error("Nepřihlášeno."); }
  let r;
  try {
    r = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}`, apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ action, ...params }),
    });
  } catch { throw new Error("Server je nedostupný – zkontroluj připojení."); }
  if (r.status === 401) { await sb.auth.signOut(); showLogin(); throw new Error("Přihlášení vypršelo."); }
  if (blob && r.ok) return { blob: await r.blob(), name: fileName(r.headers.get("content-disposition")) };
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Chyba ${r.status}`);
  return data;
}

function fileName(cd) {
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd || "") || /filename="([^"]+)"/i.exec(cd || "");
  try { return m ? decodeURIComponent(m[1]) : "soubor"; } catch { return m ? m[1] : "soubor"; }
}

async function download(action, params) {
  try {
    const { blob, name } = await call(action, params, { blob: true });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { toast(e.message, 6000); }
}

function toast(msg, ms = 3500) {
  const t = $("#toast"); t.textContent = msg; t.style.display = "block";
  clearTimeout(t._h); t._h = setTimeout(() => (t.style.display = "none"), ms);
}

async function copyText(text, msg = "Zkopírováno.") {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); ta.remove(); toast(msg);
  }
}

// ------------------------------------------------------------------ přihlášení

const SITE_URL = "https://ktravnik.github.io/berenika-zadosti/";
const MIN_PW = 10;
let recoveryMode = false;

function hasAuthCallback() {
  const hash = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  const query = new URLSearchParams(location.search);
  return hash.get("type") === "recovery" || query.get("type") === "recovery"
    || !!hash.get("access_token") || !!query.get("code");
}

function hideAuthPanels() {
  $("#login").classList.add("hidden");
  $("#setpw").classList.add("hidden");
  $("#app").classList.add("hidden");
}

function showLogin() {
  recoveryMode = false;
  hideAuthPanels();
  $("#login").classList.remove("hidden");
}

function showSetPassword() {
  recoveryMode = true;
  hideAuthPanels();
  $("#setpw").classList.remove("hidden");
  $("#setpwErr").classList.add("hidden");
}

function clearAuthParams() {
  if (location.hash || location.search) history.replaceState({}, "", location.pathname);
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#loginErr").classList.add("hidden");
  const { error } = await sb.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#pw").value });
  if (error) {
    $("#loginErr").textContent = /invalid/i.test(error.message) ? "Špatný e-mail nebo heslo." : error.message;
    $("#loginErr").classList.remove("hidden");
    return;
  }
  $("#pw").value = "";
  start();
});

$("#forgotBtn").addEventListener("click", () => {
  $("#forgotBox").classList.toggle("hidden");
  $("#forgotMsg").classList.add("hidden");
});

$("#forgotSend").addEventListener("click", async () => {
  const email = $("#email").value.trim();
  const msg = $("#forgotMsg");
  msg.classList.add("hidden");
  if (!email) {
    msg.className = "alert err";
    msg.textContent = "Nejdřív vyplň e-mail výše.";
    msg.classList.remove("hidden");
    return;
  }
  $("#forgotSend").disabled = true;
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: SITE_URL });
    if (error) throw error;
    msg.className = "alert ok";
    msg.textContent = "Když je tento e-mail v aplikaci, poslali jsme na něj odkaz. Zkontroluj i složku spam a odkaz otevři v tomhle prohlížeči.";
  } catch (err) {
    msg.className = "alert err";
    msg.textContent = err.message || "Odeslání se nepovedlo. Zkus to znovu za chvíli.";
  } finally {
    msg.classList.remove("hidden");
    $("#forgotSend").disabled = false;
  }
});

$("#setpwForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#setpwErr");
  err.classList.add("hidden");
  const a = $("#newpw").value;
  const b = $("#newpw2").value;
  if (a.length < MIN_PW) {
    err.textContent = "Heslo musí mít nejméně 10 znaků.";
    err.classList.remove("hidden");
    return;
  }
  if (a !== b) {
    err.textContent = "Hesla se neshodují.";
    err.classList.remove("hidden");
    return;
  }
  const { error } = await sb.auth.updateUser({ password: a });
  $("#newpw").value = "";
  $("#newpw2").value = "";
  if (error) {
    err.textContent = /session/i.test(error.message)
      ? "Odkaz vypršel nebo je neplatný. Požádej o nový přes „Zapomenuté heslo“."
      : error.message;
    err.classList.remove("hidden");
    return;
  }
  recoveryMode = false;
  clearAuthParams();
  toast("Heslo je nastavené, jsi přihlášená.");
  start();
});

$("#setpwBack").addEventListener("click", async () => {
  recoveryMode = false;
  clearAuthParams();
  await sb.auth.signOut();
  showLogin();
});

$("#logoutBtn").onclick = async () => { recoveryMode = false; await sb.auth.signOut(); showLogin(); };
document.querySelectorAll("#views button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));

async function start() {
  if (!(await token())) return showLogin();
  try { META = await call("meta"); } catch (e) {
    showLogin();
    $("#loginErr").textContent = e.message; $("#loginErr").classList.remove("hidden");
    return;
  }
  $("#login").classList.add("hidden"); $("#setpw").classList.add("hidden"); $("#app").classList.remove("hidden");
  updateQuota();
  setView(VIEW);
}

function updateQuota() {
  $("#quota").textContent = `Dnes: vygenerováno ${META.generations_today}/${META.generation_limit}, odesláno ${META.sent_today}/${META.send_limit}` + ` · verze ${APP_VERSION}`;
}
async function refreshMeta() { try { META = await call("meta"); updateQuota(); } catch { /* ignore */ } }

function setView(v) {
  VIEW = v; CUR = null; SCUR = null;
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  const main = $("#main");
  main.classList.remove("showdetail", "single");
  $("#tabs").innerHTML = ""; $("#filters").innerHTML = "";
  $("#list").classList.remove("hidden");
  $("#detail").innerHTML = `<p class="note">Vyber položku vlevo.</p>`;
  if (v === "offers") return loadList();
  if (v === "spont") return loadSpontList();
  main.classList.add("single");
  $("#list").classList.add("hidden");
  if (v === "replies") return showRepliesView();
  if (v === "cvs") return showCvView();
  if (v === "gmail") return showGmail();
  if (v === "costs") return showCosts();
}

function opt(map, sel) { return Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join(""); }
function amChip(m) { const k = m || "unknown"; return `<span class="chip am-${k}"><span class="k">Přihláška</span>${esc(AM_LABEL[k])}</span>`; }
function formLabel(o) { return o.work_form_label || META.work_forms[o.work_form] || "neuvedeno"; }
function backBtn() { return `<button class="back" id="backBtn">← Seznam</button>`; }
function bindBack(reload) { const b = $("#backBtn"); if (b) b.onclick = () => { $("#main").classList.remove("showdetail"); reload(); }; }
function renderChecks(list) { const el = $("#checks"); if (el) el.innerHTML = (list || []).map((c) => `<li class="${c.level}">${esc(c.text)}</li>`).join(""); }
function cvWarnHtml(cv) { const w = META.cv_warnings[cv]; return w ? `<div class="alert warn big">⚠ ${esc(w)}</div>` : ""; }
function wordCount(t) { return (t.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) || []).length; }
function historyHtml(h) {
  if (!h || !h.length) return "";
  return `<details><summary>Historie (${h.length})</summary><table>
    <tr><th>čas</th><th>akce</th><th>model</th><th>tokeny</th><th>USD</th></tr>
    ${h.map((x) => `<tr><td>${esc(String(x.created_at).replace("T", " ").slice(0, 16))}</td><td>${esc(x.status)}</td><td>${esc(x.model || "")}</td><td>${x.input_tokens ? x.input_tokens + "/" + x.output_tokens : ""}</td><td>${x.cost_usd != null ? Number(x.cost_usd).toFixed(4) : ""}</td></tr>`).join("")}
  </table></details>`;
}
function gmailHint() {
  return META.gmail_connected ? "" : `<div class="note">Odeslání z Gmailu zatím nejde – Gmail není připojený (sekce <b>Gmail</b>). Mezitím použij <b>Stáhnout .eml</b> nebo <b>Kopírovat</b>.</div>`;
}

// ------------------------------------------------------------------ nabídky: seznam

async function loadList() {
  let data;
  try { data = await call("list", { status: TAB, work_form: WF, apply_method: AM }); } catch (e) { return toast(e.message, 6000); }
  const c = data.counts || {};
  const cnt = (k) => k === "active" ? (c.new || 0) + (c.drafted || 0) : k === "" ? Object.values(c).reduce((a, b) => a + b, 0) : (c[k] || 0);
  $("#tabs").innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === TAB ? "on" : ""}">${l} (${cnt(k)})</button>`).join("");
  $("#tabs").querySelectorAll("button").forEach((b) => (b.onclick = () => { TAB = b.dataset.tab; loadList(); }));
  $("#filters").innerHTML = `
    <label>Forma práce<select id="wfFilter"><option value="">všechny</option>${opt(META.work_forms, WF)}</select></label>
    <label>Způsob přihlášení<select id="amFilter"><option value="">všechny</option>${opt(AM_LABEL, AM)}</select></label>
    <span class="note">Praha na plný úvazek na místě je ve „Vyřazeno“ (lze vrátit).</span>`;
  $("#wfFilter").onchange = () => { WF = $("#wfFilter").value; loadList(); };
  $("#amFilter").onchange = () => { AM = $("#amFilter").value; loadList(); };
  const list = $("#list");
  if (!data.offers.length) { list.innerHTML = `<p class="note">Žádné nabídky v této záložce.</p>`; return; }
  list.innerHTML = data.offers.map((o) => `
    <div class="row ${CUR && CUR.id === o.id ? "sel" : ""}" data-id="${o.id}">
      <div class="t">${esc(o.title)} <span class="badge b-${esc(o.status)}">${esc(STATUS_CZ[o.status] || o.status)}</span>${replyBadge(o)}</div>
      <div class="m">${esc(o.employer)}${o.deadline ? " · do " + esc(o.deadline) : ""}</div>
      <div class="loc">
        <span class="chip"><span class="k">Lokalita</span>${esc(o.city || "neuvedena")}</span>
        <span class="chip"><span class="k">Forma práce</span>${esc(formLabel(o))}</span>
        ${amChip(o.apply_method)}
      </div>
      ${o.status === "filtered" ? `<div class="m">${esc(o.filter_reason)}</div>` : ""}
    </div>`).join("");
  list.querySelectorAll(".row").forEach((r) => (r.onclick = () => openOffer(+r.dataset.id)));
}

async function openOffer(id) {
  try { CUR = await call("detail", { id }); } catch (e) { return toast(e.message, 6000); }
  document.querySelectorAll(".row").forEach((r) => r.classList.toggle("sel", +r.dataset.id === id));
  $("#main").classList.add("showdetail");
  renderDetail();
  if (!CUR.posting_text && !CUR.posting_error && !CUR.draft_body) fetchPosting(true);
  else if (CUR.posting_text && !CUR.summary) summarizeNow(false); // souhrn se vytváří jen jednou, pak je uložený
}

const SUM_TRIED = new Set();
async function summarizeNow(force) {
  const id = CUR.id;
  if (!force) { if (SUM_TRIED.has(id)) return; SUM_TRIED.add(id); }
  try {
    if (force) toast("Vytvářím souhrn…");
    await call("summarize", { id, force });
    if (CUR && CUR.id === id) { await reloadDetail(true); loadList(); }
  } catch (e) { if (force) toast(e.message, 6000); }
}

// ------------------------------------------------------------------ nabídky: detail

// Mini-markdown (jen nadpisy „## “, odrážky „- “, odstavce) – vždy po escapování, žádné HTML ze zdroje.
function mdToHtml(src) {
  const lines = String(src || "").replace(/\r/g, "").split("\n");
  const out = [];
  let list = false, para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(esc).join("<br>")}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push("</ul>"); list = false; } };
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) { flushPara(); closeList(); continue; }
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
      flushPara(); closeList();
      const lvl = Math.min(m[1].length, 3); // # → h3, ## → h4, ###+ → h5
      out.push(`<h${2+lvl}>${esc(m[2])}</h${2+lvl}>`);
      continue;
    }
    if ((m = l.match(/^[-*•]\s+(.*)$/))) { flushPara(); if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${esc(m[1])}</li>`); continue; }
    closeList();
    if (l.length <= 60 && /:$/.test(l)) { flushPara(); out.push(`<p class="sub"><b>${esc(l)}</b></p>`); continue; }
    para.push(l);
  }
  flushPara(); closeList();
  return out.join("");
}


const LANG_CS = { cs: "čeština", en: "angličtina", fr: "francouzština" };
function langNote(code) {
  const c = (code || "").toLowerCase();
  if (!c || c === "cs") return "";
  return `inzerát je v ${LANG_CS[c] || c}`;
}

/** Odřízne z začátku textu duplicitní titulek/firmu/město a osamocené popisky Společnost/Plat, které už jsou v souhrnu. */
function trimLeadingMeta(src, d) {
  const lines = String(src || "").replace(/\r/g, "").split("\n");
  const norm = (x) => String(x || "").toLowerCase().replace(/[–—]/g, "-").replace(/[^a-z0-9áéíóúýčďěňřšťžů ]+/gi, " ").replace(/\s+/g, " ").trim();
  const skipVals = [d.title, d.employer, d.city, d.summary && d.summary.location, d.summary && d.summary.salary].map(norm).filter((n) => n.length > 2);
  const labels = /^(#{1,6}\s*)?(společnost|firma|plat|mzda|místo|lokalita|adresa|company|employer|salary|location|about the role)\s*:?\s*$/i;
  const section = /^(#{1,6}\s*)?(pracovní nabídka|popis|požadujeme|nabízíme|benefity|informace o pozici|va[cs]e role|your role|your day|about the role|about us|responsibilities|requirements|what (we|you)|co (tě|tebe|nás|tě čeká|se ti|nabízíme)|hlavní odpovědnosti|základní informace)\b/i;
  let i = 0, seen = 0;
  while (i < lines.length && seen < 16) {
    const raw = lines[i], t = raw.replace(/^#{1,6}\s+/, "").trim();
    if (!t) { i++; continue; }
    if (section.test(t) && seen > 0) break;
    seen++;
    if (labels.test(t)) { i++; continue; }
    const nt = norm(t);
    if (skipVals.some((n) => nt === n || nt.startsWith(n) || n.startsWith(nt))) { i++; continue; }
    if (t.length <= 80 && seen <= 6) { i++; continue; } // krátké meta-řádky v hlavičce
    break;
  }
  return lines.slice(i).join("\n").replace(/^\n+/, "");
}

function factsHtml(s) {
  const chips = [];
  const add = (k, v, strong) => { if (v) chips.push(`<span class="chip${strong ? " strong" : ""}"><span class="k">${k}</span> ${esc(v)}</span>`); };
  add("Plat", s.salary, true);
  add("Forma", s.work_form, false);
  add("Místo", s.location, false);
  add("Uzávěrka", s.deadline, false);
  add("Nástup", s.start, false);
  return chips.length ? `<div class="facts">${chips.join("")}</div>` : "";
}

function summaryHtml(d) {
  const s = d.summary;
  if (!s) return "";
  const li = (a) => (a && a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
  return `<div class="summary">
    <div class="sumhead"><b>Souhrn inzerátu</b></div>
    ${factsHtml(s)}
    <dl>
      ${row("Náplň práce", s.role ? esc(s.role) : "")}
      ${row("Požadavky", li(s.requirements))}
      ${row("Nabídka", li(s.offer))}
      ${row("Jazyky", s.languages ? esc(s.languages) : "")}
    </dl>
  </div>`;
}

function adTextSection(d) {
  const text = d.posting_clean || d.posting_text;
  const dead = (d.posting_error || "").includes("již neexistuje");
  const err = d.posting_error ? `<div class="alert ${dead ? "warn" : "err"}">${esc(d.posting_error)}${dead && text ? " Níže je text uložený z doby, kdy ještě běžel." : ""}</div>` : "";
  const body = text ? trimLeadingMeta(text, d) : "";
  const note = langNote(d.detected_lang);
  return `
    <div class="adbox">
      <div class="adhead"><h3>Inzerát</h3>${note ? `<span class="note">${esc(note)}</span>` : ""}
        <span class="sp"></span>
        <a class="extlink" href="${esc(safeUrl(d.url))}" target="_blank" rel="noopener noreferrer">Otevřít inzerát u portálu ↗</a></div>
      ${err}
      ${summaryHtml(d)}
      ${body ? `<h4 class="adtitle">Celý text inzerátu</h4><div class="adtext">${mdToHtml(body)}</div>` : (d.posting_error ? "" : `<div class="note">Text inzerátu se stahuje…</div>`)}
    </div>`;
}

function renderDetail() {
  const d = CUR;
  const done = ["sent", "applied", "applied_form"].includes(d.status);
  const am = d.apply_method || "unknown";
  const lang = d.effective_lang, cv = d.effective_cv;
  const showForm = am === "form" || am === "unknown";
  const showEmail = am === "email" || am === "unknown";
  const applyHref = safeUrl(d.apply_url || d.url);
  $("#detail").innerHTML = `
    ${backBtn()}
    <h2>${esc(d.title)} <span class="badge b-${esc(d.status)}">${esc(STATUS_CZ[d.status] || d.status)}</span>${replyBadge(d)}</h2>
    <div class="note">${esc(d.employer)}${d.deadline ? " · deadline " + esc(d.deadline) : ""}</div>
    <dl class="props">
      <dt>Lokalita</dt><dd>${esc(d.city || "neuvedena")}</dd>
      <dt>Forma práce</dt><dd>${esc(formLabel(d))}</dd>
      <dt>Způsob přihlášení</dt><dd>${esc(AM_LABEL[am])}${d.apply_platform ? " – " + esc(d.apply_platform) : ""}</dd>
    </dl>
    ${d.apply_detail ? `<p class="note">${esc(d.apply_detail)}</p>` : ""}
    ${d.why_fit ? `<p class="note"><b>Proč:</b> ${esc(d.why_fit)}</p>` : ""}
    ${d.language_requirements ? `<p class="note"><b>Jazyky:</b> ${esc(d.language_requirements)}</p>` : ""}
    ${d.status === "filtered" ? `<div class="alert warn">${esc(d.filter_reason)}</div>` : ""}
    ${d.same_employer_warning ? `<div class="alert warn">${esc(d.same_employer_warning)}</div>` : ""}
    ${done ? `<div class="alert ok">Žádost už má stav „${esc(STATUS_CZ[d.status])}“.</div>` : ""}
    ${commSection(d, "offer")}

    ${adTextSection(d)}

    <details>
      <summary>Změnit způsob přihlášení / odkaz / kontakt</summary>
      <div class="grid3">
        <div><label>Způsob</label><select id="amSel">${opt(AM_LABEL, am)}</select></div>
        <div style="grid-column: span 2"><label>Odkaz na přihlášku</label><input type="url" id="applyUrl" value="${esc(d.apply_url || "")}" placeholder="${esc(d.url)}"></div>
      </div>
      <label>Kontaktní e-mail z inzerátu</label><input type="email" id="applyEmail" value="${esc(d.apply_email || "")}">
      <div class="bar"><button id="saveApplyBtn">Uložit způsob přihlášení</button></div>
    </details>

    <details ${d.posting_text ? "" : "open"}>
      <summary>Zdrojový text inzerátu – upravit / vložit ručně ${d.posting_text ? `(${d.posting_text.length} znaků)` : "(zatím nestažen)"}</summary>
      <textarea class="posting" id="posting" placeholder="Sem můžeš vložit text inzerátu ručně.">${esc(d.posting_text || "")}</textarea>
      <div class="bar"><button id="refetchBtn">Stáhnout znovu</button><button id="savePostingBtn">Uložit vložený text</button>${d.posting_text ? `<button class="link" id="resumBtn">${d.summary ? "Přegenerovat souhrn" : "Vytvořit souhrn"}</button>` : ""}</div>
    </details>

    <div class="grid3">
      <div><label>Jazyk dopisu</label><select id="lang">${opt(META.langs, lang)}</select></div>
      <div><label>Model</label><select id="model">${opt(META.models, d.draft_model && META.models[d.draft_model] ? d.draft_model : META.default_model)}</select></div>
      <div><label>CV (příloha)</label><select id="cv">${cvOptionsHtml(cv)}</select></div>
    </div>
    <div id="cvWarn">${cvWarnHtml(cv)}</div>
    ${cvToolsHtml("cv")}
    <div class="bar"><button class="primary" id="genBtn" ${done ? "disabled" : ""}>${d.draft_body ? "Vygenerovat znovu" : "Vygenerovat dopis"}</button><span class="note" id="genInfo"></span></div>

    ${showForm ? `
    <div class="box formbox">
      <div class="bar" style="margin-top:0">
        <a class="btn primary big" href="${esc(applyHref)}" target="_blank" rel="noopener noreferrer">Otevřít přihlášku u zaměstnavatele ↗</a>
        <button id="copyBtn">Kopírovat dopis</button>
        <button id="cvBtn">Stáhnout CV</button>
        <button type="button" data-cvprev="cv">👁 Náhled CV</button>
      </div>
      <div class="note" style="margin-top:6px">Ve formuláři vlož dopis (nebo krátkou verzi, když má pole limit) a nahraj CV. Pak klikni na „Označit jako odesláno“.</div>
    </div>` : ""}

    ${showEmail ? `
    <label>Příjemce (e-mail)</label>
    <input type="email" id="recipient" value="${esc(d.recipient || "")}" placeholder="nenalezen v inzerátu">
    <label>Předmět</label>
    <input type="text" id="subject" value="${esc(d.draft_subject || "")}">` : ""}
    <label>Dopis <span id="wc" class="note"></span></label>
    <textarea id="body">${esc(d.draft_body || "")}</textarea>
    ${showForm ? `
    <label>Krátká verze (pro pole s limitem znaků) <span id="shortCount" class="count"></span></label>
    <textarea class="short" id="short">${esc(d.draft_short_body || "")}</textarea>
    <div class="bar"><button id="copyShortBtn">Kopírovat krátkou verzi</button></div>` : ""}

    <ul class="checks" id="checks"></ul>

    <div class="bar">
      <button id="saveBtn" ${done ? "disabled" : ""}>Uložit koncept</button>
      ${showEmail ? `
        <button class="primary" id="sendBtn" ${done || !META.gmail_connected ? "disabled" : ""}>Odeslat z Gmailu</button>
        <button id="emlBtn">Stáhnout .eml</button>
        <button type="button" data-cvprev="cv">👁 Náhled CV</button>
        ${showForm ? "" : `<button id="copyBtn">Kopírovat dopis</button><button id="cvBtn">Stáhnout CV</button>`}` : ""}
    </div>
    ${showEmail ? gmailHint() : ""}
    <div class="bar">
      ${showForm ? `<button id="formDoneBtn" ${done ? "disabled" : ""}>Označit jako odesláno</button>` : ""}
      ${am === "email" ? `<button id="appliedBtn" ${done ? "disabled" : ""}>Označit jako podáno (ručně)</button>` : ""}
      ${["new", "drafted", "filtered"].includes(d.status) ? `<button class="danger" id="skipBtn">Přeskočit</button>` : ""}
      ${["filtered", "skipped"].includes(d.status) ? `<button id="restoreBtn">Vrátit mezi nové</button>` : ""}
    </div>
    ${historyHtml(d.history)}`;

  renderChecks(d.checks);
  updateCounters();
  bindComm("offer", d.id);
  bindBack(loadList);
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el[ev] = fn; };
  on("#saveApplyBtn", "onclick", saveApply);
  on("#resumBtn", "onclick", () => summarizeNow(true));
  on("#refetchBtn", "onclick", () => fetchPosting(false));
  on("#savePostingBtn", "onclick", savePosting);
  on("#genBtn", "onclick", generate);
  on("#cv", "onchange", () => { $("#cvWarn").innerHTML = cvWarnHtml($("#cv").value); prefetchCv($("#cv").value); scheduleCheck(); });
  // změna jazyka dopisu přepne CV na předvolbu v daném jazyce – ale vlastní nahrané CV zůstane vybrané
  on("#lang", "onchange", () => { if (!isCustomCv($("#cv").value)) $("#cv").value = $("#lang").value; $("#cvWarn").innerHTML = cvWarnHtml($("#cv").value); prefetchCv($("#cv").value); scheduleCheck(); });
  prefetchCv(cv);
  ["#body", "#subject", "#recipient", "#short"].forEach((s) => { const el = $(s); if (el) el.addEventListener("input", () => { updateCounters(); scheduleCheck(); }); });
  on("#saveBtn", "onclick", () => saveDraft(true));
  on("#copyBtn", "onclick", () => copyText($("#body").value, "Dopis zkopírován."));
  on("#copyShortBtn", "onclick", () => copyText($("#short").value, "Krátká verze zkopírována."));
  on("#cvBtn", "onclick", () => download("cv", { cv: $("#cv").value }));
  on("#emlBtn", "onclick", downloadEml);
  on("#sendBtn", "onclick", send);
  on("#formDoneBtn", "onclick", () => setStatus("applied_form", "Označeno jako odesláno přes formulář.", "Označit jako odesláno přes formulář zaměstnavatele?"));
  on("#appliedBtn", "onclick", () => setStatus("applied", "Označeno jako podáno.", "Označit jako podáno (odeslala jsi ručně)?"));
  on("#skipBtn", "onclick", () => setStatus("skipped", "Přeskočeno."));
  on("#restoreBtn", "onclick", () => setStatus("new", "Vráceno mezi nové."));
}

function updateCounters() {
  if ($("#wc")) $("#wc").textContent = `– ${wordCount($("#body").value)} slov`;
  const s = $("#short");
  if (s) { const n = s.value.length; const el = $("#shortCount"); el.textContent = `${n}/1000 znaků`; el.classList.toggle("over", n > 1000); }
}

function draftPayload() {
  const p = { id: CUR.id, body: $("#body").value, lang: $("#lang").value, cv: $("#cv").value };
  if ($("#subject")) p.subject = $("#subject").value;
  if ($("#recipient")) p.recipient = $("#recipient").value;
  if ($("#short")) p.short_body = $("#short").value;
  return p;
}

function scheduleCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    if (!$("#body") || !$("#body").value.trim()) return renderChecks([]);
    try { renderChecks((await call("check", draftPayload())).checks); } catch { /* ignore */ }
  }, 600);
}

async function reloadDetail(keepDraft = false) {
  const keep = keepDraft && $("#body") ? draftPayload() : null;
  CUR = await call("detail", { id: CUR.id });
  renderDetail();
  if (keep && !CUR.draft_body && keep.body) {
    $("#body").value = keep.body;
    if ($("#subject") && keep.subject != null) $("#subject").value = keep.subject;
    updateCounters();
  }
}

async function saveApply() {
  try {
    await call("save", { id: CUR.id, apply_method: $("#amSel").value, apply_url: $("#applyUrl").value, apply_email: $("#applyEmail").value });
    toast("Způsob přihlášení uložen."); await reloadDetail(true); loadList();
  } catch (e) { toast(e.message, 6000); }
}

async function fetchPosting(silent) {
  try {
    if (!silent) toast("Stahuji inzerát…");
    const r = await call("fetch-posting", { id: CUR.id });
    if (!silent) toast(`Staženo ${r.chars} znaků.`);
  } catch (e) { if (!silent) toast(e.message, 6000); }
  try { await reloadDetail(true); loadList(); } catch { /* ignore */ }
}

async function savePosting() {
  try { await call("fetch-posting", { id: CUR.id, text: $("#posting").value }); toast("Text inzerátu uložen."); await reloadDetail(true); loadList(); }
  catch (e) { toast(e.message, 6000); }
}

async function generate() {
  if ($("#body").value.trim() && !confirm("Přepsat stávající text dopisu novým?")) return;
  const btn = $("#genBtn"); btn.disabled = true; $("#genInfo").textContent = "Generuji… (může trvat i minutu)";
  try {
    const r = await call("generate", { id: CUR.id, model: $("#model").value, lang: $("#lang").value, cv: $("#cv").value });
    await reloadDetail();
    $("#genInfo").textContent = `${r.model}: ${r.input_tokens} vstup / ${r.output_tokens} výstup tokenů, ${Number(r.cost_usd).toFixed(4)} USD`;
    if (r.fetch_error) toast(r.fetch_error, 7000);
    refreshMeta(); loadList();
  } catch (e) { $("#genInfo").textContent = ""; toast(e.message, 7000); btn.disabled = false; }
}

async function saveDraft(notify) {
  const r = await call("save", draftPayload());
  renderChecks(r.checks);
  if (notify) { toast("Koncept uložen."); loadList(); }
  return r;
}

async function downloadEml() {
  try {
    if (!["sent", "applied", "applied_form"].includes(CUR.status)) await saveDraft(false);
    await download("eml", { id: CUR.id });
  } catch (e) { toast(e.message, 6000); }
}

async function send() {
  try {
    if (!META.gmail_connected) throw new Error("Gmail není připojený.");
    await saveDraft(false);
    const to = $("#recipient").value.trim();
    if (!confirm(`Opravdu odeslat e-mail na ${to}?\n\nPředmět: ${$("#subject").value}\nCV: ${cvLabel($("#cv").value)}\nNázev přílohy u příjemce: ${attachName($("#cv").value)}\n\nNáhled přílohy si můžeš otevřít tlačítkem „Náhled CV“.`)) return;
    $("#sendBtn").disabled = true;
    await call("send", { id: CUR.id, confirm: true });
    toast("Odesláno."); refreshMeta(); await reloadDetail(); loadList();
  } catch (e) { toast(e.message, 7000); if ($("#sendBtn")) $("#sendBtn").disabled = false; }
}

async function setStatus(status, msg, question) {
  try {
    if (question && !confirm(question)) return;
    if (["applied", "applied_form"].includes(status) && $("#body").value.trim()) await saveDraft(false);
    await call("status", { id: CUR.id, status });
    toast(msg); await reloadDetail(); loadList();
  } catch (e) { toast(e.message, 6000); }
}

// ------------------------------------------------------------------ spontánní přihlášky

async function loadSpontList() {
  let data;
  try { data = await call("spont-list", { status: STAB, language: SLANG }); } catch (e) { return toast(e.message, 6000); }
  const c = data.counts || {};
  const cnt = (k) => k === "active" ? (c.new || 0) + (c.draft || 0) : k === "" ? Object.values(c).reduce((a, b) => a + b, 0) : (c[k] || 0);
  $("#tabs").innerHTML = SPONT_TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === STAB ? "on" : ""}">${l} (${cnt(k)})</button>`).join("");
  $("#tabs").querySelectorAll("button").forEach((b) => (b.onclick = () => { STAB = b.dataset.tab; loadSpontList(); }));
  $("#filters").innerHTML = `<label>Jazyk<select id="slang"><option value="">všechny</option>${opt(META.langs, SLANG)}</select></label>
    <span class="note">Organizace, které teď nenabírají. Jedné organizaci max. 1 e-mail za 30 dní.</span>`;
  $("#slang").onchange = () => { SLANG = $("#slang").value; loadSpontList(); };
  const list = $("#list");
  if (!data.items.length) { list.innerHTML = `<p class="note">Zatím tu nic není (seznam nahraje správce).</p>`; return; }
  list.innerHTML = data.items.map((s) => `
    <div class="row ${SCUR && SCUR.id === s.id ? "sel" : ""}" data-id="${s.id}">
      <div class="t">${esc(s.organisation)} <span class="badge b-${esc(s.status)}">${esc(STATUS_CZ[s.status] || s.status)}</span>${replyBadge(s)}</div>
      <div class="m">${esc(s.contact_name || "kontakt neuveden")}${s.contact_role ? ", " + esc(s.contact_role) : ""}${s.contact_email ? " · " + esc(s.contact_email) : " · bez e-mailu"}</div>
      <div class="loc">
        <span class="chip"><span class="k">Město</span>${esc(s.city || "–")}</span>
        <span class="chip"><span class="k">Jazyk</span>${esc((s.language || "cs").toUpperCase())}</span>
        <span class="chip"><span class="k">Priorita</span>${s.priority ?? "–"}</span>
        <span class="chip">${s.verified ? "✓ ověřeno" : "neověřeno"}</span>
      </div>
      ${s.blocked_reason && s.status !== "sent" ? `<div class="m">${esc(s.blocked_reason)}</div>` : ""}
    </div>`).join("");
  list.querySelectorAll(".row").forEach((r) => (r.onclick = () => openSpont(+r.dataset.id)));
}

async function openSpont(id) {
  try { SCUR = await call("spont-detail", { id }); } catch (e) { return toast(e.message, 6000); }
  document.querySelectorAll(".row").forEach((r) => r.classList.toggle("sel", +r.dataset.id === id));
  $("#main").classList.add("showdetail");
  renderSpont();
}

function spontSendBlock(s) {
  if (s.status === "sent") return "E-mail už byl odeslán.";
  if (s.blocked_reason) return s.blocked_reason;
  if (!s.contact_email) return "Chybí kontaktní e-mail – doplň ho nahoře, nebo použij Kopírovat.";
  if (!META.gmail_connected) return "Gmail není připojený (sekce Gmail) – použij Stáhnout .eml nebo Kopírovat.";
  return null;
}

function renderSpont() {
  const s = SCUR, sent = s.status === "sent";
  const cv = s.effective_cv;
  const block = spontSendBlock(s);
  $("#detail").innerHTML = `
    ${backBtn()}
    <h2>${esc(s.organisation)} <span class="badge b-${esc(s.status)}">${esc(STATUS_CZ[s.status] || s.status)}</span>${replyBadge(s)}</h2>
    <div class="note">${esc(s.city || "")}${s.source_url ? ` · <a href="${esc(safeUrl(s.source_url))}" target="_blank" rel="noopener noreferrer">zdroj ↗</a>` : ""}${s.last_sent_at ? " · naposledy odesláno " + esc(String(s.last_sent_at).slice(0, 10)) : ""}</div>
    <dl class="props">
      <dt>Kontakt</dt><dd>${esc(s.contact_name || "neuveden")}${s.contact_role ? ", " + esc(s.contact_role) : ""}</dd>
      <dt>Jazyk</dt><dd>${esc(META.langs[s.language] || s.language)}</dd>
      <dt>Priorita</dt><dd>${s.priority ?? "–"}</dd>
      <dt>Ověřeno</dt><dd>${s.verified ? "ano" : "ne"}</dd>
    </dl>
    ${s.why ? `<p class="note"><b>Proč:</b> ${esc(s.why)}</p>` : ""}
    ${s.angle ? `<p class="note"><b>Úhel:</b> ${esc(s.angle)}</p>` : ""}
    ${s.blocked_reason && !sent ? `<div class="alert warn">${esc(s.blocked_reason)}</div>` : ""}
    ${commSection(s, "spontaneous")}

    <label>Kontaktní e-mail (příjemce)</label>
    <input type="email" id="sEmail" value="${esc(s.contact_email || "")}" ${sent ? "disabled" : ""}>

    <div class="grid3">
      <div><label>Model</label><select id="sModel">${opt(META.models, s.draft_model && META.models[s.draft_model] ? s.draft_model : META.default_model)}</select></div>
      <div><label>CV (příloha)</label><select id="sCv">${cvOptionsHtml(cv)}</select></div>
      <div><label>&nbsp;</label><button class="primary" id="sGenBtn" ${sent ? "disabled" : ""}>${s.draft_body ? "Vygenerovat znovu" : "Vygenerovat e-mail"}</button></div>
    </div>
    <div id="cvWarn">${cvWarnHtml(cv)}</div>
    ${cvToolsHtml("sCv")}
    <div class="note" id="sGenInfo"></div>

    <label>Předmět</label>
    <input type="text" id="sSubject" value="${esc(s.draft_subject || "")}">
    <label>E-mail <span id="wc" class="note"></span></label>
    <textarea id="body">${esc(s.draft_body || "")}</textarea>
    <ul class="checks" id="checks"></ul>

    <div class="bar">
      <button id="sSaveBtn" ${sent ? "disabled" : ""}>Uložit koncept</button>
      <button class="primary" id="sSendBtn" ${block ? "disabled" : ""}>Odeslat z Gmailu</button>
      <button id="sEmlBtn">Stáhnout .eml</button>
      <button type="button" data-cvprev="sCv">👁 Náhled CV</button>
      <button id="sCopyBtn">Kopírovat</button>
      <button id="sCvBtn">Stáhnout CV</button>
    </div>
    ${block && !sent ? `<div class="note">Proč nejde odeslat: ${esc(block)}</div>` : ""}
    <div class="bar">
      ${["new", "draft"].includes(s.status) ? `<button class="danger" id="sSkipBtn">Přeskočit</button>` : ""}
      ${s.status === "skipped" ? `<button id="sRestoreBtn">Vrátit</button>` : ""}
    </div>
    ${historyHtml(s.history)}`;
  renderChecks(s.checks);
  $("#wc").textContent = `– ${wordCount($("#body").value)} slov`;
  bindComm("spontaneous", s.id);
  bindBack(loadSpontList);
  $("#body").addEventListener("input", () => { $("#wc").textContent = `– ${wordCount($("#body").value)} slov`; scheduleSpontCheck(); });
  $("#sSubject").addEventListener("input", scheduleSpontCheck);
  $("#sCv").onchange = () => { $("#cvWarn").innerHTML = cvWarnHtml($("#sCv").value); prefetchCv($("#sCv").value); scheduleSpontCheck(); };
  prefetchCv(cv);
  $("#sGenBtn").onclick = spontGenerate;
  $("#sSaveBtn").onclick = () => spontSave(true);
  $("#sSendBtn").onclick = spontSend;
  $("#sEmlBtn").onclick = async () => { try { if (!sent) await spontSave(false); await download("eml", { id: s.id, kind: "spontaneous" }); } catch (e) { toast(e.message, 6000); } };
  $("#sCopyBtn").onclick = () => copyText(($("#sSubject").value ? $("#sSubject").value + "\n\n" : "") + $("#body").value, "E-mail zkopírován.");
  $("#sCvBtn").onclick = () => download("cv", { cv: $("#sCv").value });
  if ($("#sSkipBtn")) $("#sSkipBtn").onclick = () => spontStatus("skipped", "Přeskočeno.");
  if ($("#sRestoreBtn")) $("#sRestoreBtn").onclick = () => spontStatus(SCUR.draft_body ? "draft" : "new", "Vráceno.");
}

function spontPayload() {
  const p = { id: SCUR.id, subject: $("#sSubject").value, body: $("#body").value, cv: $("#sCv").value };
  if (!$("#sEmail").disabled) p.contact_email = $("#sEmail").value;
  return p;
}

function scheduleSpontCheck() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    if (!$("#body").value.trim()) return renderChecks([]);
    try { renderChecks((await call("spont-check", { id: SCUR.id, subject: $("#sSubject").value, body: $("#body").value, cv: $("#sCv").value })).checks); } catch { /* ignore */ }
  }, 600);
}

async function spontSave(notify) {
  const r = await call("spont-save", spontPayload());
  if (notify) { toast("Uloženo."); SCUR = await call("spont-detail", { id: SCUR.id }); renderSpont(); loadSpontList(); }
  return r;
}

async function spontGenerate() {
  if ($("#body").value.trim() && !confirm("Přepsat stávající text novým?")) return;
  const btn = $("#sGenBtn"); btn.disabled = true; $("#sGenInfo").textContent = "Generuji… (může trvat i minutu)";
  try {
    if ($("#sEmail").value !== (SCUR.contact_email || "")) await call("spont-save", { id: SCUR.id, contact_email: $("#sEmail").value });
    const r = await call("spont-generate", { id: SCUR.id, model: $("#sModel").value, cv: $("#sCv").value });
    SCUR = await call("spont-detail", { id: SCUR.id }); renderSpont();
    $("#sGenInfo").textContent = `${r.model}: ${r.input_tokens}/${r.output_tokens} tokenů, ${Number(r.cost_usd).toFixed(4)} USD`;
    refreshMeta(); loadSpontList();
  } catch (e) { $("#sGenInfo").textContent = ""; toast(e.message, 7000); btn.disabled = false; }
}

async function spontSend() {
  try {
    await spontSave(false);
    SCUR = await call("spont-detail", { id: SCUR.id });
    const block = spontSendBlock(SCUR);
    if (block) { renderSpont(); throw new Error(block); }
    if (!confirm(`Opravdu odeslat e-mail organizaci ${SCUR.organisation} na ${SCUR.contact_email}?\n\nPředmět: ${SCUR.draft_subject}\nCV: ${cvLabel($("#sCv") ? $("#sCv").value : SCUR.effective_cv)}\nNázev přílohy u příjemce: ${attachName($("#sCv") ? $("#sCv").value : SCUR.effective_cv)}\n\nNáhled přílohy si můžeš otevřít tlačítkem „Náhled CV“.`)) return;
    $("#sSendBtn").disabled = true;
    await call("send", { id: SCUR.id, kind: "spontaneous", confirm: true });
    toast("Odesláno."); refreshMeta();
    SCUR = await call("spont-detail", { id: SCUR.id }); renderSpont(); loadSpontList();
  } catch (e) { toast(e.message, 7000); }
}

async function spontStatus(status, msg) {
  try { await call("spont-save", { id: SCUR.id, status }); toast(msg); SCUR = await call("spont-detail", { id: SCUR.id }); renderSpont(); loadSpontList(); }
  catch (e) { toast(e.message, 6000); }
}

// ------------------------------------------------------------------ Gmail

async function showGmail() {
  let st;
  try { st = await call("gmail-status", { force: true }); } catch (e) { return toast(e.message, 6000); }
  META.gmail_connected = st.connected;
  const steps = `
    <ol class="steps">
      <li><b>Krok 1:</b> klikni na tlačítko, přihlas se jako <b>${esc(st.sender)}</b> a povol aplikaci odesílat e-maily.
        <div class="bar"><button class="primary" id="gStart">Otevřít přihlášení Google</button></div></li>
      <li><b>Krok 2:</b> Po potvrzení prohlížeč ukáže chybu „nelze se připojit k 127.0.0.1“ – to je v pořádku.
        Zkopíruj celou adresu z adresního řádku (začíná <code>http://127.0.0.1:8765/?state=…</code>) a vlož ji sem:
        <textarea class="redirect" id="gUrl" placeholder="http://127.0.0.1:8765/?state=...&code=..."></textarea>
        <div class="bar"><button class="primary" id="gFinish">Dokončit připojení</button></div></li>
    </ol>
    <p class="note">Odkaz z kroku 1 platí 15 minut. Aplikace dostane jen oprávnění <i>odesílat</i> e-maily, ne číst poštu.</p>`;
  $("#detail").innerHTML = `
    <h2>Gmail</h2>
    ${st.connected
      ? `<div class="alert ok">Gmail je připojený (${esc(st.sender)}). Tlačítko „Odeslat z Gmailu“ je aktivní.</div>
         <p><button class="link" id="gReconnect">Znovu připojit Gmail</button></p><div id="gSteps" class="hidden">${steps}</div>`
      : `<div class="alert warn">Gmail zatím není připojený${st.reason ? ` (${esc(st.reason)})` : ""}. Připojení stačí udělat jednou.</div>
         ${st.client_configured ? `<h3>Připojit Gmail (jednorázově)</h3>${steps}` : `<p>Správce ještě nenastavil přihlašovací údaje Google aplikace.</p>`}`}`;
  if ($("#gReconnect")) $("#gReconnect").onclick = () => $("#gSteps").classList.toggle("hidden");
  if ($("#gStart")) $("#gStart").onclick = async () => {
    try { const r = await call("gmail-start"); window.open(r.url, "_blank", "noopener"); } catch (e) { toast(e.message, 7000); }
  };
  if ($("#gFinish")) $("#gFinish").onclick = async () => {
    try {
      const r = await call("gmail-finish", { url: $("#gUrl").value });
      toast(`Gmail ${r.message}.`); await refreshMeta(); showGmail();
    } catch (e) { toast(e.message, 8000); }
  };
}

// ------------------------------------------------------------------ CV: výběr, nahrání vlastního, rychlý náhled

const PDFJS_BASE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/";
const MAMMOTH_URL = "https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const CV_CACHE = new Map(); // klíč CV -> Promise<{ info, blob }>  (náhled se po prvním otevření / předběžném načtení otevře okamžitě)

const isCustomCv = (k) => /^u:[0-9a-f-]{36}$/.test(String(k || ""));
const EMPLOYER_CV_BASENAME = "BerenikaMunteanuCV";
// Název, pod kterým příloha reálně dorazí zaměstnavateli (vždy stejný, bez ohledu na to, které CV je vybrané).
function attachName(key) {
  const c = isCustomCv(key) ? (META.my_cvs || []).find((x) => x.key === key) : null;
  return `${EMPLOYER_CV_BASENAME}.${c && c.ext === "docx" ? "docx" : "pdf"}`;
}

function cvLabel(key) {
  if (isCustomCv(key)) { const c = (META.my_cvs || []).find((x) => x.key === key); return c ? `${c.label} (vlastní)` : "vlastní CV (smazané)"; }
  return META.cv_files[key] || String(key || "");
}
function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " kB"; }
function fmtDate(iso) { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("cs-CZ"); }

function cvOptionsHtml(sel) {
  const mine = META.my_cvs || [];
  const stale = isCustomCv(sel) && !mine.some((c) => c.key === sel);
  return `<optgroup label="Předvolby">${opt(META.cv_files, sel)}</optgroup>`
    + (mine.length || stale ? `<optgroup label="Moje nahraná CV">${stale ? `<option value="${esc(sel)}" selected>(smazané CV)</option>` : ""}${mine.map((c) =>
      `<option value="${esc(c.key)}" ${c.key === sel ? "selected" : ""}>${esc(c.label)}${c.lang ? ` (${esc(c.lang.toUpperCase())})` : ""}</option>`).join("")}</optgroup>` : "");
}

function cvToolsHtml(selId) {
  return `<div class="bar cvtools">
    <button type="button" data-cvprev="${selId}">👁 Náhled CV</button>
    <button type="button" data-cvup="${selId}">⬆ Nahrát vlastní CV</button>
    <button type="button" class="link" data-cvmanage="${selId}">Moje nahraná CV…</button>
    <span class="note">PDF nebo DOCX do ${Math.round((META.cv_limits?.max_bytes || 10485760) / 1048576)} MB. Nahraná CV vidíš jen ty.</span>
  </div>`;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-cvprev],[data-cvup],[data-cvmanage]");
  if (!t) return;
  e.preventDefault();
  const attr = t.hasAttribute("data-cvprev") ? "data-cvprev" : t.hasAttribute("data-cvup") ? "data-cvup" : "data-cvmanage";
  const selId = t.getAttribute(attr);
  const sel = selId ? $("#" + selId) : null;
  if (attr === "data-cvprev") { if (sel) openCvPreview(sel.value, { selId }); }
  else if (attr === "data-cvup") uploadCv(selId);
  else openCvManagerModal(selId);
});

function applyCvSelection(selId, key) {
  const sel = selId ? $("#" + selId) : null;
  if (!sel) return;
  sel.value = key;
  sel.dispatchEvent(new Event("change"));
}

/** Po změně seznamu vlastních CV přestaví všechny výběry CV na stránce (zachová volbu; smazané → předvolba podle jazyka). */
function refreshCvSelects() {
  for (const selId of ["cv", "sCv"]) {
    const sel = $("#" + selId);
    if (!sel) continue;
    let cur = sel.value;
    const gone = isCustomCv(cur) && !(META.my_cvs || []).some((c) => c.key === cur);
    if (gone) cur = selId === "cv" ? ($("#lang") ? $("#lang").value : "cs") : (SCUR?.language || "cs");
    sel.innerHTML = cvOptionsHtml(cur);
    sel.value = cur;
    if (gone) sel.dispatchEvent(new Event("change"));
  }
}

// ---- načtení souboru (podepsaná URL, jen na krátkou dobu) + cache

function loadCvBlob(key) {
  if (!CV_CACHE.has(key)) {
    const p = (async () => {
      const info = await call("cv-preview", { cv: key });
      let r;
      try { r = await fetch(info.url); } catch { throw new Error("Soubor CV se nepodařilo stáhnout – zkontroluj připojení."); }
      if (!r.ok) throw new Error("Soubor CV se nepodařilo načíst.");
      return { info, blob: await r.blob() };
    })();
    p.catch(() => CV_CACHE.delete(key));
    CV_CACHE.set(key, p);
  }
  return CV_CACHE.get(key);
}
function prefetchCv(key) { if (key) setTimeout(() => loadCvBlob(key).catch(() => {}), 250); }

// ---- PDF (pdf.js) a DOCX (mammoth) – načítá se až při prvním náhledu

let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = (async () => {
      const lib = await import(`${PDFJS_BASE}build/pdf.min.mjs`);
      const w = await (await fetch(`${PDFJS_BASE}build/pdf.worker.min.mjs`)).text();
      lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([w], { type: "text/javascript" }));
      return lib;
    })();
    pdfjsP.catch(() => { pdfjsP = null; });
  }
  return pdfjsP;
}
let mammothP = null;
function loadMammoth() {
  if (!mammothP) {
    mammothP = new Promise((res, rej) => {
      if (window.mammoth) return res(window.mammoth);
      const sc = document.createElement("script");
      sc.src = MAMMOTH_URL; sc.onload = () => res(window.mammoth); sc.onerror = () => rej(new Error("mammoth"));
      document.head.appendChild(sc);
    });
    mammothP.catch(() => { mammothP = null; });
  }
  return mammothP;
}

async function renderPdfInto(el, blob, alive) {
  const lib = await loadPdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const doc = await lib.getDocument({ data, standardFontDataUrl: `${PDFJS_BASE}standard_fonts/`, cMapUrl: `${PDFJS_BASE}cmaps/`, cMapPacked: true }).promise;
  if (!alive()) return;
  el.innerHTML = "";
  const pages = Math.min(doc.numPages, 12);
  const width = Math.min(860, Math.max(260, el.clientWidth - 24));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i);
    if (!alive()) return;
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: (width / base.width) * dpr });
    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = Math.floor(vp.width / dpr) + "px"; c.style.height = Math.floor(vp.height / dpr) + "px";
    c.className = "pdfpage";
    el.appendChild(c);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  }
  if (doc.numPages > pages) { const n = document.createElement("div"); n.className = "note pad"; n.textContent = `Zobrazeno prvních ${pages} stran z ${doc.numPages}.`; el.appendChild(n); }
}

async function renderDocxInto(el, blob, alive) {
  const mammoth = await loadMammoth();
  const r = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
  if (!alive()) return;
  el.innerHTML = `<div class="alert warn" style="margin:8px">Zjednodušený náhled souboru DOCX – skutečný vzhled přílohy (písmo, rozložení) se může lišit. Pro jistotu doporučujeme nahrát PDF.</div>`;
  const f = document.createElement("iframe");
  f.className = "docxframe";
  f.setAttribute("sandbox", ""); // žádné skripty ani přístup k aplikaci
  f.srcdoc = `<meta charset="utf-8"><style>body{font:15px/1.5 system-ui,sans-serif;padding:18px;max-width:780px;margin:0 auto;color:#111}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 6px}</style>${r.value}`;
  el.appendChild(f);
}

// ---- okna

let overlayCount = 0;
function openOverlay(title) {
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="mhead"><h3></h3><span class="sp"></span><span class="mbtns"></span><button type="button" class="mclose" aria-label="Zavřít">✕</button></div><div class="mbody"></div></div>`;
  const api = { ov, closed: false, body: ov.querySelector(".mbody"), btns: ov.querySelector(".mbtns"), title: (t) => { ov.querySelector("h3").textContent = t; } };
  api.title(title);
  const onKey = (e) => { if (e.key === "Escape" && ov === [...document.querySelectorAll(".overlay")].pop()) api.close(); };
  api.close = () => {
    if (api.closed) return;
    api.closed = true; ov.remove(); document.removeEventListener("keydown", onKey);
    if (--overlayCount <= 0) { overlayCount = 0; document.body.style.overflow = ""; }
    if (api.onclose) api.onclose();
  };
  ov.querySelector(".mclose").onclick = api.close;
  ov.addEventListener("mousedown", (e) => { if (e.target === ov) api.close(); });
  document.addEventListener("keydown", onKey);
  overlayCount++; document.body.style.overflow = "hidden";
  document.body.appendChild(ov);
  return api;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function openCvPreview(key, { selId = null } = {}) {
  if (!key) return toast("Nejdřív vyber CV.", 4000);
  const m = openOverlay(cvLabel(key));
  m.body.innerHTML = `<div class="note pad">Načítám náhled…</div>`;
  let loaded;
  try { loaded = await loadCvBlob(key); } catch (e) { if (!m.closed) m.body.innerHTML = `<div class="alert err" style="margin:12px">${esc(e.message)}</div>`; return; }
  if (m.closed) return;
  const { info, blob } = loaded;
  m.title(info.label);
  m.btns.innerHTML = `<button type="button" class="mdl">Stáhnout</button>${info.ext === "pdf" ? `<button type="button" class="mnew">Otevřít v novém okně</button>` : ""}`;
  m.btns.querySelector(".mdl").onclick = () => saveBlob(blob, info.file);
  const nb = m.btns.querySelector(".mnew");
  if (nb) nb.onclick = () => { const u = URL.createObjectURL(new Blob([blob], { type: "application/pdf" })); window.open(u, "_blank", "noopener"); setTimeout(() => URL.revokeObjectURL(u), 60000); };
  const head = document.createElement("div");
  head.className = "note pad cvmeta";
  head.innerHTML = `Příloha e-mailu: <b>${esc(info.file)}</b> · ${esc(info.ext.toUpperCase())} · ${fmtSize(blob.size)}${info.lang ? " · jazyk " + esc(info.lang.toUpperCase()) : ""} – takto ji uvidí příjemce.`;
  const view = document.createElement("div");
  view.className = "cvview";
  view.innerHTML = `<div class="note pad">Vykresluji…</div>`;
  m.body.innerHTML = ""; m.body.append(head, view);
  const alive = () => !m.closed;
  try {
    if (info.ext === "pdf") await renderPdfInto(view, blob, alive);
    else await renderDocxInto(view, blob, alive);
  } catch (e) {
    if (m.closed) return;
    if (info.ext === "pdf") {
      // záloha: vestavěný prohlížeč PDF
      const u = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
      view.innerHTML = `<div class="alert warn" style="margin:8px">Náhled se nepodařilo vykreslit (${esc(e.message || "chyba")}). Zkouším vestavěný prohlížeč PDF; když je prázdný, použij „Stáhnout“ nebo „Otevřít v novém okně“.</div><iframe class="docxframe" src="${u}"></iframe>`;
      m.onclose = () => URL.revokeObjectURL(u);
    } else {
      view.innerHTML = `<div class="alert warn" style="margin:8px">Náhled DOCX se nepodařil. Soubor si můžeš stáhnout tlačítkem „Stáhnout“ a otevřít ve Wordu.</div>`;
    }
  }
}

// ---- nahrání vlastního CV

function pickCvFile() {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".pdf,.docx,application/pdf," + DOCX_MIME;
    inp.onchange = () => resolve(inp.files && inp.files[0] ? inp.files[0] : null);
    inp.addEventListener("cancel", () => resolve(null));
    inp.click();
  });
}

let uploading = false;
async function uploadCv(selId) {
  if (uploading) return;
  const file = await pickCvFile();
  if (!file) return;
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const max = META.cv_limits?.max_bytes || 10485760;
  if (ext === "doc") return toast("Starý formát .doc nejde použít – ulož CV jako PDF (nebo .docx).", 7000);
  if (!["pdf", "docx"].includes(ext)) return toast("Nahraj CV jako PDF (nebo .docx).", 6000);
  if (!file.size) return toast("Soubor je prázdný.", 5000);
  if (file.size > max) return toast(`Soubor je příliš velký (max. ${Math.round(max / 1048576)} MB).`, 6000);
  uploading = true;
  toast("Nahrávám CV…", 30000);
  try {
    const init = await call("cv-upload-init", { filename: file.name, size: file.size });
    const up = await sb.storage.from("cvs").uploadToSignedUrl(init.path, init.token, file, { contentType: ext === "pdf" ? "application/pdf" : DOCX_MIME });
    if (up.error) throw new Error("Nahrání se nepovedlo: " + (up.error.message || "chyba úložiště"));
    const reg = await call("cv-register", { id: init.id, filename: file.name });
    META.my_cvs = [reg.cv, ...(META.my_cvs || []).filter((c) => c.key !== reg.cv.key)];
    refreshCvSelects();
    if (selId) applyCvSelection(selId, reg.cv.key);
    if (VIEW === "cvs") showCvView();
    toast("CV je nahrané" + (selId ? " a vybrané. Zkontroluj náhled." : "."), 6000);
    openCvPreview(reg.cv.key, { selId });
  } catch (e) { toast(e.message, 8000); }
  finally { uploading = false; }
}

// ---- správa „Moje CV“ (stránka i okno)

function cvRowHtml(c, selId, custom) {
  const meta = custom ? `${esc(c.ext.toUpperCase())} · ${fmtSize(c.size_bytes)} · nahráno ${esc(fmtDate(c.created_at))}` : "PDF · předvolba";
  return `<div class="cvrow" data-key="${esc(c.key)}">
    <div class="cvname"><b>${esc(c.label)}</b>${c.warning ? ` <span class="badge b-filtered">zastaralé</span>` : ""}<div class="note">${meta}</div></div>
    <div class="cvact">
      ${custom ? `<select class="cvlang" title="Jazyk CV"><option value="">jazyk: neuvedeno</option>${opt(META.langs, c.lang || "")}</select>` : ""}
      <button type="button" data-a="prev">👁 Náhled</button>
      ${selId ? `<button type="button" class="primary" data-a="use">Použít</button>` : ""}
      ${custom ? `<button type="button" data-a="ren">Přejmenovat</button><button type="button" class="danger" data-a="del">Smazat</button>` : ""}
    </div></div>`;
}

function renderCvManager(box, { selId = null, close = null } = {}) {
  const mine = META.my_cvs || [];
  const presets = Object.entries(META.cv_files).map(([k, f]) => ({ key: k, label: f, warning: META.cv_warnings[k] }));
  box.innerHTML = `
    <div class="pad">
      <div class="bar" style="margin-top:0"><button type="button" class="primary" data-a="up">⬆ Nahrát vlastní CV</button>
        <span class="note">PDF nebo DOCX, max. ${Math.round((META.cv_limits?.max_bytes || 10485760) / 1048576)} MB, nejvýš ${META.cv_limits?.max_count || 20} souborů. Vidíš je jen ty; z aplikace se nikam nesdílí a odejdou jen jako příloha e-mailu, který sama odešleš.</span></div>
      <h3 class="adtitle">Moje nahraná CV (${mine.length})</h3>
      ${mine.length ? mine.map((c) => cvRowHtml(c, selId, true)).join("") : `<p class="note">Zatím žádné. Nahraj své CV tlačítkem nahoře – pak ho půjde vybrat u každé žádosti.</p>`}
      <h3 class="adtitle">Předvolby</h3>
      ${presets.map((c) => cvRowHtml(c, selId, false)).join("")}
    </div>`;
  box.querySelector('[data-a="up"]').onclick = () => uploadCv(selId).then(() => { if (box.isConnected) renderCvManager(box, { selId, close }); });
  box.querySelectorAll(".cvrow").forEach((row) => {
    const key = row.dataset.key;
    const c = mine.find((x) => x.key === key);
    const on = (a, fn) => { const b = row.querySelector(`[data-a="${a}"]`); if (b) b.onclick = fn; };
    on("prev", () => openCvPreview(key, { selId }));
    on("use", () => { applyCvSelection(selId, key); toast(`Vybráno: ${cvLabel(key)}`); if (close) close(); });
    on("ren", async () => {
      const name = prompt("Nový název CV:", c.label.replace(/\.(pdf|docx)$/i, ""));
      if (!name || !name.trim()) return;
      try { const r = await call("cv-update", { id: c.id, label: name }); META.my_cvs = r.mine; CV_CACHE.delete(key); refreshCvSelects(); renderCvManager(box, { selId, close }); }
      catch (e) { toast(e.message, 6000); }
    });
    on("del", async () => {
      if (!confirm(`Smazat CV „${c.label}“?\n\nSoubor se nenávratně odstraní. Koncepty, které ho měly vybrané, se přepnou na výchozí CV podle jazyka.`)) return;
      try {
        const r = await call("cv-delete", { id: c.id });
        META.my_cvs = r.mine; CV_CACHE.delete(key); refreshCvSelects();
        toast("CV smazáno." + (r.reset_offers + r.reset_spontaneous ? ` Přepnuto u konceptů: ${r.reset_offers + r.reset_spontaneous}.` : ""), 6000);
        renderCvManager(box, { selId, close });
      } catch (e) { toast(e.message, 6000); }
    });
    const ls = row.querySelector(".cvlang");
    if (ls) ls.onchange = async () => {
      try { const r = await call("cv-update", { id: c.id, lang: ls.value }); META.my_cvs = r.mine; refreshCvSelects(); toast("Jazyk CV uložen."); if ($("#cv")) scheduleCheck(); else if ($("#sCv")) scheduleSpontCheck(); }
      catch (e) { toast(e.message, 6000); }
    };
  });
}

function openCvManagerModal(selId) {
  const m = openOverlay("Moje CV");
  renderCvManager(m.body, { selId, close: m.close });
}

function showCvView() {
  $("#detail").innerHTML = `<h2>Moje CV</h2><p class="note">Vyber, které CV půjde jako příloha. Můžeš nahrát vlastní (PDF nebo DOCX) a před odesláním si kdykoli otevřít náhled.</p><div id="cvMgr"></div>`;
  renderCvManager($("#cvMgr"));
}


// ------------------------------------------------------------------ komunikace s zaměstnavateli

function replyBadge(o) {
  return o && o.reply_status ? ` <span class="badge rs-${esc(o.reply_status)}" title="Stav podle odpovědí zaměstnavatele">${esc(REPLY_STATUS_CZ[o.reply_status] || o.reply_status)}</span>` : "";
}
function gmailThreadLink(r) {
  const id = r.thread_id || (String(r.gmail_message_id || "").startsWith("manual:") ? "" : r.gmail_message_id);
  if (!id || !/^[0-9A-Za-z]{6,40}$/.test(id)) return "";
  return `https://mail.google.com/mail/u/?authuser=${GMAIL_ACCOUNT}#all/${id}`;
}
function fmtDateTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("cs-CZ") + " " + d.toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
}
function replyItemHtml(r, { withTarget = false } = {}) {
  const href = gmailThreadLink(r);
  return `<li class="rp rc-${esc(r.classification)}" data-rid="${r.id}">
    <div class="rh"><span class="rd">${esc(fmtDateTime(r.received_at))}</span>
      <span class="chip rcl rc-${esc(r.classification)}">${esc(REPLY_CLASS_CZ[r.classification] || r.classification)}</span>
      ${r.source === "manual" ? `<span class="chip">ručně</span>` : ""}</div>
    <div class="rf">${esc(r.from_addr || "")}</div>
    ${r.subject ? `<div class="rs"><b>${esc(r.subject)}</b></div>` : ""}
    ${r.summary ? `<div class="rsum">${esc(r.summary)}</div>` : (r.snippet ? `<div class="rsum">${esc(r.snippet)}</div>` : "")}
    ${r.note ? `<div class="note">Poznámka: ${esc(r.note)}</div>` : ""}
    ${withTarget ? `<div class="note">${r.target ? `K: <a href="#" data-open="${esc(r.target.kind)}:${r.target.id}">${esc(r.target.label)}</a>` : `<b>Nepřiřazeno</b> – vyber nabídku níže`}</div>` : ""}
    <div class="ra">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Otevřít v Gmailu ↗</a>` : ""}
      <button class="link" data-rdel="${r.id}">Smazat záznam</button></div>
  </li>`;
}
function commSection(d, kind) {
  const reps = d.replies || [];
  const auto = !d.reply_status_manual;
  const statusSel = `<option value="">automaticky z odpovědí${auto && d.reply_status ? " (teď: " + esc(REPLY_STATUS_CZ[d.reply_status]) + ")" : ""}</option>` +
    Object.entries(REPLY_STATUS_CZ).map(([k, v]) => `<option value="${k}" ${d.reply_status_manual && d.reply_status === k ? "selected" : ""}>${esc(v)}</option>`).join("");
  return `<section class="comm" id="comm">
    <h3>Komunikace ${replyBadge(d)}</h3>
    ${reps.length ? `<ol class="tl">${reps.map((r) => replyItemHtml(r)).join("")}</ol>` : `<p class="note">Zatím žádná odpověď od zaměstnavatele. Odpovědi se sem doplňují z e-mailu automaticky, případně přidej vlastní záznam.</p>`}
    <div class="bar rsbar">
      <label>Stav žádosti <select id="rsSel">${statusSel}</select></label>
      <input id="rsNote" type="text" maxlength="500" placeholder="Poznámka (třeba termín pohovoru)" value="${esc(d.reply_note || "")}">
      <button id="rsSave">Uložit stav</button>
    </div>
    <details class="rsadd"><summary>+ Přidat záznam o komunikaci ručně</summary>
      <div class="bar">
        <label>Datum <input id="raDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label>Typ <select id="raCls">${Object.entries(REPLY_CLASS_CZ).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
      </div>
      <input id="raFrom" type="text" maxlength="200" placeholder="Od koho (jméno nebo e-mail)">
      <textarea id="raSum" rows="3" maxlength="600" placeholder="Co v odpovědi stojí (stručně)"></textarea>
      <div class="bar"><button id="raSave">Přidat do komunikace</button></div>
    </details>
  </section>`;
}
function bindComm(kind, id) {
  const sec = $("#comm"); if (!sec) return;
  const target = { kind, id };
  const apply = (res) => {
    const cur = kind === "offer" ? CUR : SCUR;
    if (cur && cur.id === id) Object.assign(cur, { reply_status: res.reply_status, reply_status_manual: res.reply_status_manual, reply_note: res.reply_note, last_reply_at: res.last_reply_at, ...(res.replies ? { replies: res.replies } : {}) });
    sec.outerHTML = commSection(cur, kind);
    bindComm(kind, id);
    const h2 = $("#detail h2"); if (h2) { h2.querySelectorAll(".badge[class*='rs-']").forEach((b) => b.remove()); h2.insertAdjacentHTML("beforeend", replyBadge(cur)); }
  };
  const refresh = async () => apply(await call("reply-detail", target));
  $("#rsSave").onclick = async () => {
    try { apply(await call("reply-status", { ...target, reply_status: $("#rsSel").value, note: $("#rsNote").value })); toast("Stav uložen."); } catch (e) { toast(e.message, 6000); }
  };
  $("#raSave").onclick = async () => {
    const date = $("#raDate").value; const sum = $("#raSum").value.trim();
    if (!sum) return toast("Napiš aspoň stručně, co v odpovědi stojí.", 5000);
    try {
      apply(await call("reply-add", { ...target, received_at: date ? new Date(date + "T12:00:00").toISOString() : undefined, classification: $("#raCls").value, from: $("#raFrom").value, summary: sum, subject: "" }));
      toast("Záznam přidán.");
    } catch (e) { toast(e.message, 6000); }
  };
  sec.querySelectorAll("[data-rdel]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Smazat tento záznam z komunikace? (E-mail v Gmailu zůstane.)")) return;
    try { await call("reply-delete", { reply_id: +b.dataset.rdel }); await refresh(); toast("Záznam smazán."); } catch (e) { toast(e.message, 6000); }
  }));
}

async function showRepliesView(onlyUnassigned = false) {
  let data;
  try { data = await call("reply-list", { scope: onlyUnassigned ? "unassigned" : "all" }); } catch (e) { return toast(e.message, 6000); }
  const reps = data.replies || [];
  const un = reps.filter((r) => !r.target);
  let options = "";
  if (un.length) {
    try {
      const [o, sp] = await Promise.all([call("list", { status: "" }), call("spont-list", { status: "" })]);
      options = `<option value="">Přiřadit k…</option><optgroup label="Nabídky">${o.offers.map((x) => `<option value="offer:${x.id}">${esc(x.employer || "")} – ${esc(x.title)}</option>`).join("")}</optgroup>` +
        `<optgroup label="Spontánní">${sp.items.map((x) => `<option value="spontaneous:${x.id}">${esc(x.organisation)}</option>`).join("")}</optgroup>`;
    } catch { /* bez přiřazování */ }
  }
  $("#detail").innerHTML = `<h2>Odpovědi zaměstnavatelů</h2>
    <p class="note">Všechny odpovědi z e-mailu na jednom místě. U každé nabídky je najdeš i v sekci Komunikace.</p>
    <div class="tabs"><button class="${onlyUnassigned ? "" : "on"}" id="rpAll">Všechny (${onlyUnassigned ? "…" : reps.length})</button>
      <button class="${onlyUnassigned ? "on" : ""}" id="rpUn">Nepřiřazené (${onlyUnassigned ? reps.length : data.unassigned})</button></div>
    ${reps.length ? `<ol class="tl wide">${reps.map((r) => replyItemHtml(r, { withTarget: true }) + (!r.target && options ? `<li class="asg" data-asg="${r.id}"><select>${options}</select> <button>Přiřadit</button></li>` : "")).join("")}</ol>` : `<p class="note">Zatím tu nic není.</p>`}`;
  $("#rpAll").onclick = () => showRepliesView(false);
  $("#rpUn").onclick = () => showRepliesView(true);
  $("#detail").querySelectorAll("[data-rdel]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Smazat tento záznam? (E-mail v Gmailu zůstane.)")) return;
    try { await call("reply-delete", { reply_id: +b.dataset.rdel }); showRepliesView(onlyUnassigned); } catch (e) { toast(e.message, 6000); }
  }));
  $("#detail").querySelectorAll("[data-asg]").forEach((li) => {
    li.querySelector("button").onclick = async () => {
      const v = li.querySelector("select").value; if (!v) return toast("Vyber nabídku.", 4000);
      const [kind, id] = v.split(":");
      try { await call("reply-assign", { reply_id: +li.dataset.asg, kind, id: +id }); toast("Přiřazeno."); showRepliesView(onlyUnassigned); } catch (e) { toast(e.message, 6000); }
    };
  });
  $("#detail").querySelectorAll("[data-open]").forEach((a) => (a.onclick = (ev) => {
    ev.preventDefault();
    const [kind, id] = a.dataset.open.split(":");
    setView(kind === "offer" ? "offers" : "spont");
    TAB = ""; STAB = "";
    (kind === "offer" ? loadList() : loadSpontList()).then(() => (kind === "offer" ? openOffer(+id) : openSpont(+id)));
  }));
}

// ------------------------------------------------------------------ náklady

async function showCosts() {
  let c;
  try { c = await call("costs"); } catch (e) { return toast(e.message, 6000); }
  $("#detail").innerHTML = `<h2>Náklady</h2>
    <p>Celkem ${c.total_letters} generování, <b>${c.total_cost_usd.toFixed(4)} USD</b>. Dnes ${c.generations_today}/${c.generation_limit}.</p>
    <table><tr><th>model</th><th>dopisů</th><th>vstup</th><th>výstup</th><th>USD</th><th>Ø USD</th></tr>
    ${c.by_model.map((m) => `<tr><td>${esc(m.model)}</td><td>${m.letters}</td><td>${m.input_tokens}</td><td>${m.output_tokens}</td><td>${m.cost_usd}</td><td>${m.avg_cost_usd}</td></tr>`).join("")}</table>
    <h3>Po dnech</h3><table><tr><th>den</th><th>dopisů</th><th>USD</th></tr>${c.by_day.map((d) => `<tr><td>${esc(d.day)}</td><td>${d.letters}</td><td>${d.cost_usd}</td></tr>`).join("")}</table>
    <p class="note">Ceny: ${Object.entries(c.prices_usd_per_mtok).map(([k, v]) => `${esc(k)} ${v.input}/${v.output} USD za MTok`).join(", ")}.</p>`;
}

sb.auth.onAuthStateChange((ev) => {
  if (ev === "PASSWORD_RECOVERY") showSetPassword();
  else if (ev === "SIGNED_OUT" && !recoveryMode) showLogin();
});

if (hasAuthCallback()) {
  showSetPassword();
  (async () => {
    for (let i = 0; i < 20; i++) {
      const { data } = await sb.auth.getSession();
      if (data.session) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!recoveryMode) return;
    const { data } = await sb.auth.getSession();
    if (data.session) return;
    const err = $("#setpwErr");
    err.textContent = "Odkaz na nastavení hesla je neplatný nebo vypršel. Požádej o nový přes „Zapomenuté heslo“ na přihlašovací stránce.";
    err.classList.remove("hidden");
  })();
} else {
  start();
}
