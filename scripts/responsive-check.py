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
SCREENSHOT_390_CLOSED = WORKSPACE_DIR / "toolbar-mobile-closed.png"
SCREENSHOT_390_OPEN = WORKSPACE_DIR / "toolbar-mobile-open.png"
SCREENSHOT_768 = WORKSPACE_DIR / "responsive-768.png"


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
    toggle = page.evaluate(
        """() => ({
          ariaExpanded: document.getElementById('panel-toggle').getAttribute('aria-expanded'),
          panelDisplay: getComputedStyle(document.getElementById('panel')).display,
          panelVisible: document.getElementById('panel').offsetParent !== null || getComputedStyle(document.getElementById('panel')).display !== 'none',
          toolbarLabelDisplay: (() => { const s = document.querySelector('.toolbar-label'); return s ? getComputedStyle(s).display : null; })(),
          toolbarButtonCount: document.querySelectorAll('#toolbar button').length,
        })"""
    )
    page.screenshot(path=str(screenshot))
    return {
        "viewport": viewport,
        "panelBox": panel_box,
        "canvasBox": canvas_box,
        "toolbarBox": toolbar_box,
        "toggleAriaExpanded": toggle["ariaExpanded"],
        "panelDisplay": toggle["panelDisplay"],
        "panelVisible": panel_box is not None and toggle["panelDisplay"] != "none",
        "toolbarLabelDisplay": toggle["toolbarLabelDisplay"],
        "toolbarButtonCount": toggle["toolbarButtonCount"],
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
            before = measure(page, SCREENSHOT_390_OPEN, errors, {"width": 390, "height": 844})
            results["390x844-before-toggle"] = before
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            closed = measure(page, SCREENSHOT_390_CLOSED, errors, {"width": 390, "height": 844})
            closed["canvasWidthBeforeToggle"] = (before["canvasBox"] or {}).get("width")
            results["390x844-closed"] = closed
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            results["390x844-open"] = measure(page, SCREENSHOT_390_OPEN, errors, {"width": 390, "height": 844})
            page.close()

            page, errors = load_page(browser, port, 768, 1024)
            results["768x1024"] = measure(page, SCREENSHOT_768, errors, {"width": 768, "height": 1024})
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
    mobile_toolbar = (results.get("390x844-closed", {}).get("toolbarBox") or {})
    mobile_toolbar_bottom = (mobile_toolbar.get("y") or 0) + (mobile_toolbar.get("height") or 0)
    if abs(mobile_toolbar_bottom - (844 - 12)) > 2:
        failures.append(f"390 toolbar not at bottom 12px {mobile_toolbar} bottom={mobile_toolbar_bottom}")
    closed = results.get("390x844-closed", {})
    if closed.get("panelBox") is not None or closed.get("panelDisplay") != "none":
        failures.append(f"390 closed panel not hidden {closed}")
    closed_canvas = closed.get("canvasBox") or {}
    if abs((closed_canvas.get("width") or 0) - 390) > 1:
        failures.append(f"390 closed canvas width != viewport width {closed_canvas}")
    if closed.get("canvasWidthBeforeToggle") is not None and closed_canvas.get("width") is not None:
        if abs(closed_canvas["width"] - closed["canvasWidthBeforeToggle"]) > 1:
            failures.append(f"390 canvas width changed on toggle {closed['canvasWidthBeforeToggle']} -> {closed_canvas.get('width')}")
    opened = results.get("390x844-open", {})
    opened_panel = opened.get("panelBox") or {}
    if not opened.get("panelVisible"):
        failures.append(f"390 open panel not visible {opened}")
    if (opened_panel.get("width") or 9999) > 366:
        failures.append(f"390 open panel width > 366 {opened_panel}")
    if (opened_panel.get("height") or 9999) > 0.75 * 844:
        failures.append(f"390 open panel height > 0.75*844 {opened_panel}")
    tablet = results.get("768x1024", {})
    tablet_panel = tablet.get("panelBox") or {}
    if not tablet.get("panelVisible"):
        failures.append(f"768 panel not visible {tablet}")
    if (tablet_panel.get("width") or 9999) > 342:
        failures.append(f"768 panel width > 340 plus tolerance {tablet_panel}")

    if desktop.get("toolbarLabelDisplay") != "none":
        failures.append(f"1280 toolbar labels not hidden {desktop.get('toolbarLabelDisplay')}")
    if desktop.get("toolbarButtonCount") != 7:
        failures.append(f"1280 toolbar button count {desktop.get('toolbarButtonCount')}")
    for key in ("390x844-closed", "390x844-open"):
        entry = results.get(key, {})
        if entry.get("toolbarLabelDisplay") != "block":
            failures.append(f"{key} toolbar labels not shown {entry.get('toolbarLabelDisplay')}")
        entry_box = entry.get("toolbarBox") or {}
        entry_bottom = (entry_box.get("y") or 0) + (entry_box.get("height") or 0)
        if entry_bottom > 844:
            failures.append(f"{key} toolbar bottom below viewport {entry_box} bottom={entry_bottom}")

    print(json.dumps({"viewports": results, "failures": failures}))
    assert not failures, failures
    for key, entry in results.items():
        assert not entry["consoleErrors"], f"console errors in {key} {entry['consoleErrors']}"


if __name__ == "__main__":
    main()
