#!/usr/bin/env python3
import functools
import json
import re
import socket
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

APP_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = APP_DIR.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TOOLBAR_DESKTOP_SCREENSHOT = WORKSPACE_DIR / "toolbar-desktop.png"
CONTROLS_DESKTOP_SCREENSHOT = WORKSPACE_DIR / "controls-1280.png"
TOOLBAR_MOBILE_CLOSED_SCREENSHOT = WORKSPACE_DIR / "toolbar-mobile-closed.png"
TOOLBAR_MOBILE_OPEN_SCREENSHOT = WORKSPACE_DIR / "toolbar-mobile-open.png"
DRAW_CLIP_1280_SCREENSHOT = WORKSPACE_DIR / "draw-clip-1280.png"
DRAW_SNAP_SCREENSHOT = WORKSPACE_DIR / "draw-snap-1280.png"
SCREENSHOT = APP_DIR / "law-demo.png"
NO_PLOT_SCREENSHOT = APP_DIR / "no-plot-slider.png"
BINDING_SCREENSHOT = APP_DIR / "binding-demo.png"
DESIGNS_SCREENSHOT = APP_DIR / "designs-demo.png"
SURROUNDINGS_LIVE_SCREENSHOT = APP_DIR / "surroundings-live.png"
SURROUNDINGS_FALLBACK_SCREENSHOT = APP_DIR / "surroundings-fallback.png"
POINTS = [
    [100.5644, 13.7556],
    [100.5656, 13.7556],
    [100.565, 13.7566],
]
POINTS_FALLBACK = [
    [100.5644, 13.7576],
    [100.5656, 13.7576],
    [100.565, 13.7586],
]
BOWTIE_POINTS = [
    [100.5644, 13.7556],
    [100.5656, 13.7566],
    [100.5656, 13.7556],
    [100.5644, 13.7566],
]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def parse_number(text):
    match = re.search(r"-?[0-9]+(?:\.[0-9]+)?", text or "")
    return float(match.group(0)) if match else None


def main():
    port = free_port()
    handler = functools.partial(QuietHandler, directory=str(APP_DIR))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    console_errors = []
    console_error_records = []
    summary = {}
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
            page = browser.new_page(viewport={"width": 1280, "height": 800})

            def on_console(message):
                if message.type == "error":
                    location = message.location or {}
                    console_errors.append(message.text)
                    console_error_records.append({"text": message.text, "url": location.get("url") or ""})

            def on_page_error(error):
                console_errors.append(str(error))
                console_error_records.append({"text": str(error), "url": ""})

            page.on("console", on_console)
            page.on("pageerror", on_page_error)
            page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__shellReady === true", timeout=30000)
            page.wait_for_function(
                "Array.isArray(window.__timingRows) && window.__timingRows.length === 3",
                timeout=30000,
            )
            try:
                page.wait_for_function("window.__styleLoaded !== null && window.__styleLoaded !== undefined", timeout=20000)
            except PlaywrightTimeoutError:
                pass
            try:
                page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=10000)
            except PlaywrightTimeoutError:
                pass

            toolbar_default_state = page.evaluate(
                """() => {
                  const moveBtn = document.getElementById('tool-move');
                  return {
                    moveActive: moveBtn.classList.contains('active'),
                    movePressed: moveBtn.getAttribute('aria-pressed'),
                    toolMode: window.__shellState ? window.__shellState().toolMode : null,
                    panelDisplay: getComputedStyle(document.getElementById('panel')).display,
                    removedPanelButtonsPresent: ['btn-draw', 'btn-close', 'btn-undo', 'btn-mark-front', 'btn-mark-rear', 'view-3d-button'].map((id) => document.getElementById(id)).filter(Boolean).map((elx) => elx.id),
                    toolbarButtonsPresent: ['tool-move', 'tool-draw', 'toolbar-close', 'toolbar-undo', 'tool-frontage', 'tool-rear', 'toolbar-3d'].every((id) => document.getElementById(id)),
                    centrePointPresent: Boolean(document.getElementById('centre-point')),
                    centrePointHiddenAtLoad: document.getElementById('centre-point') ? document.getElementById('centre-point').hidden : null,
                    centreCrosshairHiddenAtLoad: document.getElementById('centre-crosshair') ? document.getElementById('centre-crosshair').hidden : null,
                    drawModeAtLoad: window.__shellState ? window.__shellState().drawMode : null,
                    kernelAtLoad: window.__shellState ? window.__shellState().kernel : null,
                    stagedLoad: (() => {
                  const stepState = (id) => { const node = document.getElementById(id); return node ? node.dataset.state : null; };
                  const reasonState = (id) => { const node = document.getElementById(id); return node ? { text: node.textContent, hidden: node.hidden } : { text: null, hidden: null }; };
                  const stagedState = () => ({
                    steps: { draw: stepState('step-draw'), close: stepState('step-close'), frontage: stepState('step-frontage'), law: stepState('step-law') },
                    roadDisabled: document.getElementById('road-width').disabled,
                    probeDisabled: document.getElementById('probe-height').disabled,
                    openingsDisabled: document.getElementById('layer-openings').disabled,
                    aroundDisabled: document.getElementById('layer-around').disabled,
                    heightDisabled: document.getElementById('layer-height').disabled,
                    frontDisabled: document.getElementById('layer-front').disabled,
                    roadReason: reasonState('road-step-reason'),
                    probeReason: reasonState('probe-step-reason'),
                    sideGapsReason: reasonState('side-gaps-reason'),
                    heightReason: reasonState('height-step-reason'),
                  });
return stagedState(); })(),
                  };
                }"""
            )
            page.screenshot(path=str(TOOLBAR_DESKTOP_SCREENSHOT))
            page.screenshot(path=str(CONTROLS_DESKTOP_SCREENSHOT))

            def map_reading():
                return page.evaluate(
                    """() => ({
                      center: window.__shellMap.getCenter().toArray(),
                      zoom: window.__shellMap.getZoom(),
                      bearing: window.__shellMap.getBearing(),
                      pitch: window.__shellMap.getPitch(),
                    })"""
                )

            def hint_reading():
                return page.evaluate(
                    """() => {
                      const hint = document.getElementById('map-hint');
                      const desktop = document.querySelector('.map-hint-desktop');
                      const mobile = document.querySelector('.map-hint-mobile');
                      return {
                        hidden: hint ? hint.hidden : null,
                        display: hint ? getComputedStyle(hint).display : null,
                        desktopText: desktop ? desktop.textContent : null,
                        desktopDisplay: desktop ? getComputedStyle(desktop).display : null,
                        mobileText: mobile ? mobile.textContent : null,
                        mobileDisplay: mobile ? getComputedStyle(mobile).display : null,
                        pointerEvents: hint ? getComputedStyle(hint).pointerEvents : null,
                      };
                    }"""
                )

            def bearing_diff(before, after):
                return abs(((after - before + 540) % 360) - 180)

            cdp = page.context.new_cdp_session(page)
            controls_initial = map_reading()
            nav_at_load = page.evaluate(
                """() => ({
                  navigationControl: Boolean(document.querySelector('.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group')),
                  compass: Boolean(document.querySelector('.maplibregl-ctrl-compass')),
                  zoomIn: Boolean(document.querySelector('.maplibregl-ctrl-zoom-in')),
                  zoomOut: Boolean(document.querySelector('.maplibregl-ctrl-zoom-out')),
                })"""
            )
            hint_at_load = hint_reading()

            pan_before = [controls_initial["center"][0], controls_initial["center"][1]]
            page.mouse.move(640, 400)
            page.mouse.down()
            page.mouse.move(760, 400, steps=10)
            page.mouse.up()
            page.wait_for_timeout(500)
            after_pan = map_reading()
            pan_after = [after_pan["center"][0], after_pan["center"][1]]

            page.mouse.move(640, 400)
            zoom_before_wheel = after_pan["zoom"]
            page.mouse.wheel(0, -500)
            page.wait_for_timeout(700)
            zoom_after_wheel = map_reading()["zoom"]

            zoom_before_dblclick = map_reading()["zoom"]
            page.mouse.dblclick(640, 400)
            page.wait_for_timeout(900)
            zoom_after_playwright_dblclick = map_reading()["zoom"]
            dblclick_path = "playwright-dblclick"
            zoom_after_dblclick = zoom_after_playwright_dblclick
            if zoom_after_dblclick - zoom_before_dblclick < 0.2:
                for click_count in (1, 2):
                    cdp.send(
                        "Input.dispatchMouseEvent",
                        {
                            "type": "mousePressed",
                            "x": 640,
                            "y": 400,
                            "button": "left",
                            "clickCount": click_count,
                        },
                    )
                    cdp.send(
                        "Input.dispatchMouseEvent",
                        {
                            "type": "mouseReleased",
                            "x": 640,
                            "y": 400,
                            "button": "left",
                            "clickCount": click_count,
                        },
                    )
                page.wait_for_timeout(900)
                zoom_after_dblclick = map_reading()["zoom"]
                if zoom_after_dblclick - zoom_before_dblclick >= 0.2:
                    dblclick_path = "cdp-clickCount2"

            bearing_before_right_drag = map_reading()["bearing"]
            page.mouse.move(640, 400)
            page.mouse.down(button="right")
            page.mouse.move(790, 400, steps=12)
            page.mouse.up(button="right")
            page.wait_for_timeout(700)
            bearing_after_right_drag = map_reading()["bearing"]
            bearing_path = "right-drag"
            bearing_before_rotate = bearing_before_right_drag
            bearing_after_rotate = bearing_after_right_drag
            if bearing_diff(bearing_before_right_drag, bearing_after_right_drag) < 5:
                bearing_before_ctrl_drag = map_reading()["bearing"]
                page.keyboard.down("Control")
                page.mouse.move(640, 400)
                page.mouse.down()
                page.mouse.move(790, 400, steps=12)
                page.mouse.up()
                page.keyboard.up("Control")
                page.wait_for_timeout(700)
                bearing_after_ctrl_drag = map_reading()["bearing"]
                if bearing_diff(bearing_before_ctrl_drag, bearing_after_ctrl_drag) >= 5:
                    bearing_path = "ctrl-drag"
                    bearing_before_rotate = bearing_before_ctrl_drag
                    bearing_after_rotate = bearing_after_ctrl_drag

            pitch_before_touch = map_reading()["pitch"]
            cdp.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchStart",
                    "touchPoints": [
                        {"x": 640, "y": 350, "id": 1},
                        {"x": 640, "y": 450, "id": 2},
                    ],
                },
            )
            for step in range(1, 7):
                shift = 20 * step
                cdp.send(
                    "Input.dispatchTouchEvent",
                    {
                        "type": "touchMove",
                        "touchPoints": [
                            {"x": 640, "y": 350 - shift, "id": 1},
                            {"x": 640, "y": 450 - shift, "id": 2},
                        ],
                    },
                )
                page.wait_for_timeout(60)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            page.wait_for_timeout(700)
            pitch_after_touch = map_reading()["pitch"]

            page.evaluate("window.__shellMap.setPitch(30)")
            page.wait_for_timeout(400)
            compass_static_check = page.evaluate(
                """() => {
                  const compass = document.querySelector('.maplibregl-ctrl-compass');
                  const icon = compass ? compass.querySelector('.maplibregl-ctrl-icon') : null;
                  return {
                    pitchSetTo: window.__shellMap.getPitch(),
                    compassPresent: Boolean(compass),
                    iconTransform: icon ? icon.style.transform : null,
                  };
                }"""
            )
            page.evaluate("window.__shellMap.setPitch(0)")
            page.wait_for_timeout(300)

            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            bearing_before_draw_right_drag = map_reading()["bearing"]
            page.mouse.move(640, 400)
            page.mouse.down(button="right")
            page.mouse.move(790, 400, steps=12)
            page.mouse.up(button="right")
            page.wait_for_timeout(700)
            bearing_after_draw_right_drag = map_reading()["bearing"]
            page.locator("#tool-move").click()
            page.wait_for_timeout(300)

            controls_reading = {
                "initial": controls_initial,
                "navAtLoad": nav_at_load,
                "hintAtLoad": hint_at_load,
                "afterPan": after_pan,
                "zoomBeforeWheel": zoom_before_wheel,
                "zoomAfterWheel": zoom_after_wheel,
                "zoomBeforeDblclick": zoom_before_dblclick,
                "zoomAfterPlaywrightDblclick": zoom_after_playwright_dblclick,
                "zoomAfterDblclick": zoom_after_dblclick,
                "dblclickPath": dblclick_path,
                "bearingBeforeRightDrag": bearing_before_right_drag,
                "bearingAfterRightDrag": bearing_after_right_drag,
                "bearingPath": bearing_path,
                "bearingBeforeRotate": bearing_before_rotate,
                "bearingAfterRotate": bearing_after_rotate,
                "bearingDiffDeg": bearing_diff(bearing_before_rotate, bearing_after_rotate),
                "pitchBeforeTouch": pitch_before_touch,
                "pitchAfterTouch": pitch_after_touch,
                "pitchPath": "cdp-two-finger-touch",
                "pitchGestureSupported": (pitch_after_touch - pitch_before_touch) >= 5,
                "compassStaticCheckNotGesture": compass_static_check,
                "bearingBeforeDrawRightDrag": bearing_before_draw_right_drag,
                "bearingAfterDrawRightDrag": bearing_after_draw_right_drag,
                "bearingDiffDrawDeg": bearing_diff(bearing_before_draw_right_drag, bearing_after_draw_right_drag),
                "screenshot": str(CONTROLS_DESKTOP_SCREENSHOT),
            }
            print(json.dumps({"controlsReading": controls_reading}))
            page.reload(wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__shellReady === true", timeout=30000)
            page.wait_for_function(
                "Array.isArray(window.__timingRows) && window.__timingRows.length === 3",
                timeout=30000,
            )
            try:
                page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=10000)
            except PlaywrightTimeoutError:
                pass

            page.wait_for_timeout(250)
            no_plot_reading = page.evaluate(
                """() => ({
                  stateMessage: document.getElementById('state-message').textContent,
                  envelopeAreaText: document.getElementById('envelope-area').textContent,
                  bindingCutText: document.getElementById('binding-cut').textContent,
                  roadReadout: document.getElementById('road-width-readout').textContent,
                  surroundingsLabel: document.getElementById('surroundings-label').textContent,
                  contextState: window.__contextState || null,
                })"""
            )
            no_plot_staged = page.evaluate("""() => {
                  const stepState = (id) => { const node = document.getElementById(id); return node ? node.dataset.state : null; };
                  const reasonState = (id) => { const node = document.getElementById(id); return node ? { text: node.textContent, hidden: node.hidden } : { text: null, hidden: null }; };
                  const stagedState = () => ({
                    steps: { draw: stepState('step-draw'), close: stepState('step-close'), frontage: stepState('step-frontage'), law: stepState('step-law') },
                    roadDisabled: document.getElementById('road-width').disabled,
                    probeDisabled: document.getElementById('probe-height').disabled,
                    openingsDisabled: document.getElementById('layer-openings').disabled,
                    aroundDisabled: document.getElementById('layer-around').disabled,
                    heightDisabled: document.getElementById('layer-height').disabled,
                    frontDisabled: document.getElementById('layer-front').disabled,
                    roadReason: reasonState('road-step-reason'),
                    probeReason: reasonState('probe-step-reason'),
                    sideGapsReason: reasonState('side-gaps-reason'),
                    heightReason: reasonState('height-step-reason'),
                  });
 return stagedState(); }""")
            page.screenshot(path=str(NO_PLOT_SCREENSHOT))

            screen_points = page.evaluate(
                """(pts) => {
                  const map = window.__shellMap;
                  const rect = document.getElementById('map').getBoundingClientRect();
                  return pts.map((p) => {
                    const s = map.project(p);
                    return [s.x + rect.left, s.y + rect.top];
                  });
                }""",
                POINTS,
            )
            page.locator("#tool-draw").click()
            page.wait_for_timeout(150)
            hint_in_draw = hint_reading()
            zoom_before_draw_dblclick = page.evaluate("window.__shellMap.getZoom()")
            page.mouse.dblclick(640, 400)
            page.wait_for_timeout(700)
            zoom_after_draw_dblclick = page.evaluate("window.__shellMap.getZoom()")
            page.locator("#toolbar-undo").click()
            page.wait_for_timeout(200)
            page.locator("#toolbar-undo").click()
            page.wait_for_timeout(200)
            ring_length_after_guard_undo = page.evaluate("window.__shellState().ring.length")
            page.locator("#tool-move").click()
            page.wait_for_timeout(150)
            hint_in_move_again = hint_reading()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(250)
            centre_pass_reading_early = page.evaluate(
                """() => ({
                  drawMode: window.__shellState().drawMode,
                  centreHidden: document.getElementById('centre-point').hidden,
                  crosshairHidden: document.getElementById('centre-crosshair').hidden,
                  centreTooltip: document.getElementById('centre-point').getAttribute('title'),
                })"""
            )
            for x, y in screen_points[:2]:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            centre_before_click = page.evaluate("window.__shellMap.getCenter().toArray()")
            ring_before_centre = page.evaluate("window.__shellState().ring")
            page.locator("#centre-point").click()
            page.wait_for_timeout(350)
            ring_after_centre = page.evaluate("window.__shellState().ring")
            centre_added = ring_after_centre[-1] if len(ring_after_centre) > len(ring_before_centre) else None
            centre_point_reading = {
                "early": centre_pass_reading_early,
                "centreBefore": centre_before_click,
                "ringBeforeCount": len(ring_before_centre),
                "ringAfterCount": len(ring_after_centre),
                "addedPoint": centre_added,
                "lngDeltaDeg": abs(centre_added[0] - centre_before_click[0]) if centre_added else None,
                "latDeltaDeg": abs(centre_added[1] - centre_before_click[1]) if centre_added else None,
            }
            for _ in range(3):
                page.locator("#toolbar-undo").click()
                page.wait_for_timeout(200)
            ring_after_centre_undo = page.evaluate("window.__shellState().ring.length")
            centre_point_reading["ringAfterUndoCount"] = ring_after_centre_undo
            for x, y in screen_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            staged_at_three = page.evaluate("""() => {
                  const stepState = (id) => { const node = document.getElementById(id); return node ? node.dataset.state : null; };
                  const reasonState = (id) => { const node = document.getElementById(id); return node ? { text: node.textContent, hidden: node.hidden } : { text: null, hidden: null }; };
                  const stagedState = () => ({
                    steps: { draw: stepState('step-draw'), close: stepState('step-close'), frontage: stepState('step-frontage'), law: stepState('step-law') },
                    roadDisabled: document.getElementById('road-width').disabled,
                    probeDisabled: document.getElementById('probe-height').disabled,
                    openingsDisabled: document.getElementById('layer-openings').disabled,
                    aroundDisabled: document.getElementById('layer-around').disabled,
                    heightDisabled: document.getElementById('layer-height').disabled,
                    frontDisabled: document.getElementById('layer-front').disabled,
                    roadReason: reasonState('road-step-reason'),
                    probeReason: reasonState('probe-step-reason'),
                    sideGapsReason: reasonState('side-gaps-reason'),
                    heightReason: reasonState('height-step-reason'),
                  });
 return stagedState(); }""")
            first_snap_x, first_snap_y = screen_points[0]
            page.mouse.move(first_snap_x + 8, first_snap_y)
            page.wait_for_timeout(300)
            snap_in_reading = page.evaluate("""() => {
                  const sourceCount = (id) => { const source = window.__shellMap.getSource(id); if (!source) return null; const data = source._data || (source.serialize ? source.serialize().data : null); return data && Array.isArray(data.features) ? data.features.length : null; };
                  const state = window.__shellState();
                  const canvas = window.__shellMap.getCanvas();
                  const button = document.getElementById('toolbar-close');
                  return { snapArmed: state.snapArmed, snapInRange: state.snapInRange, snapRadiusPx: state.snapRadiusPx, ringLen: state.ring.length, closed: state.closed, previewCount: sourceCount('snap-preview'), highlightCount: sourceCount('snap-highlight'), cursor: canvas ? canvas.style.cursor : null, closeHidden: button ? button.hidden : null, closeText: button ? button.textContent.trim() : null };
}""")
            page.screenshot(path=str(DRAW_SNAP_SCREENSHOT))
            page.mouse.move(first_snap_x + 60, first_snap_y)
            page.wait_for_timeout(300)
            snap_out_reading = page.evaluate("""() => {
                  const sourceCount = (id) => { const source = window.__shellMap.getSource(id); if (!source) return null; const data = source._data || (source.serialize ? source.serialize().data : null); return data && Array.isArray(data.features) ? data.features.length : null; };
                  const state = window.__shellState();
                  const canvas = window.__shellMap.getCanvas();
                  const button = document.getElementById('toolbar-close');
                  return { snapArmed: state.snapArmed, snapInRange: state.snapInRange, snapRadiusPx: state.snapRadiusPx, ringLen: state.ring.length, closed: state.closed, previewCount: sourceCount('snap-preview'), highlightCount: sourceCount('snap-highlight'), cursor: canvas ? canvas.style.cursor : null, closeHidden: button ? button.hidden : null, closeText: button ? button.textContent.trim() : null };
}""")
            page.mouse.move(first_snap_x + 8, first_snap_y)
            page.wait_for_timeout(300)
            page.mouse.click(first_snap_x + 5, first_snap_y)
            page.wait_for_timeout(600)
            closed = page.evaluate("window.__shellState ? window.__shellState().closed : false")
            snap_closed_reading = page.evaluate("""() => {
                  const sourceCount = (id) => { const source = window.__shellMap.getSource(id); if (!source) return null; const data = source._data || (source.serialize ? source.serialize().data : null); return data && Array.isArray(data.features) ? data.features.length : null; };
                  const state = window.__shellState();
                  const canvas = window.__shellMap.getCanvas();
                  const button = document.getElementById('toolbar-close');
                  return { snapArmed: state.snapArmed, snapInRange: state.snapInRange, snapRadiusPx: state.snapRadiusPx, ringLen: state.ring.length, closed: state.closed, previewCount: sourceCount('snap-preview'), highlightCount: sourceCount('snap-highlight'), cursor: canvas ? canvas.style.cursor : null, closeHidden: button ? button.hidden : null, closeText: button ? button.textContent.trim() : null };
}""")
            staged_after_close = page.evaluate("""() => {
                  const stepState = (id) => { const node = document.getElementById(id); return node ? node.dataset.state : null; };
                  const reasonState = (id) => { const node = document.getElementById(id); return node ? { text: node.textContent, hidden: node.hidden } : { text: null, hidden: null }; };
                  const stagedState = () => ({
                    steps: { draw: stepState('step-draw'), close: stepState('step-close'), frontage: stepState('step-frontage'), law: stepState('step-law') },
                    roadDisabled: document.getElementById('road-width').disabled,
                    probeDisabled: document.getElementById('probe-height').disabled,
                    openingsDisabled: document.getElementById('layer-openings').disabled,
                    aroundDisabled: document.getElementById('layer-around').disabled,
                    heightDisabled: document.getElementById('layer-height').disabled,
                    frontDisabled: document.getElementById('layer-front').disabled,
                    roadReason: reasonState('road-step-reason'),
                    probeReason: reasonState('probe-step-reason'),
                    sideGapsReason: reasonState('side-gaps-reason'),
                    heightReason: reasonState('height-step-reason'),
                  });
 return stagedState(); }""")
            envelope_after_close_text = page.evaluate("document.getElementById('envelope-area').textContent")
            page.locator("#tool-draw").click()
            page.wait_for_timeout(350)
            draw_clip_reading = page.evaluate(
                """() => ({
                  toolMode: window.__shellState().toolMode,
                  drawMode: window.__shellState().drawMode,
                  centreHidden: document.getElementById('centre-point').hidden,
                  crosshairHidden: document.getElementById('centre-crosshair').hidden,
                  envelopeAreaText: document.getElementById('envelope-area').textContent,
                  kernel: window.__shellState().kernel,
                })"""
            )
            page.screenshot(path=str(DRAW_CLIP_1280_SCREENSHOT))

            page.locator("#tool-frontage").click()
            page.wait_for_timeout(150)
            south_mid_x = (screen_points[0][0] + screen_points[1][0]) / 2
            south_mid_y = (screen_points[0][1] + screen_points[1][1]) / 2
            page.mouse.click(south_mid_x, south_mid_y)
            page.wait_for_function(
                "parseInt(document.getElementById('front-count').textContent, 10) >= 1",
                timeout=5000,
            )
            page.wait_for_function(
                "document.getElementById('envelope-area').textContent.includes('m2')",
                timeout=5000,
            )
            state_after_marking_text = page.evaluate(
                "document.getElementById('state-message').textContent"
            )
            staged_after_frontage = page.evaluate("""() => {
                  const stepState = (id) => { const node = document.getElementById(id); return node ? node.dataset.state : null; };
                  const reasonState = (id) => { const node = document.getElementById(id); return node ? { text: node.textContent, hidden: node.hidden } : { text: null, hidden: null }; };
                  const stagedState = () => ({
                    steps: { draw: stepState('step-draw'), close: stepState('step-close'), frontage: stepState('step-frontage'), law: stepState('step-law') },
                    roadDisabled: document.getElementById('road-width').disabled,
                    probeDisabled: document.getElementById('probe-height').disabled,
                    openingsDisabled: document.getElementById('layer-openings').disabled,
                    aroundDisabled: document.getElementById('layer-around').disabled,
                    heightDisabled: document.getElementById('layer-height').disabled,
                    frontDisabled: document.getElementById('layer-front').disabled,
                    roadReason: reasonState('road-step-reason'),
                    probeReason: reasonState('probe-step-reason'),
                    sideGapsReason: reasonState('side-gaps-reason'),
                    heightReason: reasonState('height-step-reason'),
                  });
 return stagedState(); }""")
            try:
                page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=15000)
            except PlaywrightTimeoutError:
                pass
            page.wait_for_timeout(1500)
            mark_ring_before_miss = page.evaluate("window.__shellState().ring")
            mark_classes_before_miss = page.evaluate("window.__shellState().edgeClasses")
            centroid_x = (screen_points[0][0] + screen_points[1][0] + screen_points[2][0]) / 3
            centroid_y = (screen_points[0][1] + screen_points[1][1] + screen_points[2][1]) / 3
            page.mouse.click(centroid_x, centroid_y)
            page.wait_for_timeout(450)
            miss_tap_reading = {
                "stateMessage": page.evaluate("document.getElementById('state-message').textContent"),
                "ringUnchanged": page.evaluate("window.__shellState().ring") == mark_ring_before_miss,
                "classesUnchanged": page.evaluate("window.__shellState().edgeClasses") == mark_classes_before_miss,
                "centroid": [centroid_x, centroid_y],
            }

            def set_slider(element_id, value):
                page.evaluate(
                    """([id, value]) => {
                      const elx = document.getElementById(id);
                      elx.value = String(value);
                      elx.dispatchEvent(new Event('input', { bubbles: true }));
                      elx.dispatchEvent(new Event('change', { bubbles: true }));
                    }""",
                    [element_id, value],
                )
                page.wait_for_timeout(450)

            def set_checked(element_id, checked):
                page.evaluate(
                    """([id, checked]) => {
                      const elx = document.getElementById(id);
                      elx.checked = checked;
                      elx.dispatchEvent(new Event('input', { bubbles: true }));
                      elx.dispatchEvent(new Event('change', { bubbles: true }));
                    }""",
                    [element_id, checked],
                )
                page.wait_for_timeout(450)

            def read_law_state():
                return page.evaluate(
                    """() => {
                      const rows = window.__checklistRows || [];
                      const height = rows.find((row) => row.id === 'height');
                      const items = Array.from(document.querySelectorAll('#checklist-panel li'))
                        .map((li) => li.textContent);
                      const heightItem = items.find((text) => text.includes('Height cap')) || '';
                      return {
                        bandReadout: document.getElementById('road-band-readout').textContent,
                        roadReadout: document.getElementById('road-width-readout').textContent,
                        probeReadout: document.getElementById('probe-height-readout').textContent,
                        envelopeAreaText: document.getElementById('envelope-area').textContent,
                        stateMessage: document.getElementById('state-message').textContent,
                        bindingCutText: document.getElementById('binding-cut').textContent,
                        heightRowText: heightItem,
                        heightRawStatus: height ? height.status : null,
                        frontGapValue: document.getElementById('front-gap-value') ? document.getElementById('front-gap-value').textContent : '',
                        heightItemText: heightItem,
                        checklistText: items.join('\\n'),
                        checklistRows: rows,
                      };
                    }"""
                )

            def reading(label):
                state = read_law_state()
                state["label"] = label
                state["envelopeAreaM2"] = parse_number(state["envelopeAreaText"])
                return state

            set_checked("layer-front", True)
            set_checked("layer-openings", True)
            set_checked("layer-around", True)
            set_checked("layer-height", True)
            set_slider("probe-height", 24)
            set_slider("road-width", 10)
            binding_road10 = reading("tall-probe-24-road-10")
            page.screenshot(path=str(BINDING_SCREENSHOT))
            set_slider("road-width", 20)
            binding_road20 = reading("tall-probe-24-road-20")

            set_checked("layer-front", True)
            set_checked("layer-openings", True)
            set_checked("layer-around", True)
            set_checked("layer-height", True)
            set_slider("probe-height", 24)
            default_probe_areas = {}
            for road in (6, 10, 20):
                set_slider("road-width", road)
                default_probe_areas[str(road)] = reading(f"default-probe24-road-{road}")["envelopeAreaM2"]
            set_slider("probe-height", 6)

            band_readings = {}
            envelope_areas = {}
            for road in (6, 10, 20):
                set_slider("road-width", road)
                state = reading(f"road-{road}")
                band_readings[str(road)] = state
                envelope_areas[str(road)] = state["envelopeAreaM2"]

            set_slider("road-width", 6)
            set_slider("probe-height", 24)
            height_fail_state = reading("road-6-probe-24-height-on-front-on")
            page.evaluate("document.getElementById('checklist-panel').scrollIntoView({ block: 'start' })")
            page.wait_for_timeout(400)
            page.screenshot(path=str(SCREENSHOT))

            set_checked("layer-height", False)
            height_off_state = reading("road-6-probe-24-height-off-front-on")
            set_checked("layer-height", True)
            set_slider("probe-height", 24)
            height_restored_state = reading("road-6-probe-24-height-restored")

            set_slider("road-width", 6)
            set_slider("probe-height", 6)
            set_checked("layer-front", True)
            front_on_state = reading("road-6-probe-6-height-on-front-on")
            set_checked("layer-front", False)
            front_off_state = reading("road-6-probe-6-height-on-front-off")
            set_checked("layer-front", True)
            set_slider("probe-height", 24)
            set_slider("road-width", 6)

            panel = page.evaluate(
                """() => ({
                  vertices: document.getElementById('vertex-count').textContent,
                  frontEdges: document.getElementById('front-count').textContent,
                  rearEdges: document.getElementById('rear-count').textContent,
                  plotArea: document.getElementById('plot-area').textContent,
                  perimeter: document.getElementById('perimeter').textContent,
                  envelopeArea: document.getElementById('envelope-area').textContent,
                  stateMessage: document.getElementById('state-message').textContent,
                  bindingCutText: document.getElementById('binding-cut').textContent,
                  message: document.getElementById('message').textContent,
                  styleErrorVisible: getComputedStyle(document.getElementById('style-error')).display !== 'none',
                  styleErrorText: document.getElementById('style-error').textContent
                })"""
            )
            timing_details_open_before = page.evaluate(
                "document.getElementById('timing-details') ? document.getElementById('timing-details').open : null"
            )
            page.locator("#timing-details summary").click()
            page.wait_for_timeout(200)
            timing_details_open_after = page.evaluate(
                "document.getElementById('timing-details') ? document.getElementById('timing-details').open : null"
            )
            timing_rows_dom = page.evaluate(
                """() => Array.from(document.querySelectorAll('#timing-table tbody tr')).map((tr) =>
                  Array.from(tr.children).map((td) => td.textContent))"""
            )
            timing_deltas = []
            for row in timing_rows_dom:
                if len(row) >= 4:
                    value = parse_number(row[3])
                    timing_deltas.append(value)
            timing_rows = page.evaluate("window.__timingRows")
            style_loaded = page.evaluate("window.__styleLoaded || window.__styleName || null")

            set_checked("layer-front", True)
            set_checked("layer-openings", True)
            set_checked("layer-around", True)
            set_checked("layer-height", True)
            set_slider("probe-height", 24)
            set_slider("road-width", 6)
            page.wait_for_timeout(400)

            def parse_equation(text):
                match = re.search(
                    r"Floor plate ([0-9]+(?:\.[0-9]+)?) m2 x ([0-9]+) floors = ([0-9]+(?:\.[0-9]+)?) m2 total",
                    text or "",
                )
                if not match:
                    return None
                return {
                    "text": text,
                    "plateM2": float(match.group(1)),
                    "floors": int(match.group(2)),
                    "totalM2": float(match.group(3)),
                }

            page.locator("#design-b-button").click()
            page.wait_for_timeout(400)
            design_b_equation_text = page.evaluate(
                "document.getElementById('design-b-equation').textContent"
            )
            design_b_equation = parse_equation(design_b_equation_text)
            design_legend_b = page.evaluate(
                "document.getElementById('design-legend')?.textContent || ''"
            )

            page.locator("#design-a-button").click()
            page.wait_for_timeout(400)
            design_a_equation_text = page.evaluate(
                "document.getElementById('design-a-equation').textContent"
            )
            design_a_equation = parse_equation(design_a_equation_text)
            design_legend_a = page.evaluate(
                "document.getElementById('design-legend')?.textContent || ''"
            )
            design_layer_visibility = page.evaluate(
                """() => {
                  const map = window.__shellMap;
                  if (!map || !map.getLayoutProperty) return null;
                  return {
                    unselected: map.getLayer && map.getLayer('design-unselected-line')
                      ? map.getLayoutProperty('design-unselected-line', 'visibility')
                      : 'no-layer',
                    selected: map.getLayer && map.getLayer('design-selected-extrusion')
                      ? map.getLayoutProperty('design-selected-extrusion', 'visibility')
                      : 'no-layer',
                  };
                }"""
            )

            checklist_a_text = page.evaluate(
                "document.getElementById('checklist-a').innerText"
            )
            checklist_b_text = page.evaluate(
                "document.getElementById('checklist-b').innerText"
            )
            checklist_b_rows_dom = page.evaluate(
                """() => Array.from(document.querySelectorAll('#checklist-b li'))
                  .map((li) => li.dataset.rowId || '')"""
            )
            checklist_b_row_ids = page.evaluate(
                """() => (window.__designChecklists && window.__designChecklists.b
                  ? window.__designChecklists.b.map((row) => row.id)
                  : [])"""
            )
            if not checklist_b_row_ids:
                checklist_b_row_ids = [row_id for row_id in checklist_b_rows_dom if row_id]
            checklist_a_rows_text = page.evaluate(
                """() => Array.from(document.querySelectorAll('#checklist-a li'))
                  .map((li) => li.textContent || '')"""
            )
            osr_row_text = next((text for text in checklist_a_rows_text if "OSR" in text), "")
            bangkok_a_row_text = next(
                (text for text in checklist_a_rows_text if "Bangkok open space" in text), ""
            )
            checklist_a_has_fail = bool(re.search(r"(?m)^fail:", checklist_a_text or "")) or any(
                text.startswith("fail:") for text in checklist_a_rows_text
            )
            checklist_a_osr_pass = bool(
                osr_row_text.startswith("pass:")
                and "OSR" in osr_row_text
                and re.search(r"\d+(?:\.\d+)?\s*m2", osr_row_text)
            )
            checklist_a_bangkok_pass = bool(
                bangkok_a_row_text.startswith("pass:")
                and "Bangkok open space" in bangkok_a_row_text
                and re.search(r"\d+(?:\.\d+)?\s*m2", bangkok_a_row_text)
            )

            page.locator("#toolbar-3d").click()
            page.wait_for_timeout(900)
            design_pitch_m = page.evaluate(
                "window.__shellMap ? window.__shellMap.getPitch() : null"
            )
            page.evaluate(
                "document.getElementById('designs-panel').scrollIntoView({ block: 'start' })"
            )
            page.wait_for_timeout(400)
            page.screenshot(path=str(DESIGNS_SCREENSHOT))
            page.locator("#toolbar-3d").click()
            page.wait_for_timeout(900)
            design_pitch_flat_m = page.evaluate(
                "window.__shellMap ? window.__shellMap.getPitch() : null"
            )

            page.locator("#tool-move").click()
            page.wait_for_timeout(200)
            vertex_screen_point = page.evaluate(
                """() => {
                  const map = window.__shellMap;
                  const state = window.__shellState();
                  const rect = document.getElementById('map').getBoundingClientRect();
                  const point = map.project(state.ring[0]);
                  return [point.x + rect.left, point.y + rect.top];
                }"""
            )
            vertex_centre_before = page.evaluate(
                "() => { const c = window.__shellMap.getCenter(); return [c.lng, c.lat]; }"
            )
            vertex_ring_before = page.evaluate("window.__shellState().ring")
            drag_stats_before = page.evaluate("({ ...window.__refreshStats })")
            page.mouse.move(vertex_screen_point[0] + 30, vertex_screen_point[1])
            page.mouse.down()
            page.wait_for_timeout(150)
            drag_state_after_down = page.evaluate("window.__shellState()")
            drag_stats_after_down = page.evaluate("({ ...window.__refreshStats })")
            page.evaluate(
                """([startX, startY]) => {
                  const container = window.__shellMap.getContainer();
                  for (let i = 1; i <= 12; i++) {
                    const clientX = startX + (40 * i) / 12;
                    const clientY = startY + (30 * i) / 12;
                    container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX, clientY }));
                  }
                }""",
                [vertex_screen_point[0] + 30, vertex_screen_point[1]],
            )
            page.wait_for_timeout(350)
            drag_stats_mid = page.evaluate("({ ...window.__refreshStats })")
            page.mouse.up()
            page.wait_for_timeout(700)
            drag_stats_after = page.evaluate("({ ...window.__refreshStats })")
            vertex_drag_reading = {
                "startOffsetPx": 30,
                "draggingVertexAfterDown": drag_state_after_down.get("draggingVertex"),
                "statsBefore": drag_stats_before,
                "statsAfterDown": drag_stats_after_down,
                "statsMidDragAfterBatch": drag_stats_mid,
                "statsAfterUp": drag_stats_after,
                "previewRunsMidDelta": drag_stats_mid.get("previewRuns", 0) - drag_stats_after_down.get("previewRuns", 0),
                "settledRunsMidDelta": drag_stats_mid.get("settledRuns", 0) - drag_stats_after_down.get("settledRuns", 0),
            }
            vertex_centre_after = page.evaluate(
                "() => { const c = window.__shellMap.getCenter(); return [c.lng, c.lat]; }"
            )
            vertex_ring_after = page.evaluate("window.__shellState().ring")

            live_wait_timed_out = False
            try:
                page.wait_for_function(
                    "window.__contextState && window.__contextState.source === 'live' && window.__contextState.buildingCount > 0",
                    timeout=60000,
                )
            except PlaywrightTimeoutError:
                live_wait_timed_out = True
            live_context_state = page.evaluate("window.__contextState || null")
            live_label = page.evaluate(
                "document.getElementById('surroundings-label').textContent"
            )
            live_reading = {
                "label": live_label,
                "source": (live_context_state or {}).get("source"),
                "buildingCount": (live_context_state or {}).get("buildingCount"),
                "errorReason": (live_context_state or {}).get("errorReason"),
                "skippedOpenWays": (live_context_state or {}).get("skippedOpenWays"),
                "cacheSize": (live_context_state or {}).get("cacheSize"),
                "screenshot": str(SURROUNDINGS_LIVE_SCREENSHOT),
                "pitchState": "flat",
                "waitTimedOut": live_wait_timed_out,
            }
            page.screenshot(path=str(SURROUNDINGS_LIVE_SCREENSHOT))

            console_errors_before_fallback = list(console_errors)
            console_records_before_fallback = list(console_error_records)
            overpass_http_errors_before_fallback = [
                record for record in console_records_before_fallback
                if "overpass-api.de" in record.get("url", "")
                and record.get("text", "").startswith("Failed to load resource: the server responded with a status of")
            ]
            unexpected_console_before_fallback = [
                record for record in console_records_before_fallback
                if record not in overpass_http_errors_before_fallback
            ]
            page.reload(wait_until="domcontentloaded", timeout=30000)
            page.wait_for_function("window.__shellReady === true", timeout=30000)
            page.wait_for_function(
                "Array.isArray(window.__timingRows) && window.__timingRows.length === 3",
                timeout=30000,
            )
            try:
                page.wait_for_function("window.__styleLoaded !== null && window.__styleLoaded !== undefined", timeout=20000)
            except PlaywrightTimeoutError:
                pass
            try:
                page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=10000)
            except PlaywrightTimeoutError:
                pass

            def abort_overpass(route):
                if "overpass-api.de" in route.request.url:
                    route.abort()
                else:
                    route.continue_()

            page.route(re.compile(r"overpass-api\.de"), abort_overpass)
            initial_fallback_context = page.evaluate("window.__contextState || null")
            initial_sample_count = (initial_fallback_context or {}).get("buildingCount")
            initial_fallback_label = page.evaluate(
                "document.getElementById('surroundings-label').textContent"
            )
            page.evaluate("window.__shellMap.jumpTo({ center: [100.565, 13.758] })")
            page.wait_for_timeout(500)

            fallback_screen_points = page.evaluate(
                """(pts) => {
                  const map = window.__shellMap;
                  const rect = document.getElementById('map').getBoundingClientRect();
                  return pts.map((p) => {
                    const s = map.project(p);
                    return [s.x + rect.left, s.y + rect.top];
                  });
                }""",
                POINTS_FALLBACK,
            )
            page.locator("#tool-draw").click()
            page.wait_for_timeout(150)
            for x, y in fallback_screen_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(200)
            fallback_first_x, fallback_first_y = fallback_screen_points[0]
            page.mouse.click(fallback_first_x, fallback_first_y)
            page.wait_for_timeout(450)
            closed_fallback = page.evaluate("window.__shellState ? window.__shellState().closed : false")
            fallback_close_path = "draw-first-vertex-click"
            assert closed_fallback, f"fallback plot did not close on first-vertex click: shellState={page.evaluate('window.__shellState ? window.__shellState() : null')}"

            page.locator("#tool-frontage").click()
            page.wait_for_timeout(150)
            fallback_south_mid_x = (fallback_screen_points[0][0] + fallback_screen_points[1][0]) / 2
            fallback_south_mid_y = (fallback_screen_points[0][1] + fallback_screen_points[1][1]) / 2
            page.mouse.click(fallback_south_mid_x, fallback_south_mid_y)
            page.wait_for_function(
                "parseInt(document.getElementById('front-count').textContent, 10) >= 1",
                timeout=5000,
            )
            page.wait_for_function(
                "document.getElementById('envelope-area').textContent.includes('m2')",
                timeout=5000,
            )
            fallback_state_message = page.evaluate(
                "document.getElementById('state-message').textContent"
            )

            fallback_wait_timed_out = False
            try:
                page.wait_for_function(
                    "window.__contextState && window.__contextState.source === 'sample' && window.__contextState.errorReason",
                    timeout=30000,
                )
            except PlaywrightTimeoutError:
                fallback_wait_timed_out = True
            fallback_context_state = page.evaluate("window.__contextState || null")
            fallback_label = page.evaluate(
                "document.getElementById('surroundings-label').textContent"
            )
            fallback_canvas_visible = page.locator("#map canvas").first.is_visible()
            fallback_reading = {
                "label": fallback_label,
                "source": (fallback_context_state or {}).get("source"),
                "buildingCount": (fallback_context_state or {}).get("buildingCount"),
                "errorReason": (fallback_context_state or {}).get("errorReason"),
                "skippedOpenWays": (fallback_context_state or {}).get("skippedOpenWays"),
                "cacheSize": (fallback_context_state or {}).get("cacheSize"),
                "initialSampleCount": initial_sample_count,
                "initialLabel": initial_fallback_label,
                "stateMessage": fallback_state_message,
                "closed": closed_fallback,
                "closePath": fallback_close_path,
                "canvasVisible": fallback_canvas_visible,
                "screenshot": str(SURROUNDINGS_FALLBACK_SCREENSHOT),
                "waitTimedOut": fallback_wait_timed_out,
            }
            page.screenshot(path=str(SURROUNDINGS_FALLBACK_SCREENSHOT))

            def reload_ready():
                page.reload(wait_until="domcontentloaded", timeout=30000)
                page.wait_for_function("window.__shellReady === true", timeout=30000)
                page.wait_for_function(
                    "Array.isArray(window.__timingRows) && window.__timingRows.length === 3",
                    timeout=30000,
                )
                try:
                    page.wait_for_function("window.__shellMap && window.__shellMap.loaded()", timeout=15000)
                except PlaywrightTimeoutError:
                    pass

            def project_points(coords):
                return page.evaluate(
                    """(pts) => {
                      const map = window.__shellMap;
                      const rect = document.getElementById('map').getBoundingClientRect();
                      return pts.map((p) => {
                        const s = map.project(p);
                        return [s.x + rect.left, s.y + rect.top];
                      });
                    }""",
                    coords,
                )

            def shell_reading():
                state = page.evaluate("window.__shellState()")
                return {"ringLen": len(state.get("ring") or []), "closed": state.get("closed"), "mode": state.get("toolMode")}

            reload_ready()
            no_design_fits_at_load = page.evaluate(
                """() => ({
                  text: document.getElementById('no-design-fits') ? document.getElementById('no-design-fits').textContent : '',
                  hidden: document.getElementById('no-design-fits') ? document.getElementById('no-design-fits').hidden : null,
                })"""
            )

            s4_points = project_points(POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in s4_points[:2]:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            page.locator("#tool-move").click()
            page.wait_for_timeout(300)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            page.mouse.click(s4_points[2][0], s4_points[2][1])
            page.wait_for_timeout(300)
            page.locator("#toolbar-close").click()
            page.wait_for_timeout(600)
            s4_reading = shell_reading()

            page.locator("#toolbar-undo").click()
            page.wait_for_timeout(400)
            s3_after_undo = shell_reading()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            s3_centre = page.evaluate(
                """() => ({
                  centreHidden: document.getElementById('centre-point').hidden,
                  crosshairHidden: document.getElementById('centre-crosshair').hidden,
                  closed: window.__shellState().closed,
                  ringLen: window.__shellState().ring.length,
                })"""
            )

            reload_ready()
            s2_points = project_points(POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in s2_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            s2_zoom_before_close = page.evaluate("window.__shellMap.getZoom()")
            page.mouse.dblclick(640, 300)
            page.wait_for_timeout(250)
            s2_enabled_after_close = page.evaluate("window.__shellMap.doubleClickZoom.isEnabled()")
            s2_zoom_after_close = page.evaluate("window.__shellMap.getZoom()")
            s2_closed_state = shell_reading()
            page.wait_for_timeout(700)
            s2_zoom_before_fresh = page.evaluate("window.__shellMap.getZoom()")
            page.mouse.dblclick(640, 400)
            page.wait_for_timeout(900)
            s2_zoom_after_fresh = page.evaluate("window.__shellMap.getZoom()")
            s2_reading = {
                "zoomBeforeClose": s2_zoom_before_close,
                "zoomAfterClose": s2_zoom_after_close,
                "enabledAfterClose": s2_enabled_after_close,
                "closed": s2_closed_state.get("closed"),
                "zoomBeforeFresh": s2_zoom_before_fresh,
                "zoomAfterFresh": s2_zoom_after_fresh,
            }

            reload_ready()
            bowtie_points = project_points(BOWTIE_POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in bowtie_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            page.locator("#toolbar-close").click()
            page.wait_for_timeout(700)
            s5_state = shell_reading()
            s5_reading = {
                "closed": s5_state.get("closed"),
                "ringLen": s5_state.get("ringLen"),
                "message": page.evaluate("document.getElementById('message').textContent"),
                "envelope": page.evaluate("document.getElementById('envelope-area').textContent"),
            }

            def escape_reading():
                return page.evaluate(
                    """() => {
                      const st = window.__shellState();
                      const dr = window.__drawControl;
                      return {
                        ringLen: st.ring.length,
                        edgeLen: st.edgeClasses.length,
                        closed: st.closed,
                        toolMode: st.toolMode,
                        drawMode: st.drawMode,
                        features: dr ? dr.getAll().features.length : null,
                        centreHidden: document.getElementById('centre-point').hidden,
                        crosshairHidden: document.getElementById('centre-crosshair').hidden,
                        message: document.getElementById('message').textContent,
                        stateMessage: document.getElementById('state-message').textContent,
                        envelope: document.getElementById('envelope-area').textContent,
                        activeTag: document.activeElement ? (document.activeElement.tagName + '.' + (document.activeElement.className || '')) : null,
                        deleteEvents: window.__escapeDeleteEvents ?? null,
                      };
                    }"""
                )

            def press_escape():
                page.keyboard.press("Escape")
                page.wait_for_timeout(450)

            def install_delete_counter():
                page.evaluate(
                    """() => {
                      window.__escapeDeleteEvents = 0;
                      if (window.__shellMap && !window.__escapeCounterInstalled) {
                        window.__escapeCounterInstalled = true;
                        window.__shellMap.on('draw.delete', () => { window.__escapeDeleteEvents++; });
                      }
                    }"""
                )

            def focus_canvas():
                page.evaluate("document.querySelector('.maplibregl-canvas')?.focus()")
                page.wait_for_timeout(150)

            escape_readings = {}

            reload_ready()
            switch3_points = project_points(POINTS)
            switch3_fourth = project_points([[100.5644, 13.7566]])[0]
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in switch3_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            escape_readings["switch3BeforeAway"] = escape_reading()
            page.locator("#tool-move").click()
            page.wait_for_timeout(350)
            escape_readings["switch3Away"] = escape_reading()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(350)
            escape_readings["switch3Back"] = escape_reading()
            page.mouse.click(switch3_fourth[0], switch3_fourth[1])
            page.wait_for_timeout(300)
            print(json.dumps({"switch3BeforeClose": escape_reading(), "closeHidden": page.evaluate("document.getElementById('toolbar-close').hidden")}))
            page.locator("#toolbar-close").click()
            page.wait_for_timeout(700)
            escape_readings["switch3Closed"] = escape_reading()

            reload_ready()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            focus_canvas()
            install_delete_counter()
            escape_readings["escape0Before"] = escape_reading()
            press_escape()
            escape_readings["escape0"] = escape_reading()

            reload_ready()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            install_delete_counter()
            escape_readings["escapeToolbarFocus0Before"] = escape_reading()
            press_escape()
            escape_readings["escapeToolbarFocus0"] = escape_reading()

            reload_ready()
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            page.locator("#centre-point").click()
            page.wait_for_timeout(300)
            install_delete_counter()
            escape_readings["escapeCentreFocusBefore"] = escape_reading()
            press_escape()
            escape_readings["escapeCentreFocus"] = escape_reading()

            reload_ready()
            escape1_points = project_points(POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            page.mouse.click(escape1_points[0][0], escape1_points[0][1])
            page.wait_for_timeout(300)
            install_delete_counter()
            press_escape()
            escape_readings["escape1"] = escape_reading()

            reload_ready()
            escape2_points = project_points(POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in escape2_points[:2]:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            install_delete_counter()
            press_escape()
            escape_readings["escape2"] = escape_reading()

            reload_ready()
            escape3_points = project_points(POINTS)
            escape_far = project_points([[100.5675, 13.7545]])[0]
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in escape3_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            install_delete_counter()
            escape_readings["escape3Before"] = escape_reading()
            press_escape()
            escape_readings["escape3"] = escape_reading()
            page.mouse.click(escape_far[0], escape_far[1])
            page.wait_for_timeout(400)
            escape_readings["escape3AfterFarClick"] = escape_reading()
            press_escape()
            escape_readings["escape3Cleanup"] = escape_reading()

            reload_ready()
            after_close_points = project_points(POINTS)
            page.locator("#tool-draw").click()
            page.wait_for_timeout(300)
            for x, y in after_close_points:
                page.mouse.click(x, y)
                page.wait_for_timeout(250)
            page.locator("#toolbar-close").click()
            page.wait_for_timeout(900)
            escape_readings["afterCloseBefore"] = escape_reading()
            page.mouse.click(1050, 180)
            page.wait_for_timeout(250)
            press_escape()
            escape_readings["escapeAfterClose"] = escape_reading()
            vertex_after_escape_point = page.evaluate(
                """() => {
                  const map = window.__shellMap;
                  const state = window.__shellState();
                  const rect = document.getElementById('map').getBoundingClientRect();
                  const point = map.project(state.ring[0]);
                  return [point.x + rect.left, point.y + rect.top];
                }"""
            )
            centre_before_escape_drag = page.evaluate("() => { const c = window.__shellMap.getCenter(); return [c.lng, c.lat]; }")
            ring_before_escape_drag = page.evaluate("window.__shellState().ring")
            page.mouse.move(vertex_after_escape_point[0] + 30, vertex_after_escape_point[1])
            page.mouse.down()
            page.wait_for_timeout(150)
            dragging_after_escape_down = page.evaluate("window.__shellState().draggingVertex")
            page.evaluate(
                """([startX, startY]) => {
                  const container = window.__shellMap.getContainer();
                  for (let i = 1; i <= 12; i++) {
                    const clientX = startX + (40 * i) / 12;
                    const clientY = startY + (30 * i) / 12;
                    container.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX, clientY }));
                  }
                }""",
                [vertex_after_escape_point[0] + 30, vertex_after_escape_point[1]],
            )
            page.wait_for_timeout(350)
            page.mouse.up()
            page.wait_for_timeout(700)
            ring_after_escape_drag = page.evaluate("window.__shellState().ring")
            centre_after_escape_drag = page.evaluate("() => { const c = window.__shellMap.getCenter(); return [c.lng, c.lat]; }")
            escape_readings["vertexDragAfterEscape"] = {
                "draggingAfterDown": dragging_after_escape_down,
                "ring0Before": ring_before_escape_drag[0] if ring_before_escape_drag else None,
                "ring0After": ring_after_escape_drag[0] if ring_after_escape_drag else None,
                "centreBefore": centre_before_escape_drag,
                "centreAfter": centre_after_escape_drag,
            }

            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(500)
            hint_at_390_after_resize = hint_reading()
            page.screenshot(path=str(TOOLBAR_MOBILE_OPEN_SCREENSHOT))
            page.locator("#panel-toggle").click()
            page.wait_for_timeout(300)
            page.screenshot(path=str(TOOLBAR_MOBILE_CLOSED_SCREENSHOT))

            browser.close()

            toggle_readings = {
                "heightOnAtRoad6Probe24": height_fail_state,
                "heightOffAtRoad6Probe24": height_off_state,
                "heightRestoredAtRoad6Probe24": height_restored_state,
                "frontToggleProbeHeightM": 6,
                "frontOnAtRoad6Probe6": front_on_state,
                "frontOffAtRoad6Probe6": front_off_state,
                "note": "Front toggle is read at probe height 6 so the clause 49 mask does not dominate the 3.000 m front setback at road width 6.",
            }
            summary = {
                "bandReadings": band_readings,
                "bandReadingsProbeHeightM": 6,
                "envelopeAreasPerRoadM2": envelope_areas,
                "defaultProbe24EnvelopeAreasPerRoadM2": default_probe_areas,
                "heightFailReading": height_fail_state,
                "heightRowText": height_fail_state["heightRowText"],
                "toggleReadings": toggle_readings,
                "timingRows": timing_rows,
                "timingRowsDom": timing_rows_dom,
                "timingDeltasM2": timing_deltas,
                "panel": panel,
                "closedBeforeMarking": closed,
                "styleLoaded": style_loaded,
                "consoleErrors": console_errors,
                "consoleErrorsBeforeFallback": console_errors_before_fallback,
                "overpassHttpErrorsBeforeFallback": overpass_http_errors_before_fallback,
                "unexpectedConsoleBeforeFallback": unexpected_console_before_fallback,
                "screenshot": str(SCREENSHOT),
                "noPlotReading": no_plot_reading,
                "noPlotStaged": no_plot_staged,
                "stagedAtThree": staged_at_three,
                "snapInReading": snap_in_reading,
                "snapOutReading": snap_out_reading,
                "snapClosedReading": snap_closed_reading,
                "stagedAfterClose": staged_after_close,
                "stagedAfterFrontage": staged_after_frontage,
                "bindingReadings": {
                    "road10Probe24": {
                        key: binding_road10[key]
                        for key in ("label", "envelopeAreaText", "envelopeAreaM2", "bindingCutText", "stateMessage")
                    },
                    "road20Probe24": {
                        key: binding_road20[key]
                        for key in ("label", "envelopeAreaText", "envelopeAreaM2", "bindingCutText", "stateMessage")
                    },
                },
                "stateAfterMarking": state_after_marking_text,
                "noPlotScreenshot": str(NO_PLOT_SCREENSHOT),
                "bindingScreenshot": str(BINDING_SCREENSHOT),
                "designAEquation": design_a_equation_text,
                "designBEquation": design_b_equation_text,
                "designAParsed": design_a_equation,
                "designBParsed": design_b_equation,
                "checklistAText": checklist_a_text,
                "checklistBText": checklist_b_text,
                "checklistAHasFail": checklist_a_has_fail,
                "checklistAOsrPass": checklist_a_osr_pass,
                "checklistABangkokPass": checklist_a_bangkok_pass,
                "checklistBRowIdsPresent": checklist_b_row_ids,
                "designsScreenshot": str(DESIGNS_SCREENSHOT),
                "screenshotDesigns": str(DESIGNS_SCREENSHOT),
                "designPitchDeg": design_pitch_m,
                "designPitchFlatDeg": design_pitch_flat_m,
                "liveReading": live_reading,
                "fallbackReading": fallback_reading,
                "surroundingsLiveScreenshot": str(SURROUNDINGS_LIVE_SCREENSHOT),
                "surroundingsFallbackScreenshot": str(SURROUNDINGS_FALLBACK_SCREENSHOT),
                "toolbarDefaultState": toolbar_default_state,
                "controlsReading": controls_reading,
                "hintInDraw": hint_in_draw,
                "hintAt390AfterResize": hint_at_390_after_resize,
                "hintInMoveAgain": hint_in_move_again,
                "zoomBeforeDrawDblclick": zoom_before_draw_dblclick,
                "zoomAfterDrawDblclick": zoom_after_draw_dblclick,
                "ringLengthAfterGuardUndo": ring_length_after_guard_undo,
                "controlsDesktopScreenshot": str(CONTROLS_DESKTOP_SCREENSHOT),
                "panBefore": pan_before,
                "panAfter": pan_after,
                "toolbarDesktopScreenshot": str(TOOLBAR_DESKTOP_SCREENSHOT),
                "toolbarMobileClosedScreenshot": str(TOOLBAR_MOBILE_CLOSED_SCREENSHOT),
                "toolbarMobileOpenScreenshot": str(TOOLBAR_MOBILE_OPEN_SCREENSHOT),
                "timingDetailsOpenBefore": timing_details_open_before,
                "timingDetailsOpenAfter": timing_details_open_after,
                "designLegendA": design_legend_a,
                "designLegendB": design_legend_b,
                "designLayerVisibility": design_layer_visibility,
                "osrRowText": osr_row_text,
                "bangkokARowText": bangkok_a_row_text,
                "checklistARowsText": checklist_a_rows_text,
                "vertexDragCentreBefore": vertex_centre_before,
                "vertexDragCentreAfter": vertex_centre_after,
                "vertexDragRing0Before": vertex_ring_before[0] if vertex_ring_before else None,
                "vertexDragRing0After": vertex_ring_after[0] if vertex_ring_after else None,
                "centrePointReading": centre_point_reading,
                "drawClipReading": draw_clip_reading,
                "drawClip1280Screenshot": str(DRAW_CLIP_1280_SCREENSHOT),
                "envelopeAfterCloseText": envelope_after_close_text,
                "missTapReading": miss_tap_reading,
                "vertexDragReading": vertex_drag_reading,
                "noDesignFitsAtLoad": no_design_fits_at_load,
                "s4Reading": s4_reading,
                "s3AfterUndo": s3_after_undo,
                "s3Centre": s3_centre,
                "s2Reading": s2_reading,
                "s5Reading": s5_reading,
                "escapeReadings": escape_readings,
            }
            print(json.dumps(summary))

            assert "Draw a plot first, then mark its road-facing frontage." in no_plot_reading["stateMessage"], f"no-plot state message {no_plot_reading}"
            assert "No envelope yet" in no_plot_reading["envelopeAreaText"] or "-" in no_plot_reading["envelopeAreaText"], f"no-plot envelope readout {no_plot_reading}"
            assert "Draw a plot first, then mark its road-facing frontage." not in state_after_marking_text, f"state after marking {state_after_marking_text}"
            assert "Frontage marked:" in state_after_marking_text and "edge(s)" in state_after_marking_text, f"state after marking {state_after_marking_text}"
            assert binding_road10["envelopeAreaM2"] is not None and abs(binding_road10["envelopeAreaM2"] - 6193.1) <= 0.11, f"tall probe road 10 envelope {binding_road10}"
            assert binding_road20["envelopeAreaM2"] is not None and abs(binding_road20["envelopeAreaM2"] - 6193.0) <= 0.11, f"tall probe road 20 envelope {binding_road20}"
            assert abs(binding_road10["envelopeAreaM2"] - binding_road20["envelopeAreaM2"]) <= 0.2, f"tall probe areas differ {binding_road10['envelopeAreaM2']} vs {binding_road20['envelopeAreaM2']}"
            assert "Frontage governing cut: Height" in binding_road10["bindingCutText"], f"road 10 tall probe binding {binding_road10['bindingCutText']}"
            assert "Frontage governing cut: Front" in binding_road20["bindingCutText"], f"road 20 tall probe binding {binding_road20['bindingCutText']}"
            assert "3.000" in band_readings["6"]["bandReadout"], f"road 6 band readout {band_readings['6']['bandReadout']}"
            assert "1.000" in band_readings["10"]["bandReadout"], f"road 10 band readout {band_readings['10']['bandReadout']}"
            assert "2.000" in band_readings["20"]["bandReadout"], f"road 20 band readout {band_readings['20']['bandReadout']}"
            area_values = [envelope_areas["6"], envelope_areas["10"], envelope_areas["20"]]
            assert all(value is not None for value in area_values), f"envelope areas {envelope_areas}"
            assert len(set(area_values)) == 3, f"envelope area did not change across road 6, 10, 20: {envelope_areas}"
            assert front_off_state["envelopeAreaM2"] > front_on_state["envelopeAreaM2"], (
                f"front off {front_off_state['envelopeAreaM2']} did not increase against front on "
                f"{front_on_state['envelopeAreaM2']} at road 6 probe 6"
            )
            height_changed = (
                height_off_state["envelopeAreaM2"] != height_fail_state["envelopeAreaM2"]
                or height_off_state["heightRowText"] != height_fail_state["heightRowText"]
            )
            assert height_changed, "toggling layer-height off changed neither envelope area nor height row"
            assert toolbar_default_state["moveActive"], f"tool-move not active at load: {toolbar_default_state}"
            assert toolbar_default_state["movePressed"] == "true", f"tool-move aria-pressed at load: {toolbar_default_state}"
            assert toolbar_default_state["toolMode"] == "move", f"toolMode at load: {toolbar_default_state}"
            assert not toolbar_default_state["removedPanelButtonsPresent"], f"removed panel buttons still in DOM: {toolbar_default_state['removedPanelButtonsPresent']}"
            assert toolbar_default_state["toolbarButtonsPresent"], f"toolbar buttons missing at load: {toolbar_default_state}"
            pan_lng_delta = abs(pan_after[0] - pan_before[0]) if pan_before and pan_after else 0
            pan_lat_delta = abs(pan_after[1] - pan_before[1]) if pan_before and pan_after else 0
            assert pan_lng_delta > 0.0001 or pan_lat_delta > 0.0001, f"pan at load did not move centre: before={pan_before} after={pan_after}"
            assert controls_reading["navAtLoad"]["navigationControl"], f"navigation control missing at load: {controls_reading['navAtLoad']}"
            assert controls_reading["navAtLoad"]["compass"], f"compass missing at load: {controls_reading['navAtLoad']}"
            assert controls_reading["navAtLoad"]["zoomIn"] and controls_reading["navAtLoad"]["zoomOut"], f"zoom buttons missing at load: {controls_reading['navAtLoad']}"
            assert hint_at_load["display"] != "none" and not hint_at_load["hidden"], f"hint chip not visible in move mode at load: {hint_at_load}"
            assert "Right-drag or Ctrl-drag rotate" in hint_at_load["desktopText"], f"desktop hint text at load: {hint_at_load}"
            assert hint_at_load["pointerEvents"] == "none", f"hint chip pointer events at load: {hint_at_load}"
            assert hint_at_390_after_resize["display"] == "none", f"hint chip not hidden at 390: {hint_at_390_after_resize}"
            assert hint_at_390_after_resize["mobileText"] is None, f"mobile hint span still present at 390: {hint_at_390_after_resize}"
            assert zoom_after_wheel - zoom_before_wheel >= 0.05, f"wheel zoom did not increase: before={zoom_before_wheel} after={zoom_after_wheel}"
            assert zoom_after_dblclick - zoom_before_dblclick >= 0.2, f"double-click zoom in move mode did not increase via {dblclick_path}: before={zoom_before_dblclick} playwright={zoom_after_playwright_dblclick} after={zoom_after_dblclick}"
            assert abs(zoom_after_draw_dblclick - zoom_before_draw_dblclick) <= 0.01, f"double-click zoomed in draw mode: before={zoom_before_draw_dblclick} after={zoom_after_draw_dblclick}"
            assert ring_length_after_guard_undo == 0, f"guard double-click vertices not undone: ring length {ring_length_after_guard_undo}"
            assert toolbar_default_state["centrePointHiddenAtLoad"] is True, f"centre-point not hidden at load in move tool: {toolbar_default_state}"
            assert toolbar_default_state["centreCrosshairHiddenAtLoad"] is True, f"centre crosshair not hidden at load: {toolbar_default_state}"
            assert toolbar_default_state["kernelAtLoad"] == "clipper-wasm", f"kernel at load not clipper-wasm: {toolbar_default_state}"
            assert centre_point_reading["early"]["drawMode"] == "draw_polygon", f"draw mode in centre pass: {centre_point_reading}"
            assert centre_point_reading["early"]["centreHidden"] is False, f"centre-point hidden in draw tool: {centre_point_reading}"
            assert centre_point_reading["early"]["crosshairHidden"] is False, f"centre crosshair hidden in draw tool: {centre_point_reading}"
            assert centre_point_reading["early"]["centreTooltip"] == "Add vertex at map centre", f"centre tooltip: {centre_point_reading}"
            assert centre_point_reading["ringAfterCount"] == centre_point_reading["ringBeforeCount"] + 1, f"centre vertex count did not increment: {centre_point_reading}"
            assert centre_point_reading["lngDeltaDeg"] is not None and centre_point_reading["lngDeltaDeg"] <= 0.001, f"centre added lng delta: {centre_point_reading}"
            assert centre_point_reading["latDeltaDeg"] is not None and centre_point_reading["latDeltaDeg"] <= 0.001, f"centre added lat delta: {centre_point_reading}"
            assert centre_point_reading["ringAfterUndoCount"] == 0, f"centre pass undo did not clear ring: {centre_point_reading}"
            assert draw_clip_reading["toolMode"] == "draw", f"draw-clip screenshot tool not draw: {draw_clip_reading}"
            assert draw_clip_reading["crosshairHidden"] is True, f"draw-clip crosshair should hide when plot closed: {draw_clip_reading}"
            assert draw_clip_reading["centreHidden"] is True, f"draw-clip centre button should hide when plot closed: {draw_clip_reading}"
            assert "(clipper wasm)" in draw_clip_reading["envelopeAreaText"], f"draw-clip readout not clipper wasm: {draw_clip_reading}"
            assert "(clipper wasm)" in envelope_after_close_text, f"envelope readout after close not clipper wasm: {envelope_after_close_text}"
            assert toolbar_default_state["stagedLoad"]["steps"] == {"draw": "current", "close": "locked", "frontage": "locked", "law": "locked"}, f"staged load steps {toolbar_default_state['stagedLoad']}"
            assert toolbar_default_state["stagedLoad"]["roadDisabled"] is True and toolbar_default_state["stagedLoad"]["probeDisabled"] is True, f"staged load disabled {toolbar_default_state['stagedLoad']}"
            assert no_plot_staged["roadDisabled"] is True and no_plot_staged["roadReason"]["text"] == "Mark frontage first" and no_plot_staged["roadReason"]["hidden"] is False, f"no-plot road gate {no_plot_staged}"
            assert no_plot_staged["probeDisabled"] is True and no_plot_staged["probeReason"]["text"] == "Close the plot first" and no_plot_staged["probeReason"]["hidden"] is False, f"no-plot probe gate {no_plot_staged}"
            assert staged_at_three["steps"] == {"draw": "current", "close": "current", "frontage": "locked", "law": "locked"}, f"staged at three {staged_at_three}"
            assert snap_in_reading["snapArmed"] is True and snap_in_reading["snapInRange"] is True, f"snap in range {snap_in_reading}"
            assert snap_in_reading["previewCount"] == 1 and snap_in_reading["highlightCount"] == 1, f"snap preview and highlight {snap_in_reading}"
            assert snap_in_reading["cursor"] == "copy", f"snap cursor {snap_in_reading}"
            assert snap_in_reading["closeHidden"] is False and "Close plot" in (snap_in_reading["closeText"] or ""), f"close button at three {snap_in_reading}"
            assert snap_out_reading["snapInRange"] is False and snap_out_reading["previewCount"] == 0, f"snap out of range {snap_out_reading}"
            assert snap_closed_reading["closed"] is True and snap_closed_reading["ringLen"] == 3, f"snap click close {snap_closed_reading}"
            assert snap_closed_reading["closeHidden"] is True, f"close button after snap close {snap_closed_reading}"
            assert staged_after_close["steps"] == {"draw": "done", "close": "done", "frontage": "current", "law": "locked"}, f"staged after close {staged_after_close}"
            assert staged_after_close["probeDisabled"] is False and staged_after_close["openingsDisabled"] is False and staged_after_close["aroundDisabled"] is False, f"staged after close enabled {staged_after_close}"
            assert staged_after_close["roadDisabled"] is True and staged_after_close["heightDisabled"] is True, f"staged after close still gated {staged_after_close}"
            assert staged_after_frontage["steps"]["frontage"] == "done" and staged_after_frontage["steps"]["law"] == "current", f"staged after frontage {staged_after_frontage}"
            assert staged_after_frontage["roadDisabled"] is False and staged_after_frontage["heightDisabled"] is False, f"staged after frontage enabled {staged_after_frontage}"
            assert staged_after_frontage["roadReason"]["hidden"] is True and staged_after_frontage["heightReason"]["hidden"] is True, f"staged after frontage reasons {staged_after_frontage}"
            assert band_readings["6"]["frontGapValue"] == "3.000 m", f"front gap road 6 {band_readings['6']}"
            assert band_readings["10"]["frontGapValue"] == "1.000 m", f"front gap road 10 {band_readings['10']}"
            assert band_readings["20"]["frontGapValue"] == "2.000 m", f"front gap road 20 {band_readings['20']}"
            assert "Tap an edge to mark it" in miss_tap_reading["stateMessage"], f"miss tap hint missing: {miss_tap_reading}"
            assert miss_tap_reading["ringUnchanged"] and miss_tap_reading["classesUnchanged"], f"miss tap changed ring or classes: {miss_tap_reading}"
            assert controls_reading["bearingDiffDrawDeg"] <= 0.01, f"bearing changed on right-drag in draw mode: {controls_reading['bearingBeforeDrawRightDrag']} -> {controls_reading['bearingAfterDrawRightDrag']}"
            assert vertex_drag_reading["draggingVertexAfterDown"] == 0, f"vertex drag did not start 30px from vertex0: {vertex_drag_reading}"
            assert vertex_drag_reading["previewRunsMidDelta"] <= 1, f"preview recomputes not coalesced for 12 synchronous moves: {vertex_drag_reading}"
            assert vertex_drag_reading["settledRunsMidDelta"] == 0, f"settled recompute ran mid-drag before pointerup: {vertex_drag_reading}"
            assert hint_in_draw["display"] == "none" or hint_in_draw["hidden"], f"hint chip visible in draw mode: {hint_in_draw}"
            assert hint_in_move_again["display"] != "none" and not hint_in_move_again["hidden"], f"hint chip not visible again in move mode: {hint_in_move_again}"
            assert controls_reading["bearingDiffDeg"] >= 5, f"bearing did not change via {controls_reading['bearingPath']}: before={controls_reading['bearingBeforeRotate']} after={controls_reading['bearingAfterRotate']} diff={controls_reading['bearingDiffDeg']}"
            if controls_reading["pitchGestureSupported"]:
                assert pitch_after_touch - pitch_before_touch >= 5, f"pitch touch diff: before={pitch_before_touch} after={pitch_after_touch}"
            else:
                assert pitch_after_touch == pitch_before_touch, f"pitch touch unsupported reading changed unexpectedly: before={pitch_before_touch} after={pitch_after_touch}"
            compass_transform = controls_reading["compassStaticCheckNotGesture"]["iconTransform"] or ""
            assert controls_reading["compassStaticCheckNotGesture"]["compassPresent"], f"compass missing in static pitch check: {controls_reading['compassStaticCheckNotGesture']}"
            assert "rotateX(30" in compass_transform, f"compass visualizePitch transform after static setPitch(30): {compass_transform!r}"
            vertex_centre_lng_delta = abs(vertex_centre_after[0] - vertex_centre_before[0])
            vertex_centre_lat_delta = abs(vertex_centre_after[1] - vertex_centre_before[1])
            assert vertex_centre_lng_delta <= 0.0001 and vertex_centre_lat_delta <= 0.0001, f"vertex drag in move mode panned the map: before={vertex_centre_before} after={vertex_centre_after}"
            assert vertex_ring_after and vertex_ring_before and vertex_ring_after[0] != vertex_ring_before[0], f"vertex drag in move mode did not move ring[0]: before={vertex_ring_before} after={vertex_ring_after}"
            assert timing_details_open_before is False, f"timing details not collapsed at start: {timing_details_open_before}"
            assert timing_details_open_after is True, f"timing details did not open on summary click: {timing_details_open_after}"
            assert "Slab — full envelope" in design_legend_a, f"design legend A: {design_legend_a!r}"
            assert "Tower — inset 3 m" in design_legend_b, f"design legend B: {design_legend_b!r}"
            assert design_layer_visibility and design_layer_visibility.get("unselected") == "none", f"design unselected layer visibility: {design_layer_visibility}"
            assert "fail" in height_fail_state["heightRowText"], f"height row at road 6 probe 24: {height_fail_state['heightRowText']}"
            assert "Height cap" in height_fail_state["heightRowText"], f"height row label: {height_fail_state['heightRowText']}"
            assert "17.999" in height_fail_state["heightRowText"], f"height row key number: {height_fail_state['heightRowText']}"
            assert "clause 49" in height_fail_state["heightRowText"].lower(), f"height row clause: {height_fail_state['heightRowText']}"
            front_count = int(panel["frontEdges"])
            plot_area_value = parse_number(panel["plotArea"]) or 0.0
            assert front_count >= 1, f"front edge count {front_count} < 1; panel={panel}"
            assert front_count == 1, f"front edge count {front_count} != 1 after toolbar-only marking; panel={panel}"
            assert closed, "plot did not close via toolbar-close"
            assert plot_area_value > 0, f"plot area not non-zero: {panel['plotArea']}"
            assert len(timing_rows_dom) >= 3, f"timing rows missing: {timing_rows_dom}"
            for row in timing_rows_dom:
                assert len(row) >= 7, f"timing row incomplete: {row}"
                float(row[3])
            assert all(abs(value) <= 0.001 for value in timing_deltas), f"timing deltas not zero within 0.001: {timing_deltas}"
            assert timing_rows and all(row.get("kernel") == "clipper-wasm" for row in timing_rows), f"timing rows kernel not clipper-wasm: {timing_rows}"
            assert not unexpected_console_before_fallback, f"unexpected console errors before fallback phase: {unexpected_console_before_fallback} (scoped overpass HTTP errors: {overpass_http_errors_before_fallback})"
            assert design_b_equation is not None, f"design B equation did not parse: {design_b_equation_text}"
            assert design_a_equation is not None, f"design A equation did not parse: {design_a_equation_text}"
            assert abs(design_b_equation["plateM2"] * design_b_equation["floors"] - design_b_equation["totalM2"]) <= 0.05, (
                f"design B equation product mismatch: {design_b_equation_text}"
            )
            assert abs(design_a_equation["plateM2"] * design_a_equation["floors"] - design_a_equation["totalM2"]) <= 0.05, (
                f"design A equation product mismatch: {design_a_equation_text}"
            )
            assert checklist_a_osr_pass, f"checklist A OSR at road 6 is not pass after plate resize: {checklist_a_text}"
            assert checklist_a_bangkok_pass, f"checklist A Bangkok open space at road 6 is not pass after plate resize: {checklist_a_text}"
            assert design_a_equation["plateM2"] < 5722.65, f"design A plate did not resize below clipper envelope plate 5722.6 at road 6: {design_a_equation_text}"
            assert {"far", "osr", "height", "large-condo-gate"}.issubset(set(checklist_b_row_ids)), (
                f"checklist B row ids missing: {checklist_b_row_ids}"
            )
            checklist_b_lower = (checklist_b_text or "").lower()
            assert "far" in checklist_b_lower, f"checklist B far label missing: {checklist_b_text}"
            assert "osr" in checklist_b_lower, f"checklist B osr label missing: {checklist_b_text}"
            assert "height" in checklist_b_lower, f"checklist B height label missing: {checklist_b_text}"
            assert "gate" in checklist_b_lower, f"checklist B gate label missing: {checklist_b_text}"
            assert design_pitch_m is not None and design_pitch_m >= 55, f"design pitch after View 3D: {design_pitch_m}"
            assert design_pitch_flat_m is not None and design_pitch_flat_m <= 1, f"design pitch after returning flat: {design_pitch_flat_m}"
            assert not live_wait_timed_out, f"live surroundings wait timed out: {live_reading}"
            assert (live_context_state or {}).get("source") == "live" and (live_context_state or {}).get("buildingCount", 0) > 0, f"live surroundings state {live_reading}"
            assert "Live OpenStreetMap" in live_label, f"live surroundings label {live_label}"
            assert not fallback_wait_timed_out, f"fallback surroundings wait timed out: {fallback_reading}"
            assert (fallback_context_state or {}).get("source") == "sample", f"fallback surroundings state {fallback_reading}"
            assert "Sample fallback" in fallback_label, f"fallback surroundings label {fallback_label}"
            no_plot_count = (no_plot_reading.get("contextState") or {}).get("buildingCount")
            assert no_plot_count is not None and no_plot_count > 0, f"no-plot sample count {no_plot_count}"
            assert f"Sample fallback ({no_plot_count} buildings" in no_plot_reading["surroundingsLabel"], f"no-plot sample label {no_plot_reading['surroundingsLabel']}"
            assert initial_sample_count is not None and initial_sample_count > 0, f"initial sample count {initial_sample_count}"
            assert f"Sample fallback ({initial_sample_count} buildings" in initial_fallback_label, f"initial sample label {initial_fallback_label}"
            assert f"Sample fallback ({initial_sample_count} buildings, live fetch failed:" in fallback_label, f"fallback sample label with count {fallback_label}"
            assert (fallback_context_state or {}).get("buildingCount") == initial_sample_count, f"fallback building count {(fallback_context_state or {}).get('buildingCount')} != sample count {initial_sample_count}"
            assert fallback_canvas_visible, "fallback map canvas is not visible"
            assert closed_fallback, "fallback triangle plot did not close"
            assert "Frontage marked:" in fallback_state_message and "edge(s)" in fallback_state_message, f"fallback panel state message {fallback_state_message}"
            fallback_console_errors = console_errors[len(console_errors_before_fallback):]
            assert all("ERR_FAILED" in text for text in fallback_console_errors), f"unexpected console errors in fallback phase: {fallback_console_errors}"
            assert "No design fits yet. Draw a plot, mark frontage, or widen the envelope." in no_design_fits_at_load["text"], f"no-design-fits text at load: {no_design_fits_at_load}"
            assert no_design_fits_at_load["hidden"] is False, f"no-design-fits not shown at load: {no_design_fits_at_load}"
            assert s4_reading["ringLen"] == 3 and s4_reading["closed"] is True, f"S4 mid-draw tool switch round trip did not close with all points: {s4_reading}"
            assert s3_after_undo["closed"] is False and s3_after_undo["ringLen"] == 2, f"S3 undo from closed left phantom closed state: {s3_after_undo}"
            assert s3_centre["centreHidden"] is False and s3_centre["crosshairHidden"] is False, f"S3 centre controls not visible again in draw tool: {s3_centre}"
            assert abs(s2_reading["zoomAfterClose"] - s2_reading["zoomBeforeClose"]) <= 0.01, f"S2 closing double-click zoomed the map: {s2_reading}"
            assert s2_reading["enabledAfterClose"] is False, f"S2 double-click zoom not suppressed right after close: {s2_reading}"
            assert s2_reading["closed"] is True, f"S2 closing double-click did not close plot: {s2_reading}"
            assert s2_reading["zoomAfterFresh"] - s2_reading["zoomBeforeFresh"] >= 0.2, f"S2 fresh double-click zoom in move mode did not increase after guard expiry: {s2_reading}"
            assert "Plot outline crosses itself." in s5_reading["message"], f"S5 bowtie message missing: {s5_reading}"
            assert s5_reading["closed"] is False, f"S5 bowtie marked closed: {s5_reading}"
            assert "No envelope yet" in s5_reading["envelope"], f"S5 bowtie envelope readout not empty: {s5_reading}"
            assert escape_readings["switch3BeforeAway"]["ringLen"] == 3 and escape_readings["switch3BeforeAway"]["closed"] is False, f"escape switch3 before away: {escape_readings['switch3BeforeAway']}"
            assert escape_readings["switch3Away"]["ringLen"] == 3 and escape_readings["switch3Away"]["closed"] is False, f"escape switch3 away did not preserve open ring: {escape_readings['switch3Away']}"
            assert escape_readings["switch3Back"]["ringLen"] == 3 and escape_readings["switch3Back"]["drawMode"] == "draw_polygon", f"escape switch3 back did not resume ring: {escape_readings['switch3Back']}"
            assert escape_readings["switch3Closed"]["ringLen"] == 4 and escape_readings["switch3Closed"]["closed"] is True, f"escape switch3 close did not close with all points: {escape_readings['switch3Closed']}"
            for _case in ("escape0", "escape1", "escape2", "escape3", "escape3Cleanup", "escapeToolbarFocus0", "escapeCentreFocus"):
                _r = escape_readings[_case]
                assert _r["ringLen"] == 0 and _r["edgeLen"] == 0 and _r["features"] == 0 and _r["closed"] is False and _r["drawMode"] == "simple_select" and "Drawing cancelled." in _r["message"] and "No envelope yet" in _r["envelope"] and _r["crosshairHidden"] is False and _r["centreHidden"] is False and _r["deleteEvents"] == 0, f"{_case} incomplete cancel: {_r}"
            assert escape_readings["escape3Before"]["ringLen"] == 3, f"escape3 setup did not draw 3 points: {escape_readings['escape3Before']}"
            assert escape_readings["escape3AfterFarClick"]["ringLen"] == 1 and escape_readings["escape3AfterFarClick"]["features"] == 1, f"one click after Escape did not start exactly one new point: {escape_readings['escape3AfterFarClick']}"
            assert escape_readings["afterCloseBefore"]["closed"] is True and escape_readings["afterCloseBefore"]["ringLen"] == 3, f"escape-after-close setup did not close: {escape_readings['afterCloseBefore']}"
            assert escape_readings["escapeAfterClose"]["ringLen"] == 3 and escape_readings["escapeAfterClose"]["closed"] is True and escape_readings["escapeAfterClose"]["envelope"] == escape_readings["afterCloseBefore"]["envelope"], f"Escape in move tool after close changed the closed plot: {escape_readings['escapeAfterClose']}"
            vd = escape_readings["vertexDragAfterEscape"]
            assert vd["draggingAfterDown"] == 0 and vd["ring0After"] and vd["ring0Before"] and vd["ring0After"] != vd["ring0Before"], f"vertex drag after close and Escape did not move ring0: {vd}"
            assert abs(vd["centreAfter"][0] - vd["centreBefore"][0]) <= 0.0001 and abs(vd["centreAfter"][1] - vd["centreBefore"][1]) <= 0.0001, f"vertex drag after Escape panned the map: {vd}"
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
