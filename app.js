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
  $("#quota").textContent = `Dnes: vygenerováno ${META.generations_today}/${META.generation_limit}, odesláno ${META.sent_today}/${META.send_limit}`;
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
      <div class="t">${esc(o.title)} <span class="badge b-${esc(o.status)}">${esc(STATUS_CZ[o.status] || o.status)}</span></div>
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
    <h2>${esc(d.title)} <span class="badge b-${esc(d.status)}">${esc(STATUS_CZ[d.status] || d.status)}</span></h2>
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
      <div><label>CV</label><select id="cv">${opt(META.cv_files, cv)}</select></div>
    </div>
    <div id="cvWarn">${cvWarnHtml(cv)}</div>
    <div class="bar"><button class="primary" id="genBtn" ${done ? "disabled" : ""}>${d.draft_body ? "Vygenerovat znovu" : "Vygenerovat dopis"}</button><span class="note" id="genInfo"></span></div>

    ${showForm ? `
    <div class="box formbox">
      <div class="bar" style="margin-top:0">
        <a class="btn primary big" href="${esc(applyHref)}" target="_blank" rel="noopener noreferrer">Otevřít přihlášku u zaměstnavatele ↗</a>
        <button id="copyBtn">Kopírovat dopis</button>
        <button id="cvBtn">Stáhnout CV</button>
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
  bindBack(loadList);
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el[ev] = fn; };
  on("#saveApplyBtn", "onclick", saveApply);
  on("#resumBtn", "onclick", () => summarizeNow(true));
  on("#refetchBtn", "onclick", () => fetchPosting(false));
  on("#savePostingBtn", "onclick", savePosting);
  on("#genBtn", "onclick", generate);
  on("#cv", "onchange", () => { $("#cvWarn").innerHTML = cvWarnHtml($("#cv").value); scheduleCheck(); });
  on("#lang", "onchange", () => { $("#cv").value = $("#lang").value; $("#cvWarn").innerHTML = cvWarnHtml($("#cv").value); scheduleCheck(); });
  ["#body", "#subject", "#recipient", "#short"].forEach((s) => { const el = $(s); if (el) el.addEventListener("input", () => { updateCounters(); scheduleCheck(); }); });
  on("#saveBtn", "onclick", () => saveDraft(true));
  on("#copyBtn", "onclick", () => copyText($("#body").value, "Dopis zkopírován."));
  on("#copyShortBtn", "onclick", () => copyText($("#short").value, "Krátká verze zkopírována."));
  on("#cvBtn", "onclick", () => download("cv", { lang: $("#cv").value }));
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
    if (!confirm(`Opravdu odeslat e-mail na ${to}?\n\nPředmět: ${$("#subject").value}\nCV: ${META.cv_files[$("#cv").value]}`)) return;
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
      <div class="t">${esc(s.organisation)} <span class="badge b-${esc(s.status)}">${esc(STATUS_CZ[s.status] || s.status)}</span></div>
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
    <h2>${esc(s.organisation)} <span class="badge b-${esc(s.status)}">${esc(STATUS_CZ[s.status] || s.status)}</span></h2>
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

    <label>Kontaktní e-mail (příjemce)</label>
    <input type="email" id="sEmail" value="${esc(s.contact_email || "")}" ${sent ? "disabled" : ""}>

    <div class="grid3">
      <div><label>Model</label><select id="sModel">${opt(META.models, s.draft_model && META.models[s.draft_model] ? s.draft_model : META.default_model)}</select></div>
      <div><label>CV</label><select id="sCv">${opt(META.cv_files, cv)}</select></div>
      <div><label>&nbsp;</label><button class="primary" id="sGenBtn" ${sent ? "disabled" : ""}>${s.draft_body ? "Vygenerovat znovu" : "Vygenerovat e-mail"}</button></div>
    </div>
    <div id="cvWarn">${cvWarnHtml(cv)}</div>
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
  bindBack(loadSpontList);
  $("#body").addEventListener("input", () => { $("#wc").textContent = `– ${wordCount($("#body").value)} slov`; scheduleSpontCheck(); });
  $("#sSubject").addEventListener("input", scheduleSpontCheck);
  $("#sCv").onchange = () => { $("#cvWarn").innerHTML = cvWarnHtml($("#sCv").value); scheduleSpontCheck(); };
  $("#sGenBtn").onclick = spontGenerate;
  $("#sSaveBtn").onclick = () => spontSave(true);
  $("#sSendBtn").onclick = spontSend;
  $("#sEmlBtn").onclick = async () => { try { if (!sent) await spontSave(false); await download("eml", { id: s.id, kind: "spontaneous" }); } catch (e) { toast(e.message, 6000); } };
  $("#sCopyBtn").onclick = () => copyText(($("#sSubject").value ? $("#sSubject").value + "\n\n" : "") + $("#body").value, "E-mail zkopírován.");
  $("#sCvBtn").onclick = () => download("cv", { lang: $("#sCv").value });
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
    if (!confirm(`Opravdu odeslat e-mail organizaci ${SCUR.organisation} na ${SCUR.contact_email}?\n\nPředmět: ${SCUR.draft_subject}`)) return;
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
