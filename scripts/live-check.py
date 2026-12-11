#!/usr/bin/env python3
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

APP_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = APP_DIR.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
DEFAULT_URL = "https://manancode.github.io/bangkok-plot-tool/"
EXPECTED_TIMING_M2 = [461.901, 738.984, 301.957]
SCREENSHOT = WORKSPACE_DIR / "live-site-demo.png"


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_URL
    console_errors = []
    http_status = None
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
                console_errors.append(message.text)

        def on_page_error(error):
            console_errors.append(str(error))

        page.on("console", on_console)
        page.on("pageerror", on_page_error)
        response = page.goto(url, wait_until="domcontentloaded", timeout=90000)
        http_status = response.status if response else None
        page.wait_for_function(
            "Array.isArray(window.__timingRows) && window.__timingRows.length === 3 && window.__contextState",
            timeout=90000,
        )
        page.wait_for_timeout(2000)
        page.evaluate(
            "() => { const d = document.getElementById('timing-details'); if (d && !d.open) d.querySelector('summary')?.click(); }"
        )
        page.wait_for_timeout(300)
        timing_rows_dom = page.evaluate(
            """() => Array.from(document.querySelectorAll('#timing-table tbody tr')).map((tr) =>
              Array.from(tr.children).map((td) => td.textContent))"""
        )
        timing_rows = page.evaluate("window.__timingRows || []")
        context_state = page.evaluate("window.__contextState || null")
        label = page.evaluate(
            "document.getElementById('surroundings-label')?.textContent || ''"
        )
        title = page.title()
        page.screenshot(path=str(SCREENSHOT))
        browser.close()

    result = {
        "url": url,
        "httpStatus": http_status,
        "timingRows": [
            {
                "shape": row.get("shape"),
                "medianMs": row.get("medianMs"),
                "label": row.get("label"),
                "kernel": row.get("kernel"),
                "areaM2": row.get("jsAreaM2"),
                "expectedM2": row.get("pythonExpectedM2"),
                "deltaM2": row.get("deltaM2"),
            }
            for row in timing_rows
        ],
        "surroundingsLabel": label,
        "source": (context_state or {}).get("source"),
        "count": (context_state or {}).get("buildingCount"),
        "timingRowsDomCount": len(timing_rows_dom),
        "consoleErrors": console_errors,
        "title": title,
        "screenshot": str(SCREENSHOT),
    }
    print(json.dumps(result))
    assert http_status == 200, f"live page http status {http_status}"
    assert len(result["timingRows"]) == 3, f"timing rows {result['timingRows']}"
    assert all(row["label"] == "browser timing" for row in result["timingRows"]), result["timingRows"]
    assert all(row["kernel"] == "clipper-wasm" for row in result["timingRows"]), result["timingRows"]
    assert [row["expectedM2"] for row in result["timingRows"]] == EXPECTED_TIMING_M2, result["timingRows"]
    assert all(abs(row["deltaM2"]) <= 0.01 for row in result["timingRows"]), result["timingRows"]
    assert label, "surroundings label is empty"
    assert re.search(r"(Live OpenStreetMap \(\d+ buildings|Sample fallback \(\d+ buildings)", label), label


if __name__ == "__main__":
    main()
