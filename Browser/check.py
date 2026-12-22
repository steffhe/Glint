"""Smoke-test the published site under the same project subpath as GitHub Pages."""
import base64
import json
import math
import os
import re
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


class FakeGemini:
    """Stands in for the voice server and Gemini Live, so checks need no key and send no audio."""

    def __init__(self, page):
        self.asked, self.heard, self.replies, self.connections, self.setup = [], 0, 0, 0, None
        self.loud = self.quiet = 0
        self.answers = []
        page.route("**/Glint/", self.page)
        page.route("https://voice.test/", self.token)
        page.route_web_socket(lambda url: url.startswith("wss://generativelanguage.googleapis.com/"), self.connect)

    def page(self, route):
        response = route.fetch()
        body, found = re.subn(r'name="glint-voice" content="[^"]*"',
                              'name="glint-voice" content="https://voice.test/"', response.text())
        assert found == 1
        route.fulfill(response=response, body=body)

    def token(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        self.asked.append(ask)
        if ask["passcode"] != "sparkle":
            return route.fulfill(status=401, headers=cors, json=dict(error="passcode"))
        route.fulfill(headers=cors, json=dict(token="auth_tokens/test", model="gemini-4-live"))

    def connect(self, socket):
        assert "BidiGenerateContentConstrained?access_token=auth_tokens%2Ftest" in socket.url
        self.connections += 1
        self.socket = socket
        socket.on_message(self.receive)

    def send(self, **message):
        self.socket.send(json.dumps(message).encode())

    def receive(self, text):
        message = json.loads(text)
        if "setup" in message:
            self.setup = message["setup"]
            self.send(setupComplete={})
            self.send(sessionResumptionUpdate=dict(newHandle=f"handle-{self.connections}", resumable=True))
            return
        if "toolResponse" in message:
            self.answers += message["toolResponse"]["functionResponses"]
            return
        audio = message["realtimeInput"]["audio"]
        assert audio["mimeType"] == "audio/pcm;rate=16000"
        data = base64.b64decode(audio["data"])
        assert len(data) == 2048
        samples = struct.unpack("<1024h", data)
        self.heard += 1
        if max(map(abs, samples)) > 1500:
            self.loud, self.quiet = self.loud + 1, 0
        elif self.loud:
            self.quiet += 1
        if self.loud > 8 and self.quiet == 14:
            self.loud = 0
            self.replies += 1
            tone = struct.pack("<4800h", *(int(9000 * math.sin(i / 9) * math.sin(math.pi * i / 4800)) for i in range(4800)))
            part = dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(tone).decode()))
            self.send(toolCall=dict(functionCalls=[dict(id=f"call-{self.replies}", name="show_feeling", args=dict(feeling="loving"))]))
            self.send(serverContent=dict(outputTranscription=dict(text="Hei! ")))
            for _ in range(5):
                self.send(serverContent=dict(modelTurn=dict(parts=[part])))
            self.send(serverContent=dict(outputTranscription=dict(text="Jeg er Glint.")))
            self.send(serverContent=dict(turnComplete=True))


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
                if response.status >= 400 and "voice.test" not in response.url else None)
        gemini = FakeGemini(page)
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
            talk = page.locator("#talk")
            press("#talk")
            expect(page.locator("#ask")).to_be_visible()
            page.screenshot(path=f"screens/{name}-passcode.png")
            page.locator("#passcode").fill("wrong")
            press("#ask .primary")
            expect(page.locator("#hint")).to_contain_text("passcode didn’t work")
            press("#talk")
            page.locator("#passcode").fill("sparkle")
            press("#ask .primary")
            expect(talk).to_have_text("End talk")
            expect(page.locator("#demo")).to_be_disabled()
            assert gemini.setup == dict(model="models/gemini-4-live"), gemini.setup
            page.evaluate("""() => { window.moods = []; const status = document.getElementById('status');
                new MutationObserver(() => moods.push(status.textContent)).observe(status, { childList: true }); }""")
            page.wait_for_function("window.moods.at(-1) === 'Speaking'", timeout=10000)
            assert page.evaluate("moods.slice(-3).join()") == "Listening,Thinking,Speaking", page.evaluate("moods")
            page.wait_for_timeout(350)
            page.screenshot(path=f"screens/{name}-talk.png")
            expect(page.locator("#hint")).to_have_text("Hei! Jeg er Glint.")
            assert gemini.answers == [dict(id="call-1", name="show_feeling", response=dict(output="ok"), scheduling="SILENT")], gemini.answers
            assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1")
            # Cutting in stops the reply at once.
            gemini.send(serverContent=dict(interrupted=True))
            expect(status).not_to_have_text("Speaking", timeout=400)
            # Google closes connections regularly. The conversation carries on with its memory.
            gemini.send(goAway=dict(timeLeft="5s"))
            expect(status).to_have_text("Speaking", timeout=10000)
            assert gemini.connections == 2 and gemini.asked[-1]["handle"] == "handle-1", gemini.asked
            press("#talk")
            expect(talk).to_have_text("Talk")
            expect(status).to_have_text("Classic")
            expect(page.locator("#demo")).to_be_enabled()
            heard = gemini.heard
            page.wait_for_timeout(300)
            assert gemini.heard == heard, "Audio was sent after the conversation ended"
            # The saved passcode starts the next one directly. A spent quota ends it with a reason.
            press("#talk")
            expect(talk).to_have_text("End talk")
            gemini.socket.close(code=1011, reason="You exceeded your current quota")
            expect(page.locator("#hint")).to_contain_text("free voice limit")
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
