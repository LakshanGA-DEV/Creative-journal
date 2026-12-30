"""End-to-end checks of Creative Journal in a real (headless) Chrome.

Run: python3 tests/test_app.py
Needs: playwright (Python), Google Chrome, three@0.186.1 and @fontsource fonts in node_modules (see README).
The 3D runs on a software GPU here, so it is slower than on a laptop; animations are waited for, not timed.
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from harness import launch, route, serve  # noqa: E402
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright  # noqa: E402

RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def lum(rgb):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb[:3]
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


def pixel(page, x, y):
    from io import BytesIO
    from PIL import Image
    img = Image.open(BytesIO(page.screenshot(clip={"x": x, "y": y, "width": 1, "height": 1})))
    return img.convert("RGB").getpixel((0, 0))


def topmost(page, sel):
    """True when the element really receives a click at its centre (nothing covers it)."""
    return page.evaluate("""s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect();
        const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === e || e.contains(t)); }""", sel)


def settle(page, timeout=10000):
    """Wait until no CSS transition or animation is running. On slow machines (CI, software GPU) they take
    longer than their nominal time, so fixed waits can check a panel while it is still sliding in."""
    try:
        page.wait_for_function("document.getAnimations().every(a => a.playState !== 'running')", timeout=timeout)
    except PlaywrightTimeout:
        pass  # the check that follows reports the state


def exits(page, where):
    """Open every panel and view and leave it again with its own close control."""
    for btn, box, close in [("#btnInsights", "#insights", "#insights [data-close]"), ("#btnReview", "#review", "#review [data-close]"),
                            ("#btnSettings", "#settings", "#settings [data-close]"), ("#btnMind", "#mind", "#mindClose")]:
        page.click(btn); page.wait_for_timeout(1500 if btn == "#btnMind" else 700)
        settle(page)
        ok_top = topmost(page, close)
        page.click(close, timeout=4000); page.wait_for_timeout(700)
        # A sheet hides itself on a 450 ms timer after it slides out; on a busy page that timer can fire late.
        try:
            page.wait_for_selector(box, state="hidden", timeout=10000)
        except PlaywrightTimeout:
            pass  # the check below reports it
        check(f"{where}: {box[1:]} opens and its close control works", ok_top and page.locator(box).is_hidden())
    page.click("#newBtn"); page.wait_for_timeout(1500)
    ok_top = topmost(page, "#cancelEd")
    page.click("#cancelEd"); page.wait_for_timeout(1200)
    check(f"{where}: the editor's Cancel works", ok_top and page.locator("#editor").is_hidden())
    page.keyboard.press("Escape")


def open_app(ctx, base, errs):
    page = ctx.new_page()
    route(page)
    page.add_init_script("window.__CJ_TEST=true")
    page.on("console", lambda m: errs.append(m.text[:200]) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)[:200]))
    page.goto(base + "/app/index.html")
    page.wait_for_function("window.__cj", timeout=120000)
    # The loading screen fades out 0.7 s after the analyzer is ready. On slow machines (CI, software GPU) that timer
    # fires late, and the fading screen still covers the buttons, so wait for it to go before testing.
    try:
        page.wait_for_selector("#loading", state="detached", timeout=30000)
    except PlaywrightTimeout:
        pass  # the "loading screen is gone" check reports it
    page.wait_for_timeout(600)
    return page


def main():
    srv, base = serve()
    with sync_playwright() as p:
        b, ctx = launch(p, 1280, 800)
        errs = []
        page = open_app(ctx, base, errs)
        check("page loads and the analyzer is ready", page.evaluate("!!window.__cj.analyze('test sentence here')"))
        check("loading screen is gone", page.locator("#loading").count() == 0)
        check("five quote notes on the wall", page.evaluate("window.__cj.room.quotes.length") == 5,
              ", ".join(page.evaluate("window.__cj.room.quotes")))

        exits(page, "desktop, empty jar")
        # ---- the editor: unfold, white paper, colours, AI chips
        page.click("#newBtn")
        page.wait_for_timeout(1400)
        settle(page)  # the note unfolds in two folds; measure its colour after they finish
        check("editor opens", page.locator("#editor").is_visible())
        check("note starts white", page.evaluate("getComputedStyle(document.getElementById('paper')).getPropertyValue('--paper').trim().toUpperCase()") == "#FFFFFF")
        box = page.locator("#paper").bounding_box()
        inside = pixel(page, box["x"] + box["width"] / 2, box["y"] + box["height"] - 12)
        outside = pixel(page, box["x"] - 14, box["y"] + box["height"] / 2)
        c = contrast(inside, outside)
        check("white note stands out from the dimmed room behind it (contrast >= 3)", c >= 3, f"{c:.2f}:1 note {inside} vs background {outside}")
        check("Drop button disabled with no text and no colour", page.is_disabled("#dropBtn"))
        page.fill("#noteText", "Finished the probability chapter and solved every problem. Gym four days this week. Next week I want to start the ML project.")
        page.wait_for_timeout(900)
        check("Drop button still disabled until a colour is picked", page.is_disabled("#dropBtn"))
        chips = page.locator("#aiLine .tag").all_inner_texts()
        check("live AI tags appear while writing", len(chips) >= 2, " | ".join(chips))
        expected = {"red": "#FF8C82", "yellow": "#FFE066", "green": "#8EDB8A"}
        for col in ["red", "yellow", "green"]:
            page.click(f".swatches [data-c={col}]")
            page.wait_for_timeout(1600)
            got = page.evaluate("getComputedStyle(document.getElementById('paper')).getPropertyValue('--paper').trim().toUpperCase()")
            check(f"paper turns {col}", got == expected[col], got)
            checked = page.get_attribute(f".swatches [data-c={col}]", "aria-checked")
            check(f"{col} swatch is marked selected", checked == "true")
        ink = pixel(page, box["x"] + box["width"] / 2, box["y"] + box["height"] - 30)
        check("green paper really shows on screen", ink[1] > ink[0] + 20 and ink[1] > ink[2] + 20, str(ink))
        # text on every paper colour is readable
        for col, hexv in expected.items():
            rgb = tuple(int(hexv[i:i + 2], 16) for i in (1, 3, 5))
            r = contrast(rgb, (0x14, 0x1B, 0x29))
            check(f"note text contrast on {col} paper >= 7:1", r >= 7, f"{r:.1f}:1")
        quote_bg, royal = (0xFF, 0xE2, 0x7A), (0x1F, 0x3F, 0xA6)
        r = contrast(quote_bg, royal)
        check("royal-blue quote text on yellow >= 4.5:1", r >= 4.5, f"{r:.1f}:1")
        check("Drop button enabled", not page.is_disabled("#dropBtn"))

        # ---- drop it in the jar
        page.click("#dropBtn")
        page.wait_for_function("window.__cj.notes.length === 1", timeout=30000)
        page.wait_for_function("document.getElementById('editor').hidden", timeout=30000)
        page.wait_for_function("!window.__cj.room.probe().lidOut && Math.abs(window.__cj.room.probe().lidY - 0.415) < 1e-6", timeout=90000)
        n = page.evaluate("window.__cj.notes[0]")
        check("note saved with colour and analysis", n["color"] == "green" and n.get("a") and len(n["a"]["cats"]) >= 1,
              json.dumps({"cats": [x["id"] for x in n["a"]["cats"]], "mood": n["a"]["mood"], "wins": len(n["a"]["wins"]), "goals": len(n["a"]["goals"])}))
        check("study is among the note's life areas", any(x["id"] == "study" for x in n["a"]["cats"]))
        check("a goal was detected", len(n["a"]["goals"]) >= 1, json.dumps(n["a"]["goals"]))
        pr = page.evaluate("window.__cj.room.probe()")
        check("one pellet sits in the jar", pr["pellets"] == 1 and pr["visiblePellets"] == 1, json.dumps(pr))
        check("jar lid closed again", abs(pr["lidY"] - 0.415) < 1e-6, str(pr["lidY"]))
        check("jar counter says 1 note", "1 note" in page.inner_text("#jarLine"), page.inner_text("#jarLine"))
        pass

        # ---- persistence across a reload
        page.reload()
        page.wait_for_function("window.__cj", timeout=120000)
        page.wait_for_timeout(500)
        check("note survives a reload", page.evaluate("window.__cj.notes.length") == 1)
        check("pellet is back in the jar after reload", page.evaluate("window.__cj.room.probe().pellets") == 1)

        # ---- draft is kept when the editor is cancelled
        page.click("#newBtn"); page.wait_for_timeout(1300)
        page.fill("#noteText", "half written thought")
        page.click("#cancelEd"); page.wait_for_timeout(900)
        page.click("#newBtn"); page.wait_for_timeout(1300)
        check("unsent draft comes back", page.input_value("#noteText") == "half written thought")
        for _ in range(12): page.keyboard.press("Tab")
        check("Tab stays inside the open editor", page.evaluate("document.getElementById('editor').contains(document.activeElement)"))
        page.fill("#noteText", ""); page.click("#cancelEd"); page.wait_for_timeout(900)

        # ---- sample notes, insights
        page.evaluate("window.__cj.addSamples()")
        page.wait_for_timeout(800)
        total = page.evaluate("window.__cj.notes.length")
        check("sample notes added", total > 10, str(total))
        page.click("#btnInsights"); page.wait_for_timeout(700)
        page.click("#insBody .seg button:nth-child(2)"); page.wait_for_timeout(400)
        weeks = page.evaluate("[...document.querySelectorAll('#insBody .weeks i')].map(i=>i.className.trim())")
        coloured = [w for w in weeks if w.split(" ")[0] in ("red", "yellow", "green")]
        check("year week strip has 52 or 53 weeks", len(weeks) in (52, 53), str(len(weeks)))
        check("weeks with notes are coloured", len(coloured) >= 10, str(len(coloured)))
        bars = page.locator("#insBody .barrow").count()
        check("life-area bars shown", bars >= 4, str(bars))
        goals = page.locator("#insBody .list li.done").count()
        check("a goal is marked as followed up", goals >= 1, str(goals))
        check("mood chart has 12 months", page.locator("#insBody .moodcol").count() == 12)
        page.screenshot(path=str(Path(__file__).parent.parent / "docs" / "screenshots" / "insights.png"))
        page.click("#insights [data-close]"); page.wait_for_timeout(600)

        # ---- monthly review
        month = page.evaluate("new Date(window.__cj.notes.filter(n=>n.sample)[0].at).getMonth()")
        cnt = page.evaluate(f"window.__cj.notes.filter(n=>new Date(n.at).getMonth()==={month} && new Date(n.at).getFullYear()===new Date().getFullYear()).length")
        page.evaluate(f"window.__cj.openMonth({month})")
        page.wait_for_function("!document.getElementById('spread').hidden", timeout=30000)
        page.wait_for_timeout(1500)
        check("monthly review shows that month's notes", page.locator("#spGrid .card").count() == cnt, f"{page.locator('#spGrid .card').count()} vs {cnt}")
        page.locator("#spGrid .card").first.click(); page.wait_for_timeout(500)
        check("a note opens full size", page.locator("#one .big").is_visible())
        page.click("#one .big .btn.plain >> text=Close"); page.wait_for_timeout(300)
        page.click("#spClose")
        page.wait_for_function("document.getElementById('spread').hidden", timeout=30000)
        page.wait_for_function("!window.__cj.room.probe().lidOut && Math.abs(window.__cj.room.probe().lidY - 0.415) < 1e-6", timeout=90000)
        pr = page.evaluate("window.__cj.room.probe()")
        check("notes went back into the jar", pr["visiblePellets"] == pr["pellets"] == page.evaluate("window.__cj.notes.filter(n=>new Date(n.at).getFullYear()===new Date().getFullYear()).length"), json.dumps(pr))

        # ---- delete + undo
        before = page.evaluate("window.__cj.notes.length")
        page.evaluate("window.__cj.openMonth(%d)" % month)
        page.wait_for_function("!document.getElementById('spread').hidden", timeout=30000); page.wait_for_timeout(1200)
        page.locator("#spGrid .card").first.click(); page.wait_for_timeout(400)
        page.click("#one .big .btn.plain >> text=Delete"); page.wait_for_timeout(400)
        check("delete removes the note", page.evaluate("window.__cj.notes.length") == before - 1)
        page.click(".toast button >> text=Undo"); page.wait_for_timeout(400)
        check("undo brings it back", page.evaluate("window.__cj.notes.length") == before)
        page.click("#spClose"); page.wait_for_function("document.getElementById('spread').hidden", timeout=30000)
        page.wait_for_function("!window.__cj.room.probe().lidOut && Math.abs(window.__cj.room.probe().lidY - 0.415) < 1e-6", timeout=90000)

        # ---- year review (empty the jar)
        page.evaluate("window.__cj.openYear()")
        page.wait_for_function("!document.getElementById('spread').hidden", timeout=60000)
        page.wait_for_timeout(1500)
        yr = page.evaluate("window.__cj.notes.filter(n=>new Date(n.at).getFullYear()===new Date().getFullYear()).length")
        check("year review lists every note", page.locator("#spGrid .card").count() == yr, f"{page.locator('#spGrid .card').count()} vs {yr}")
        check("year review has a summary", page.locator("#spGrid .yearsum .stat").count() == 4)
        page.screenshot(path=str(Path(__file__).parent.parent / "docs" / "screenshots" / "year-review.png"))
        page.click("#spClose"); page.wait_for_function("document.getElementById('spread').hidden", timeout=30000)
        page.wait_for_function("!window.__cj.room.probe().lidOut && Math.abs(window.__cj.room.probe().lidY - 0.415) < 1e-6", timeout=120000)
        pr = page.evaluate("window.__cj.room.probe()")
        check("jar lid closed after the year review", abs(pr["lidY"] - 0.415) < 1e-6)
        check("after the year review every note is back in the jar", pr["visiblePellets"] == pr["pellets"] == yr, json.dumps(pr))

        # ---- mindscape
        page.click("#btnMind"); page.wait_for_timeout(5000)
        st = page.evaluate("document.querySelectorAll('#mindLabels .lbl').length")
        check("mindscape shows life-area hubs", st >= 4, str(st))
        page.screenshot(path=str(Path(__file__).parent.parent / "docs" / "screenshots" / "mindscape.png"))
        page.click("#mindClose"); page.wait_for_timeout(500)
        check("mindscape closes", page.locator("#mind").is_hidden())

        # ---- settings + backup round trip
        page.click("#btnSettings"); page.wait_for_timeout(600)
        check("Claude option is disabled outside claude.ai", page.is_disabled("input[name=an][value=claude]"))
        page.click("#settings [data-close]"); page.wait_for_timeout(500)

        # ---- smooth motion: step the scene at 60 fps through two gusts and look for jumps
        page.evaluate("window.__cj.room.hold(true)")
        samples = page.evaluate("""() => { const r = window.__cj.room, out = []; r.gust(r.time + 0.5); r.gust(r.time + 7);
            for (let i = 0; i < 60 * 14; i++) { r.step(1 / 60, 60); out.push(r.probe()); } return out; }""")
        def maxstep(key):
            vals = [s[key] for s in samples]
            return max(abs(a - b) for a, b in zip(vals, vals[1:]))
        def qstep():
            q = [s["plant"] for s in samples]
            ang = [2 * math.acos(min(1, abs(sum(x * y for x, y in zip(a, b))))) for a, b in zip(q, q[1:])]
            return max(ang)
        cs, cx, qs, ps = maxstep("curtain"), maxstep("curtainX"), maxstep("quote"), qstep()
        bad = any(math.isnan(s["curtain"]) for s in samples)
        check("no NaN in animated values", not bad)
        check("curtain moves smoothly (max 0.01 per frame)", cs < 0.01 and cx < 0.01, f"z {cs:.4f}, x {cx:.4f}")
        check("quote notes flutter smoothly (max 0.005 per frame)", qs < 0.005, f"{qs:.5f}")
        check("plant sways smoothly (max 0.03 rad per frame)", ps < 0.03, f"{ps:.4f} rad")
        windy = max(abs(s["curtainX"] - samples[0]["curtainX"]) for s in samples)
        check("the wind really moves the curtain", windy > 0.02, f"{windy:.3f}")
        still = max(abs(s["tilt"]) for s in samples)
        check("the jar stays upright when nothing is happening", still < 1e-9)
        page.evaluate("window.__cj.room.hold(false)")

        check("no console errors on desktop", not errs, " | ".join(errs[:5]))
        b.close()

        # ---- phone
        b, ctx = launch(p, 390, 844, mobile=True)
        errs2 = []
        page = open_app(ctx, base, errs2)
        sw = page.evaluate("document.documentElement.scrollWidth")
        check("phone: nothing wider than the screen", sw <= 390, str(sw))
        fab = page.locator("#newBtn").bounding_box()
        check("phone: New journal button fully on screen", fab["x"] >= 0 and fab["x"] + fab["width"] <= 390 and fab["y"] + fab["height"] <= 844)
        page.click("#newBtn"); page.wait_for_timeout(1500)
        pb = page.locator("#paper").bounding_box(); db_ = page.locator("#dropBtn").bounding_box()
        check("phone: note and buttons fit on screen", pb["x"] >= 0 and pb["x"] + pb["width"] <= 390 and db_["y"] + db_["height"] <= 844, f"paper {pb}, button {db_}")
        targets = page.evaluate("[...document.querySelectorAll('.swatches button, #dropBtn, #cancelEd')].map(b=>Math.min(b.offsetWidth,b.offsetHeight))")
        check("phone: touch targets >= 44px", min(targets) >= 44, str(targets))
        page.screenshot(path=str(Path(__file__).parent.parent / "docs" / "screenshots" / "phone-editor.png"))
        page.click("#cancelEd"); page.wait_for_timeout(1200)
        exits(page, "phone, empty jar")
        an = page.evaluate("window.__cj.room.anchors()")
        page.mouse.click(an["pad"]["x"], an["pad"]["y"]); page.wait_for_timeout(1500)
        check("phone: tapping the sticky pad on the desk opens a new note", page.locator("#editor").is_visible())
        page.click("#cancelEd"); page.wait_for_timeout(1200)
        page.mouse.click(an["jar"]["x"], an["jar"]["y"]); page.wait_for_timeout(900)
        check("phone: tapping the jar opens the review panel", page.locator("#review").is_visible())
        page.click("#review [data-close]"); page.wait_for_timeout(700)
        q = an["quotes"][1]
        page.mouse.click(q["x"], q["y"]); page.wait_for_timeout(600)
        check("phone: tapping a wall quote shows it big", page.locator("#one .quote").is_visible(), page.inner_text("#one") if page.locator("#one").is_visible() else "")
        page.mouse.click(30, 120); page.wait_for_timeout(400)
        check("phone: tapping again closes the quote", page.locator("#one").is_hidden())
        cam0 = page.evaluate("window.__cj.room.camera.position.x")
        page.mouse.move(300, 500); page.mouse.down(); page.mouse.move(120, 500, steps=8); page.mouse.up(); page.wait_for_timeout(1200)
        cam1 = page.evaluate("window.__cj.room.camera.position.x")
        check("phone: dragging pans the room", abs(cam1 - cam0) > 0.2, f"{cam0:.2f} -> {cam1:.2f}")
        page.evaluate("window.__cj.addSamples()"); page.wait_for_timeout(600)
        exits(page, "phone, with notes")
        page.evaluate("window.__cj.openYear()")
        page.wait_for_function("!document.getElementById('spread').hidden", timeout=90000); page.wait_for_timeout(800)
        check("phone: year review fits the screen width", page.evaluate("document.getElementById('spGrid').scrollWidth <= innerWidth"))
        page.click("#spClose"); page.wait_for_function("document.getElementById('spread').hidden", timeout=30000)
        page.wait_for_function("!window.__cj.room.probe().lidOut", timeout=120000)
        check("phone: after the year review the lid is back on", not page.evaluate("window.__cj.room.probe().lidOut"))
        check("no console errors on phone", not errs2, " | ".join(errs2[:5]))
        b.close()

        b, ctx = launch(p, 360, 560, mobile=True)
        errs3 = []
        page = open_app(ctx, base, errs3)
        page.click("#newBtn"); page.wait_for_timeout(1500)
        page.locator("#dropBtn").scroll_into_view_if_needed(); page.wait_for_timeout(300)
        bb = page.locator("#dropBtn").bounding_box(); pb = page.locator("#paper").bounding_box()
        check("short phone: editor scrolls so every part can be reached", bb["y"] >= 0 and bb["y"] + bb["height"] <= 560 and pb["width"] >= 200, f"button {bb}, paper {pb['width']:.0f}px")
        check("no console errors on short phone", not errs3, " | ".join(errs3[:5]))
        b.close()

    passed = sum(1 for r in RESULTS if r[1])
    print(f"\n{passed} / {len(RESULTS)} passed")
    sys.exit(0 if passed == len(RESULTS) else 1)


if __name__ == "__main__":
    main()
