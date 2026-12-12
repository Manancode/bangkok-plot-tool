#!/usr/bin/env python3
import functools
import json
import socket
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

APP_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = APP_DIR.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SCREENSHOT_1280 = WORKSPACE_DIR / "toolbar-desktop.png"
SCREENSHOT_390_CLOSED = WORKSPACE_DIR / "responsive-390-closed.png"
CONTROLS_MOBILE_SCREENSHOT = WORKSPACE_DIR / "controls-390.png"
SCREENSHOT_390_RECLOSED = WORKSPACE_DIR / "toolbar-mobile-closed.png"
SCREENSHOT_390_OPEN = WORKSPACE_DIR / "toolbar-mobile-open.png"
SCREENSHOT_768 = WORKSPACE_DIR / "responsive-768.png"
DRAW_CLIP_390_SCREENSHOT = WORKSPACE_DIR / "draw-clip-390.png"
DRAW_CLIP_768_SCREENSHOT = WORKSPACE_DIR / "draw-clip-768.png"
SCREENSHOT_320 = WORKSPACE_DIR / "responsive-320.png"
SCREENSHOT_375 = WORKSPACE_DIR / "responsive-375.png"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def load_page(browser, port, width, height):
    console_errors = []
    page = browser.new_page(viewport={"width": width, "height": height})

    def on_console(message):
        if message.type == "error":
            console_errors.append(message.text)

    def on_page_error(error):
        console_errors.append(str(error))

    page.on("console", on_console)
    page.on("pageerror", on_page_error)
    page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("window.__shellMap", timeout=60000)
    page.wait_for_function("window.__shellReady === true", timeout=60000)
    page.wait_for_function(
        "Array.isArray(window.__timingRows) && window.__timingRows.length === 3",
        timeout=60000,
    )
    try:
        page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=15000)
    except PlaywrightTimeoutError:
        pass
    return page, console_errors


def measure(page, screenshot, console_errors, viewport):
    panel_box = page.locator("#panel").bounding_box()
    canvas_box = page.locator("#map canvas").first.bounding_box()
    toolbar_box = page.locator("#toolbar").bounding_box()
    centre_box = page.locator("#centre-point").bounding_box()
    try:
        nav_box = page.locator(".maplibregl-ctrl-group:has(.maplibregl-ctrl-compass)").first.bounding_box(timeout=3000)
    except Exception:
        nav_box = None
    toggle = page.evaluate(
        """() => ({
          ariaExpanded: document.getElementById('panel-toggle').getAttribute('aria-expanded'),
          panelDisplay: getComputedStyle(document.getElementById('panel')).display,
          panelVisible: document.getElementById('panel').offsetParent !== null || getComputedStyle(document.getElementById('panel')).display !== 'none',
          toolbarLabelDisplay: (() => { const s = document.querySelector('.toolbar-label'); return s ? getComputedStyle(s).display : null; })(),
          toolbarButtonCount: document.querySelectorAll('#toolbar button').length,
          hintDisplay: (() => { const h = document.getElementById('map-hint'); return h ? getComputedStyle(h).display : null; })(),
          hintHidden: (() => { const h = document.getElementById('map-hint'); return h ? h.hidden : null; })(),
          hintDesktopDisplay: (() => { const s = document.querySelector('.map-hint-desktop'); return s ? getComputedStyle(s).display : null; })(),
          hintMobileDisplay: (() => { const s = document.querySelector('.map-hint-mobile'); return s ? getComputedStyle(s).display : null; })(),
          hintMobileText: (() => { const s = document.querySelector('.map-hint-mobile'); return s ? s.textContent : null; })(),
          hintDesktopText: (() => { const s = document.querySelector('.map-hint-desktop'); return s ? s.textContent : null; })(),
          centrePointHidden: (() => { const b = document.getElementById('centre-point'); return b ? b.hidden : null; })(),
          centrePointDisplay: (() => { const b = document.getElementById('centre-point'); return b ? getComputedStyle(b).display : null; })(),
          centreCrosshairHidden: (() => { const c = document.getElementById('centre-crosshair'); return c ? c.hidden : null; })(),
          centreLabelDisplay: (() => { const s = document.querySelector('#centre-point .toolbar-label'); return s ? getComputedStyle(s).display : null; })(),
          drawMode: window.__shellState ? window.__shellState().drawMode : null,
          navInTopRight: (() => { const c = document.querySelector('.maplibregl-ctrl-top-right'); return c ? Array.from(c.querySelectorAll('.maplibregl-ctrl-group')).some((g) => g.querySelector('.maplibregl-ctrl-compass')) : false; })(),
          navInBottomRight: (() => { const c = document.querySelector('.maplibregl-ctrl-bottom-right'); return c ? Array.from(c.querySelectorAll('.maplibregl-ctrl-group')).some((g) => g.querySelector('.maplibregl-ctrl-compass')) : false; })(),
        })"""
    )
    page.screenshot(path=str(screenshot))
    return {
        "viewport": viewport,
        "panelBox": panel_box,
        "canvasBox": canvas_box,
        "toolbarBox": toolbar_box,
        "centrePointBox": centre_box,
        "toggleAriaExpanded": toggle["ariaExpanded"],
        "panelDisplay": toggle["panelDisplay"],
        "panelVisible": panel_box is not None and toggle["panelDisplay"] != "none",
        "toolbarLabelDisplay": toggle["toolbarLabelDisplay"],
        "toolbarButtonCount": toggle["toolbarButtonCount"],
        "hintDisplay": toggle["hintDisplay"],
        "hintHidden": toggle["hintHidden"],
        "hintDesktopDisplay": toggle["hintDesktopDisplay"],
        "hintMobileDisplay": toggle["hintMobileDisplay"],
        "hintMobileText": toggle["hintMobileText"],
        "hintDesktopText": toggle["hintDesktopText"],
        "centrePointHidden": toggle["centrePointHidden"],
        "centrePointDisplay": toggle["centrePointDisplay"],
        "centreCrosshairHidden": toggle["centreCrosshairHidden"],
        "centreLabelDisplay": toggle["centreLabelDisplay"],
        "drawMode": toggle["drawMode"],
        "navBox": nav_box,
        "navInTopRight": toggle["navInTopRight"],
        "navInBottomRight": toggle["navInBottomRight"],
        "screenshot": str(screenshot),
        "consoleErrors": list(console_errors),
    }


def main():
    port = free_port()
    handler = functools.partial(QuietHandler, directory=str(APP_DIR))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    results = {}
    failures = []
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                executable_path=CHROME,
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                    "--enable-unsafe-swiftshader",
                    "--use-angle=swiftshader",
                ],
            )
            page, errors = load_page(browser, port, 1280, 800)
            results["1280x800"] = measure(page, SCREENSHOT_1280, errors, {"width": 1280, "height": 800})
            page.close()

            page, errors = load_page(browser, port, 390, 844)
            initial = measure(page, SCREENSHOT_390_CLOSED, errors, {"width": 390, "height": 844})
            page.screenshot(path=str(DRAW_CLIP_390_SCREENSHOT))
            initial["drawClipScreenshot"] = str(DRAW_CLIP_390_SCREENSHOT)
            page.screenshot(path=str(CONTROLS_MOBILE_SCREENSHOT))
            initial["screenshot"] = str(SCREENSHOT_390_CLOSED)
            initial["controlsScreenshot"] = str(CONTROLS_MOBILE_SCREENSHOT)
            results["390x844-initial-closed"] = initial
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            opened = measure(page, SCREENSHOT_390_OPEN, errors, {"width": 390, "height": 844})
            opened["canvasWidthBeforeToggle"] = (initial["canvasBox"] or {}).get("width")
            results["390x844-open"] = opened
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            results["390x844-closed-again"] = measure(page, SCREENSHOT_390_RECLOSED, errors, {"width": 390, "height": 844})
            page.locator("#tool-draw").click()
            page.wait_for_timeout(350)
            results["390x844-draw"] = measure(page, WORKSPACE_DIR / "responsive-390-draw.png", errors, {"width": 390, "height": 844})
            page.close()

            page, errors = load_page(browser, port, 375, 667)
            initial375 = measure(page, SCREENSHOT_375, errors, {"width": 375, "height": 667})
            results["375x667-initial-closed"] = initial375
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            opened375 = measure(page, WORKSPACE_DIR / "responsive-375-open.png", errors, {"width": 375, "height": 667})
            opened375["canvasWidthBeforeToggle"] = (initial375["canvasBox"] or {}).get("width")
            results["375x667-open"] = opened375
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            results["375x667-closed-again"] = measure(page, WORKSPACE_DIR / "responsive-375-closed-again.png", errors, {"width": 375, "height": 667})
            page.close()

            page, errors = load_page(browser, port, 320, 700)
            initial320 = measure(page, SCREENSHOT_320, errors, {"width": 320, "height": 700})
            results["320x700-initial-closed"] = initial320
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            results["320x700-open"] = measure(page, WORKSPACE_DIR / "responsive-320-open.png", errors, {"width": 320, "height": 700})
            page.locator("#tool-draw").click()
            page.wait_for_timeout(350)
            results["320x700-draw"] = measure(page, WORKSPACE_DIR / "responsive-320-draw.png", errors, {"width": 320, "height": 700})
            page.close()

            page, errors = load_page(browser, port, 768, 1024)
            tablet = measure(page, SCREENSHOT_768, errors, {"width": 768, "height": 1024})
            page.screenshot(path=str(DRAW_CLIP_768_SCREENSHOT))
            tablet["drawClipScreenshot"] = str(DRAW_CLIP_768_SCREENSHOT)
            results["768x1024"] = tablet
            page.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

    desktop = results.get("1280x800", {})
    if not desktop.get("panelVisible"):
        failures.append(f"1280 panel not visible by default {desktop}")
    desktop_toolbar = desktop.get("toolbarBox") or {}
    if abs((desktop_toolbar.get("y") or 9999) - 12) > 2:
        failures.append(f"1280 toolbar not at top 12px {desktop_toolbar}")
    mobile_toolbar = (results.get("390x844-initial-closed", {}).get("toolbarBox") or {})
    mobile_toolbar_bottom = (mobile_toolbar.get("y") or 0) + (mobile_toolbar.get("height") or 0)
    if abs(mobile_toolbar_bottom - (844 - 12)) > 2:
        failures.append(f"390 toolbar not at bottom 12px {mobile_toolbar} bottom={mobile_toolbar_bottom}")
    initial = results.get("390x844-initial-closed", {})
    if initial.get("panelBox") is not None or initial.get("panelDisplay") != "none":
        failures.append(f"390 panel not closed by default at load {initial}")
    if initial.get("toggleAriaExpanded") != "false":
        failures.append(f"390 panel-toggle aria-expanded not false by default {initial.get('toggleAriaExpanded')}")
    initial_canvas = initial.get("canvasBox") or {}
    if abs((initial_canvas.get("width") or 0) - 390) > 1:
        failures.append(f"390 initial canvas width != viewport width {initial_canvas}")
    if initial.get("hintDisplay") != "none":
        failures.append(f"390 hint chip not hidden on mobile {initial}")
    if initial.get("hintMobileDisplay") is not None or initial.get("hintMobileText") is not None:
        failures.append(f"390 mobile hint span still present {initial}")
    if desktop.get("hintDisplay") == "none" or desktop.get("hintHidden"):
        failures.append(f"1280 hint chip not visible at load {desktop}")
    if desktop.get("hintMobileDisplay") is not None or desktop.get("hintMobileText") is not None:
        failures.append(f"1280 mobile hint span still present {desktop.get('hintMobileDisplay')}")
    if "Right-drag or Ctrl-drag rotate" not in (desktop.get("hintDesktopText") or ""):
        failures.append(f"1280 desktop hint text wrong {desktop.get('hintDesktopText')}")
    if not desktop.get("navInBottomRight") or desktop.get("navInTopRight"):
        failures.append(f"1280 navigation control not in bottom-right {desktop}")
    for label, key, width, height in (("390", "390x844-initial-closed", 390, 844), ("375", "375x667-initial-closed", 375, 667), ("320", "320x700-initial-closed", 320, 700)):
        entry = results.get(key, {})
        if entry.get("panelBox") is not None or entry.get("panelDisplay") != "none":
            failures.append(f"{label} panel not closed by default at load {entry}")
        if entry.get("toggleAriaExpanded") != "false":
            failures.append(f"{label} panel-toggle aria-expanded not false by default {entry.get('toggleAriaExpanded')}")
        if not entry.get("navInTopRight") or entry.get("navInBottomRight"):
            failures.append(f"{label} navigation control not in top-right {entry}")
        if entry.get("hintDisplay") != "none":
            failures.append(f"{label} hint chip not hidden on mobile {entry}")
        entry_canvas = entry.get("canvasBox") or {}
        if abs((entry_canvas.get("width") or 0) - width) > 1:
            failures.append(f"{label} initial canvas width != viewport width {entry_canvas}")
        entry_toolbar = entry.get("toolbarBox")
        if not entry_toolbar or any(entry_toolbar.get(box_key) is None for box_key in ("x", "y", "width", "height")) or entry_toolbar["x"] < -0.5 or entry_toolbar["x"] + entry_toolbar["width"] > width + 0.5 or entry_toolbar["y"] < -0.5 or entry_toolbar["y"] + entry_toolbar["height"] > height + 0.5:
            failures.append(f"{label} toolbar box outside viewport at load {entry_toolbar}")
        entry_nav = entry.get("navBox")
        if entry_toolbar and entry_nav and all(entry_nav.get(box_key) is not None for box_key in ("x", "y", "width", "height")):
            intersects = entry_toolbar["x"] < entry_nav["x"] + entry_nav["width"] and entry_toolbar["x"] + entry_toolbar["width"] > entry_nav["x"] and entry_toolbar["y"] < entry_nav["y"] + entry_nav["height"] and entry_toolbar["y"] + entry_toolbar["height"] > entry_nav["y"]
            if intersects:
                failures.append(f"{label} toolbar intersects navigation control {entry_toolbar} nav={entry_nav}")
        elif not entry_nav:
            failures.append(f"{label} navigation control box missing {entry}")
    closed_again = results.get("390x844-closed-again", {})
    if closed_again.get("panelBox") is not None or closed_again.get("panelDisplay") != "none":
        failures.append(f"390 panel not hidden after second toggle {closed_again}")
    opened = results.get("390x844-open", {})
    opened_canvas = opened.get("canvasBox") or {}
    if opened.get("canvasWidthBeforeToggle") is not None and opened_canvas.get("width") is not None:
        if abs(opened_canvas["width"] - opened["canvasWidthBeforeToggle"]) > 1:
            failures.append(f"390 canvas width changed on toggle {opened['canvasWidthBeforeToggle']} -> {opened_canvas.get('width')}")
    opened_panel = opened.get("panelBox") or {}
    if not opened.get("panelVisible"):
        failures.append(f"390 open panel not visible {opened}")
    if (opened_panel.get("width") or 9999) > 366:
        failures.append(f"390 open panel width > 366 {opened_panel}")
    if (opened_panel.get("height") or 9999) > 0.75 * 844:
        failures.append(f"390 open panel height > 0.75*844 {opened_panel}")
    closed_again375 = results.get("375x667-closed-again", {})
    if closed_again375.get("panelBox") is not None or closed_again375.get("panelDisplay") != "none":
        failures.append(f"375 panel not hidden after second toggle {closed_again375}")
    opened375 = results.get("375x667-open", {})
    opened375_canvas = opened375.get("canvasBox") or {}
    if opened375.get("canvasWidthBeforeToggle") is not None and opened375_canvas.get("width") is not None:
        if abs(opened375_canvas["width"] - opened375["canvasWidthBeforeToggle"]) > 1:
            failures.append(f"375 canvas width changed on toggle {opened375['canvasWidthBeforeToggle']} -> {opened375_canvas.get('width')}")
    opened375_panel = opened375.get("panelBox") or {}
    if not opened375.get("panelVisible"):
        failures.append(f"375 open panel not visible {opened375}")
    if (opened375_panel.get("width") or 9999) > 351:
        failures.append(f"375 open panel width > 351 {opened375_panel}")
    if (opened375_panel.get("height") or 9999) > 0.75 * 667:
        failures.append(f"375 open panel height > 0.75*667 {opened375_panel}")
    if results.get("320x700-open", {}).get("panelVisible") is not True:
        failures.append(f"320 open panel not visible after toggle {results.get('320x700-open')}")
    tablet = results.get("768x1024", {})
    tablet_panel = tablet.get("panelBox") or {}
    if not tablet.get("panelVisible"):
        failures.append(f"768 panel not visible {tablet}")
    if (tablet_panel.get("width") or 9999) > 342:
        failures.append(f"768 panel width > 340 plus tolerance {tablet_panel}")

    if desktop.get("toolbarLabelDisplay") != "none":
        failures.append(f"1280 toolbar labels not hidden {desktop.get('toolbarLabelDisplay')}")
    if desktop.get("toolbarButtonCount") != 8:
        failures.append(f"1280 toolbar button count {desktop.get('toolbarButtonCount')}")
    for key in ("1280x800", "390x844-initial-closed", "390x844-open", "375x667-initial-closed", "375x667-open", "320x700-initial-closed", "320x700-open", "768x1024"):
        entry = results.get(key, {})
        if entry.get("centrePointHidden") is not True or entry.get("centreCrosshairHidden") is not True:
            failures.append(f"{key} centre-point or crosshair not hidden in move tool at load {entry}")
    draw_entry = results.get("390x844-draw", {})
    if draw_entry.get("centrePointHidden") is not False or draw_entry.get("centrePointDisplay") == "none":
        failures.append(f"390 draw centre-point not visible {draw_entry}")
    if draw_entry.get("centreCrosshairHidden") is not False:
        failures.append(f"390 draw centre crosshair not visible {draw_entry}")
    if draw_entry.get("centreLabelDisplay") != "block":
        failures.append(f"390 draw centre mobile label not shown {draw_entry.get('centreLabelDisplay')}")
    if draw_entry.get("drawMode") != "draw_polygon":
        failures.append(f"390 draw mode not draw_polygon {draw_entry}")
    draw390_box = draw_entry.get("toolbarBox")
    if not draw390_box:
        failures.append(f"390 draw toolbar box missing {draw_entry}")
    elif any(draw390_box.get(key) is None for key in ("x", "y", "width", "height")) or draw390_box["x"] < -0.5 or draw390_box["x"] + draw390_box["width"] > 390.5 or draw390_box["y"] < -0.5 or draw390_box["y"] + draw390_box["height"] > 844.5:
        failures.append(f"390 draw toolbar box outside viewport {draw390_box}")
    draw320 = results.get("320x700-draw", {})
    draw320_box = draw320.get("toolbarBox")
    if not draw320_box:
        failures.append(f"320 draw toolbar box missing {draw320}")
    elif any(draw320_box.get(key) is None for key in ("x", "y", "width", "height")) or draw320_box["x"] < -0.5 or draw320_box["x"] + draw320_box["width"] > 320.5 or draw320_box["y"] < -0.5 or draw320_box["y"] + draw320_box["height"] > 700.5:
        failures.append(f"320 draw toolbar box outside viewport {draw320_box}")
    for label, entry, width, height in (("390 draw", draw_entry, 390, 844), ("320 draw", draw320, 320, 700)):
        centre_box = entry.get("centrePointBox")
        if not centre_box:
            failures.append(f"{label} centre-point box missing {entry}")
        elif any(centre_box.get(key) is None for key in ("x", "y", "width", "height")) or centre_box["x"] < -0.5 or centre_box["x"] + centre_box["width"] > width + 0.5 or centre_box["y"] < -0.5 or centre_box["y"] + centre_box["height"] > height + 0.5:
            failures.append(f"{label} centre-point box outside viewport {centre_box}")
    if draw320.get("centrePointHidden") is not False or draw320.get("centrePointDisplay") == "none":
        failures.append(f"320 draw centre-point not visible {draw320}")
    if draw320.get("drawMode") != "draw_polygon":
        failures.append(f"320 draw mode not draw_polygon {draw320}")
    for key in ("390x844-initial-closed", "390x844-open"):
        entry = results.get(key, {})
        if entry.get("toolbarLabelDisplay") != "block":
            failures.append(f"{key} toolbar labels not shown {entry.get('toolbarLabelDisplay')}")
        entry_box = entry.get("toolbarBox") or {}
        entry_bottom = (entry_box.get("y") or 0) + (entry_box.get("height") or 0)
        if entry_bottom > 844:
            failures.append(f"{key} toolbar bottom below viewport {entry_box} bottom={entry_bottom}")
    for key, viewport_height in (("375x667-initial-closed", 667), ("375x667-open", 667), ("320x700-initial-closed", 700), ("320x700-open", 700)):
        entry = results.get(key, {})
        if entry.get("toolbarLabelDisplay") != "block":
            failures.append(f"{key} toolbar labels not shown {entry.get('toolbarLabelDisplay')}")
        entry_box = entry.get("toolbarBox") or {}
        entry_bottom = (entry_box.get("y") or 0) + (entry_box.get("height") or 0)
        if entry_bottom > viewport_height:
            failures.append(f"{key} toolbar bottom below viewport {entry_box} bottom={entry_bottom}")

    print(json.dumps({"viewports": results, "failures": failures}))
    assert not failures, failures
    for key, entry in results.items():
        assert not entry["consoleErrors"], f"console errors in {key} {entry['consoleErrors']}"


if __name__ == "__main__":
    main()
