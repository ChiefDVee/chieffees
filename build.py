#!/usr/bin/python3
# ============================================================
# Script Name : build.py
# Author      : Devriendt Chief
# Datum       : 2026-12-17
# Last Run    : $(date +'%Y-%m-%d %H:%M:%S')
#
# NOTICE: Internal System Chiefbase/Chiefmobile.
# APOCALYPSE WARNING: Apocalypse alert if misconfigured.
# © Devriendt Chief – Private Internal Tool
# ============================================================
"""Builds nl/index.html from index.html. Standard library only, no network.

index.html is the template and the English page. Its <script type="application/json" id="i18n"> block is the only source of text, for
this script and for the browser: {"en": {...}, "nl": {...}}. Every language has the same keys and {placeholders}; a missing or empty
text stops the build with the language and the key. Generated, never edited by hand:
  - the HEADMETA block (title, description, canonical, hreflang, og/twitter, JSON-LD) in both pages;
  - nl/index.html: Dutch texts (data-i18n, data-i18n-aria|title), links, one folder up for relative paths. Its footer block is kept.

Usage: /usr/bin/python3 build.py [--check]
Exit:  0 = ok / up to date, 1 = --check and out of date, 2 = a text is missing or the template is broken.
"""
import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://www.chiefke.com/chieffees/"
LOCALES = {"en": "en_GB", "nl": "nl_BE"}
DESC_MAX = 155
I18N_RX = re.compile(r'<script type="application/json" id="i18n">(.*?)</script>', re.S)
HEAD_RX = re.compile(r"<!-- HEADMETA:START -->.*?<!-- HEADMETA:END -->", re.S)
FOOTER_RX = re.compile(r"<!-- CHIEF-FOOTER:START -->.*?<!-- CHIEF-FOOTER:END -->", re.S)
TEXT_RX = re.compile(r'(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n="([a-z0-9_]+)"[^>]*>)([^<]*)(</\2>)')
VAR_RX = re.compile(r"\{([a-z]+)\}")
KEY_RX = re.compile(r'\sdata-i18n(?:-[a-z]+)?="([a-z0-9_]+)"|\sdata-title-key="([a-z0-9_]+)"')
JS_KEY_RX = re.compile(r'(?<![\w.])T\("([a-z0-9_]+)"')
REL_RX = re.compile(r'(\s(?:href|src)=")(?![a-z][a-z0-9+.-]*:|/|#|\.\./)([^"]+")', re.I)


class BuildError(Exception):
    pass


def read(path):
    with open(path, encoding="utf-8", newline="") as fh:
        return fh.read()


def load_texts(page, script):
    blocks = I18N_RX.findall(page)
    if len(blocks) != 1:
        raise BuildError("index.html: expected exactly one i18n block, found %d" % len(blocks))
    try:
        texts = json.loads(blocks[0])
    except ValueError as exc:
        raise BuildError("i18n block is not valid JSON: %s" % exc)
    if list(texts) != list(LOCALES):
        raise BuildError("i18n block: languages %s, expected %s" % (list(texts), list(LOCALES)))
    used = {k for hit in KEY_RX.findall(page) for k in hit if k} | set(JS_KEY_RX.findall(script))
    keys = set().union(*texts.values()) | used | {"meta_title", "meta_desc", "og_title"}
    for key in sorted(keys):
        for lang in texts:
            value = texts[lang].get(key)
            if not isinstance(value, str) or not value.strip():
                raise BuildError("i18n text %s.%s is missing or empty" % (lang, key))
            if set(VAR_RX.findall(value)) != set(VAR_RX.findall(texts["en"].get(key) or "")):
                raise BuildError("i18n text %s.%s has other {placeholders} than en.%s" % (lang, key, key))
    for lang in texts:
        if len(texts[lang]["meta_desc"]) > DESC_MAX:
            raise BuildError("i18n text %s.meta_desc is longer than %d characters" % (lang, DESC_MAX))
    return texts


def address(lang):
    return URL + ("" if lang == "en" else lang + "/")


def headmeta(texts, lang):
    tx, esc = texts[lang], html.escape
    image = URL + "assets/og-image%s.png" % ("" if lang == "en" else "-" + lang)
    ld = {"@context": "https://schema.org", "@type": "WebApplication", "name": "ChiefFees", "url": address(lang), "description": tx["meta_desc"],
          "inLanguage": lang, "applicationCategory": "FinanceApplication", "operatingSystem": "Web", "isAccessibleForFree": True,
          "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"}, "image": image}
    rows = ["<!-- HEADMETA:START -->", "<title>%s</title>" % html.escape(tx["meta_title"], quote=False),
            '<meta name="description" content="%s">' % esc(tx["meta_desc"]), '<link rel="canonical" href="%s">' % address(lang)]
    rows += ['<link rel="alternate" hreflang="%s" href="%s">' % (x, address(x)) for x in texts]
    rows += ['<link rel="alternate" hreflang="x-default" href="%s">' % address("en"), '<meta property="og:type" content="website">',
             '<meta property="og:url" content="%s">' % address(lang), '<meta property="og:title" content="%s">' % esc(tx["og_title"]),
             '<meta property="og:description" content="%s">' % esc(tx["meta_desc"]), '<meta property="og:site_name" content="chiefke">',
             '<meta property="og:locale" content="%s">' % LOCALES[lang]]
    rows += ['<meta property="og:locale:alternate" content="%s">' % LOCALES[x] for x in texts if x != lang]
    rows += ['<meta property="og:image" content="%s">' % image, '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
             '<meta name="twitter:card" content="summary_large_image">', '<meta name="twitter:image" content="%s">' % image,
             '<meta name="twitter:site" content="@ChiefXBelgium">',
             '<script type="application/ld+json">%s</script>' % json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"),
             "<!-- HEADMETA:END -->"]
    return "\n".join(rows)


def localize(page, texts, lang):
    """The template in one language. Scripts stay as they are. English in, English out: nothing changes."""
    tx = texts[lang]

    def tag(match):
        out = match.group(0)
        for kind, attr in (("aria", "aria-label"), ("title", "title")):
            key = re.search(r'\sdata-i18n-%s="([a-z0-9_]+)"' % kind, out)
            if key:
                out, n = re.subn(r'(\s%s=")[^"]*(")' % attr, lambda m: m.group(1) + html.escape(tx[key.group(1)]) + m.group(2), out, count=1)
                if n != 1:
                    raise BuildError("attribute %s is missing in %s" % (attr, out[:100]))
        btn = re.search(r'\sdata-lang="([a-z]+)"', out)
        if btn:
            out = re.sub(r'\s(?:class="active"|aria-current="true")', "", out)
            if btn.group(1) == lang:
                out = out[:-1] + ' class="active" aria-current="true">'
        if 'id="btn-home"' in out:
            out = re.sub(r'(\shref=")[^"]*(")', r"\g<1>https://chiefke.com/%s\2" % ("" if lang == "en" else lang + "/"), out)
        return REL_RX.sub(r"\1../\2", out) if lang != "en" else out

    def markup(part):
        part = TEXT_RX.sub(lambda m: m.group(1) + html.escape(tx[m.group(3)], quote=False) + m.group(5), part)
        return re.sub(r"<[a-zA-Z][^>]*>", tag, part)

    page, n = HEAD_RX.subn(lambda _m: headmeta(texts, lang), page)
    if n != 1:
        raise BuildError("index.html: expected one HEADMETA block")
    page, n = re.subn(r'<html lang="[a-z]+"', '<html lang="%s"' % lang, page, count=1)
    if n != 1:
        raise BuildError("index.html: <html lang> is missing")
    out, pos = [], 0
    for m in re.finditer(r"<script\b[^>]*>.*?</script>", page, re.S):
        block = m.group(0)
        head = block[:block.index(">") + 1]
        out += [markup(page[pos:m.start()]), markup(head) + block[len(head):]]
        pos = m.end()
    page = "".join(out) + markup(page[pos:])
    if lang != "en":
        page = page.replace("\n", "\n<!-- GENERATED by build.py from index.html. Never edit by hand. -->\n", 1)
    return page


def build():
    """-> {path: text} of the pages as they should be."""
    path = os.path.join(HERE, "index.html")
    page = read(path)
    texts = load_texts(page, read(os.path.join(HERE, "app.js")))
    plain = len(re.findall(r'\sdata-i18n="', I18N_RX.sub("", page)))
    if len(TEXT_RX.findall(page)) != plain:
        raise BuildError("an element with data-i18n may only contain text")
    out = {path: localize(page, texts, "en")}
    for lang in texts:
        if lang == "en":
            continue
        target = os.path.join(HERE, lang, "index.html")
        text = localize(page, texts, lang)
        footer = FOOTER_RX.search(read(target)) if os.path.isfile(target) else None
        out[target] = FOOTER_RX.sub(lambda _m: footer.group(0), text) if footer else text
    return out


def main(argv):
    if argv not in ([], ["--check"]):
        print("usage: build.py [--check]", file=sys.stderr)
        return 2
    try:
        pages = build()
    except (BuildError, OSError) as exc:
        print("ERROR: %s" % exc, file=sys.stderr)
        return 2
    stale = [p for p, text in pages.items() if not os.path.isfile(p) or read(p) != text]
    for path in stale:
        print("%s %s" % ("OUT OF DATE" if argv else "wrote", os.path.relpath(path, HERE)))
        if not argv:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            tmp = os.path.join(os.path.dirname(path), ".index.html.partial")
            with open(tmp, "w", encoding="utf-8", newline="") as fh:
                fh.write(pages[path])
            os.replace(tmp, path)
    if not stale:
        print("up to date")
    return 1 if argv and stale else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
