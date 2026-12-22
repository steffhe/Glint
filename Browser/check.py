"""Smoke-test the published site under the same project subpath as GitHub Pages."""
import math
import os
import struct
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = os.getenv("GLINT_URL", "http://127.0.0.1:8028/Glint/")
Path("screens").mkdir(exist_ok=True)

# Chrome loops this file as its microphone: two seconds of quiet, then two of a voice-like buzz.
voice = Path("screens/voice.wav").resolve()
with wave.open(str(voice), "wb") as out:
    out.setparams((1, 2, 48000, 0, "NONE", ""))
    out.writeframes(b"".join(
        struct.pack("<h", 0 if i < 96000 else int(9000 * (.6 + .4 * math.sin(i / 1900)) *
                    sum(math.sin(2 * math.pi * 150 * k * i / 48000) / k for k in range(1, 6)) / 2))
        for i in range(192000)))
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=[
        "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
        f"--use-file-for-fake-audio-capture={voice}"])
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
            press("#mic")
            expect(page.locator("#mic")).to_have_text("Mic on")
            expect(status).to_have_text("Listening", timeout=10000)
            page.wait_for_timeout(500)
            page.screenshot(path=f"screens/{name}-voice.png")
            expect(status).to_have_text("Classic", timeout=10000)
            expect(status).to_have_text("Listening", timeout=10000)
            press("#mic")
            expect(page.locator("#mic")).to_have_text("Mic off")
            expect(status).to_have_text("Classic")
            page.evaluate("""() => { navigator.mediaDevices.getUserMedia =
                () => Promise.reject(new DOMException('', 'NotAllowedError')); }""")
            press("#mic")
            expect(page.locator("#hint")).to_contain_text("Microphone blocked")
            expect(page.locator("#mic")).to_be_enabled()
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
