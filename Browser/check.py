"""Smoke-test the published site under the same project subpath as GitHub Pages."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = os.getenv("GLINT_URL", "http://127.0.0.1:8028/Glint/")
Path("screens").mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for name, width, height in [("desktop", 1280, 800), ("phone", 390, 844), ("landscape", 844, 390)]:
        page = browser.new_page(viewport=dict(width=width, height=height),
                                has_touch=name != "desktop", is_mobile=name != "desktop")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: print(msg.type, msg.text[:500]) if msg.type in ("error", "warning") else None)
        page.on("response", lambda response: errors.append(str(response.status) + " " + response.url)
                if response.status >= 400 else None)
        page.goto(base)
        status = page.locator("#status")
        def press(selector):
            button = page.locator(selector)
            if name == "desktop":
                button.click()
            else:
                button.tap()
        try:
            page.wait_for_selector("#status:text-is('Classic'), #retry:visible", timeout=60000)
            assert not page.locator("#retry").is_visible(), "Glint failed to start"
            expect(page.locator("#visor canvas").first).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1")
            press("#motion")
            expect(page.locator("#chase")).to_be_disabled()
            page.wait_for_timeout(350)
            page.screenshot(path=f"screens/{name}.png")
            poses = set()
            for mood in ("Classic", "Listening", "Thinking", "Speaking", "Happy", "Sleeping"):
                press(f'[data-mood="{mood}"]')
                expect(status).to_have_text(mood)
                page.wait_for_timeout(180)
                poses.add(page.locator("#stage").screenshot())
            assert len(poses) == 6, "Expected six distinct rendered expressions"
            press("#touch")
            expect(status).to_have_text("Surprised")
            press("#motion")
            press("#demo")
            expect(status).to_have_text("Listening")
            press("#chase")
            expect(status).to_have_text("Classic")
            press("#full")
            expect(page.locator("footer")).to_be_hidden()
            press("#exit")
            expect(page.locator("footer")).to_be_visible()
            assert not errors, errors
            print(name, "passed")
        finally:
            page.screenshot(path=f"screens/{name}-end.png")
            page.close()
    browser.close()
