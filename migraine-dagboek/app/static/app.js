(() => {
  const TYPES = {
    food:     { label: "Eten & drinken", color: "var(--food)" },
    sleep:    { label: "Slaap",          color: "var(--sleep)" },
    stress:   { label: "Stress",         color: "var(--stress)" },
    migraine: { label: "Migraine",       color: "var(--migraine)" },
    factor:   { label: "Overige factor", color: "var(--factor)" },
    health:   { label: "Apple Gezondheid", color: "var(--muted)", hidden: true },
  };
  const FOOD_TAGS = ["cafeïne", "alcohol", "rode wijn", "chocolade", "oude kaas", "bewerkt vlees", "citrus", "MSG / E621", "aspartaam", "gefermenteerd", "noten", "maaltijd overgeslagen"];
  const FACTOR_TAGS = ["weersomslag", "schermtijd", "fel licht", "sterke geur", "lawaai", "menstruatie", "weinig gedronken", "intensief sporten", "reizen", "nekpijn"];
  /* Word list: words in "Wat heb je gegeten" that switch a trigger chip on. Short words (≤ 4 letters) must match a whole word. */
  const KEYWORDS = {
    "cafeïne": ["koffie", "espresso", "cappuccino", "latte", "cola", "thee", "energiedrank", "red bull", "monster", "ijskoffie", "matcha", "cafeïne"],
    "alcohol": ["bier", "biertje", "wijn", "wijntje", "wodka", "whisky", "gin", "rum", "cocktail", "prosecco", "champagne", "cava", "cider", "likeur", "jenever", "port", "sherry", "alcohol"],
    "rode wijn": ["rode wijn", "merlot", "cabernet", "shiraz", "syrah", "pinot noir", "malbec", "rioja", "chianti", "primitivo"],
    "chocolade": ["chocola", "chocolade", "cacao", "brownie", "nutella", "hagelslag", "mars", "snickers", "twix", "bounty", "tony"],
    "oude kaas": ["oude kaas", "belegen", "brie", "camembert", "parmezaan", "parmigiano", "grana", "cheddar", "gorgonzola", "roquefort", "blauwe kaas", "gruyère", "gruyere", "comté", "manchego", "pecorino", "old amsterdam"],
    "bewerkt vlees": ["salami", "worst", "rookworst", "knakworst", "leverworst", "boterhamworst", "ham", "bacon", "spek", "chorizo", "pepperoni", "filet americain", "frikandel", "hotdog", "rosbief", "pastrami", "cervelaat"],
    "citrus": ["sinaasappel", "citroen", "limoen", "grapefruit", "mandarijn", "clementine", "jus d'orange", "jus", "citrus", "lemon"],
    "MSG / E621": ["e621", "msg", "ve-tsin", "vetsin", "bouillon", "maggi", "aromat", "knorr", "kant-en-klaar", "chips", "noedels", "ramen", "chinees", "chinese", "cup a soup", "smaakversterker"],
    "aspartaam": ["light", "zero", "suikervrij", "aspartaam", "e951", "zoetjes", "zoetstof"],
    "gefermenteerd": ["zuurkool", "kimchi", "kombucha", "miso", "tempeh", "sojasaus", "ketjap", "kefir", "augurk", "zuurdesem", "vissaus"],
    "noten": ["noot", "noten", "walnoten", "hazelnoten", "pinda", "pindakaas", "cashew", "walnoot", "amandel", "hazelnoot", "pistache", "pecan", "satésaus", "satesaus"],
  };
  const KW_RE = Object.entries(KEYWORDS).map(([tag, words]) => [tag, words.map((w) => {
    const e = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-zà-ÿ])${e}${w.length <= 4 ? "(?![a-zà-ÿ])" : ""}`, "i");
  })]);
  const detectTags = (text) => { const t = String(text || "").toLowerCase(); return new Set(KW_RE.filter(([, res]) => res.some((r) => r.test(t))).map(([tag]) => tag)); };
  const SYMPTOMS = ["kloppend", "eenzijdig", "misselijk", "overgeven", "lichtgevoelig", "geluidsgevoelig", "vlekken zien", "dissociatie ledematen", "gevoelloosheid"];
  const MEALS = ["ontbijt", "lunch", "diner", "tussendoor", "drinken"];
  const DAYNAMES = ["zo", "ma", "di", "wo", "do", "vr", "za"];

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
  const today = () => ymd(new Date());
  const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDay = (s) => { const d = parseYmd(s); return d.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" }); };
  const nl = (n, dec = 1) => Number(n).toLocaleString("nl-NL", { minimumFractionDigits: dec, maximumFractionDigits: dec });

  let entries = [], settings = {};
  let rev = null;                       // null until the diary has been loaded once
  async function api(method, path, body) {
    const r = await fetch(path, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || `Home Assistant gaf foutcode ${r.status}.`), { status: r.status, known: !!data.error });
    return data;
  }
  const reason = (e, fallback) => (e?.known ? e.message : fallback);
  let type = "food";
  let showAll = false;

  /* ---------- form ---------- */
  const seg = $("typeSeg");
  Object.entries(TYPES).forEach(([k, t]) => {
    if (t.hidden) return;
    const b = document.createElement("button");
    b.type = "button"; b.dataset.k = k;
    b.innerHTML = `<span class="sw" style="background:${t.color}"></span>${t.label}`;
    b.addEventListener("click", () => { type = k; renderForm(); });
    seg.appendChild(b);
  });

  const chipGroup = (id, tags) => `<div class="chips" id="${id}">${tags.map((t) => `<button type="button" class="chip" aria-pressed="false" data-v="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;
  const range = (id, label, min, max, val) => `<label class="f"><span>${label} <span class="rangeval" id="${id}-v">${val}</span></span><input type="range" id="${id}" min="${min}" max="${max}" value="${val}"></label>`;

  function renderForm() {
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.k === type));
    let h = "";
    if (type === "food") h = `
      <label class="f"><span>Maaltijd</span><select id="f-meal">${MEALS.map((m) => `<option>${m}</option>`).join("")}</select></label>
      <label class="f"><span>Wat heb je gegeten of gedronken?</span><input id="f-items" placeholder="bijv. broodje oude kaas, cola" required></label>
      <label class="f"><span>Calorieën (kcal)</span><input type="number" id="f-kcal" min="0" max="5000" step="1" inputmode="numeric" placeholder="bijv. 450"></label>
      <div class="f"><span>Bekende mogelijke triggers erin</span>${chipGroup("f-tags", [...FOOD_TAGS, ...frequentCustom("food")])}
        <div class="auto-row"><span class="hint" id="f-hint">Triggers worden aangevinkt terwijl je typt. Klik een knopje om het aan of uit te zetten.</span></div></div>
      <label class="f"><span>Andere kenmerken (komma's)</span><input id="f-extra" placeholder="bijv. pittig, laat gegeten"></label>`;
    if (type === "sleep") h = `
      <div class="row"><label class="f"><span>Naar bed</span><input type="time" id="f-bed"></label><label class="f"><span>Opgestaan</span><input type="time" id="f-wake"></label></div>
      <label class="f"><span>Uren geslapen</span><input type="number" id="f-hours" min="0" max="16" step="0.25" placeholder="bijv. 6,5" required></label>
      ${range("f-quality", "Kwaliteit (1 slecht – 5 goed)", 1, 5, 3)}
      <p class="note">Gebruik als datum de ochtend waarop je wakker werd.</p>`;
    if (type === "stress") h = `${range("f-level", "Stressniveau (0 – 10)", 0, 10, 5)}`;
    if (type === "migraine") h = `
      ${range("f-int", "Hoofdpijnintensiteit (1 licht – 10 ondraaglijk)", 1, 10, 6)}
      <label class="f"><span>Duur (uren)</span><input type="number" id="f-dur" min="0" max="96" step="0.5" placeholder="bijv. 5"></label>
      <div class="row"><label class="f"><span>Medicatie</span><input id="f-meds" placeholder="bijv. sumatriptan 50 mg"></label>
      <label class="f"><span>Ingenomen om</span><input type="time" id="f-medtime"></label></div>
      <label class="check"><input type="checkbox" id="f-aura"> Met aura</label>
      <div class="f"><span>Klachten</span>${chipGroup("f-sym", SYMPTOMS)}</div>`;
    if (type === "factor") h = `
      <div class="f"><span>Wat speelde er?</span>${chipGroup("f-tags", [...FACTOR_TAGS, ...frequentCustom("factor")])}</div>
      <label class="f"><span>Anders (komma's)</span><input id="f-extra" placeholder="bijv. lange autorit"></label>`;
    $("fields").innerHTML = h;
    $("fields").querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
      c.setAttribute("aria-pressed", c.getAttribute("aria-pressed") !== "true");
      c.dataset.user = "1"; c.classList.remove("auto");
    }));
    $("fields").querySelectorAll('input[type="range"]').forEach((r) => r.addEventListener("input", () => { $(r.id + "-v").textContent = r.value; }));
    if (type === "food") {
      $("f-items").addEventListener("input", autoTag);
    }
  }

  /* Custom tags used at least twice become chips of their own. */
  function frequentCustom(kind) {
    const base = new Set(kind === "food" ? FOOD_TAGS : FACTOR_TAGS);
    const n = {};
    entries.filter((e) => e.type === kind).forEach((e) => (e.tags || []).forEach((t) => { if (!base.has(t)) n[t] = (n[t] || 0) + 1; }));
    return Object.keys(n).filter((t) => n[t] >= 2).sort((a, b) => n[b] - n[a]).slice(0, 8);
  }

  function autoTag() {
    const found = detectTags($("f-items").value);
    $("f-tags").querySelectorAll(".chip").forEach((c) => {
      if (c.dataset.user) return;               // the viewer's own choice wins
      const on = found.has(c.dataset.v);
      c.setAttribute("aria-pressed", on); c.classList.toggle("auto", on);
    });
  }

  const picked = (id) => [...($(id)?.querySelectorAll('.chip[aria-pressed="true"]') || [])].map((c) => c.dataset.v);
  const splitList = (s) => String(s || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

  /* A typed tag that already exists as a chip counts as that chip, so no tag is stored twice. */
  const chosenTags = () => {
    const chips = [...$("f-tags").querySelectorAll(".chip")].map((c) => c.dataset.v);
    return [...new Set([...picked("f-tags"), ...splitList($("f-extra").value).map((t) => chips.find((c) => c.toLowerCase() === t) || t)])];
  };

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (rev === null) { toast("Opslaan lukt niet: het dagboek is niet bereikbaar.", true); return; }
    const doc = { type, date: $("f-date").value, time: $("f-time").value || "", note: $("f-note").value.trim(), source: "pagina", createdAt: new Date().toISOString() };
    if (!doc.date) return;
    if (type === "food") {
      Object.assign(doc, { meal: $("f-meal").value, items: $("f-items").value.trim(), tags: chosenTags() });
      const k = parseInt($("f-kcal").value, 10);
      if (k >= 0) doc.kcal = k;
    }
    if (type === "sleep") {
      const h = parseFloat(String($("f-hours").value).replace(",", "."));
      if (!(h >= 0)) { toast("Vul het aantal uren in.", true); return; }
      Object.assign(doc, { hours: h, quality: +$("f-quality").value, bedtime: $("f-bed").value || "", waketime: $("f-wake").value || "" });
    }
    if (type === "stress") doc.level = +$("f-level").value;
    if (type === "migraine") {
      const d = parseFloat(String($("f-dur").value).replace(",", "."));
      Object.assign(doc, { intensity: +$("f-int").value, aura: $("f-aura").checked, symptoms: picked("f-sym"), meds: $("f-meds").value.trim(), medsTime: $("f-medtime").value || "" });
      if (d >= 0) doc.durationH = d;
    }
    if (type === "factor") {
      doc.tags = chosenTags();
      if (!doc.tags.length) { toast("Kies of typ minstens één factor.", true); return; }
    }
    $("saveBtn").disabled = true;
    try {
      await api("POST", "api/entries", doc);
      toast(`${TYPES[type].label} opgeslagen.`);
      $("f-note").value = ""; renderForm(); $("f-time").value = nowTime();
    } catch (err) {
      toast(reason(err, "Opslaan mislukt. Probeer het zo nog eens."), true);
      return;
    } finally { $("saveBtn").disabled = false; }
    refresh();
  });
  function toast(msg, bad) { const t = $("toast"); t.textContent = msg; t.style.color = bad ? "var(--stress)" : "var(--sleep)"; }

  /* ---------- rendering ---------- */
  const sorted = () => [...entries].sort((a, b) => (b.date + (b.time || "99")).localeCompare(a.date + (a.time || "99")));
  /* One sleep per night: your own entry wins over the Apple Health import. */
  const sleepFor = (list) => { const s = (list || []).filter((e) => e.type === "sleep"); return s.find((e) => e.source !== "apple-health") || s[0]; };
  const byDate = () => { const m = {}; entries.forEach((e) => { (m[e.date] ||= []).push(e); }); return m; };

  function describe(e) {
    const tags = (e.tags || e.symptoms || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("");
    const note = e.note ? `<small>${esc(e.note)}</small>` : "";
    switch (e.type) {
      case "food": return `<b>${esc(e.meal ? e.meal[0].toUpperCase() + e.meal.slice(1) : "Eten")}</b>: ${esc(e.items || "")}${e.kcal != null ? ` <span class="num kc">${e.kcalEstimated ? "±" : ""}${e.kcal} kcal</span>` : ""}${tags ? "<br>" + tags : ""}${note}`;
      case "sleep": return `<b>Slaap</b> <span class="num">${nl(e.hours ?? 0, e.hours % 1 ? 2 : 0)} u</span>${e.quality ? ` · kwaliteit ${e.quality}/5` : ""}${e.bedtime ? ` · ${esc(e.bedtime)}–${esc(e.waketime || "?")}` : ""}${e.awakeMin != null ? ` · ${e.awakeMin} min wakker` : ""}${e.deepMin ? ` · ${e.deepMin} min diep` : ""}${e.source === "apple-health" ? `<small>via Apple Gezondheid</small>` : ""}${note}`;
      case "health": {
        const p = [];
        if (e.steps != null) p.push(`${e.steps.toLocaleString("nl-NL")} stappen`);
        if (e.exerciseMin) p.push(`${e.exerciseMin} min training`);
        if (e.hrv != null) p.push(`HRV ${e.hrv} ms`);
        if (e.rhr != null) p.push(`rusthartslag ${e.rhr}`);
        if (e.waterL != null) p.push(`${nl(e.waterL)} l water`);
        if (e.caffeineMg != null) p.push(`${e.caffeineMg} mg cafeïne`);
        if (e.kcalIn != null) p.push(`${e.kcalIn} kcal gegeten`);
        if (e.kcalActive != null) p.push(`${e.kcalActive} kcal verbrand`);
        return `<b>Apple Gezondheid</b> <span class="num">${esc(p.join(" · "))}</span>`;
      }
      case "stress": return `<b>Stress</b> <span class="num">${e.level}/10</span>${note}`;
      case "migraine": {
        let wait = "";
        if (e.medsTime && e.time) { let m = (+e.medsTime.slice(0, 2) * 60 + +e.medsTime.slice(3)) - (+e.time.slice(0, 2) * 60 + +e.time.slice(3)); if (m < -720) m += 1440; if (m >= 0) wait = m < 60 ? ` (na ${m} min)` : ` (na ${nl(m / 60, m % 60 ? 1 : 0)} u)`; }
        const meds = e.meds ? `<br>Medicatie: ${esc(e.meds)}${e.medsTime ? ` om <span class="num">${esc(e.medsTime)}</span>${wait}` : ""}` : (e.medsTime ? `<br>Medicatie om <span class="num">${esc(e.medsTime)}</span>${wait}` : "");
        return `<b style="color:var(--migraine)">Migraine</b> · hoofdpijn <span class="num">${e.intensity}/10</span>${e.durationH != null ? ` · ${nl(e.durationH, e.durationH % 1 ? 1 : 0)} u` : ""}${e.aura ? " · met aura" : ""}${meds}${tags ? "<br>" + tags : ""}${note}`;
      }
      case "factor": return `<b>Factor</b>${tags ? "<br>" + tags : ""}${note}`;
      default: return esc(e.note || e.type);
    }
  }

  function renderLog() {
    const list = sorted();
    $("count").textContent = list.length ? `${list.length} notities` : "";
    if (!list.length) {
      $("log").innerHTML = `<p class="empty">Nog niets gelogd. Voeg links je eerste maaltijd, nacht of aanval toe, of vertel het aan Claude, bijvoorbeeld <code>log: ontbijt havermout met koffie</code>.</p>`;
      return;
    }
    const cutoff = addDays(today(), -13);
    const shown = showAll ? list : list.filter((e) => e.date >= cutoff);
    const groups = {}, byDateAll = byDate();
    shown.forEach((e) => { (groups[e.date] ||= []).push(e); });
    let h = Object.keys(groups).sort().reverse().map((d) => `
      <div class="day"><h3>${esc(fmtDay(d))}${(() => { const k = dayKcal(byDateAll[d]); return k != null ? `<span class="daytot">${k.toLocaleString("nl-NL")} kcal</span>` : ""; })()}</h3>
        ${groups[d].map((e) => `<div class="entry">
          <span class="t">${esc(e.time || "")}</span>
          <span class="k" style="background:${TYPES[e.type]?.color || "var(--muted)"}"></span>
          <div class="tx">${describe(e)}</div>
          <button class="del" type="button" data-id="${esc(e.id)}" aria-label="Verwijder notitie">verwijder</button>
        </div>`).join("")}
      </div>`).join("");
    if (!shown.length) h = `<p class="empty">Geen notities in de laatste 14 dagen.</p>`;
    if (!showAll && shown.length < list.length) h += `<button class="more" type="button" id="moreBtn">Toon alle ${list.length} notities</button>`;
    $("log").innerHTML = `<div style="display:grid;gap:12px">${h}</div>`;
    $("moreBtn")?.addEventListener("click", () => { showAll = true; renderLog(); });
    $("log").querySelectorAll(".del").forEach((b) => b.addEventListener("click", async () => {
      if (!b.classList.contains("confirm")) { b.classList.add("confirm"); b.textContent = "zeker?"; setTimeout(() => { b.classList.remove("confirm"); b.textContent = "verwijder"; }, 3000); return; }
      try { await api("DELETE", `api/entries/${b.dataset.id}`); } catch (e) { if (e.status !== 404) { b.textContent = "mislukt"; return; } }
      refresh();
    }));
  }

  function renderKpis() {
    const t = today();
    const mig = entries.filter((e) => e.type === "migraine").sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")));
    if (mig.length) {
      const days = Math.round((parseYmd(t) - parseYmd(mig[0].date)) / 864e5);
      $("k-last").textContent = days === 0 ? "Vandaag" : days === 1 ? "Gisteren" : `${days} dagen`;
      $("k-last-s").textContent = `${days > 1 ? "geleden · " : ""}hoofdpijn ${mig[0].intensity}/10`;
    } else { $("k-last").textContent = "–"; $("k-last-s").textContent = "Nog geen aanval gelogd"; }
    const from30 = addDays(t, -29);
    const m30 = new Set(mig.filter((e) => e.date >= from30).map((e) => e.date));
    $("k-30").textContent = mig.length ? m30.size : "–";
    $("k-30-s").textContent = mig.length ? `aanvalsdagen sinds ${parseYmd(from30).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}` : " ";
    const from7 = addDays(t, -6);
    const bd = byDate();
    const sl = Object.keys(bd).filter((d) => d >= from7).map((d) => sleepFor(bd[d])).filter((e) => e && typeof e.hours === "number");
    $("k-sleep").textContent = sl.length ? `${nl(sl.reduce((s, e) => s + e.hours, 0) / sl.length)} u` : "–";
    $("k-sleep-s").textContent = sl.length ? `${sl.length} ${sl.length === 1 ? "nacht" : "nachten"} gelogd` : " ";
    const goal = settings.kcalGoal || 2000, kc = dayKcal(bd[t]);
    $("k-kcal").textContent = kc != null ? kc.toLocaleString("nl-NL") : "–";
    $("k-kcal-s").textContent = `doel ${goal.toLocaleString("nl-NL")} kcal${kc != null ? ` · ${kc > goal ? `${(kc - goal).toLocaleString("nl-NL")} boven` : `${(goal - kc).toLocaleString("nl-NL")} over`}` : ""}`;
    const kb = $("k-kcal-bar"); kb.style.width = `${Math.min(100, ((kc || 0) / goal) * 100)}%`; kb.classList.toggle("over", (kc || 0) > goal);
    const st = entries.filter((e) => e.type === "stress" && e.date >= from7);
    $("k-stress").textContent = st.length ? nl(st.reduce((s, e) => s + (e.level || 0), 0) / st.length) : "–";
  }

  function renderStrip() {
    const t = today(), m = byDate();
    const days = Array.from({ length: 28 }, (_, i) => addDays(t, i - 27));
    const trig = new Set(FOOD_TAGS);
    const cell = (inner, cls = "", style = "", title = "") => `<div class="cell ${cls}" style="${style}" title="${esc(title)}">${inner}</div>`;
    let h = `<span class="rl">Migraine</span>` + days.map((d) => {
      const mg = (m[d] || []).filter((e) => e.type === "migraine");
      if (!mg.length) return cell("", "", "", d);
      const max = Math.max(...mg.map((e) => e.intensity || 5));
      return cell("", "mg", `opacity:${0.35 + 0.065 * max}`, `${d}: migraine ${max}/10`);
    }).join("");
    h += `<span class="rl">Slaap</span>` + days.map((d) => {
      const s = sleepFor(m[d]);
      if (!s) return cell("", "", "", d);
      const pct = Math.min(100, (s.hours / 10) * 100);
      return cell(`<div class="bar" style="height:${pct}%;background:var(--sleep);opacity:${s.hours < 6 ? 1 : 0.6}"></div>`, "", "", `${d}: ${s.hours} u slaap`);
    }).join("");
    h += `<span class="rl">Stress</span>` + days.map((d) => {
      const s = (m[d] || []).filter((e) => e.type === "stress");
      if (!s.length) return cell("", "", "", d);
      const max = Math.max(...s.map((e) => e.level || 0));
      return cell(`<div class="bar" style="height:${Math.max(8, max * 10)}%;background:var(--stress);opacity:${max >= 7 ? 1 : 0.55}"></div>`, "", "", `${d}: stress ${max}/10`);
    }).join("");
    const goal = settings.kcalGoal || 2000;
    h += `<span class="rl">Kcal</span>` + days.map((d) => {
      const k = dayKcal(m[d]);
      if (k == null) return cell("", "", "", d);
      return cell(`<div class="bar" style="height:${Math.min(100, (k / goal) * 77)}%;background:var(--food);opacity:${k < 1200 || k > goal ? 1 : 0.55}"></div>`, "", "", `${d}: ${k} kcal (doel ${goal})`);
    }).join("");
    h += `<span class="rl">Eten</span>` + days.map((d) => {
      const f = (m[d] || []).filter((e) => e.type === "food");
      const hit = f.flatMap((e) => e.tags || []).filter((x) => trig.has(x));
      return cell(hit.length ? `<span class="dot"></span>` : "", "", "", hit.length ? `${d}: ${[...new Set(hit)].join(", ")}` : `${d}: ${f.length} keer gegeten`);
    }).join("");
    h += `<span></span>` + days.map((d) => { const dd = parseYmd(d); return `<span class="dlabel ${d === t ? "today" : ""}">${DAYNAMES[dd.getDay()]}<br>${dd.getDate()}</span>`; }).join("");
    $("strip").innerHTML = h;
  }

  /* Trigger analysis: per day D, a factor is "present" if it occurred on D-1, or on D before the first attack that day. */
  /* Kcal for one day: your own food entries; otherwise what Apple Health recorded. */
  const dayKcal = (list) => {
    const f = (list || []).filter((e) => e.type === "food" && typeof e.kcal === "number");
    if (f.length) return f.reduce((s, e) => s + e.kcal, 0);
    const h = (list || []).find((e) => e.type === "health" && e.kcalIn != null);
    return h ? h.kcalIn : null;
  };
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  function baselines() {
    const hs = entries.filter((e) => e.type === "health");
    return { hrv: median(hs.map((e) => e.hrv).filter((v) => v != null)), rhr: median(hs.map((e) => e.rhr).filter((v) => v != null)) };
  }
  /* Factors for day D: D-1 plus D up to the first attack (or all of D so far, for the forecast). */
  function factorsFor(d, m, base) {
    const before = m[addDays(d, -1)] || [], same = m[d] || [];
    const mg = same.filter((e) => e.type === "migraine");
    const onset = mg.map((e) => e.time).filter(Boolean).sort()[0] || null;
    const sameBefore = same.filter((e) => e.type !== "migraine" && (!mg.length || !onset || !e.time || e.time <= onset));
    const pool = [...before.filter((e) => e.type !== "migraine"), ...sameBefore];
    const sleepToday = sleepFor(same);
    const f = new Set();
    pool.filter((e) => e.type === "food" || e.type === "factor").forEach((e) => (e.tags || []).forEach((t) => f.add(t)));
    if (sleepToday) {
      if (sleepToday.hours < 6) f.add("Korte nacht (< 6 u)");
      if (sleepToday.hours > 9) f.add("Lang uitgeslapen (> 9 u)");
      if (sleepToday.quality && sleepToday.quality <= 2) f.add("Slecht geslapen (kwaliteit ≤ 2)");
      if (sleepToday.awakeMin >= 60) f.add("Onrustige nacht (≥ 1 u wakker)");
    }
    /* Apple Health: morning HRV / resting HR of D, intake and training of D-1. */
    const hToday = same.find((e) => e.type === "health"), hPrev = before.find((e) => e.type === "health");
    if (hToday?.hrv != null && base.hrv && hToday.hrv < base.hrv * 0.8) f.add("Lage HRV (20% onder je normaal)");
    if (hToday?.rhr != null && base.rhr && hToday.rhr >= base.rhr + 5) f.add("Verhoogde rusthartslag (+5)");
    /* "Too little" can only be said of a finished day; otherwise every morning would raise tomorrow's score. */
    const prevDone = addDays(d, -1) < today();
    if (prevDone && hPrev?.waterL != null && hPrev.waterL < 1.5) f.add("Dag ervoor < 1,5 l water");
    if (hPrev?.caffeineMg != null && hPrev.caffeineMg > 300) f.add("Dag ervoor > 300 mg cafeïne");
    if (hPrev?.exerciseMin >= 60) f.add("Dag ervoor ≥ 60 min training");
    const kPrev = dayKcal(before);
    if (prevDone && kPrev != null && kPrev < 1200) f.add("Dag ervoor weinig gegeten (< 1200 kcal)");
    const stPrev = Math.max(-1, ...before.filter((e) => e.type === "stress").map((e) => e.level ?? -1));
    const stSame = Math.max(-1, ...sameBefore.filter((e) => e.type === "stress").map((e) => e.level ?? -1));
    if (stPrev >= 7 || stSame >= 7) f.add("Hoge stress (≥ 7)");
    if (stPrev >= 7 && stSame >= 0 && stSame <= 3) f.add("Stress zakt weg na drukte");
    return { f, observed: pool.length > 0 || !!sleepToday, isMig: mg.length > 0 };
  }
  function analyse() {
    const m = byDate();
    const dates = Object.keys(m).sort();
    if (!dates.length) return null;
    const first = dates[0], last = today(), base = baselines();
    const rows = {}; let observed = 0, migDays = 0;
    for (let d = first; d <= last; d = addDays(d, 1)) {
      const r0 = factorsFor(d, m, base);
      if (!r0.observed) continue;
      observed++; if (r0.isMig) migDays++;
      r0.f.forEach((k) => { const r = (rows[k] ||= { k, n: 0, m: 0 }); r.n++; if (r0.isMig) r.m++; });
    }
    const all = Object.values(rows).map((r) => {
      const restN = observed - r.n, restM = migDays - r.m;
      const pIn = r.n ? r.m / r.n : 0, pOut = restN ? restM / restN : 0;
      return { ...r, pIn, pOut, lift: pOut ? pIn / pOut : (pIn ? Infinity : 0) };
    });
    const out = all.filter((r) => r.n >= 2).sort((a, b) => (b.pIn - b.pOut) - (a.pIn - a.pOut) || b.n - a.n);
    return { observed, migDays, rows: out, all, m, base };
  }

  /* ---------- risk score ----------
     Odds model: your base rate (shrunk toward 10% while data is thin), multiplied per present factor by a weight
     that blends your own lift for that factor with a general prior (K pseudo-days of prior). */
  const PRIOR = {
    "Korte nacht (< 6 u)": 1.6, "Slecht geslapen (kwaliteit ≤ 2)": 1.4, "Onrustige nacht (≥ 1 u wakker)": 1.3, "Lang uitgeslapen (> 9 u)": 1.2,
    "Hoge stress (≥ 7)": 1.5, "Stress zakt weg na drukte": 1.4, "maaltijd overgeslagen": 1.5, "Dag ervoor weinig gegeten (< 1200 kcal)": 1.4,
    "weinig gedronken": 1.3, "Dag ervoor < 1,5 l water": 1.3, "alcohol": 1.3, "rode wijn": 1.4, "menstruatie": 1.7, "weersomslag": 1.3,
    "fel licht": 1.2, "schermtijd": 1.1, "sterke geur": 1.2, "lawaai": 1.1, "nekpijn": 1.2, "reizen": 1.15, "intensief sporten": 1.1,
    "Lage HRV (20% onder je normaal)": 1.3, "Verhoogde rusthartslag (+5)": 1.2, "Dag ervoor > 300 mg cafeïne": 1.2, "Dag ervoor ≥ 60 min training": 1.1,
    "cafeïne": 1.05, "chocolade": 1.1, "oude kaas": 1.15, "bewerkt vlees": 1.15, "MSG / E621": 1.15, "aspartaam": 1.1, "citrus": 1.05, "gefermenteerd": 1.1, "noten": 1.05,
  };
  function riskFor(d, a) {
    const K = 5, observed = a?.observed || 0, migDays = a?.migDays || 0;
    const p0 = (migDays + 0.1 * 10) / (observed + 10);
    const rows = Object.fromEntries((a?.all || []).map((r) => [r.k, r]));
    const { f } = factorsFor(d, a?.m || byDate(), a?.base || baselines());
    let odds = p0 / (1 - p0);
    const parts = [];
    f.forEach((k) => {
      const prior = PRIOR[k] ?? 1;
      const r = rows[k];
      let w = prior;
      if (r && r.n && migDays >= 3) {
        const L = Math.min(4, Math.max(0.4, Number.isFinite(r.lift) ? (r.lift || 0.4) : 4));
        w = Math.exp((r.n * Math.log(L) + K * Math.log(prior)) / (r.n + K));
      }
      if (Math.abs(w - 1) >= 0.03) { odds *= w; parts.push({ k, w, own: !!(r && migDays >= 3) }); }
    });
    const p = odds / (1 + odds);
    const rel = p / p0;
    const band = rel < 1.3 ? ["low", "Laag"] : rel < 2 ? ["mid", "Verhoogd"] : ["high", "Hoog"];
    return { p, p0, rel, band, parts: parts.sort((x, y) => y.w - x.w) };
  }
  function renderRisk() {
    const a = analyse();
    const t = today(), m = a?.m || byDate();
    const migToday = (m[t] || []).some((e) => e.type === "migraine");
    const box = (el, label, d, sub) => {
      if (label === "Vandaag" && migToday) {
        el.innerHTML = `<div class="label">${label}</div><p class="empty">Je hebt vandaag al een aanval gelogd. Sterkte; de score voor morgen staat hiernaast.</p>`; return;
      }
      const r = riskFor(d, a);
      const pct = Math.round(r.p * 100);
      const marker = Math.min(98, Math.max(2, r.rel < 1.3 ? (r.rel / 1.3) * 33 : r.rel < 2 ? 33 + (r.rel - 1.3) / 0.7 * 33 : 66 + Math.min(1, (r.rel - 2) / 2) * 33));
      el.innerHTML = `<div class="label">${label} · ${esc(sub)}</div>
        <div class="risk-top"><span class="big num">${pct}%</span><span class="pill ${r.band[0]}">${r.band[1]}</span>
          <span class="status">normaal voor jou: ${Math.round(r.p0 * 100)}%</span></div>
        <div class="scale" role="img" aria-label="Risico ${r.band[1].toLowerCase()}"><i style="left:${marker}%"></i></div>
        <div class="scale-l"><span>laag</span><span>verhoogd</span><span>hoog</span></div>
        ${r.parts.length ? `<ul class="contrib">${r.parts.slice(0, 5).map((x) => `<li><span>${esc(x.k)}${x.own ? "" : " <small class=\"status\">(algemeen)</small>"}</span><span>${x.w >= 1 ? "+" : "−"}${Math.round(Math.abs(x.w - 1) * 100)}%</span></li>`).join("")}</ul>`
          : `<p class="empty">Geen risicofactoren gevonden in wat je ${label === "Morgen" ? "vandaag" : "gisteren en vandaag"} logde.</p>`}`;
    };
    box($("risk-today"), "Vandaag", t, "op basis van gisteren en vannacht");
    box($("risk-tomorrow"), "Morgen", addDays(t, 1), "op basis van vandaag tot nu");
    $("risk-meta").textContent = a && a.migDays >= 3 ? `leert van ${a.migDays} aanvalsdagen` : "nog op algemene kennis";
  }

  function renderTriggers() {
    const a = analyse();
    if (!a || !a.observed) { $("tr-meta").textContent = ""; $("triggers").innerHTML = `<p class="empty">Zodra je een paar dagen eten, slaap en stress hebt gelogd, verschijnen hier de factoren die vaker voor een aanval kwamen.</p>`; return; }
    $("tr-meta").textContent = `${a.observed} dagen met gegevens · ${a.migDays} aanvalsdagen`;
    if (a.migDays < 3) {
      $("triggers").innerHTML = `<p class="empty">Er zijn nog ${a.migDays === 0 ? "geen" : "maar " + a.migDays} aanvalsdag${a.migDays === 1 ? "" : "en"} gelogd. Vanaf drie aanvallen wordt een vergelijking zinvol; blijf vooral ook de goede dagen loggen.</p>`;
      return;
    }
    if (!a.rows.length) { $("triggers").innerHTML = `<p class="empty">Nog geen factor die op minstens twee dagen voorkwam.</p>`; return; }
    const pct = (p) => `${Math.round(p * 100)}%`;
    $("triggers").innerHTML = `<div class="tbl-scroll"><table>
      <thead><tr><th>Factor</th><th>Dagen</th><th>Kans op aanval: met / zonder</th><th></th><th>Signaal</th></tr></thead>
      <tbody>${a.rows.slice(0, 15).map((r) => {
        const strong = r.lift >= 1.5 && r.m >= 2;
        return `<tr><td>${esc(r.k)}</td><td class="n">${r.n}</td>
          <td><div class="cmp"><div style="width:${Math.max(3, r.pIn * 100)}%;background:var(--migraine)"></div><div style="width:${Math.max(3, r.pOut * 100)}%;background:var(--line)"></div></div></td>
          <td class="n">${pct(r.pIn)} / ${pct(r.pOut)}</td>
          <td><span class="pill ${strong ? "hi" : "lo"}">${strong ? (r.lift === Infinity ? "alleen bij aanvallen" : `${nl(r.lift)}× vaker`) : "geen duidelijk verband"}</span></td></tr>`;
      }).join("")}</tbody></table></div>`;
  }

  function renderAll() { renderRisk(); renderKpis(); renderStrip(); renderLog(); renderTriggers(); if (typeof showLastImport === "function") showLastImport(); }

  /* ---------- Apple Health import ---------- */
  /* AH-PARSER-START: pure parsing, no DOM */
  const AH = {
    sleep: "HKCategoryTypeIdentifierSleepAnalysis", hrv: "HKQuantityTypeIdentifierHeartRateVariabilitySDNN",
    rhr: "HKQuantityTypeIdentifierRestingHeartRate", steps: "HKQuantityTypeIdentifierStepCount",
    water: "HKQuantityTypeIdentifierDietaryWater", caf: "HKQuantityTypeIdentifierDietaryCaffeine",
    exer: "HKQuantityTypeIdentifierAppleExerciseTime", mens: "HKCategoryTypeIdentifierMenstrualFlow",
    kin: "HKQuantityTypeIdentifierDietaryEnergyConsumed", kact: "HKQuantityTypeIdentifierActiveEnergyBurned",
  };
  const AH_TYPES = new Set(Object.values(AH));
  function ahParser(cutoff) {           // cutoff: "YYYY-MM-DD"; sleep looks one day further back
    const sleepCut = addDays(cutoff, -1);
    const nights = {}, days = {}, mens = new Set();
    const RE = /<Record\s([^>]*)>/g;
    let buf = "";
    const attrs = (s) => { const o = {}; s.replace(/(\w+)="([^"]*)"/g, (_, k, v) => { o[k] = v; }); return o; };
    const toDate = (s) => new Date(s.replace(" ", "T").replace(" ", "").replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
    const day = (d) => (days[d] ||= { hrv: [], rhr: [], steps: {}, exer: {}, kact: {}, water: 0, caf: 0, kin: 0, hasW: false, hasC: false, hasK: false });
    const toKcal = (v, u) => (u === "kJ" ? v / 4.184 : u === "J" ? v / 4184 : v);   // "kcal" and "Cal" are both kilocalories
    function handle(raw) {
      const ti = raw.indexOf('type="'); if (ti < 0) return;
      const t = raw.slice(ti + 6, raw.indexOf('"', ti + 6));
      if (!AH_TYPES.has(t)) return;
      const a = attrs(raw); if (!a.startDate) return;
      if (a.startDate.slice(0, 10) < (t === AH.sleep ? sleepCut : cutoff)) return;
      const s = toDate(a.startDate), e = toDate(a.endDate || a.startDate);
      if (isNaN(s)) return;
      const d = ymd(s), src = a.sourceName || "?", v = parseFloat(a.value), u = a.unit || "";
      if (t === AH.sleep) {
        const h = s.getHours(); if (h >= 10 && h < 18) return;          // naps
        const key = ymd(new Date(s.getTime() + 6 * 36e5));
        if (key < cutoff) return;
        ((nights[key] ||= {})[src] ||= []).push({ s, e, v: a.value || "" });
      } else if (t === AH.mens) { if (!/None/.test(a.value || "")) mens.add(d); }
      else if (!isNaN(v)) {
        const D = day(d);
        if (t === AH.hrv) D.hrv.push(v);
        else if (t === AH.rhr) D.rhr.push(v);
        else if (t === AH.steps) D.steps[src] = (D.steps[src] || 0) + v;
        else if (t === AH.exer) D.exer[src] = (D.exer[src] || 0) + (u === "s" ? v / 60 : u === "hr" ? v * 60 : v);
        else if (t === AH.water) { D.water += u === "L" ? v : u === "fl_oz_us" ? v * 0.0295735 : u === "mL" ? v / 1000 : v / 1000; D.hasW = true; }
        else if (t === AH.caf) { D.caf += u === "g" ? v * 1000 : v; D.hasC = true; }
        else if (t === AH.kin) { D.kin += toKcal(v, u); D.hasK = true; }
        else if (t === AH.kact) D.kact[src] = (D.kact[src] || 0) + toKcal(v, u);
      }
    }
    return {
      feed(text) {
        buf += text; RE.lastIndex = 0; let m, last = 0;
        while ((m = RE.exec(buf))) { handle(m[1]); last = RE.lastIndex; }
        const lt = buf.lastIndexOf("<");
        buf = lt >= last ? buf.slice(lt) : "";
      },
      result() {
        const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        const mean = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
        const maxSrc = (o) => { const v = Object.values(o); return v.length ? Math.round(Math.max(...v)) : null; };
        const docs = [];
        Object.entries(nights).forEach(([key, bySrc]) => {
          let best = null, bestMin = 0;
          Object.values(bySrc).forEach((iv) => {
            const min = iv.filter((x) => /Asleep/.test(x.v)).reduce((n, x) => n + (x.e - x.s) / 6e4, 0);
            if (min > bestMin) { bestMin = min; best = iv; }
          });
          if (!best || bestMin < 60) return;
          const sum = (re) => Math.round(best.filter((x) => re.test(x.v)).reduce((n, x) => n + (x.e - x.s) / 6e4, 0));
          const core = best.filter((x) => /Asleep|Awake/.test(x.v));
          const start = new Date(Math.min(...core.map((x) => +x.s))), end = new Date(Math.max(...core.map((x) => +x.e)));
          const awakeRec = best.some((x) => /Awake/.test(x.v));
          const awake = awakeRec ? sum(/Awake/) : Math.max(0, Math.round((end - start) / 6e4 - bestMin));
          const doc = { type: "sleep", date: key, time: hm(end), hours: Math.round(bestMin / 15) / 4, bedtime: hm(start), waketime: hm(end), awakeMin: awake, source: "apple-health", note: "" };
          const deep = sum(/AsleepDeep/), rem = sum(/AsleepREM/);
          if (deep) doc.deepMin = deep; if (rem) doc.remMin = rem;
          docs.push({ id: `ah-sleep-${key}`, data: doc });
        });
        Object.entries(days).forEach(([d, D]) => {
          const doc = { type: "health", date: d, time: "", source: "apple-health" };
          const hrv = mean(D.hrv), rhr = mean(D.rhr), st = maxSrc(D.steps), ex = maxSrc(D.exer);
          if (hrv != null) doc.hrv = hrv; if (rhr != null) doc.rhr = rhr;
          if (st != null) doc.steps = st; if (ex) doc.exerciseMin = ex;
          if (D.hasW) doc.waterL = Math.round(D.water * 100) / 100;
          if (D.hasC) doc.caffeineMg = Math.round(D.caf);
          if (D.hasK) doc.kcalIn = Math.round(D.kin);
          const ka = maxSrc(D.kact); if (ka) doc.kcalActive = ka;
          if (Object.keys(doc).length > 4) docs.push({ id: `ah-day-${d}`, data: doc });
        });
        mens.forEach((d) => docs.push({ id: `ah-cycle-${d}`, data: { type: "factor", date: d, time: "", tags: ["menstruatie"], source: "apple-health", note: "" } }));
        return docs;
      },
    };
  }
  /* AH-PARSER-END */

  /* Read one file out of a zip with what the browser has (no library): find it in the
     central directory at the end, then stream only that part through the decompressor. */
  async function openZipEntry(file, wanted) {
    const view = async (from, len) => new DataView(await file.slice(from, from + len).arrayBuffer());
    const tailAt = Math.max(0, file.size - 65557), tail = await view(tailAt, 65557);
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("zip");
    let dirSize = tail.getUint32(e + 12, true), dirAt = tail.getUint32(e + 16, true);
    if (dirAt === 0xffffffff || dirSize === 0xffffffff) throw new Error("zip");     // zip64
    const dir = await view(dirAt, dirSize), names = new TextDecoder();
    for (let i = 0; i + 46 <= dir.byteLength && dir.getUint32(i, true) === 0x02014b50;) {
      const method = dir.getUint16(i + 10, true), packed = dir.getUint32(i + 20, true), size = dir.getUint32(i + 24, true);
      const nameLen = dir.getUint16(i + 28, true), at = dir.getUint32(i + 42, true);
      if (wanted.test(names.decode(new Uint8Array(dir.buffer, i + 46, nameLen)))) {
        if (packed === 0xffffffff || size === 0xffffffff || at === 0xffffffff || (method !== 0 && method !== 8)) throw new Error("zip");
        const head = await view(at, 30);
        if (head.getUint32(0, true) !== 0x04034b50) throw new Error("zip");
        const from = at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const raw = file.slice(from, from + packed).stream();
        if (method === 0) return { stream: raw, size };
        if (typeof DecompressionStream === "undefined") throw new Error("zip");
        return { stream: raw.pipeThrough(new DecompressionStream("deflate-raw")), size };
      }
      i += 46 + nameLen + dir.getUint16(i + 30, true) + dir.getUint16(i + 32, true);
    }
    throw new Error("noxml");
  }

  async function importHealth(file) {
    const msg = $("ah-msg"), prog = $("ah-prog"), bar = $("ah-bar"), input = $("ah-file");
    const say = (t, bad) => { msg.textContent = t; msg.style.color = bad ? "var(--stress)" : "var(--sleep)"; };
    if (rev === null) { say("Importeren lukt niet: het dagboek is niet bereikbaar.", true); return; }
    const cutoff = addDays(today(), -(+$("ah-range").value - 1));
    const p = ahParser(cutoff);
    const setP = (f) => { bar.style.width = `${Math.round(f * 100)}%`; };
    input.disabled = true; prog.hidden = false; setP(0);
    try {
      const dec = new TextDecoder();
      if (/\.zip$/i.test(file.name) || file.type === "application/zip") {
        say("Zip-bestand openen…");
        const { stream, size } = await openZipEntry(file, /(^|\/)export\.xml$/i);
        say("Gegevens lezen…");
        const reader = stream.getReader(); let done = 0;
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          done += value.length; p.feed(dec.decode(value, { stream: true })); setP(done / size * 0.8);
        }
      } else {
        say("Gegevens lezen…");
        const reader = file.stream().getReader(); let done = 0;
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          done += value.length; p.feed(dec.decode(value, { stream: true })); setP(done / file.size * 0.8);
        }
      }
      p.feed(dec.decode());
      const docs = p.result();
      if (!docs.length) { say(`Geen bruikbare gegevens gevonden vanaf ${fmtDay(cutoff)}. Klopt het bestand en de periode?`, true); return; }
      say(`${docs.length} dagen opslaan…`); setP(0.9);
      const done = await api("POST", "api/health", { entries: docs.map((d) => ({ id: d.id, ...d.data })) });
      setP(1);
      const c = (t) => docs.filter((d) => d.data.type === t).length;
      const summary = `${c("sleep")} nachten, ${c("health")} dagen met hartslag/stappen/water${c("factor") ? `, ${c("factor")} menstruatiedagen` : ""}`;
      say(done.new + done.changed ? `Klaar: ${summary} verwerkt.` : `Alles was al up-to-date (${summary}).`);
      await refresh();
      showLastImport();
    } catch (e) {
      say(e?.message === "noxml" ? "In dit zip-bestand staat geen export.xml. Kies de export uit de Gezondheid-app." :
          e?.message === "zip" ? "Het zip-bestand kon niet geopend worden. Pak het eerst uit en kies export.xml." :
          e?.known ? e.message : "Het bestand kon niet gelezen worden. Probeer het uitgepakte export.xml, of importeer op je Mac.", true);
    } finally { input.disabled = false; input.value = ""; setTimeout(() => { prog.hidden = true; }, 1500); }
  }
  function showLastImport() {
    const last = entries.filter((e) => e.source === "apple-health").map((e) => e.date).sort().pop();
    $("ah-last").textContent = last ? `Gegevens t/m ${parseYmd(last).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}` : "";
  }
  $("ah-file").addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) importHealth(f); });

  /* ---------- calorie goal ---------- */
  $("goalBtn").addEventListener("click", () => { const g = $("goalForm"); g.hidden = !g.hidden; if (!g.hidden) { $("goalIn").value = settings.kcalGoal || 2000; $("goalIn").focus(); } });
  $("goalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = parseInt($("goalIn").value, 10);
    if (!(v >= 800 && v <= 6000) || rev === null) return;
    try { await api("PUT", "api/settings", { kcalGoal: v }); $("goalForm").hidden = true; refresh(); }
    catch { $("k-kcal-s").textContent = "Doel opslaan mislukt."; }
  });

  /* ---------- backup and transfer ---------- */
  let pending = null;
  const imSay = (t, bad) => { $("im-msg").textContent = t; $("im-msg").style.color = bad ? "var(--stress)" : "var(--sleep)"; };
  $("im-file").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    pending = null; $("im-go").hidden = true; imSay("");
    if (!f) return;
    let doc;
    try { doc = JSON.parse(await f.text()); } catch { imSay("Dit bestand is geen geldig dagboekbestand.", true); return; }
    try {
      const r = await api("POST", "api/import", { ...doc, dryRun: true });
      const goal = r.goal ? ` Je caloriedoel wordt ${r.goal.toLocaleString("nl-NL")} kcal.` : "";
      if (!r.new && !r.changed && !r.goal) { imSay(`Alles uit dit bestand (${r.same} notities) staat al in je dagboek.`); return; }
      imSay(`${r.new} nieuw, ${r.changed} bestaande worden vervangen, ${r.same} ongewijzigd.${goal} Er is nog niets opgeslagen.`);
      pending = doc; $("im-go").hidden = false;
    } catch (err) { imSay(reason(err, "Het bestand kon niet gecontroleerd worden."), true); }
  });
  $("im-go").addEventListener("click", async () => {
    if (!pending) return;
    $("im-go").disabled = true;
    try {
      const r = await api("POST", "api/import", { ...pending, dryRun: false });
      imSay(`Klaar: ${r.new} toegevoegd, ${r.changed} vervangen.`);
      pending = null; $("im-go").hidden = true; $("im-file").value = "";
      refresh();
    } catch (err) { imSay(reason(err, "Terugzetten mislukt. Er is niets veranderd."), true); }
    finally { $("im-go").disabled = false; }
  });

  /* ---------- boot ---------- */
  let shownDay = today();
  $("f-date").value = shownDay; $("f-date").max = shownDay; $("f-time").value = nowTime();
  renderForm(); renderAll();

  const setStatus = (t, warn) => { const s = $("status"); s.textContent = t; s.classList.toggle("warn", !!warn); };
  const clock = () => new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });

  function showClaude(c, user) {
    $("claude-state").innerHTML = c.problem ? `Staat uit: ${esc(c.problem)}.`
      : !c.on ? `Staat nog uit. Vul in de instellingen van de app <code>claude_token</code> en <code>claude_user</code> in. Jouw gebruikers-ID: <code>${esc(user)}</code>.`
      : c.mine ? "Staat aan voor jouw dagboek." : "Staat aan voor het dagboek van een andere gebruiker, niet voor het jouwe.";
  }

  /* One at a time, so an older answer can never replace a newer one. */
  let queue = Promise.resolve();
  const refresh = () => (queue = queue.then(load));
  async function load() {
    try {
      const s = await api("GET", `api/state?rev=${rev ?? ""}`);
      showClaude(s.claude, s.user);
      if (s.entries) {
        const first = rev === null;
        entries = s.entries; settings = s.settings; rev = s.rev;
        renderAll();
        /* Your own frequent tags are known only now; don't wipe a form already in use. */
        if (first && !$("fields").contains(document.activeElement) && !$("f-items")?.value && !picked("f-tags").length) renderForm();
      }
      setStatus("Bijgewerkt " + clock());
    } catch (e) {
      setStatus(e?.known ? e.message : rev === null ? "Het dagboek kon niet geladen worden. Er wordt opnieuw geprobeerd." : "Geen verbinding; wat je ziet is misschien niet actueel.", true);
    }
  }
  function tick() {
    if (document.hidden) return;
    const t = today();
    if (t !== shownDay) {                 // page left open past midnight
      if ($("f-date").value === shownDay) $("f-date").value = t;
      $("f-date").max = t; shownDay = t; renderAll();
    }
    refresh();
  }
  refresh();
  setInterval(tick, 20000);
  document.addEventListener("visibilitychange", tick);
})();
