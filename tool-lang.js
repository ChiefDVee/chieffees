/* tool-lang.js — taal en adres van de tools ChiefMix, ChiefDCA en ChiefFees (2026-12-17). Byte-identieke kopie per repo
   (bron: 00_SCRIPTS/assets/toollang/, bewaakt door test_tool_lang_copies.py). Zelfde regels als lang.js van de spellen en page-lang.js
   van de hub, plus talen buiten EN/NL. Laden in de <head> zonder defer, vóór de CSS: een omleiding naar het adres van de
   bewaarde taal gebeurt vóór de eerste render.
   Op <html>: lang, data-langs="en nl fr de" (de eerste = de taal van de basis, x-default), data-lang-base="/chiefmix/",
   data-lang-sub="" | "help" (ontbreekt = pagina zonder taaladres), data-hub="/" (de hub), data-title-key="index_title",
   data-lang-cookie="<naam> <pad>" (enkel een tool die al een taalcookie had).
   Bewaren: EN en NL in de gedeelde key chiefke.lang, FR en DE NOOIT (geen ander product op chiefke.com kent ze): die staan enkel in de
   cookie van de tool. De cookie volgt altijd de laatste keuze.
     - ander adres dan de basis (/nl/, /fr/): altijd die taal, en die wordt bewaard;
     - basis met een geldige ?lang=: die wint en wordt bewaard (de server stuurt ?lang=nl zelf al met een 301 door);
     - basis zonder ?lang=: cookie FR/DE > chiefke.lang > cookie EN/NL > de basis. Is dat een andere taal → location.replace,
       query en hash blijven. Nooit navigator.language. Geen lus: enkel de basis leidt door, nooit naar zichzelf, en enkel als de
       adresbalk echt op dat adres staat (de service worker toont offline soms de landing op een ander adres).
     - pagina zonder taaladres (gedeelde decrypt-link, foutpagina): zelfde volgorde, tekst wisselt ter plaatse, het adres blijft.
   Teksten: <script type="application/json" id="i18n">{"en": {…}, …}</script>; data-i18n="sleutel" = textContent,
   data-i18n-aria|title|ph = aria-label|title|placeholder. ToolLang.t(sleutel, {naam: waarde}) vult {naam} in.
   Links: data-lang-href="<sub>" = pagina van de tool in deze taal; data-lang-hub="<pad>" = hubpagina (NL → <hub>nl/<pad>).
   Knoppen: <a data-lang="nl" href="…">. Met een i18n-blok wisselt de knop ter plaatse (geen request, velden en uitslag blijven);
   zonder i18n-blok (hulppagina) is het een gewone link.
   Herkomst [2026-12-18]: ?ref=<kanaal> (whitelist 00_SCRIPTS/engines/chiefke_ref_sources.json) leest enkel de log-analyzer uit
   de serverlog. Als allereerste, vóór de taalomleiding, gaat ref (en enkel ref) uit de adresbalk via history.replaceState;
   andere parameters blijven byte-identiek, de hash blijft. Niets bewaard, geen invloed op taal, canonical of og:url.
   Zelfde gedrag als ChiefBase.stripRef (base.js) en src/ref-strip.js van de hub. */
(function (W) {
  "use strict";
  try {
    var RL = W.location, RS = RL.search;
    if (/[?&]ref(=|&|$)/.test(RS)) {
      var RQ = RS.replace(/^\?/, "").split("&").filter(function (p) { return p && !/^ref(=|$)/.test(p); });
      W.history.replaceState(W.history.state, "", RL.pathname + (RQ.length ? "?" + RQ.join("&") : "") + RL.hash);
    }
  } catch (e) { /* geen history: ref blijft staan, verder geen gevolg */ }
  var D = W.document, H = D.documentElement, LS = "chiefke.lang", SHARED = ["en", "nl"];
  var LANGS = (H.getAttribute("data-langs") || "en").split(" ");
  var BASE = H.getAttribute("data-lang-base") || "/", SUB = H.getAttribute("data-lang-sub");
  var HUB = H.getAttribute("data-hub") || "/", COOKIE = (H.getAttribute("data-lang-cookie") || "").split(" ");
  var ATTRS = { aria: "aria-label", title: "title", ph: "placeholder" };
  var current = H.getAttribute("lang"), leaving = false, texts = null, subs = [];

  function has(list, l) { return list.indexOf(l) >= 0; }
  function ok(l) { return has(LANGS, l); }
  function stored() { try { return W.localStorage.getItem(LS); } catch (e) { return null; } }
  function cookie() {
    if (!COOKIE[0]) { return null; }
    try {
      var m = new RegExp("(?:^|;\\s*)" + COOKIE[0] + "=([a-z]+)").exec(D.cookie);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  function save(l) {
    if (has(SHARED, l)) { try { W.localStorage.setItem(LS, l); } catch (e) { /* privémodus */ } }
    if (COOKIE[0]) {
      try { D.cookie = COOKIE[0] + "=" + l + "; Max-Age=31536000; Path=" + (COOKIE[1] || "/") + "; SameSite=Lax"; } catch (e) { /* geen cookies */ }
    }
  }
  function query() {
    try {
      var q = /[?&]lang=([^&#]*)/.exec(W.location.search), v = q ? decodeURIComponent(q[1]) : null;
      return ok(v) ? v : null;
    } catch (e) { return null; }
  }
  function chosen() {
    var c = cookie(), s = stored();
    if (ok(c) && !has(SHARED, c)) { return c; }
    return ok(s) && has(SHARED, s) ? s : (ok(c) ? c : null);
  }
  function bare() {
    var keep = W.location.search.replace(/^\?/, "").split("&").filter(function (p) { return p && !/^lang(=|$)/.test(p); });
    return keep.length ? "?" + keep.join("&") : "";
  }
  function page(sub, l) {
    l = l || current;
    return BASE + (l === LANGS[0] ? "" : l + "/") + (sub || "");
  }
  function hub(path) { return HUB + (current === "nl" ? "nl/" : "") + (path || ""); }
  function load() {
    if (!texts) {
      var el = D.getElementById("i18n");
      if (el) { texts = JSON.parse(el.textContent); }
    }
    return texts;
  }
  function t(key, vars) {
    var s = ((load() || {})[current] || {})[key];
    if (s === undefined) { return key; }
    return s.replace(/\{([a-z]+)\}/g, function (m, k) { return vars && vars[k] !== undefined ? String(vars[k]) : m; });
  }
  function each(sel, fn) {
    var list = D.querySelectorAll(sel), i;
    for (i = 0; i < list.length; i++) { fn(list[i]); }
  }
  function paint() {
    each("[data-i18n]", function (e) { e.textContent = t(e.getAttribute("data-i18n")); });
    Object.keys(ATTRS).forEach(function (k) {
      each("[data-i18n-" + k + "]", function (e) { e.setAttribute(ATTRS[k], t(e.getAttribute("data-i18n-" + k))); });
    });
    each("[data-lang-href]", function (e) { e.setAttribute("href", page(e.getAttribute("data-lang-href"))); });
    each("[data-lang-hub]", function (e) { e.setAttribute("href", hub(e.getAttribute("data-lang-hub"))); });
    each("a[data-lang]", function (e) {
      var on = e.getAttribute("data-lang") === current;
      e.classList.toggle("active", on);
      if (on) { e.setAttribute("aria-current", "true"); } else { e.removeAttribute("aria-current"); }
    });
    if (H.getAttribute("data-title-key")) { D.title = t(H.getAttribute("data-title-key")); }
    subs.forEach(function (fn) { fn(current); });
  }
  function set(l) {
    if (!ok(l)) { return; }
    var own = SUB !== null && W.location.pathname === page(SUB);
    save(l);
    if (l === current) { return; }
    current = l;
    H.setAttribute("lang", l);
    paint();
    try {
      // relatieve iconen (ChiefFees) vastzetten: de browser leest ze opnieuw zodra het adres een map dieper ligt
      Array.prototype.forEach.call(own ? D.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]') : [], function (e) {
        if (e.getAttribute("href") !== e.href) { e.setAttribute("href", e.href); }
      });
      if (own) { W.history.replaceState(W.history.state, "", page(SUB) + bare() + W.location.hash); }
    } catch (e) { /* het adres blijft, de tekst wisselt */ }
  }

  var want = query();
  if (SUB === null) {
    if (want) { save(want); }
    want = want || chosen();
    if (want && want !== current) {
      D.addEventListener("DOMContentLoaded", function () {
        if (load()) { current = want; H.setAttribute("lang", want); paint(); }
      });
    }
  } else if (current !== LANGS[0]) {
    save(current);
  } else {
    if (want) { save(want); }
    want = want || chosen();
    if (want && want !== current && W.location.pathname === page(SUB)) {
      leaving = true;
      H.hidden = true;
      W.location.replace(page(SUB, want) + bare() + W.location.hash);
    }
  }
  D.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest("a[data-lang]") : null;
    if (!b || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || !load()) { return; }
    ev.preventDefault();
    set(b.getAttribute("data-lang"));
  });
  W.ToolLang = { lang: function () { return current; }, set: set, t: t, page: page, hub: hub,
    on: function (fn) { subs.push(fn); }, leaving: function () { return leaving; } };
})(window);
