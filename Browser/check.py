"""Smoke-test the published site under the same project subpath as GitHub Pages."""
import base64
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import math
import os
import re
import struct
import time
import wave
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect, TimeoutError as Late

base = os.getenv("GLINT_URL", "http://127.0.0.1:8028/glint/")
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
        self.answers, self.mute, self.written = [], False, []
        self.notes, self.conversations = [], []
        self.searches, self.pictures = [], []
        self.linked, self.meeting, self.failed, self.passed = False, None, False, False
        self.shared, self.version = {}, 0
        self.spotify = None
        self.computer, self.sessions = False, []
        self.devices = []
        self.serve(page)
        page.route_web_socket(lambda url: url.startswith("wss://generativelanguage.googleapis.com/"), self.connect)

    def serve(self, page):
        """Another page served by this one is another device of yours."""
        page.route(re.compile(r"/glint/(\?.*)?$"), self.page)
        page.route("https://voice.test/", self.token)
        page.route("https://voice.test/events", self.events)
        page.route("https://voice.test/github", self.github)
        page.route("https://voice.test/videos", self.videos)
        page.route("https://voice.test/memory", self.memory)
        page.route("https://voice.test/shared", self.share)
        page.route("https://voice.test/spotify", self.client)
        page.route("https://voice.test/agents", self.agents)
        page.route("https://voice.test/push", self.push)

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

    def push(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        assert ask["passcode"] == "sparkle"
        if "subscription" in ask:
            assert ask["timeZone"]
            self.kinds, self.going = ask["kinds"], ask["going"]
            self.devices = [ask["subscription"]["endpoint"]]
        if "remove" in ask:
            self.devices.remove(ask["remove"])
        route.fulfill(headers=cors, json=dict(key="BAUG"))

    def events(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        assert ask["passcode"] == "sparkle"
        if not self.linked:
            return route.fulfill(status=404, headers=cors, json=dict(error="missing"))
        today = date.today()
        event = lambda uid, start, title, *more: "\r\n".join([
            "BEGIN:VEVENT", f"UID:{uid}", start, f"SUMMARY:{title}", *more, "END:VEVENT"])
        day = lambda ahead: (today + timedelta(ahead)).strftime("%Y%m%d")
        events = [event(1, f"DTSTART;VALUE=DATE:{day(0)}", "Julaften hos mormor og morfar på Nesodden"),
                  event(2, f"DTSTART:{day(1)}T100000", "Tannlege"),
                  event(3, f"DTSTART:{day(2)}T180000", "Trening", "RRULE:FREQ=DAILY;COUNT=5"),
                  ] if ask["calendar"] == "google" else [event(4, f"DTSTART:{day(1)}T120000", "Planning")]
        if self.meeting and ask["calendar"] == "outlook":
            events.append(event(5, f"DTSTART:{self.meeting:%Y%m%dT%H%M%SZ}", "Designmøte"))
        route.fulfill(headers=cors, content_type="text/calendar; charset=utf-8", body="\r\n".join(
            ["BEGIN:VCALENDAR", "VERSION:2.0", *events, "END:VCALENDAR"]))

    def github(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        assert json.loads(route.request.post_data)["passcode"] == "sparkle"
        # The last three days have contributions, the one before has none, and today has none yet.
        counts = [i * 7 % 5 for i in range(360)] + [0, 3, 1, 6, 0]
        item = lambda repo, title, state: dict(repo=repo, title=title, state=state, url=f"https://github.com/steffhe/{repo}/{state}")
        route.fulfill(headers=cors, json=dict(
            login="steffhe",
            days=[dict(date=(date.today() - timedelta(len(counts) - 1 - i)).isoformat(), count=count, level=min(count, 4))
                  for i, count in enumerate(counts)],
            builds=[item("Glint", "Set all text in Barlow", "success" if self.passed else "failure" if self.failed else "running"), item("Capshots", "Tune the HUD spacing on small screens", "failure"),
                    item("a-repository-with-a-long-name", "Update", "success"),
                    item("Website", "New front page", "success"), item("Notes", "Fix typo", "cancelled")],
            pulls=[item("Capshots", "Add a replay camera", "review"), item("Glint", "Set all text in Barlow", "open")]))

    def memory(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        if ask["passcode"] != "sparkle":
            return route.fulfill(status=401, headers=cors, json=dict(error="passcode"))
        number, before = max([note["number"] for note in self.notes], default=0) + 1, len(self.notes)
        if "remember" in ask:
            self.notes.append(dict(number=number, kind="fact", text=ask["remember"], at=time.time() * 1000))
        elif "forget" in ask:
            self.notes = [] if ask["forget"] == "all" else [note for note in self.notes if note["number"] not in ask["forget"]]
        elif "conversation" in ask:
            self.conversations.append(ask)
        route.fulfill(headers=cors, json=dict(notes=self.notes, number=number, forgot=before - len(self.notes)))

    def agents(self, route):
        """The same as Server/agents.js, which has tests of its own."""
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        assert ask["passcode"] == "sparkle"
        self.sessions = [each for each in self.sessions if each["id"] != ask.get("clear")]
        route.fulfill(headers=cors, json=dict(linked=self.computer, now=time.time() * 1000, sessions=self.sessions))

    def session(self, id, tool, project, state, minutes=0):
        self.computer = True
        new = dict(id=id, tool=tool, project=project, state=state, since=(time.time() - 60 * minutes) * 1000)
        if any(each["id"] == id for each in self.sessions):
            self.sessions = [new if each["id"] == id else each for each in self.sessions]
        else:
            self.sessions.append(new)

    def share(self, route):
        """The same rules as in Server/shared.js, which has tests of its own."""
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        assert ask["passcode"] == "sparkle"
        for change in ask.get("changes", []):
            if change["rev"] != self.shared.get(change["id"], {}).get("rev", 0):
                continue
            self.version += 1
            if change["value"] is None:
                del self.shared[change["id"]]
            else:
                self.shared[change["id"]] = {**change, "rev": self.version}
        route.fulfill(headers=cors, json=dict(store="test", version=self.version, items=list(self.shared.values())))

    def client(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        assert json.loads(route.request.post_data)["passcode"] == "sparkle"
        if not self.spotify:
            return route.fulfill(status=404, headers=cors, json=dict(error="missing"))
        route.fulfill(headers=cors, json=dict(app=self.spotify))

    def videos(self, route):
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        ask = json.loads(route.request.post_data)
        assert ask["passcode"] == "sparkle"
        self.searches.append(ask["search"])
        if ask["search"] == "too many":
            return route.fulfill(status=503, headers=cors, json=dict(error="quota"))
        if ask["search"] == "lava & lamps":  # Long enough to see the star at work.
            route.request.frame.page.wait_for_function("star().shape !== shape0")
        found = [] if ask["search"] == "nothing" else [
            dict(video=f"video-{i:05}", name=f"Lava lamps &amp; liquid shapes, part {i + 1}") for i in range(12)]
        route.fulfill(headers=cors, json=dict(videos=found))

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
        if "text" in message["realtimeInput"]:
            return self.written.append(message["realtimeInput"]["text"])
        if "video" in message["realtimeInput"]:
            assert message["realtimeInput"]["video"]["mimeType"] == "image/jpeg"
            return self.pictures.append((time.monotonic(), base64.b64decode(message["realtimeInput"]["video"]["data"])))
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
        if self.loud > 8 and self.quiet == 14 and not self.mute:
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


class FakeSpotify:
    """Stands in for Spotify's login and player, so checks need no account."""
    app = "0123456789abcdef0123456789abcdef"

    def __init__(self, page):
        self.calls, self.tokens, self.track, self.playing, self.fail = [], 0, 1, True, None
        self.page, self.asked = page, None
        self.shuffle, self.repeat, self.volume, self.started = False, "off", 40, None
        self.scope = "user-read-playback-state user-modify-playback-state"
        page.route("https://accounts.spotify.com/authorize?**", self.authorize)
        page.route("https://accounts.spotify.com/api/token", self.token)
        page.route("https://api.spotify.com/v1/me/player**", self.player)
        page.route("https://api.spotify.com/v1/me/player/**", self.player)
        page.route("https://api.spotify.com/v1/me/playlists?limit=20", self.playlists)
        page.route("https://api.spotify.com/v1/search?**", self.search)

    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Access-Control-Allow-Methods": "GET, PUT, POST"}

    def authorize(self, route):
        ask = {key: value[0] for key, value in parse_qs(urlparse(route.request.url).query).items()}
        assert ask["client_id"] == self.app and ask["code_challenge_method"] == "S256"
        self.asked = ask
        # A real redirect would skip the routes above and load the page with the real voice server.
        back = f"{ask['redirect_uri']}?code=fake&state={ask['state']}"
        # Nobody logs in that fast. If the page goes away in the middle of the tap, Chrome can lose the tap,
        # and then every later tap on the page waits for it.
        self.page.wait_for_timeout(500)
        route.fulfill(content_type="text/html", body=f"<script>location.replace({json.dumps(back)})</script>")

    def token(self, route):
        sent = {key: value[0] for key, value in parse_qs(route.request.post_data).items()}
        if sent["grant_type"] == "authorization_code":
            digest = hashlib.sha256(sent["code_verifier"].encode()).digest()
            assert base64.urlsafe_b64encode(digest).decode().rstrip("=") == self.asked["code_challenge"]
            assert sent["redirect_uri"] == self.asked["redirect_uri"]
        else:
            assert sent["refresh_token"] == f"refresh-{self.tokens}", sent
            if self.fail == "expired":
                return route.fulfill(status=400, headers=self.cors, json=dict(error="invalid_grant"))
        self.tokens += 1
        route.fulfill(headers=self.cors, json=dict(access_token=f"access-{self.tokens}",
                                                   refresh_token=f"refresh-{self.tokens}", expires_in=3600,
                                                   scope=self.scope))

    def playlists(self, route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=self.cors)
        assert "playlist-read-private" in self.scope
        names = ["Morning", "Focus", "A very long playlist name that needs two lines", "Fredag", "Julemusikk", "Gym"]
        route.fulfill(headers=self.cors, json=dict(items=[
            dict(name=name, uri=f"spotify:playlist:{i}", items=dict(total=30)) for i, name in enumerate(names)]))

    def search(self, route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=self.cors)
        query = parse_qs(urlparse(route.request.url).query)
        assert query["type"] == ["track"] and query["limit"] == ["10"]
        self.searched = query["q"][0]
        names = [] if self.searched == "nothing" else ["Take On Me", "A very long song title that never fits on a single line"] * 5
        route.fulfill(headers=self.cors, json=dict(tracks=dict(items=[
            dict(name=name, uri=f"spotify:track:{i}", artists=[dict(name="a-ha")], album=dict(uri=f"spotify:album:{i}"))
            for i, name in enumerate(names)])))

    def player(self, route):
        request = route.request
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=self.cors)
        if request.headers["authorization"] != f"Bearer access-{self.tokens}" or self.fail == "expired":
            return route.fulfill(status=401, headers=self.cors)
        action, query = urlparse(request.url).path.split("/")[-1], parse_qs(urlparse(request.url).query)
        if action == "devices":
            return route.fulfill(headers=self.cors, json=dict(devices=[]))
        if request.method == "GET":
            return route.fulfill(headers=self.cors, json=dict(
                shuffle_state=self.shuffle, repeat_state=self.repeat,
                device=dict(name="Kitchen", volume_percent=self.volume, supports_volume=True),
                is_playing=self.playing, progress_ms=60000, actions=dict(disallows=dict(skipping_prev=True)),
                item=dict(name=f"Spotify song {self.track}", duration_ms=180000, artists=[dict(name="Ane"), dict(name="Bo")],
                          external_urls=dict(spotify=f"https://open.spotify.com/track/{self.track}"))))
        self.calls.append(action)
        if self.fail == "device":
            return route.fulfill(status=404, headers=self.cors)
        if action in ("play", "pause"):
            self.playing = action == "play"
        self.track += action == "next"
        if action == "shuffle":
            self.shuffle = query["state"] == ["true"]
        if action == "repeat":
            self.repeat = query["state"][0]
        if action == "volume":
            self.volume = int(query["volume_percent"][0])
        if request.post_data:
            self.started = json.loads(request.post_data)
        route.fulfill(status=204, headers=self.cors)


def log_in(page, name, press, fake):
    fake.asked = None
    try:
        press("#music [value=connect]")
    except Late:
        # This tap leaves the page, and on GitHub it sometimes never reports back. It counts only if the login was opened.
        print(name, "tap on Connect Spotify never reported back, login opened:", bool(fake.asked), "at", page.url)
        if not fake.asked:
            raise


def spotify(page, name, press, gemini):
    fake = FakeSpotify(page)
    title, toggle, hint = (page.locator(at) for at in ("[data-player=title]", "[data-player=toggle]", "#hint"))
    press('#pages [aria-label="Music"]')
    press("[data-player=change]")
    expect(page.locator("[data-address]")).to_have_text(base)
    expect(page.locator("#music [data-setup]")).to_be_visible()  # Cloudflare has no Client ID yet.
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-spotify-setup.png")
    page.locator("#music [name=app]").fill("nonsense")
    press("#music [value=connect]")
    expect(page.locator("#music")).to_be_visible()
    page.locator("#music [name=app]").fill(fake.app)
    log_in(page, name, press, fake)
    expect(title).to_have_text("Spotify song 1", timeout=60000)
    assert page.url == base, page.url
    expect(page.locator('#pages [aria-label="Music"]')).to_have_attribute("aria-current", "true")
    expect(page.locator("[data-player=time]")).to_have_text("Ane, Bo")
    expect(page.locator("[data-player=link]")).to_have_attribute("href", "https://open.spotify.com/track/1")
    expect(page.locator("[data-player=back]")).to_be_disabled()
    page.wait_for_timeout(1500)
    page.screenshot(path=f"screens/{name}-spotify.png")
    press("[data-player=next]")
    expect(title).to_have_text("Spotify song 2")
    press("[data-player=toggle]")
    expect(toggle).to_have_attribute("aria-label", "Play")
    page.wait_for_timeout(900)  # The button changes before Spotify has answered.
    fake.fail = "device"
    press("[data-player=toggle]")
    expect(hint).to_contain_text("start a song first")
    fake.fail = None
    # An old token is replaced without a new login. Talking pauses the music.
    page.evaluate("""() => { const saved = JSON.parse(localStorage['glint-spotify']);
        localStorage['glint-spotify'] = JSON.stringify({ ...saved, until: 0 }); }""")
    press("[data-player=toggle]")
    expect(toggle).to_have_attribute("aria-label", "Pause")
    page.wait_for_timeout(900)
    assert fake.tokens == 2 and fake.playing, (fake.tokens, fake.calls)
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    page.wait_for_timeout(300)
    assert not fake.playing and fake.calls == ["next", "pause", "play", "play", "pause"], fake.calls
    press("#talk")
    expect(page.locator("#talk")).to_have_text("Talk")

    # Above the song: volume and order. A drag on the line's knob must not turn the page.
    touch = name != "desktop"
    press('#pages [aria-label="Music"]')
    page.wait_for_timeout(1200)
    swipe(page, 1, touch, vertical=True)
    level(page, 0)
    expect(page.locator("[data-player=device]")).to_have_text("Kitchen")
    line = page.locator("[data-player=volume]").bounding_box()
    (page.touchscreen.tap if touch else page.mouse.click)(line["x"] + 22 + (line["width"] - 44) * .75, line["y"] + 22)
    expect(page.locator("[data-player=volume]")).to_have_value(re.compile(r"0\.7[456]"))
    press("[data-player=shuffle]")
    press("[data-player=repeat]")
    expect(page.locator("[data-player=repeat]")).to_have_attribute("aria-label", "Repeat all")
    page.wait_for_timeout(1500)
    assert abs(fake.volume - 75) < 2 and fake.shuffle and fake.repeat == "context", (fake.volume, fake.shuffle, fake.repeat)
    page.screenshot(path=f"screens/{name}-volume.png")
    page.keyboard.press("ArrowDown")
    level(page, 1)

    # Below it: playlists, once an older login has been extended.
    swipe(page, -1, touch, vertical=True)
    level(page, 2)
    fake.scope += " playlist-read-private"
    press(".list button >> text=Allow playlists")
    expect(page.locator(".list")).to_have_count(2, timeout=60000)
    assert "playlist-read-private" in fake.asked["scope"]
    page.wait_for_timeout(1200)
    swipe(page, -1, touch, vertical=True)
    level(page, 2)
    page.screenshot(path=f"screens/{name}-playlists.png")
    fake.shuffle = False
    press(".list button >> text=Focus")
    level(page, 1)
    expect(toggle).to_have_attribute("aria-label", "Pause")
    page.wait_for_timeout(700)
    assert fake.shuffle and fake.started["context_uri"] == "spotify:playlist:1", fake.started
    assert 0 <= fake.started["offset"]["position"] < 30
    # Type to find a song. The search bar stays put, and the playlists come back afterwards.
    find, songs = page.locator("#player .find input"), page.locator(".list button")
    for text, count in (("nothing", 0), ("a-ha & friends", 10)):
        find.fill(text)
        page.keyboard.press("Enter")
        expect(page.locator(".list h3").first).to_have_text("Songs" if count else "Nothing found")
        expect(songs).to_have_count(count)
        assert fake.searched == text
    level(page, 2)
    page.screenshot(path=f"screens/{name}-songs.png")
    still = find.bounding_box()
    swipe(page, -1, touch, vertical=True)
    level(page, 3)
    assert find.bounding_box() == still
    songs.nth(5).tap() if touch else songs.nth(5).click()
    level(page, 1)
    page.wait_for_timeout(700)
    assert fake.started == dict(context_uri="spotify:album:5", offset=dict(uri="spotify:track:5")), fake.started
    page.screenshot(path=f"screens/{name}-song.png")
    press("#player .find button")
    expect(songs).to_have_count(6)
    expect(find).to_have_value("")
    # The same from the keypad. An empty playlist key asks which one first.
    press('#pages [aria-label="Keys"]')
    page.wait_for_timeout(1200)
    keys = page.locator('[aria-label="Everyday keys"] .key')
    expect(keys.nth(6)).to_have_text("Pause")
    press('[aria-label="Everyday keys"] .key:nth-child(9)')
    page.locator("#key [name=list]").select_option("Focus")
    press("#key [value=save]")
    expect(keys.nth(8)).to_have_text("Focus")
    press('[aria-label="Everyday keys"] .key:nth-child(9)')
    page.wait_for_timeout(700)
    assert fake.started["context_uri"] == "spotify:playlist:1", fake.started
    press('[aria-label="Everyday keys"] .key:nth-child(7)')
    expect(keys.nth(6)).to_have_text("Play")
    page.wait_for_timeout(700)
    assert not fake.playing
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    page.wait_for_timeout(500)
    assert not fake.playing
    # Starting the music again ends the conversation, so the two never overlap.
    press('#pages [aria-label="Music"]')
    press("[data-player=toggle]")
    expect(page.locator("#talk")).to_have_text("Talk")
    fake.fail = "expired"
    expect(hint).to_contain_text("login has expired", timeout=12000)
    expect(page.locator("[data-player=connect]")).to_be_visible()
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-music-start.png")

    # A device that never had the Client ID gets it from Cloudflare, and only the login is left.
    fake.fail, gemini.spotify = None, fake.app
    page.evaluate("localStorage.removeItem('glint-spotify-app')")
    press("[data-player=connect]")
    expect(page.locator("#music [value=connect]")).to_be_enabled()
    expect(page.locator("#music [data-setup]")).to_be_hidden()
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-spotify-found.png")
    log_in(page, name, press, fake)
    expect(title).to_have_text(re.compile("Spotify song"), timeout=60000)
    press("[data-player=change]")
    press("#music [value=disconnect]")
    expect(page.locator("[data-player=connect]")).to_be_visible()


def swipe(page, direction, touch, vertical=False):
    """Drags across the visor. Phones get real touch events, so touch-action is tested too."""
    box = page.locator("#screen").bounding_box()
    if vertical:
        x, y = box["x"] + box["width"] * .5, box["y"] + box["height"] * (.5 - .3 * direction)
        steps = [(x + i, y + direction * box["height"] * .6 * i / 8) for i in range(9)]
    else:
        x, y = box["x"] + box["width"] * (.5 - .2 * direction), box["y"] + box["height"] * .5
        steps = [(x + direction * box["width"] * .4 * i / 8, y + i) for i in range(9)]
    if touch:
        client = page.context.new_cdp_session(page)
        send = lambda kind, *at: client.send("Input.dispatchTouchEvent", dict(
            type=kind, touchPoints=[dict(x=px, y=py) for px, py in at]))
        send("touchStart", steps[0])
        for step in steps[1:]:
            send("touchMove", step)
            page.wait_for_timeout(16)
        send("touchEnd")
        client.detach()
    else:
        page.mouse.move(*steps[0])
        page.mouse.down()
        for step in steps[1:]:
            page.mouse.move(*step)
            page.wait_for_timeout(16)
        page.mouse.up()


def follow(page):
    """Waits until the star rests on the dot of the open page."""
    page.wait_for_function("""() => { const dot = document.querySelector('#pages [aria-current=true]').getBoundingClientRect(), at = star();
        return Math.hypot(at.x - dot.x - dot.width / 2, at.y - dot.y - dot.height / 2) < 2; }""")


def level(page, index, widget="player"):
    """Waits until a page above or below the song or the clock has settled."""
    page.wait_for_function("""([i, widget]) => +document.querySelectorAll(`#${widget} .levels i`)[i]?.style.getPropertyValue('--near') === 1
        && !document.getElementById('screen').style.scale""", arg=[index, widget])


class FakeTravel:
    """Stands in for Entur and MET Norway."""

    def __init__(self, page):
        self.cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}
        self.asked, self.began, self.late = [], datetime.now(timezone.utc), 0
        page.route("https://api.entur.io/**", self.entur)
        page.route("https://api.met.no/**", self.weather)

    def entur(self, route):
        request = route.request
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=self.cors)
        assert request.headers["et-client-name"] == "glint-companion"
        if "autocomplete" in request.url:
            number, stop = (59872, "Oslo S") if "q=oslo" in request.url else (58366, "Jernbanetorget")
            return route.fulfill(headers=self.cors, json=dict(features=[dict(
                properties=dict(id=f"NSR:StopPlace:{number}", names=dict(default=stop, display=f"{stop}, Oslo")),
                geometry=dict(coordinates=[10.75123, 59.91187]))]))
        self.asked.append(json.loads(request.post_data)["query"])
        trains = "whiteListedModes: [rail]" in self.asked[-1]
        call = lambda minutes, line, mode, to, **more: dict(
            aimedDepartureTime=(self.began + timedelta(minutes=minutes)).isoformat(),
            expectedDepartureTime=(datetime.now(timezone.utc) + timedelta(minutes=minutes + self.late, seconds=20)).isoformat(),
            realtime=True, cancellation=False, destinationDisplay=dict(frontText=to),
            serviceJourney=dict(id=f"NSB:ServiceJourney:{line}", line=dict(publicCode=line, transportMode=mode))) | more
        route.fulfill(headers=self.cors, json=dict(data=dict(stopPlace=dict(estimatedCalls=[call for call in [
            call(0, "5", "metro", "Ringen via Majorstuen"), call(4, "17", "tram", "Grefsen"),
            call(6, "31", "bus", "Tonsenhagen", cancellation=True), call(95, "L2", "rail", "Ski", realtime=False),
            call(100, "B1", "water", "Nesoddtangen")]
            if not trains or call["serviceJourney"]["line"]["transportMode"] == "rail"]))))

    def weather(self, route):
        assert route.request.url.endswith("?lat=59.91&lon=10.75"), route.request.url
        start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        route.fulfill(headers=self.cors, json=dict(properties=dict(timeseries=[dict(
            time=(start + timedelta(hours=hour)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            data=dict(instant=dict(details=dict(air_temperature=2.4 - hour)),
                      next_1_hours=dict(summary=dict(symbol_code="lightrainshowers_day")))) for hour in range(30)])))


def fits(page, label):
    """All nine keys are on the stage, none covers another, and no name is wider than its key."""
    problem = page.evaluate("""label => { const stage = document.getElementById('stage').getBoundingClientRect();
        const keys = [...document.querySelectorAll(`[aria-label="${label}"] .key`)], boxes = keys.map(key => key.getBoundingClientRect());
        if (boxes.length !== 9) return 'count';
        for (const [i, a] of boxes.entries()) {
            if (a.top < stage.top || a.bottom > stage.bottom || a.left < 0 || a.right > innerWidth || a.width < 44 || a.height < 38) return `key ${i}`;
            if (boxes.some((b, j) => j > i && a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1)) return `${i} overlaps`;
            for (const part of keys[i].querySelectorAll('.face > *, .name')) {
                const box = part.getBoundingClientRect();
                if (box.width && (box.left < a.left - 1 || box.right > a.right + 1 || box.top < a.top - 1 || box.bottom > a.bottom + 1)) return `${i} ${part.textContent}`;
            }
        } }""", label)
    assert not problem, problem


def keypad(page, name, press, touch, at):
    """The everyday keys, and your own links on the last layout. The developer keys wait for GitHub."""
    everyday, links = page.locator('[aria-label="Everyday keys"] .key'), page.locator('[aria-label="Links keys"] .key')
    key = lambda number, layout="Everyday": f'[aria-label="{layout} keys"] .key:nth-child({number})'
    page.evaluate("() => { window.opened = []; window.open = url => { opened.push(url); }; }")
    expect(everyday.nth(3)).to_contain_text("L2 Ski")
    expect(everyday.nth(4)).to_contain_text("Rain")
    expect(everyday.nth(5)).to_contain_text("Julaften")
    page.wait_for_timeout(500)
    fits(page, "Everyday keys")
    page.screenshot(path=f"screens/{name}-keys-everyday.png")
    # Focus runs on the timer, and starts with the night clock.
    before = page.locator("#timer .drop span").text_content()
    everyday.nth(1).click(button="right")
    expect(page.locator("#key [name=url]")).to_be_hidden()
    page.locator("#key [name=minutes]").fill("30")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-key-dialog.png")
    press("#key [value=save]")
    expect(everyday.nth(1)).to_have_text("Focus 30 min")
    press(key(2))
    expect(page.locator("#night")).to_be_visible()
    press("#touch")
    expect(page.locator("#night")).to_be_hidden()
    press('#pages [aria-label="Keys"]')
    at(6)
    expect(everyday.nth(1)).to_have_attribute("aria-pressed", "true")
    expect(everyday.nth(1)).to_contain_text("29:")
    expect(everyday.nth(0)).to_have_text("Timer")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-keys-focus.png")
    press(key(2))
    expect(everyday.nth(1)).to_have_text("Focus 30 min")
    expect(page.locator("#timer .drop span")).to_have_text(before)
    # A key that needs something else opens it.
    press(key(4))
    at(2)
    level(page, 0, "today")
    press('#pages [aria-label="Keys"]')
    at(6)

    for index in (1, 2, 3):
        swipe(page, -1, touch, vertical=True)
        level(page, index, "keypad")
    # Starting a swipe on a key must not press it.
    swipe(page, 1, touch)
    at(5)
    swipe(page, -1, touch)
    at(6)
    assert page.evaluate("opened.length") == 0
    for _ in range(3):
        page.keyboard.press("ArrowDown")
    level(page, 3, "keypad")
    press(key(6, "Links"))
    form = page.locator("#key")
    form.locator("[name=name]").fill("Verdens Gang, nyheter hele dagen")
    form.locator("[name=url]").fill("javascript:alert(1)")
    press("#key [value=save]")
    expect(form).to_be_visible()
    form.locator("[name=url]").fill("vg.no")
    press("#key [value=save]")
    expect(links.nth(5)).to_contain_text("Verdens Gang, nyheter hele dagen")
    page.wait_for_timeout(500)
    fits(page, "Links keys")
    page.screenshot(path=f"screens/{name}-keys-links.png")
    press(key(6, "Links"))
    assert page.evaluate("opened") == ["https://vg.no/"]
    links.nth(5).click(button="right")
    press("#key [value=remove]")
    expect(links.nth(5)).to_have_attribute("aria-label", "Add a key")


def coding(page, name, press, gemini):
    """The sessions on your computer, and Glint telling you when one needs you."""
    notice, status = page.locator("#notice button"), page.locator("#status")
    keys = page.locator('[aria-label="AI coding keys"] .key')
    key = lambda number: f'[aria-label="AI coding keys"] .key:nth-child({number})'
    press('#pages [aria-label="Keys"]')
    expect(page.locator("#pages [aria-current=true]")).to_have_attribute("aria-label", "Keys")
    for _ in range(2):
        page.keyboard.press("ArrowDown")
    level(page, 2, "keypad")
    expect(keys.nth(0)).to_have_text("Claude")
    fits(page, "AI coding keys")
    press(key(9))
    dialog = page.locator("#connect-agents")
    expect(dialog.locator("code").first).to_contain_text("/glint/glint-helper.mjs')")
    expect(dialog.locator("[name=passcode]")).to_have_value("sparkle")
    page.wait_for_timeout(800)
    page.screenshot(path=f"screens/{name}-agents-setup.png")
    gemini.session("a", "claude", "Glint", "working", 3)
    gemini.session("b", "codex", "Capshots", "done", 2)
    gemini.session("c", "copilot", "a-repository-with-a-long-name", "working")
    gemini.session("d", "claude", "Glint", "working")
    press("#connect-agents .primary")
    expect(keys.nth(0)).to_have_attribute("aria-label", "Claude · Glint, working")
    expect(keys.nth(1)).to_have_attribute("data-state", "done")
    expect(keys.nth(3)).to_have_text("Claude · Glint 2")
    expect(keys.nth(4)).to_have_attribute("aria-label", "No session")
    press(key(1))
    expect(page.locator("#hint")).to_have_text("Claude has been working in Glint for 3 min")
    # A finished one is put away.
    press(key(2))
    expect(keys.nth(1)).to_contain_text("a-repository")
    expect(keys.nth(3)).to_have_attribute("aria-label", "No session")
    # One that needs you stands out, and Glint says so if it goes on.
    press('#pages [aria-label="Glint"]')
    page.wait_for_timeout(8200)
    gemini.session("a", "claude", "Glint", "waiting")
    expect(notice).to_have_text("Claude needs youGlint", timeout=25000)
    expect(status).to_have_text("Surprised")
    page.wait_for_timeout(1500)
    page.screenshot(path=f"screens/{name}-alert-agent.png")
    press("#notice button")
    expect(notice).to_be_hidden()
    level(page, 2, "keypad")
    expect(keys.nth(0)).to_have_attribute("aria-label", "Claude · Glint, needs you")
    expect(keys.nth(8)).to_have_text("1Needs you")
    gemini.session("b", "codex", "Capshots", "done")
    expect(keys.nth(3)).to_have_attribute("data-state", "done", timeout=10000)
    fits(page, "AI coding keys")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-keys-coding.png")
    # You answered, and a little later it is done.
    gemini.session("a", "claude", "Glint", "working", 2)
    expect(keys.nth(0)).to_have_attribute("data-state", "working", timeout=10000)
    gemini.session("a", "claude", "Glint", "done")
    expect(page.locator("#hint")).to_have_text("Claude is done · Glint", timeout=10000)
    gemini.sessions = []
    press('#pages [aria-label="Glint"]')


def views(page, name, press, touch, at):
    """The timer above the clock, Today with its departures, and night mode."""
    travel = FakeTravel(page)
    for _ in range(3):
        page.keyboard.press("ArrowUp")
    level(page, 0, "clock")
    drop, text = page.locator("#timer .drop"), page.locator("#timer .drop span")
    expect(text).to_have_text("5:00")
    press('[aria-label="Longer"]')
    expect(text).to_have_text("6:00")
    for _ in range(9):
        press('[aria-label="Shorter"]')
    expect(text).to_have_text("1:00")
    press("#timer .drop")
    expect(text).to_have_text("0:58", timeout=4000)
    press('[aria-label="One more minute"]')
    expect(text).to_have_text(re.compile("1:5"))
    press("#timer .drop")
    expect(drop).to_have_attribute("aria-label", "Start timer")
    page.wait_for_timeout(600)
    page.screenshot(path=f"screens/{name}-timer.png")
    press("#timer .drop")
    # Nearly a minute later, wherever you are, Glint tells you.
    page.evaluate("() => { const now = Date.now; Date.now = () => now() + 119000; }")
    expect(page.locator("#status")).to_have_text("Surprised")
    expect(page.locator("#hint")).to_have_text("Time’s up!")
    at(0)
    expect(page.locator("#status")).to_have_text("Happy", timeout=6000)
    page.evaluate("() => { const now = Date.now; Date.now = () => now() - 119000; }")

    press("#dim")
    expect(page.locator("#night")).to_be_visible()
    expect(page.locator("header")).to_be_hidden()
    page.wait_for_timeout(1300)
    page.screenshot(path=f"screens/{name}-night.png")
    swipe(page, -1, touch)
    at(0)
    if page.locator("#night").is_visible():
        press("#touch")
    expect(page.locator("#night")).to_be_hidden()
    expect(page.locator("header")).to_be_visible()

    press('#pages [aria-label="Today"]')
    at(2)
    expect(page.locator(".upcoming")).to_contain_text("Julaften")
    page.wait_for_timeout(500)
    page.screenshot(path=f"screens/{name}-today-start.png")
    # Trains have a station of their own, above Today.
    swipe(page, 1, touch, vertical=True)
    level(page, 0, "today")
    press("[aria-label=Trains] .stop")
    expect(page.locator("#stops h2")).to_have_text("Your train station")
    page.locator("#stops input").press_sequentially("oslo")
    press(".results button")
    trains = page.locator("[aria-label=Trains] .call")
    expect(trains).to_have_count(1)
    expect(trains).to_have_text(re.compile(r"^L2Ski\d\d:\d\d$"))
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-trains.png")
    swipe(page, -1, touch, vertical=True)
    level(page, 1, "today")
    expect(page.locator(".sky")).to_contain_text("Choose your stop")
    press(".sky")
    page.locator("#stops input").press_sequentially("jernb")
    page.wait_for_selector(".results button")
    page.screenshot(path=f"screens/{name}-stop.png")
    press(".results button")
    expect(page.locator(".sky")).to_contain_text("2°Rain")
    for item in ("Kjøpe julegaver til mamma og pappa", "Ringe Ola", "Vanne plantene", "Pakke"):
        press(".todos .add")
        page.locator("#todo input").fill(item)
        page.keyboard.press("Enter")
    expect(page.locator(".todos .add")).to_contain_text("1 more")
    # The button shows all of them, and one can be ticked off there too.
    press(".todos .add")
    every = page.locator("#todo .todos button")
    expect(every).to_have_count(4)
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-todos.png")
    press("#todo .todos button >> text=Pakke")
    expect(every.nth(3)).to_have_attribute("aria-pressed", "true")
    press("#todo .todos button >> text=Pakke")
    expect(every.nth(3)).to_have_attribute("aria-pressed", "false")
    press("#todo [value=cancel]")
    expect(page.locator("#todo")).to_be_hidden()
    press("#overview .todos button >> text=Ringe Ola")
    page.wait_for_function("star().burst")
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-today.png")
    expect(page.locator("#overview .todos")).to_contain_text("Pakke", timeout=5000)
    expect(page.locator("#overview .todos")).not_to_contain_text("Ringe Ola")
    swipe(page, -1, touch, vertical=True)
    level(page, 2, "today")
    calls = page.locator("[aria-label=Departures] .call")
    expect(calls).to_have_count(5)
    expect(calls.nth(0)).to_have_text("5Ringen via MajorstuenNow")
    expect(calls.nth(1)).to_have_text("17Grefsen4 min")
    expect(calls.nth(2)).to_contain_text("Cancelled")
    assert '"NSR:StopPlace:58366"' in travel.asked[-1] and "rail" not in travel.asked[-1]
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-departures.png")
    # Choosing either station leaves the other alone. Both pages with departures follow the same stop.
    title = page.locator("[aria-label=Trains] .stop")
    expect(title).to_have_text("Trains · Oslo S")
    expect(page.locator("[aria-label=Departures] .stop")).to_have_text(["Departures · Jernbanetorget"] * 2)
    press(".board:not([inert]) .stop")
    page.locator("#stops input").press_sequentially("oslo")
    press(".results button >> text=Oslo S")
    expect(page.locator("[aria-label=Departures] .stop").first).to_have_text("Departures · Oslo S")
    page.keyboard.press("ArrowUp")
    page.keyboard.press("ArrowUp")
    level(page, 0, "today")
    press("[aria-label=Trains] .stop")
    page.locator("#stops input").press_sequentially("jernb")
    press(".results button >> text=Jernbanetorget")
    expect(title).to_have_text("Trains · Jernbanetorget")
    expect(page.locator("[aria-label=Departures] .stop").first).to_have_text("Departures · Oslo S")


def lost_tap(page, press):
    """A finger that taps presses the button once, whether Chrome sends the click or forgets it."""
    motion = page.locator("#motion")
    finger = """button => {
        const box = button.getBoundingClientRect(), at = { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientX: box.x + 9, clientY: box.y + 9 };
        for (const kind of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(kind, at));
    }"""
    for pressed in ("false", "true"):
        motion.evaluate(finger)
        expect(motion).to_have_attribute("aria-pressed", pressed)
    for pressed in ("false", "true"):
        press("#motion")
        page.wait_for_timeout(300)
        expect(motion).to_have_attribute("aria-pressed", pressed)
    page.evaluate("caught.length = 0")


def chess(page, name, press, touch):
    """A game against Glint: by tapping, by dragging, and to the end."""
    line, squares = page.locator("#chess p"), "#chess .squares"
    square = lambda at: page.locator(f"{squares} [aria-label^={at}]")
    tap = lambda at: press(f"{squares} [aria-label^={at}]")
    def seat():
        """How far the face is from its seat, and how much smaller than its own page."""
        return page.evaluate("""() => { const middle = each => { const box = each.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2, box.width]; };
            const [x, y, width] = middle(document.getElementById('visor')), [a, b] = middle(document.querySelector('#chess .seat'));
            return [Math.hypot(x - a, y - b), width / document.getElementById('screen').clientWidth]; }""")
    def seed(played, side):
        """Goes on from these moves, as if another tab had played them."""
        page.evaluate("""([played, side]) => { localStorage['glint-chess'] = JSON.stringify({ level: 0, side, played: played.split(' ') });
            dispatchEvent(new StorageEvent('storage', { key: 'glint-chess' })); }""", [played, side])
    expect(line).to_have_text("Your turn")
    expect(page.locator("#chess .undo")).to_be_disabled()
    page.wait_for_timeout(900)
    away, size = seat()
    assert away < 2 and size < .8, (away, size)
    assert page.evaluate("""() => { const stage = document.getElementById('stage').getBoundingClientRect();
        return [...document.querySelectorAll('#chess > *')].every(each => { const box = each.getBoundingClientRect();
            return box.top >= stage.top - 1 && box.bottom <= stage.bottom + 1 && box.left >= 0 && box.right <= innerWidth; }); }""")
    # Neither an empty square nor one of Glint's pieces can be picked up.
    tap("e5")
    tap("e7")
    expect(page.locator(f"{squares} .chosen")).to_have_count(0)
    tap("g1")
    expect(page.locator(f"{squares} .target")).to_have_count(2)
    page.wait_for_timeout(500)
    page.screenshot(path=f"screens/{name}-chess.png")
    tap("e2")
    tap("e4")
    expect(line).to_have_text(re.compile("^Glint: "), timeout=15000)
    expect(square("e4")).to_have_attribute("aria-label", "e4, white pawn")
    # The star lands on the square that Glint moved to.
    page.wait_for_function("""() => { const at = star(), to = document.querySelector('#chess p').textContent.slice(-2);
        const box = document.querySelector(`#chess [aria-label^=${to}]`).getBoundingClientRect();
        return at.x > box.left && at.x < box.right && at.y > box.top && at.y < box.bottom; }""")
    page.screenshot(path=f"screens/{name}-chess-answer.png")
    assert page.evaluate("JSON.parse(localStorage['glint-chess']).played.length") == 2
    # Dragging a piece moves it, not the pages.
    a, b = (square(at).bounding_box() for at in ("g1", "f3"))
    path = [(a["x"] + a["width"] / 2 + (b["x"] - a["x"]) * i / 6, a["y"] + a["height"] / 2 + (b["y"] - a["y"]) * i / 6) for i in range(7)]
    if touch:
        client = page.context.new_cdp_session(page)
        send = lambda kind, *at: client.send("Input.dispatchTouchEvent", dict(type=kind, touchPoints=[dict(x=x, y=y) for x, y in at]))
        send("touchStart", path[0])
        for at in path[1:]:
            send("touchMove", at)
        send("touchEnd")
        client.detach()
    else:
        page.mouse.move(*path[0])
        page.mouse.down()
        for at in path[1:]:
            page.mouse.move(*at)
        page.mouse.up()
    expect(square("f3")).to_have_attribute("aria-label", "f3, white knight")
    press("#chess .undo")
    expect(square("g1")).to_have_attribute("aria-label", "g1, white knight")
    # Tapping Glint gives a hint: the star hops between the piece and its square.
    press("#chess .seat")
    expect(line).to_have_text(re.compile("^Try "), timeout=15000)
    expect(page.locator(f"{squares} .chosen")).to_have_count(1)
    expect(page.locator(f"{squares} .advised.target")).to_have_count(1)
    page.wait_for_function("""() => { const at = star(), box = document.querySelector('#chess .advised').getBoundingClientRect();
        return at.x > box.left && at.x < box.right && at.y > box.top && at.y < box.bottom; }""")
    page.screenshot(path=f"screens/{name}-chess-hint.png")
    press("#chess .undo")
    expect(line).to_have_text("Your turn")
    page.wait_for_timeout(900)
    expect(page.locator("#status")).to_have_text("Classic")
    expect(square("e2")).to_have_attribute("aria-label", "e2, white pawn")
    # Black begins at the top, and Glint makes the first move.
    press("#chess .new")
    page.locator("#new-game [name=level]").select_option("2")
    page.locator("#new-game [name=side]").select_option("-1")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-chess-new.png")
    press("#new-game [value=start]")
    expect(page.locator("#chess small")).to_have_text(re.compile("^Medium"))
    expect(line).to_have_text(re.compile("^Glint: "), timeout=15000)
    assert square("a1").bounding_box()["y"] < square("a8").bounding_box()["y"]
    # A pawn that gets across can become a knight.
    seed("a2a4 b7b5 a4b5 h7h6 b5b6 h6h5 b6a7 h5h4", 1)
    tap("a7")
    tap("b8")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-chess-crown.png")
    press("#crown [value='2']")
    expect(square("b8")).to_have_attribute("aria-label", "b8, white knight")
    # Glint notices when it loses something big.
    seed("e2e4 d7d5 g1f3 d8d6 b1c3 d6a3", 1)
    tap("b2")
    tap("a3")
    expect(line).to_have_text(re.compile("queen"))
    # Check hits the king, and the word shows for a moment.
    seed("e2e4 e7e5 d1h5 b8c6", 1)
    tap("h5")
    tap("f7")
    expect(page.locator("#chess .shout")).to_be_visible()
    expect(page.locator("#chess .shout b")).to_have_text("Check!")
    expect(page.locator("#chess .shout")).to_be_hidden()
    # The shortest way to win.
    page.evaluate("delete localStorage['glint-chess-record']")
    seed("f2f3 e7e5 g2g4", -1)
    expect(line).to_have_text("Your turn")
    tap("d8")
    tap("h4")
    expect(line).to_have_text("Checkmate. You won!")
    page.wait_for_function("star().burst")
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-chess-won.png")
    expect(page.locator("#chess .fallen")).to_have_count(1)
    expect(page.locator("#chess .shout")).to_be_hidden()
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-chess-over.png")
    # Afterwards, Glint looks back at the mistake, and returns to the end.
    press("#chess .seat")
    expect(line).to_have_text("Glint: pawn to g4", timeout=15000)
    expect(page.locator("#chess small")).to_have_text(re.compile("^Better: "))
    expect(square("d8")).to_have_attribute("aria-label", "d8, black queen")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-chess-turn.png")
    press("#chess .seat")
    expect(line).to_have_text("Checkmate. You won!")
    expect(square("h4")).to_have_attribute("aria-label", "h4, black queen")
    press("#chess .new")
    expect(page.locator("#new-game .record")).to_have_text("You have won 1 and lost 0")
    press("#new-game [value=cancel]")
    # Taking the last move back takes back the victory too.
    press("#chess .undo")
    expect(square("d8")).to_have_attribute("aria-label", "d8, black queen")
    assert page.evaluate("JSON.parse(localStorage['glint-chess-record'])[0]") == [0, 0, 0]


def widgets(page, name, press, gemini):
    touch = name != "desktop"
    dots = page.locator("#pages button")

    def at(index):
        expect(dots.nth(index)).to_have_attribute("aria-current", "true")
        page.wait_for_function("i => +getComputedStyle(document.querySelectorAll('#pages button')[i]).getPropertyValue('--near') === 1", arg=index)

    assert page.locator("#motion").get_attribute("aria-pressed") == "true"
    mood = page.locator("#status").text_content()
    swipe(page, -1, touch)
    at(1)
    follow(page)
    expect(page.locator("#status")).to_have_text(mood)  # A swipe is not a tap.
    expect(page.locator("#time")).to_have_attribute("aria-label", re.compile(r"^\d\d:\d\d, "))
    assert page.locator("#time path").count() == 4
    page.screenshot(path=f"screens/{name}-clock.png")

    # Below the clock: a month with today marked. Every month's days stand under the right weekday.
    swipe(page, -1, touch, vertical=True)
    level(page, 2, "clock")
    at(1)
    page.wait_for_timeout(900)
    assert page.evaluate("+document.querySelector('.month [aria-current]').textContent === new Date().getDate()")
    page.screenshot(path=f"screens/{name}-calendar.png")
    title = page.locator("#calendar h3").text_content()
    for _ in range(14):
        press('[aria-label="Next month"]')
        assert page.evaluate("""() => {
            const days = [...document.querySelectorAll('.month span')].filter(day => day.style.scale !== '0');
            const column = day => +days[day - 1].style.getPropertyValue('--column');
            const start = new Date(Date.parse('1 ' + document.querySelector('#calendar h3').textContent));
            const count = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
            return days.length === count && column(1) === start.getDay() && column(count) === (start.getDay() + count - 1) % 7;
        }"""), page.locator("#calendar h3").text_content()
    expect(page.locator(".month [aria-current]")).to_have_count(0)
    press('[aria-label="Previous month"]')
    page.keyboard.press("ArrowUp")
    level(page, 1, "clock")
    swipe(page, -1, touch, vertical=True)
    level(page, 2, "clock")
    expect(page.locator("#calendar h3")).to_have_text(title)

    # Below the month: events, once the calendars are connected.
    swipe(page, -1, touch, vertical=True)
    level(page, 3, "clock")
    press(".agenda button")
    page.screenshot(path=f"screens/{name}-calendars-setup.png")
    page.locator("#events [name=passcode]").fill("sparkle")
    press("#events .primary")
    expect(page.locator("#hint")).to_contain_text("no calendar links")
    gemini.linked = True
    press(".agenda button")
    press("#events .primary")
    rows = page.locator(".agenda .event")
    expect(rows).to_have_count(8)
    expect(rows.nth(0)).to_contain_text("TodayJulaften")
    expect(rows.nth(1)).to_have_text(re.compile("10:00Tannlege$"))
    expect(rows.nth(2)).to_contain_text("Planning")
    expect(rows.nth(3)).to_have_text(re.compile("18:00Trening$"))
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-events.png")
    swipe(page, -1, touch, vertical=True)
    level(page, 4, "clock")
    for _ in range(2):
        page.keyboard.press("ArrowUp")
    level(page, 2, "clock")
    assert page.evaluate("document.querySelector('.month [aria-current]').dataset.busy") == "google"
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-busy.png")
    today = page.locator(".month [aria-current]")
    today.tap() if touch else today.click()
    level(page, 3, "clock")
    page.wait_for_timeout(100)

    views(page, name, press, touch, at)

    # Reminders, with notes below. Without a page to ask, both can be typed.
    swipe(page, -1, touch)
    at(3)
    expect(page.locator("#notes .panel")).to_have_count(2)
    page.screenshot(path=f"screens/{name}-reminders-empty.png")
    open_panel, form = page.locator("#notes .panel:not([inert])"), page.locator("#reminder")
    tomorrow = (date.today() + timedelta(1)).isoformat()
    for text, at_time, repeat in (("Ringe mamma", "16:00", ""), ("Ta med gaver og saueskinn til mormor og morfar på Nesodden i kveld", "930", ""),
                                  ("Vanne plantene", "8", "daily"), ("Levere pakke", "12.15", "")):
        press("#notes .panel:not([inert]) .head button")
        form.locator("[name=text]").fill(text)
        form.locator("[name=date]").fill(tomorrow)
        form.locator("[name=repeat]").select_option(repeat)
        if text == "Ringe mamma":
            form.locator("[name=time]").fill("fire")
            press("#reminder [value=save]")
            expect(form).to_be_visible()
        form.locator("[name=time]").fill(at_time)
        if text == "Ringe mamma":
            page.wait_for_timeout(700)
            page.screenshot(path=f"screens/{name}-reminder-form.png")
        press("#reminder [value=save]")
        expect(form).to_be_hidden()
    expect(page.locator("#hint")).to_contain_text("Glint reminds you:")
    expect(page.locator("#notes .panel")).to_have_count(3)
    expect(open_panel.locator(".text")).to_have_text(["Vanne plantene", re.compile("^Ta med gaver"), "Levere pakke"])
    expect(open_panel.locator("small")).to_have_text(["Daily 08:00", re.compile(r"^\w+ 09:30$"), re.compile(r"^\w+ 12:15$")])
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-reminders.png")
    inside = """() => { const stage = document.getElementById('stage').getBoundingClientRect();
        return [...document.querySelectorAll('#notes .panel:not([inert]) > *')].every(each => { const box = each.getBoundingClientRect();
            return box.top >= stage.top && box.bottom <= stage.bottom && box.left >= 0 && box.right <= innerWidth; }); }"""
    assert page.evaluate(inside)
    press("#notes .text >> text=Levere pakke")
    expect(form.locator("[name=time]")).to_have_value("12:15")
    press("#reminder [value=remove]")
    expect(page.locator("#notes .tick")).to_have_count(3)
    press("#notes .note:has-text('Ringe mamma') .tick")
    page.wait_for_function("star().burst")
    expect(page.locator("#notes .tick")).to_have_count(2, timeout=5000)
    swipe(page, -1, touch, vertical=True)
    level(page, 1, "notes")
    for text in ("Nøkkelen ligger under matta", "Gaveideer til mamma: en bok om hagen, ullsokker i en fin farge, en god kaffe og billetter til konserten i februar"):
        press("#notes .panel:not([inert]) .head button")
        page.locator("#note textarea").fill(text)
        if "bok" in text:
            page.wait_for_timeout(700)
            page.screenshot(path=f"screens/{name}-note-form.png")
        press("#note [value=save]")
    slips = page.locator("#notes .slip")
    expect(slips).to_have_text([re.compile("^Gaveideer"), re.compile("^Nøkkelen")])
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-notes.png")
    assert page.evaluate(inside)
    press("#notes .slip >> text=Nøkkelen")
    press("#note [value=remove]")
    expect(slips).to_have_count(1)

    swipe(page, -1, touch)
    at(4)
    page.locator("[data-player=files]").set_input_files([
        dict(name=title, mimeType="audio/wav", buffer=voice.read_bytes()) for title in ("Song 10.wav", "Song 2.wav")])
    toggle = page.locator("[data-player=toggle]")
    expect(page.locator("[data-player=title]")).to_have_text("Song 2")
    expect(toggle).to_have_attribute("aria-label", "Pause")
    expect(page.locator("[data-player=time]")).to_contain_text("/ 0:04")
    press("[data-player=next]")
    expect(page.locator("[data-player=title]")).to_have_text("Song 10")
    page.wait_for_function("+document.querySelector('[data-player=seek]').value > .1")
    page.screenshot(path=f"screens/{name}-music.png")
    centre = lambda box: box["x"] + box["width"] / 2
    assert abs(centre(toggle.bounding_box()) - centre(page.locator("#stage").bounding_box())) < 2
    press("[data-player=toggle]")
    expect(toggle).to_have_attribute("aria-label", "Play")
    line = page.locator("[data-player=seek]").bounding_box()
    (page.touchscreen.tap if touch else page.mouse.click)(line["x"] + line["width"] * .5, line["y"] + line["height"] / 2)
    page.wait_for_function("Math.abs(document.querySelector('[data-player=seek]').value - .5) < .02")
    swipe(page, 1, touch, vertical=True)
    level(page, 0)
    press("[data-player=shuffle]")
    expect(page.locator("[data-player=shuffle]")).to_have_attribute("aria-pressed", "true")
    swipe(page, -1, touch, vertical=True)
    level(page, 1)
    swipe(page, -1, touch, vertical=True)
    level(page, 2)
    press(".list button >> text=Song 2")
    level(page, 1)
    expect(page.locator("[data-player=title]")).to_have_text("Song 2")
    press("[data-player=toggle]")

    swipe(page, -1, touch)
    at(5)
    asked = []
    def youtube(route):
        asked.append(route.request.url)
        if "/oembed" in route.request.url:
            return route.fulfill(headers={"Access-Control-Allow-Origin": "*"}, json=dict(title="Liquid motion in twelve minutes"))
        route.fulfill(content_type="text/html", body="<body style='margin:0;background:#333'>")
    page.route("https://www.youtube.com/**", youtube)
    page.route("https://i.ytimg.com/**", lambda route: route.fulfill(
        content_type="image/svg+xml", body="<svg xmlns='http://www.w3.org/2000/svg' width='320' height='180'><path fill='#73b0d4' d='M0 0h320v180H0z'/></svg>"))
    page.screenshot(path=f"screens/{name}-youtube-start.png")
    form = page.locator("#video")
    press("#youtube .add")
    form.locator("[name=url]").fill("vg.no")
    press("#video [value=save]")
    expect(form).to_be_visible()
    for link, title in (("https://youtu.be/dQw4w9WgXcQ?si=x", ""), ("https://www.youtube.com/playlist?list=PLabcdefghijklmnop", "Focus"),
                        ("https://www.youtube.com/watch?v=abcdefghijk", "Lo-fi")):
        press("#youtube .add") if form.get_attribute("open") is None else None
        form.locator("[name=url]").fill(link)
        form.locator("[name=name]").fill(title)
        press("#video [value=save]")
    saved = page.locator("#youtube .tiles button:not(.add)")
    expect(saved).to_have_count(3)
    expect(saved.first).to_have_text("Liquid motion in twelve minutes")
    page.wait_for_timeout(300)
    expect(page.locator("#hint")).to_have_text("Hold a video to change it")
    page.screenshot(path=f"screens/{name}-youtube.png")
    saved.first.tap() if touch else saved.first.click()
    frame = page.locator(".tube iframe")
    expect(frame).to_have_attribute("src", re.compile(r"^https://www\.youtube\.com/embed/dQw4w9WgXcQ\?autoplay=1"))
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-video.png")
    # YouTube's rules: at least 200 by 200 pixels, and nothing on top.
    box = frame.bounding_box()
    assert box["width"] >= 200 and box["height"] >= 200, box
    assert page.evaluate("""([x, y, w, h]) => [.04, .5, .96].every(i => [.04, .5, .96].every(j =>
        document.elementFromPoint(x + w * i, y + h * j)?.tagName === 'IFRAME'))""", list(box.values()))
    press("#tv button")
    expect(frame).to_have_count(0)
    at(5)
    saved.first.click(button="right")
    press("#video [value=remove]")
    expect(saved).to_have_count(2)
    # Search, watch a result and save another one.
    page.evaluate("localStorage.removeItem('glint-youtube-search')")
    find = page.locator("#youtube .find input")
    find.fill("lava & lamps")
    page.keyboard.press("Enter")
    page.screenshot(path=f"screens/{name}-youtube-key.png")
    page.locator("#connect-youtube input").fill("sparkle")
    follow(page)
    page.evaluate("window.shape0 = star().shape")
    press("#connect-youtube .primary")
    expect(saved).to_have_count(12)
    expect(saved.first).to_have_text("Lava lamps & liquid shapes, part 1")
    expect(find).to_have_value("lava & lamps")
    expect(page.locator("#hint")).to_have_text("Hold a video to save it")
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-youtube-search.png")
    # Only the results scroll, and the wobble never brings up the page's scrollbars.
    still = find.bounding_box()
    page.evaluate("""() => { window.moved = 0; window.spill = 0; const root = document.documentElement; (function look() {
        moved = Math.max(moved, Math.abs(document.querySelector('.find').getBoundingClientRect().top - (window.top0 ??= document.querySelector('.find').getBoundingClientRect().top)));
        spill = Math.max(spill, root.scrollWidth - innerWidth, root.scrollHeight - innerHeight); requestAnimationFrame(look); })(); }""")
    swipe(page, -1, touch, vertical=True)
    level(page, 1, "youtube")
    assert find.bounding_box() == still and page.evaluate("moved") == 0
    saved.nth(4).tap() if touch else saved.nth(4).click()
    expect(frame).to_have_attribute("src", re.compile("/embed/video-00004"))
    press("#tv button")
    saved.nth(4).click(button="right")
    expect(page.locator("#video-title")).to_have_text("Save this video")
    press("#video [value=save]")
    expect(page.locator("#hint")).to_have_text("Saved to your videos")
    for text, answer in (("nothing", "Nothing found"), ("too many", None)):
        find.fill(text)
        page.keyboard.press("Enter")
        if answer:
            expect(page.locator("#youtube .videos p")).to_have_text(answer)
    expect(page.locator("#hint")).to_have_text("No searches left today.")
    expect(saved).to_have_count(3)
    expect(saved.nth(2)).to_have_text("Lava lamps & liquid shapes, part 5")
    # Typing in the search bar is not a shortcut key.
    find.fill("")
    find.press_sequentially("m2 fd")
    expect(find).to_have_value("m2 fd")
    expect(page.locator("#motion")).to_have_attribute("aria-pressed", "true")
    at(5)
    page.keyboard.press("Escape")
    # Leaving the page stops the video.
    saved.first.tap() if touch else saved.first.click()
    expect(frame).to_have_count(1)
    page.keyboard.press("ArrowLeft")
    at(4)
    expect(frame).to_have_count(0)

    swipe(page, -1, touch)
    at(5)
    swipe(page, -1, touch)
    at(6)
    keypad(page, name, press, touch, at)

    swipe(page, -1, touch)
    at(7)
    press("#github button")
    page.screenshot(path=f"screens/{name}-github-setup.png")
    press("#connect-github .primary")
    facts = page.locator(".facts span")
    expect(facts).to_have_count(3)
    expect(facts.nth(0)).to_have_text("0 today")
    expect(facts.nth(1)).to_have_text("3 days in a row")
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-github.png")
    # The fifth build has a page of its own.
    for index, (title, count) in enumerate([("Builds", 4), ("Builds", 1), ("Pull requests", 2)], 1):
        swipe(page, -1, touch, vertical=True)
        level(page, index, "github")
        expect(page.locator(f'.panel:not([inert])[aria-label="{title}"] .job')).to_have_count(count)
        page.screenshot(path=f"screens/{name}-{title.split()[0].lower()}.png")

    # The developer keys know the same.
    press('#pages [aria-label="Keys"]')
    at(6)
    swipe(page, -1, touch, vertical=True)
    level(page, 1, "keypad")
    keys = page.locator('[aria-label="Developer keys"] .key')
    expect(keys.nth(0)).to_have_attribute("data-state", "running")
    expect(keys.nth(1)).to_have_attribute("aria-label", "Capshots, failed, Tune the HUD spacing on small screens")
    expect(keys.nth(3)).to_have_text("1To review")
    expect(keys.nth(5)).to_have_text("0Contributions")
    fits(page, "Developer keys")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-keys-developer.png")
    press('[aria-label="Developer keys"] .key:nth-child(2)')
    assert page.evaluate("opened.at(-1)") == "https://github.com/steffhe/Capshots/failure"
    keys.nth(2).click(button="right")
    page.locator("#key [name=which]").select_option("Glint")
    press("#key [value=save]")
    expect(keys.nth(2)).to_contain_text("Glint")
    swipe(page, -1, touch)
    at(7)

    # What Glint remembers, with the conversations below. Each note takes two taps to delete.
    day = 86400000
    said = ["Heter Steffen", "Liker sterk kaffe, og helst fra en liten kopp om morgenen før alle de andre i huset har stått opp",
            "Works as a developer and made Glint", "Har en katt som heter Pus"]
    gemini.notes = [dict(number=i, kind="fact", text=text, at=time.time() * 1000 - i * day) for i, text in enumerate(said, 1)] + [
        dict(number=5, kind="talk", text="Planla en hyttetur til Hemsedal i romjula.", at=time.time() * 1000 - day)]
    passcode = page.evaluate("localStorage.getItem('glint-passcode')")
    page.evaluate("localStorage.removeItem('glint-passcode')")
    swipe(page, -1, touch)
    at(8)
    press("#memory .primary")
    page.locator("#open-memory [name=passcode]").fill(passcode)
    page.screenshot(path=f"screens/{name}-memory-setup.png")
    press("#open-memory .primary")
    notes = page.locator("#memory .note")
    expect(notes).to_have_count(5)
    page.wait_for_timeout(400)
    assert page.evaluate("""() => { const stage = document.getElementById('stage').getBoundingClientRect();
        return [...document.querySelectorAll('#memory .panel:not([inert]) > *')].every(each => { const box = each.getBoundingClientRect();
            return box.top >= stage.top && box.bottom <= stage.bottom && box.left >= 0 && box.right <= innerWidth; }); }""")
    cut = "(() => { const text = document.querySelectorAll('#memory .note span')[1]; return text.scrollHeight > text.clientHeight + 2; })()"
    assert page.evaluate(cut)
    press("#memory .note:nth-of-type(2) span")
    assert not page.evaluate(cut)
    press("#memory .note:nth-of-type(2) span")
    press("#memory .note:nth-of-type(2) button")
    page.screenshot(path=f"screens/{name}-memory.png")
    expect(notes).to_have_count(5)
    press("#memory .sure")
    expect(notes).to_have_count(4)
    assert [note["number"] for note in gemini.notes] == [1, 3, 4, 5], gemini.notes
    swipe(page, -1, touch, vertical=True)
    level(page, 1, "memory")
    expect(page.locator("#memory .panel:not([inert]) .note")).to_contain_text("Hemsedal")
    page.wait_for_timeout(400)
    page.screenshot(path=f"screens/{name}-conversations.png")
    swipe(page, -1, touch, vertical=True)
    level(page, 2, "memory")
    page.screenshot(path=f"screens/{name}-forget-everything.png")
    press("#memory .panel:not([inert]) button")
    press("#memory .sure")
    expect(page.locator("#memory .panel").first).to_contain_text("Tell me your name")
    assert gemini.notes == []

    swipe(page, -1, touch)
    at(9)
    chess(page, name, press, touch)

    # The last widget leads back to the face, from both sides.
    swipe(page, -1, touch)
    at(0)
    swipe(page, 1, touch)
    at(9)
    page.keyboard.press("ArrowLeft")
    at(8)
    assert page.evaluate("spill") <= 0, page.evaluate("spill")
    press('#pages [aria-current=true]')
    press('[data-mood="Happy"]')
    at(0)
    # A tap beside the menu puts it away.
    page.touchscreen.tap(20, 20) if touch else page.mouse.click(20, 20)
    expect(page.locator("#menu")).to_be_hidden()
    assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1")


def by_voice(page, name, press, gemini):
    """Gemini opens the views, reads them and changes the timer and the to-do list."""
    def call(tool, **args):
        call.count += 1
        ident = f"view-{call.count}"
        gemini.send(toolCall=dict(functionCalls=[dict(id=ident, name=tool, args=args)]))
        for _ in range(100):
            found = [answer for answer in gemini.answers if answer["id"] == ident]
            if found:
                assert list(found[0]) == ["id", "name", "response"], found
                return found[0]["response"]["result"]
            page.wait_for_timeout(50)
        raise AssertionError(f"No answer to {tool} {args}")
    call.count = 0

    def at(index, inner=None, widget=None):
        expect(page.locator("#pages button").nth(index)).to_have_attribute("aria-current", "true")
        if widget:
            level(page, inner, widget)

    gemini.mute = True
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    at(0)
    trains = call("open_view", view="trains")
    at(2, 0, "today")
    assert trains["from"] == "Jernbanetorget" and [each["line"] for each in trains["departures"]] == ["L2"], trains
    gemini.send(serverContent=dict(outputTranscription=dict(text="Neste tog til Ski går om halvannen time.")))
    expect(page.locator("#words p").last).to_contain_text("Neste tog")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-ask-trains.png")
    stop = call("open_view", view="departures")
    at(2, 2, "today")
    assert stop["from"] == "Oslo S" and stop["departures"][2]["cancelled"], stop
    today = call("open_view", view="today")
    at(2, 1, "today")
    assert today["weather"]["now"] == dict(text="Rain", temperature=2), today
    assert today["events_today"][0]["title"].startswith("Julaften") and "Pakke" in today["todos"], today
    call("open_view", view="face")
    at(0)
    brief = call("morning_brief")
    at(2, 1, "today")
    assert {each: brief[each] for each in today} == today, brief
    assert brief["next_departures"]["from"] == "Jernbanetorget" and brief["next_departures"]["departures"][0]["line"] == "L2", brief
    gemini.send(serverContent=dict(outputTranscription=dict(text=" God morgen, Steffen! Det er to grader og regn, og i dag er det julaften hos mormor og morfar.")))
    page.wait_for_timeout(1000)
    page.screenshot(path=f"screens/{name}-morning.png")
    assert "Kjøpe brød" in call("change_todo", action="add", text="Kjøpe brød")["todos"]
    assert "Pakke" not in call("change_todo", action="finish", text="pakke")["todos"]
    ahead = date.today() + timedelta(1)
    events = call("open_view", view="events", date=ahead.isoformat())
    at(1, 3, "clock")
    assert events["events"][0]["title"].startswith("Tannlege") and events["events"][0]["from"] == "10:00", events
    timer = call("set_timer", action="start", minutes=10)
    at(1, 0, "clock")
    assert timer["timer"] == "running" and timer["seconds_left"] == 600, timer
    expect(page.locator("#timer .drop")).to_have_attribute("aria-label", "Pause timer")
    gemini.send(serverContent=dict(outputTranscription=dict(text=" Ten minutes, starting now.")))
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-ask-timer.png")
    assert call("set_timer", action="stop")["timer"] == "off"
    builds = call("open_view", view="builds")
    at(7, 1, "github")
    assert [build["state"] for build in builds["builds"]] == ["running", "failure", "success", "success", "cancelled"], builds
    videos = call("find_videos", search="lava lamps")
    at(5)
    assert gemini.searches[-1] == "lava lamps" and videos["videos"][0] == "Lava lamps & liquid shapes, part 1", videos
    assert "problem" in call("delete_everything")
    # What you say in words is kept for the notes, but nothing from before you ask Glint to forget.
    gemini.send(serverContent=dict(inputTranscription=dict(text="Jeg heter Steffen, og jeg liker te.")))
    assert call("remember", text="Heter Steffen") == dict(saved=True, number=1)
    remembered = call("open_view", view="memory")
    at(8, 0, "memory")
    assert remembered["notes"] == [dict(number=1, text="Heter Steffen")], remembered
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-ask-memory.png")
    assert call("open_view", view="conversations") == dict(notes=[])
    at(8, 1, "memory")
    assert call("forget", numbers=[1]) == dict(forgotten=1) and "problem" in call("forget", numbers=[1])
    gemini.send(serverContent=dict(inputTranscription=dict(text="Jeg har en ")))
    gemini.send(serverContent=dict(inputTranscription=dict(text="katt.")))
    saved = call("change_reminder", action="add", text="Ringe pappa", time="23:59", date=ahead.isoformat())
    at(3, 0, "notes")
    assert saved["saved"]["time"] == "23:59" and saved["saved"]["day"].startswith(ahead.strftime("%A")), saved
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-ask-reminder.png")
    assert "time" in call("change_reminder", action="add", text="Ringe pappa")["problem"]
    assert "Ringe pappa" not in str(call("change_reminder", action="delete", text="pappa"))
    assert call("change_note", action="add", text="Wifi-ruteren står i boden") == dict(saved=True)
    at(3, 1, "notes")
    assert call("open_view", view="notes")["notes"][0] == "Wifi-ruteren står i boden"
    assert call("change_note", action="delete", text="boden") == dict(deleted="Wifi-ruteren står i boden")
    assert call("open_view", view="music") == dict(note="The music is controlled by touch only.")
    at(4)
    # A feeling beside a question is answered together with it, or Gemini may wait for it in silence.
    gemini.send(toolCall=dict(functionCalls=[dict(id="mood", name="show_feeling", args=dict(feeling="happy")),
                                             dict(id="both", name="open_view", args=dict(view="face"))]))
    at(0)
    page.wait_for_timeout(300)
    assert [answer["id"] for answer in gemini.answers][-2:] == ["both", "mood"] and gemini.answers[-1]["scheduling"] == "SILENT", gemini.answers[-2:]
    # A turn with nothing but a feeling asks Gemini to go on.
    gemini.send(toolCall=dict(functionCalls=[dict(id="alone", name="show_feeling", args=dict(feeling="happy"))]))
    gemini.send(serverContent=dict(turnComplete=True))
    page.wait_for_timeout(300)
    assert gemini.answers[-1]["id"] == "alone" and gemini.answers[-1]["scheduling"] == "WHEN_IDLE", gemini.answers[-2:]
    sound = dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(bytes(4800)).decode()))
    gemini.send(toolCall=dict(functionCalls=[dict(id="spoken", name="show_feeling", args=dict(feeling="happy"))]))
    gemini.send(serverContent=dict(modelTurn=dict(parts=[sound])))
    gemini.send(serverContent=dict(turnComplete=True))
    page.wait_for_timeout(300)
    assert gemini.answers[-1]["id"] == "spoken" and gemini.answers[-1]["scheduling"] == "SILENT", gemini.answers[-2:]
    # A video would talk to Glint, so playing one ends the conversation.
    call("find_videos", search="lava lamps")
    page.wait_for_timeout(1200)
    first = page.locator("#youtube .tiles button").first
    talks = len(gemini.conversations)
    first.click() if name == "desktop" else first.tap()
    expect(page.locator("#talk")).to_have_text("Talk")
    page.wait_for_timeout(300)
    assert len(gemini.conversations) == talks + 1, gemini.conversations
    assert gemini.conversations[-1]["conversation"][0] == dict(who="you", text="Jeg har en katt."), gemini.conversations[-1]
    press("#tv button")
    # After a goodbye, Glint has the last word and hangs up.
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    assert call("end_conversation")["ending"]
    expect(page.locator("#talk")).to_have_text("End talk")
    second = dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(bytes(48000)).decode()))
    gemini.send(serverContent=dict(modelTurn=dict(parts=[second])))
    gemini.send(serverContent=dict(turnComplete=True))
    page.wait_for_timeout(500)
    assert page.locator("#talk").inner_text() == "End talk", "The goodbye was cut off"
    expect(page.locator("#talk")).to_have_text("Talk", timeout=2000)
    assert "problem" not in page.locator("#hint").get_attribute("class")
    # A good night gets a brief about tomorrow. Talking over it goes on with the conversation.
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    brief = call("evening_brief", good_night=True)
    at(2, 1, "today")
    ahead = date.today() + timedelta(0 if datetime.now().hour < 4 else 1)
    assert brief["day"].startswith(ahead.strftime("%A")) and brief["weather"]["place"] == "Oslo S" and "night_mode" in brief, brief
    assert any(each["title"].startswith("Tannlege") for each in brief["events"]), brief
    gemini.send(serverContent=dict(modelTurn=dict(parts=[second])))
    gemini.send(serverContent=dict(interrupted=True))
    page.wait_for_timeout(1500)
    assert page.locator("#talk").inner_text() == "End talk" and page.locator("#night").is_hidden(), "It went to sleep while you talked"
    # Otherwise it goes to sleep once it has said good night.
    assert call("end_conversation", good_night=True)["ending"]
    gemini.send(serverContent=dict(modelTurn=dict(parts=[second])))
    gemini.send(serverContent=dict(turnComplete=True))
    page.wait_for_timeout(400)
    assert page.locator("#night").is_hidden(), "The good night was cut off"
    expect(page.locator("#night")).to_be_visible(timeout=3000)
    page.wait_for_timeout(1200)
    page.screenshot(path=f"screens/{name}-good-night.png")
    page.keyboard.press("Escape")
    expect(page.locator("#night")).to_be_hidden()
    expect(page.locator("#talk")).to_have_text("Talk")
    at(0)


def petting(page, name):
    """Stroking, resting a finger and many taps each have a reaction, and none of them turns the page or counts as a tap."""
    status, box = page.locator("#status"), page.locator("#screen").bounding_box()
    x, y, wide = box["x"] + box["width"] / 2, box["y"] + box["height"] * .45, min(90, box["width"] * .2)
    client = page.context.new_cdp_session(page) if name != "desktop" else None
    def finger(part, px=x, py=y):
        if client:
            client.send("Input.dispatchTouchEvent", dict(type=dict(down="touchStart", move="touchMove", up="touchEnd")[part],
                                                         touchPoints=[] if part == "up" else [dict(x=px, y=py)]))
        elif part == "move":
            page.mouse.move(px, py)
        else:
            if part == "down":
                page.mouse.move(px, py)
            getattr(page.mouse, part)()
    def rub(until):
        for i in range(400):
            finger("move", x + wide * math.sin(i * .35), y)
            page.wait_for_timeout(16)
            if status.inner_text() == until:
                return
        raise AssertionError(f"Stroking never led to {until}")
    def home():
        expect(page.locator("#pages [aria-current=true]")).to_have_attribute("aria-label", "Glint")
        assert page.locator("#chat").is_hidden() or "writing" not in (page.locator("body").get_attribute("class") or "")
    home()
    page.keyboard.press("Escape")
    expect(status).to_have_text("Classic")
    finger("down")
    rub("Content")
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-stroke.png")
    rub("Loving")
    finger("up")
    home()
    page.wait_for_function("!document.getElementById('screen').style.transform")
    page.screenshot(path=f"screens/{name}-love.png")
    expect(status).to_have_text("Classic", timeout=5000)
    finger("down", x + wide)
    page.wait_for_timeout(1300)
    page.screenshot(path=f"screens/{name}-hold.png")
    finger("up")
    page.wait_for_timeout(300)
    assert status.inner_text() == "Classic", "Resting a finger counted as a tap"
    page.evaluate("""async () => { for (let i = 0; i < 6; i++) { document.getElementById('touch').click(); await new Promise(done => setTimeout(done, 60)); } }""")
    expect(status).to_have_text("Dizzy")
    page.wait_for_timeout(1200)
    page.screenshot(path=f"screens/{name}-dizzy.png")
    expect(status).to_have_text("Classic", timeout=6000)
    follow(page)
    home()
    if client:
        client.detach()


def ordering(page, name, press, gemini):
    """You choose the pages and their order. A hidden page still opens when something needs it."""
    touch = name != "desktop"
    def dots():
        return [dot.get_attribute("aria-label") for dot in page.locator("#pages button").all()]
    def here(label):
        expect(page.locator("#pages [aria-current=true]")).to_have_attribute("aria-label", label)
    def chosen():
        return page.locator("#arrange li").evaluate_all("rows => rows.map(row => row.dataset.page)")
    def drag(row, onto):
        a, b = (page.locator(f"#arrange li[data-page={each}] button").bounding_box() for each in (row, onto))
        x, y, end = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2, b["y"] + b["height"] / 2
        steps = [(x, y + (end - y) * i / 10) for i in range(11)]
        if touch:
            client = page.context.new_cdp_session(page)
            for i, (px, py) in enumerate(steps):
                client.send("Input.dispatchTouchEvent", dict(type="touchMove" if i else "touchStart", touchPoints=[dict(x=px, y=py)]))
                page.wait_for_timeout(30)
            page.screenshot(path=f"screens/{name}-pages-drag.png")
            client.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
            client.detach()
        else:
            page.mouse.move(*steps[0])
            page.mouse.down()
            for step in steps:
                page.mouse.move(*step)
                page.wait_for_timeout(30)
            page.screenshot(path=f"screens/{name}-pages-drag.png")
            page.mouse.up()
    usual = dots()
    assert len(usual) == 10, usual
    here("Glint")
    press("#pages [aria-current=true]")
    press("#sort")
    dialog = page.locator("#arrange")
    expect(dialog).to_be_visible()
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-pages.png")
    drag("today", "clock")
    page.wait_for_timeout(600)
    assert chosen()[:3] == ["today", "clock", "notes"], chosen()
    # The arrow keys do the same.
    page.locator("#arrange li[data-page=chess] button").focus()
    page.keyboard.press("ArrowUp")
    assert chosen()[-2:] == ["chess", "memory"], chosen()
    assert page.evaluate("document.activeElement.closest('li').dataset.page") == "chess"
    for hidden in ("github", "youtube", "memory", "music", "shortcuts"):
        press(f"#arrange li[data-page={hidden}] input")
    page.wait_for_timeout(500)
    page.screenshot(path=f"screens/{name}-pages-chosen.png")
    press("#arrange [value=done]")
    expect(dialog).to_be_hidden()
    mine = ["Glint", "Today", "Clock", "Reminders and notes", "Chess"]
    assert dots() == mine, dots()
    page.keyboard.press("Escape")
    expect(page.locator("#menu")).to_be_hidden()
    for label in mine[1:] + ["Glint"]:
        swipe(page, -1, touch)
        here(label)
        page.wait_for_timeout(500)
    follow(page)
    # Your choice is still there after a reload.
    page.reload()
    page.wait_for_selector("#status:text-is('Classic')", timeout=60000)
    assert dots() == mine, dots()
    # Glint can open a hidden page, which leaves when you do.
    gemini.mute = True
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    gemini.send(toolCall=dict(functionCalls=[dict(id="hidden", name="open_view", args=dict(view="github"))]))
    here("GitHub")
    assert dots() == ["Glint", "GitHub", *mine[1:]], dots()
    expect(page.locator("#pages [aria-label=GitHub]")).to_be_enabled()
    follow(page)
    press("#talk")
    expect(page.locator("#talk")).to_have_text("Talk")
    gemini.mute = False
    if page.locator("#pages [aria-current=true]").get_attribute("aria-label") == "GitHub":
        page.keyboard.press("ArrowRight")
        here("Today")
    expect(page.locator("#pages button")).to_have_count(5)
    assert dots() == mine, dots()
    # With every page hidden, there is only the face, and nowhere to swipe.
    page.keyboard.press("p")
    for hidden in ("today", "clock", "notes", "chess"):
        press(f"#arrange li[data-page={hidden}] input")
    press("#arrange [value=done]")
    expect(dialog).to_be_hidden()
    if page.locator("#pages button").count() > 1:
        page.keyboard.press("ArrowRight")
    here("Glint")
    expect(page.locator("#pages button")).to_have_count(1)
    swipe(page, -1, touch)
    here("Glint")
    page.wait_for_timeout(500)
    follow(page)
    page.screenshot(path=f"screens/{name}-one-page.png")
    page.keyboard.press("p")
    press("#arrange [value=reset]")
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    assert dots() == usual, dots()


def by_name(page, name, press, gemini):
    """The real speech model hears "Hey Glint", and nothing leaves the page before that."""
    # Both are computer voices, made with Piper (LibriTTS-R and VCTK, CC BY 4.0, and the Norwegian Talesyntese).
    sounds = [base64.b64encode((Path(__file__).parent / "sounds" / f"{each}.wav").read_bytes()).decode() for each in ("other-talk", "hey-glint")]
    page.evaluate("""() => { const context = new AudioContext(), media = navigator.mediaDevices, ask = media.getUserMedia.bind(media);
        window.ask = ask; window.live = [];
        media.getUserMedia = async () => { const to = context.createMediaStreamDestination(); live.push(to); return to.stream; };
        window.speak = async text => { const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0)), from = context.createBufferSource();
            from.buffer = await context.decodeAudioData(bytes.buffer); live.forEach(to => from.connect(to)); from.start();
            await new Promise(done => from.onended = done); }; }""")
    talk, hint = page.locator("#talk"), page.locator("#hint")
    gemini.mute, heard, asked = True, gemini.heard, len(gemini.asked)
    press("#pages [aria-current=true]")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-hey.png")
    press("#hey")
    expect(page.locator("#hey")).to_have_attribute("aria-pressed", "true")
    expect(hint).to_contain_text("Say “Hey Glint”", timeout=30000)
    page.keyboard.press("Escape")
    page.evaluate("text => speak(text)", sounds[0])
    page.wait_for_timeout(1500)
    assert talk.inner_text() == "Talk" and gemini.heard == heard and len(gemini.asked) == asked, "Something else started it"
    # What follows the name comes along, although the connection isn't there yet.
    gemini.loud = 0
    page.evaluate("text => { speak(text); }", sounds[1])
    expect(talk).to_have_text("End talk", timeout=8000)
    page.wait_for_timeout(500)
    assert len(gemini.asked) == asked + 1 and gemini.loud > 4, (len(gemini.asked) - asked, gemini.loud)
    press("#talk")
    expect(talk).to_have_text("Talk")
    # It listens again afterwards, until it is switched off.
    page.wait_for_function("live.at(-1).stream.getTracks()[0].readyState === 'live'")
    press("#pages [aria-current=true]")
    press("#hey")
    expect(page.locator("#hey")).to_have_attribute("aria-pressed", "false")
    assert page.evaluate("live.every(to => to.stream.getTracks().every(track => track.readyState === 'ended'))")
    page.keyboard.press("Escape")
    page.evaluate("() => { navigator.mediaDevices.getUserMedia = ask; }")


def by_camera(page, name, press, gemini):
    """The camera opens with a tap or by voice, sends pictures only while you speak, and closes with the conversation."""
    sight, look, hint = page.locator("#sight"), page.locator("#look"), page.locator("#hint")
    live = lambda: page.evaluate("document.querySelector('#sight video').srcObject?.active ?? false")
    def settled():
        page.wait_for_timeout(900)
        stage, shown, face = (page.locator(each).bounding_box() for each in ("#stage", "#sight", "#screen"))
        assert shown["x"] >= 0 and shown["x"] + shown["width"] <= stage["width"] + 1, (shown, stage)
        assert shown["y"] >= stage["y"] and shown["y"] + shown["height"] <= stage["y"] + stage["height"] + 1, (shown, stage)
        assert face["x"] + face["width"] <= shown["x"] + 1 or face["y"] + face["height"] <= shown["y"] + 1, "The camera covers Glint"
        assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth")
        assert page.evaluate("""[...document.querySelectorAll('footer .actions button')].every(each => { const box = each.getBoundingClientRect();
            return !box.width || box.left >= 0 && box.right <= innerWidth && each.scrollWidth <= each.clientWidth + 1; })"""), "The buttons don't fit"
        return shown
    gemini.mute = True
    gemini.pictures.clear()
    # When each one is taken. The first can be slow to encode, so they may arrive closer together.
    page.evaluate("""() => { const taken = window.taken = [], { toBlob } = HTMLCanvasElement.prototype;
        HTMLCanvasElement.prototype.toBlob = function (...how) { taken.push(performance.now()); return toBlob.apply(this, how); }; }""")
    whole = page.locator("#screen").bounding_box()
    # One tap starts the conversation too.
    press("#look")
    expect(page.locator("#talk")).to_have_text("End talk")
    expect(sight).to_be_visible()
    expect(hint).to_contain_text("Google Gemini sees it")
    shown = settled()
    page.wait_for_function("document.querySelector('#status').textContent === 'Listening'", timeout=10000)
    page.wait_for_timeout(1700)
    page.screenshot(path=f"screens/{name}-camera.png")
    page.wait_for_timeout(2500)
    assert 2 <= len(gemini.pictures) <= 5, len(gemini.pictures)
    times = page.evaluate("taken")
    assert all(b - a > 900 for a, b in zip(times, times[1:])), times
    # Gemini gets the same cut that you see.
    width, height = page.evaluate("""async data => { const picture = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
        return [picture.width, picture.height]; }""", base64.b64encode(gemini.pictures[0][1]).decode())
    assert max(width, height) <= 1024 and abs(width / height - shown["width"] / shown["height"]) < .02, (width, height, shown)
    Path(f"screens/{name}-picture.jpg").write_bytes(gemini.pictures[0][1])
    gemini.send(serverContent=dict(inputTranscription=dict(text="Hva slags plante er dette?")))
    gemini.send(serverContent=dict(outputTranscription=dict(text="Det ser ut som en monstera. Den vil ha lyst, men ikke direkte sol.")))
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-camera-answer.png")
    press("#sight .shut")
    expect(sight).to_be_hidden()
    assert not live() and page.locator("#talk").text_content() == "End talk"
    page.wait_for_timeout(900)
    before = len(gemini.pictures)
    page.wait_for_function("document.querySelector('#status').textContent === 'Listening'", timeout=10000)
    page.wait_for_timeout(700)
    assert len(gemini.pictures) == before, "A picture was sent after the camera closed"
    # By voice, the first picture is there before Gemini hears that the camera is open.
    def ask(ident, action):
        gemini.send(toolCall=dict(functionCalls=[dict(id=ident, name="use_camera", args=dict(action=action))]))
        for _ in range(120):
            page.wait_for_timeout(50)
            if gemini.answers and gemini.answers[-1]["id"] == ident:
                return gemini.answers[-1]["response"]["result"]
        raise AssertionError("No answer about the camera")
    assert ask("camera-1", "open")["opened"] and len(gemini.pictures) > before
    expect(sight).to_be_visible()
    # Writing takes its place, and the camera takes writing's.
    if name != "landscape":
        press("#pen")
        expect(sight).to_be_hidden()
        assert not live()
        press("#look")
        expect(sight).to_be_visible()
        expect(page.locator("#write")).to_be_hidden()
    assert ask("camera-2", "close") == dict(closed=True)
    expect(sight).to_be_hidden()
    page.evaluate("""() => { const media = navigator.mediaDevices, ask = window.open_camera = media.getUserMedia.bind(media);
        media.getUserMedia = want => want.video ? Promise.reject(new DOMException('', 'NotAllowedError')) : ask(want); }""")
    press("#look")
    expect(hint).to_contain_text("Camera blocked")
    expect(page.locator("#talk")).to_have_text("End talk")
    page.evaluate("() => { navigator.mediaDevices.getUserMedia = open_camera; }")
    press("#look")
    expect(sight).to_be_visible()
    press("#talk")
    expect(page.locator("#talk")).to_have_text("Talk")
    expect(sight).to_be_hidden()
    assert not live()
    page.wait_for_timeout(900)
    assert page.locator("#screen").bounding_box() == whole


def in_writing(page, name, press, gemini):
    """A written conversation needs no microphone and makes no sound, and Talk carries it on."""
    page.evaluate("""() => { window.microphones = 0; const media = navigator.mediaDevices, ask = media.getUserMedia.bind(media);
        media.getUserMedia = (...all) => { microphones++; return ask(...all); }; }""")
    lines, box = page.locator("#words p"), page.locator("#write input")
    press('#pages [aria-label="Today"]')
    page.wait_for_timeout(900)
    press("#pen")
    expect(box).to_be_focused()
    page.wait_for_timeout(900)
    assert page.evaluate("[...document.querySelectorAll('#write button')].every(each => { const box = each.getBoundingClientRect(); return box.width && box.right <= innerWidth - 10 && box.bottom <= innerHeight; })")
    page.evaluate("localStorage.removeItem('glint-passcode')")
    box.fill("Når går neste tog?")
    page.keyboard.press("Enter")
    expect(page.locator("#ask h2")).to_have_text("Write to Glint")
    press("#ask [value=cancel]")
    expect(box).to_have_value("Når går neste tog?")  # Nothing you wrote is lost.
    press("#write .primary")
    page.locator("#passcode").fill("sparkle")
    gemini.written.clear()
    press("#ask .primary")
    expect(lines.last).to_have_text("Når går neste tog?")
    expect(page.locator("#status")).to_have_text("Thinking")
    page.wait_for_timeout(400)
    assert gemini.written == ["Når går neste tog?"], gemini.written
    sound = dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(bytes(4800)).decode()))
    answer = "Neste tog til Ski går klokka 10.42 fra Jernbanetorget. Det er i rute, så du har god tid til en kopp kaffe først."
    for part in (answer[:40], answer[40:]):
        gemini.send(serverContent=dict(modelTurn=dict(parts=[sound]), outputTranscription=dict(text=part)))
    gemini.send(serverContent=dict(turnComplete=True))
    expect(lines.last).to_have_text(answer)
    expect(page.locator("#status")).to_have_text("Speaking")
    page.wait_for_timeout(800)
    page.screenshot(path=f"screens/{name}-write.png")
    expect(page.locator("#status")).to_have_text("Classic", timeout=5000)
    for index in range(4):
        box.fill(f"m1 fd {index}")  # Not shortcut keys either.
        page.keyboard.press("Enter")
        gemini.send(serverContent=dict(outputTranscription=dict(text=" Kos deg! " * 12)))
        gemini.send(serverContent=dict(turnComplete=True))
        page.wait_for_timeout(100)
    expect(page.locator("#motion")).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("() => { const w = document.getElementById('words'); return w.scrollHeight > w.clientHeight && w.scrollTop + w.clientHeight >= w.scrollHeight - 2; }")
    page.screenshot(path=f"screens/{name}-write-long.png")
    # The view keeps a place of its own beside the conversation, or above it on a tall screen.
    text, view = (page.locator(at).bounding_box() for at in ("#words", "#widgets"))
    assert view["y"] + view["height"] <= text["y"] + 1 if name == "phone" else view["x"] + view["width"] <= text["x"] + 1, (view, text)
    assert page.evaluate("microphones") == 0 and page.locator("#talk").text_content().strip() == "Talk"
    # Read aloud, the mouth follows the sound for as long as it lasts.
    press("#aloud")
    box.fill("Les det høyt")
    page.keyboard.press("Enter")
    tone = struct.pack("<24000h", *(int(9000 * math.sin(i / 9)) for i in range(24000)))
    gemini.send(serverContent=dict(modelTurn=dict(parts=[dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(tone).decode()))]),
                                   outputTranscription=dict(text="Neste tog går snart.")))
    gemini.send(serverContent=dict(turnComplete=True))
    expect(lines.last).to_have_text("Neste tog går snart.")
    expect(page.locator("#status")).to_have_text("Speaking")
    expect(page.locator("#status")).to_have_text("Classic", timeout=3000)
    # Gemini may open a view and then end its turn without a word. Glint asks again, once.
    box.fill("Når går neste tog?")
    page.keyboard.press("Enter")
    gemini.send(toolCall=dict(functionCalls=[dict(id="quiet", name="open_view", args=dict(view="trains"))]))
    page.wait_for_timeout(1000)
    assert gemini.answers[-1]["id"] == "quiet", gemini.answers[-1]
    gemini.send(serverContent=dict(turnComplete=True))
    page.wait_for_timeout(1500)
    assert gemini.written[-1] == "Når går neste tog?", gemini.written
    page.wait_for_timeout(1500)
    assert gemini.written[-1].startswith("(A note from the page"), gemini.written
    expect(lines.last).to_have_text("Når går neste tog?")
    asked = len(gemini.written)
    gemini.send(serverContent=dict(modelTurn=dict(parts=[dict(inlineData=dict(mimeType="audio/pcm;rate=24000", data=base64.b64encode(tone).decode()))]),
                                   outputTranscription=dict(text="Neste tog går klokka 10.42.")))
    gemini.send(serverContent=dict(turnComplete=True))
    expect(lines.last).to_have_text("Neste tog går klokka 10.42.")
    page.wait_for_timeout(6500)
    assert len(gemini.written) == asked, gemini.written
    assert page.evaluate("microphones") == 0
    press("#aloud")
    if name == "landscape":
        press("#leave")
        expect(page.locator("#write")).to_be_hidden()
    # Going on by voice keeps the memory, and typing still works while talking.
    press("#talk")
    expect(page.locator("#talk")).to_have_text("End talk")
    assert page.evaluate("microphones") == 1 and gemini.asked[-1].get("handle"), gemini.asked[-1]
    written = gemini.conversations[-1]
    assert written["conversation"][0] == dict(who="you", text="\nNår går neste tog?") and written["conversation"][1]["text"].startswith("Neste tog til Ski"), written
    press("#pen") if name == "landscape" else None
    box.fill("Og hva med i morgen?")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    assert gemini.written[-1] == "Og hva med i morgen?"
    page.keyboard.press("Escape")
    expect(page.locator("#write")).to_be_hidden()
    expect(page.locator("#talk")).to_have_text("End talk")
    gemini.send(serverContent=dict(outputTranscription=dict(text=" ".join(["I morgen går det første toget litt over fem på morgenen, og så to ganger i timen."] * 3))))
    expect(page.locator("#words")).to_be_visible()
    page.wait_for_timeout(1000)
    page.screenshot(path=f"screens/{name}-subtitles-long.png")
    press("#subtitles")
    expect(page.locator("#words")).to_be_hidden()
    press("#subtitles")
    expect(page.locator("#words")).to_be_visible()
    press("#window")
    page.wait_for_timeout(1000)
    page.screenshot(path=f"screens/{name}-subtitles-bare.png")
    # Face only has the conversation too. A swipe on the face opens and closes it.
    touch = name != "desktop"
    page.keyboard.press("t")
    expect(page.locator("#words")).to_be_hidden()
    whole = page.locator("#screen").bounding_box()
    swipe(page, -1, touch, vertical=True)
    expect(page.locator("#write")).to_be_visible()
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-write-bare.png")
    aside, chat = page.locator("#screen").bounding_box(), page.locator("#chat").bounding_box()
    assert aside["height"] < whole["height"] / 2 and chat["y"] >= aside["height"] if name == "phone" else aside["width"] < whole["width"] / 2 and chat["x"] >= aside["width"], (aside, chat)
    box.fill("Hei")
    press("#write .primary")
    page.wait_for_timeout(300)
    assert gemini.written[-1] == "Hei"
    gemini.send(serverContent=dict(outputTranscription=dict(text="Hei på deg!"), turnComplete=True))
    expect(lines.last).to_have_text("Hei på deg!")
    swipe(page, 1, touch, vertical=True)
    expect(page.locator("#write")).to_be_hidden()
    page.wait_for_timeout(900)
    assert page.locator("#screen").bounding_box() == whole
    press("#exit")
    assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1")


def by_itself(page, name, press, gemini):
    """What Glint tells you without being asked."""
    notice, status = page.locator("#notice button"), page.locator("#status")
    travel = FakeTravel(page)
    skip = lambda minutes: page.evaluate("ahead => { const now = Date.now; Date.now = () => now() + ahead; }", minutes * 60000)
    def rested():
        """Glint only reacts with its face when you have left it alone for a while."""
        page.wait_for_timeout(8200)
    # The builds that had failed when Glint first looked are not news.
    gemini.linked = True
    page.reload()
    expect(status).to_have_text("Classic", timeout=60000)
    page.wait_for_function("JSON.parse(localStorage['glint-told'] ?? '{}').builds")
    expect(notice).to_be_hidden()
    expect(page.locator("#bell")).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    rested()
    gemini.failed = True
    skip(3)
    expect(notice).to_have_text("Build failedGlint")
    expect(status).to_have_text("Classic")
    page.wait_for_timeout(1500)
    # The star lands in the alert.
    page.wait_for_function("""() => { const icon = document.querySelector('#notice i').getBoundingClientRect(), at = star();
        return Math.hypot(at.x - icon.x - icon.width / 2, at.y - icon.y - icon.height / 2) < 2; }""")
    page.screenshot(path=f"screens/{name}-alert-build.png")
    press("#notice button")
    expect(notice).to_be_hidden()
    level(page, 1, "github")
    follow(page)
    # The next one passes, and the star celebrates.
    gemini.passed = True
    skip(3)
    page.wait_for_function("star().burst")
    expect(page.locator("#hint")).to_have_text("Build passed · Glint")

    # A train that takes ten minutes to reach. The reminder survives a reload and follows a delay.
    page.evaluate("""stop => { localStorage['glint-station'] = JSON.stringify(stop); delete localStorage['glint-going']; }""",
                  dict(id="NSR:StopPlace:59872", name="Oslo S", lat=59.91, lon=10.75))
    page.reload()
    expect(status).to_have_text("Classic", timeout=60000)
    press('#pages [aria-label="Today"]')
    page.wait_for_timeout(1200)
    page.keyboard.press("ArrowUp")
    level(page, 0, "today")
    train = page.locator("[aria-label=Trains] .call")
    expect(page.locator("#hint")).to_have_text("Tap a departure to hear when to leave")
    press("[aria-label=Trains] .call")
    page.locator("#go input").fill("20")
    page.wait_for_timeout(200)
    page.screenshot(path=f"screens/{name}-reminder.png")
    press("#go [value=remind]")
    expect(train).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#hint")).to_contain_text("Glint tells you to leave at")
    page.screenshot(path=f"screens/{name}-reminder-set.png")
    page.reload()
    expect(status).to_have_text("Classic", timeout=60000)
    # It leaves in 95 minutes, so 71 minutes later there are four left to get ready.
    skip(71)
    expect(notice).to_contain_text("Leave in 5 min")
    expect(notice).to_contain_text("L2 to Ski")
    page.wait_for_timeout(300)
    page.screenshot(path=f"screens/{name}-alert-soon.png")
    travel.late = 60
    skip(1.2)
    expect(notice).to_be_hidden()
    travel.late = 0
    skip(4)
    expect(notice).to_contain_text("Leave now")
    press("#bell")
    expect(notice).to_be_hidden()
    press("#bell")
    page.evaluate("delete localStorage['glint-going']")

    # A reminder survives a reload, waits until you tap it, and can come back ten minutes later.
    page.evaluate("""() => { const at = performance.timeOrigin + performance.now() + 5 * 60000;
        localStorage['glint-reminders'] = JSON.stringify([{ id: 'a', text: 'Ringe mamma', at }, { id: 'b', text: 'Vanne', at: at + 864e5, repeat: 'daily' }, { id: 'c', text: 'Steke brød', at: at + 20 * 60000 }]); }""")
    page.reload()
    expect(status).to_have_text("Classic", timeout=60000)
    rested()
    expect(notice).to_be_hidden()
    skip(5)
    expect(notice).to_have_text("ReminderRinge mamma")
    expect(status).to_have_text("Surprised")
    page.wait_for_timeout(1500)
    page.screenshot(path=f"screens/{name}-alert-reminder.png")
    skip(2)
    expect(notice).to_have_text(re.compile(r"^(\w+ )?\d\d:\d\dRinge mamma$"))
    press("#notice button")
    expect(notice).to_be_hidden()
    level(page, 0, "notes")
    page.wait_for_timeout(900)
    page.screenshot(path=f"screens/{name}-reminder-due.png")
    press("#notes .later")
    expect(page.locator("#notes .due")).to_have_count(0)
    skip(10.1)
    expect(notice).to_have_text("ReminderRinge mamma")
    press("#notes .due .tick")
    expect(notice).to_be_hidden()
    expect(page.locator("#notes .tick")).to_have_count(2, timeout=5000)
    # A swipe up puts an alert away without opening anything, and the reminder stays in the list.
    skip(10)
    expect(notice).to_contain_text("Steke brød")
    page.wait_for_timeout(1500)
    press('#pages [aria-label="Clock"]')
    page.wait_for_timeout(900)
    box = notice.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    if name == "desktop":
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x, y - 30, steps=5)
        page.mouse.up()
    else:
        client = page.context.new_cdp_session(page)
        for kind, up in (("touchStart", 0), ("touchMove", 10), ("touchMove", 20), ("touchMove", 30), ("touchEnd", None)):
            client.send("Input.dispatchTouchEvent", dict(type=kind, touchPoints=[] if up is None else [dict(x=x, y=max(1, y - up))]))
            page.wait_for_timeout(16)
        client.detach()
    expect(notice).to_be_hidden()
    expect(page.locator('#pages [aria-label="Clock"]')).to_have_attribute("aria-current", "true")
    expect(page.locator("#notes .due")).to_have_count(1)
    level(page, 1, "clock")
    page.evaluate("delete localStorage['glint-reminders']")

    # A meeting wakes Glint, also at night.
    gemini.meeting = datetime.now(timezone.utc) + timedelta(minutes=14)
    page.reload()
    expect(status).to_have_text("Classic", timeout=60000)
    press("#dim")
    expect(page.locator("#night")).to_be_visible()
    rested()
    expect(notice).to_be_hidden()
    skip(5)
    expect(notice).to_have_text(re.compile("^In [89] minDesignmøte$"))
    expect(status).to_have_text("Surprised")
    expect(page.locator("#night")).to_be_hidden()
    page.wait_for_timeout(1200)
    page.screenshot(path=f"screens/{name}-alert-meeting.png")
    press("#window")
    page.wait_for_timeout(500)
    page.screenshot(path=f"screens/{name}-alert-bare.png")
    press("#exit")
    press("#notice button")
    level(page, 3, "clock")
    expect(notice).to_be_hidden()


def closed(page, name, press, gemini):
    """Glint can be installed as an app, and it tells you things when it is closed."""
    devtools = page.context.new_cdp_session(page)
    manifest = devtools.send("Page.getAppManifest")
    assert manifest["url"].endswith("/glint/manifest.webmanifest") and not manifest["errors"], manifest
    # These windows are private, where nothing can be installed. That must be the only thing in the way.
    problems = [each["errorId"] for each in devtools.send("Page.getInstallabilityErrors")["installabilityErrors"]]
    assert set(problems) <= {"in-incognito"}, problems
    page.context.grant_permissions(["notifications", "microphone"])
    # Stands in for the browser's push service, which checks can't reach.
    page.add_init_script("""{ let current = null;
        PushManager.prototype.getSubscription = async () => current;
        PushManager.prototype.subscribe = async ({ applicationServerKey }) => current = { endpoint: 'https://push.test/1', options: { applicationServerKey },
            toJSON: () => ({ endpoint: 'https://push.test/1', keys: {} }), unsubscribe: async () => { current = null; return true; } }; }""")
    page.reload()
    expect(page.locator("#status")).to_have_text("Classic", timeout=60000)
    dialog = page.locator("#push")
    press("#bell")
    press("#bell")
    expect(dialog).to_be_visible()
    expect(dialog.locator("[name=passcode]")).to_be_hidden()
    assert dialog.evaluate("each => each.getBoundingClientRect().top >= 0 && each.getBoundingClientRect().bottom <= innerHeight")
    page.wait_for_timeout(700)
    page.screenshot(path=f"screens/{name}-notifications.png")
    press("#push [value=cancel]")
    expect(dialog).to_be_hidden()
    assert not gemini.devices
    press("#bell")
    press("#bell")
    press("#push [name=build]")
    press("#push [value=allow]")
    expect(page.locator("#hint")).to_have_text("Glint now tells you things here when it is closed")
    assert gemini.kinds == ["reminder", "meeting", "leave", "agent"] and gemini.going is None, (gemini.kinds, gemini.going)
    assert gemini.devices == ["https://push.test/1"]
    # The bell takes it along, and lets you choose again.
    press("#bell")
    page.wait_for_timeout(500)
    assert not gemini.devices
    press("#bell")
    page.wait_for_timeout(500)
    assert gemini.devices
    expect(dialog.locator("[value=allow]")).to_have_text("Save")
    expect(dialog.locator("[name=build]")).not_to_be_checked()
    press("#push [value=cancel]")

    found = []
    devtools.on("ServiceWorker.workerRegistrationUpdated", lambda event: found.extend(event["registrations"]))
    devtools.send("ServiceWorker.enable")
    page.wait_for_timeout(300)
    worker, home = page.context.service_workers[0], urlparse(base)
    def deliver(kind, title):
        devtools.send("ServiceWorker.deliverPushMessage", dict(origin=f"{home.scheme}://{home.netloc}", registrationId=found[0]["registrationId"],
                      data=json.dumps(dict(id="a", kind=kind, title=title, body="Text", at=round(time.time() * 1000)))))
        page.wait_for_timeout(700)
        return worker.evaluate("async () => (await registration.getNotifications()).map(({ title, body }) => [title, body])")
    # While you look at Glint, it tells you itself.
    assert deliver("reminder", "Ringe mamma") == []
    page.goto("about:blank")
    assert deliver("reminder", "Ringe mamma") == [["Ringe mamma", "Text"]]
    # A tap on one opens what it is about.
    page.goto(base + "?about=reminder")
    expect(page.locator("#status")).to_have_text("Classic", timeout=60000)
    page.wait_for_timeout(300)
    assert worker.evaluate("async () => (await registration.getNotifications()).length") == 0
    assert "about" not in page.url
    level(page, 0, "notes")
    worker.evaluate("async () => { for (const each of await clients.matchAll({ type: 'window' })) each.postMessage({ about: 'meeting' }); }")
    level(page, 3, "clock")
    # The server gets to know which departure you want to catch.
    page.evaluate("""() => { localStorage['glint-going'] = JSON.stringify({ id: 'test 1', at: Date.now() + 36e5, walk: 5, line: 'L2', to: 'Ski', stop: { id: 'NSR:StopPlace:1' } }); }""")
    page.reload()
    expect(page.locator("#status")).to_have_text("Classic", timeout=60000)
    page.wait_for_timeout(1500)
    assert gemini.going and gemini.going["id"] == "test 1", gemini.going
    page.evaluate("delete localStorage['glint-going']")
    page.reload()
    expect(page.locator("#status")).to_have_text("Classic", timeout=60000)


def stale(browser):
    """Right after an update, a browser may mix old and new files. Glint then fetches them again by itself."""
    for file, answer in (("push.js", dict(status=404)), ("push.js", dict(content_type="text/javascript", body="export const Old = 1;")),
                         ("_framework/dotnet.js", dict(content_type="text/javascript", body="export const dotnet = { create: async () => { throw new Error('Old'); } };"))):
        page, broken = browser.new_page(), [True]
        page.route("**/" + file, lambda route: route.fulfill(**answer) if broken[0] else route.fallback())
        page.goto(base, wait_until="commit")
        page.wait_for_function("sessionStorage['glint-again']", timeout=60000)
        broken[0] = False
        expect(page.locator("#status")).to_have_text("Classic", timeout=60000)
        page.close()
    # When that doesn't help either, it says so instead of waiting forever.
    page = browser.new_page()
    page.route("**/push.js", lambda route: route.fulfill(status=404))
    page.goto(base, wait_until="commit")
    expect(page.locator("#loading")).to_contain_text("Glint couldn’t start.", timeout=60000)
    page.unroute("**/push.js")
    page.locator("#retry").click()
    expect(page.locator("#status")).to_have_text("Classic", timeout=60000)
    page.close()


def two_devices(page, name, press, gemini):
    """What you do here shows up on another device with the passcode, and the other way around."""
    here, there = page, page.context.browser.new_page(viewport=dict(width=820, height=1000))
    problems = []
    there.on("pageerror", lambda error: problems.append(str(error)))
    gemini.serve(there)
    soon = 45000  # A device asks every half minute.
    try:
        here.bring_to_front()
        here.evaluate("""() => { localStorage['glint-todo'] = JSON.stringify(['Milk', 'Bread']); localStorage['glint-notes'] = '[]'; localStorage['glint-reminders'] = '[]';
            localStorage['glint-chess-record'] = '{"1":[2,1,0]}'; localStorage['glint-chess'] = JSON.stringify({ level: 1, side: 1, played: ['e2e4', 'e7e5'] });
            for (const key of ['glint-shared', 'glint-chess-others', 'glint-going']) delete localStorage[key]; }""")
        gemini.shared.clear()
        here.reload()
        expect(here.locator("#status")).to_have_text("Classic", timeout=60000)
        expect(here.locator("#overview .todos button span")).to_have_text(["Milk", "Bread"])
        there.goto(base)
        there.evaluate("""() => { localStorage['glint-passcode'] = 'sparkle'; localStorage['glint-todo'] = JSON.stringify(['Milk', 'Lamp']);
            localStorage['glint-notes'] = JSON.stringify([{ id: 'n', text: 'The key is under the mat' }]); localStorage['glint-chess-record'] = '{"1":[1,0,0]}'; }""")
        there.reload()
        expect(there.locator("#status")).to_have_text("Classic", timeout=60000)
        # Both lists are kept, without the double, and the game goes on where it was.
        expect(there.locator("#overview .todos button span")).to_have_text(["Milk", "Bread", "Lamp"])
        expect(there.locator("#chess [aria-label^=e4]")).to_have_attribute("aria-label", "e4, white pawn")
        there.locator("#pages button").nth(9).click()
        there.wait_for_timeout(900)
        there.locator("#chess .new").click()
        expect(there.locator("#new-game .record")).to_have_text("You have won 3 and lost 1")
        there.locator("#new-game [value=cancel]").click()
        there.locator("#chess [aria-label^=g1]").click()
        there.locator("#chess [aria-label^=f3]").click()
        expect(there.locator("#chess p")).to_have_text(re.compile("^Glint: "), timeout=15000)
        there.locator("#pages button").nth(2).click()
        there.wait_for_timeout(900)
        there.locator("#overview .todos button").first.click()
        expect(here.locator("#notes .slip")).to_have_text(["The key is under the mat"], timeout=soon)
        expect(here.locator("#chess [aria-label^=f3]")).to_have_attribute("aria-label", "f3, white knight", timeout=soon)
        expect(here.locator("#overview .todos button span")).to_have_text(["Bread", "Lamp"], timeout=soon)
        assert here.evaluate("JSON.parse(localStorage['glint-chess']).played.length") == 4
        there.locator("#pages button").nth(3).click()
        there.wait_for_timeout(900)
        there.screenshot(path=f"screens/{name}-second-device.png")
        assert not problems, problems
    finally:
        there.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.getenv("GLINT_CHROME", "chrome"), args=[
        "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
        f"--use-file-for-fake-audio-capture={voice}"])
    for name, width, height in [("desktop", 1280, 800), ("phone", 390, 844), ("landscape", 844, 390)]:
        if name not in os.getenv("GLINT_LAYOUTS", "desktop phone landscape").split():
            continue
        page = browser.new_page(viewport=dict(width=width, height=height),
                                has_touch=name != "desktop", is_mobile=name != "desktop")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: print(msg.type, msg.text[:500]) if msg.type in ("error", "warning") else None)
        page.on("response", lambda response: errors.append(str(response.status) + " " + response.url)
                if response.status >= 400 and not re.search(r"voice\.test|\.spotify\.com", response.url) else None)
        gemini = FakeGemini(page)
        # Where the star is, and whether it is in pieces.
        page.add_init_script("""window.star = () => { const [main, ...pieces] = document.querySelectorAll('#companion svg'), box = main.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2, shape: main.firstChild.getAttribute('d'),
                burst: pieces.some(piece => piece.style.display !== 'none') }; }""")
        # The taps that Chrome sent no click for, and Glint caught.
        page.add_init_script("window.caught = []; addEventListener('click', e => e.isTrusted || caught.push(e.target.textContent.trim() || e.target.id), true)")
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
            assert page.evaluate("""document.fonts.ready.then(() => ['500 16px Barlow', '700 16px "Barlow Condensed"'].every(font =>
                document.fonts.check(font)) && document.fonts.size === 8 && ![...document.fonts].some(font => font.status === 'error'))""")
            assert page.evaluate("document.documentElement.scrollHeight <= innerHeight + 1")
            # The star stands on the first dot, and opens the menu.
            follow(page)
            expect(page.locator("#menu")).to_be_hidden()
            press("#pages [aria-current=true]")
            page.wait_for_timeout(900)
            page.screenshot(path=f"screens/{name}-menu.png")
            box, stage = page.locator("#menu").bounding_box(), page.locator("#stage").bounding_box()
            assert box["x"] >= 0 and box["x"] + box["width"] <= width and box["y"] > stage["y"], (box, stage)
            if name != "desktop":
                lost_tap(page, press)
            press("#motion")
            expect(page.locator("#chase")).to_be_disabled()
            page.wait_for_timeout(350)
            page.screenshot(path=f"screens/{name}.png")
            poses = set()
            for mood in ("Classic", "Listening", "Thinking", "Speaking", "Happy", "Sleeping", "Surprised", "Loving", "Sad", "Curious"):
                press(f'[data-mood="{mood}"]')
                expect(status).to_have_text(mood)
                page.wait_for_timeout(180)
                poses.add(page.locator("#stage").screenshot())
            assert len(poses) == 10, "Expected ten distinct rendered expressions"
            # A chosen feeling stays, and a tap ends it.
            page.wait_for_timeout(3500)
            expect(status).to_have_text("Curious")
            press('[data-mood="Sleeping"]')
            press("#touch")
            expect(status).to_have_text("Surprised")
            press("#pages [aria-current=true]") if page.locator("#menu").is_hidden() else None
            press("#motion")
            press("#demo")
            expect(status).to_have_text("Listening")
            expect(page.locator("#menu")).to_be_hidden()
            press("#pages [aria-current=true]")
            press("#chase")
            expect(status).to_have_text("Classic")
            # The star flies across the face and comes back.
            page.wait_for_function("star().y < document.querySelector('#pages').getBoundingClientRect().top - 60")
            page.wait_for_timeout(1200)
            page.screenshot(path=f"screens/{name}-chase.png")
            follow(page)
            press("#pages [aria-current=true]")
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
            expect(page.locator("#words p").last).to_have_text("Hei! Jeg er Glint.")
            page.screenshot(path=f"screens/{name}-subtitles.png")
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
            # The saved passcode starts the next one directly. At the free limit it takes a break, then goes on.
            press("#talk")
            expect(talk).to_have_text("End talk")
            gemini.socket.close(code=1011, reason="You exceeded your current quota")
            expect(page.locator("#hint")).to_contain_text("Catching my breath")
            expect(talk).to_have_text("End talk")
            page.screenshot(path=f"screens/{name}-break.png")
            if name == "desktop":
                expect(page.locator("#hint")).to_contain_text("I’m back", timeout=25000)
                assert gemini.asked[-1]["careful"] and gemini.asked[-1]["handle"], gemini.asked[-1]
            press("#talk")
            expect(talk).to_have_text("Talk")
            page.evaluate("""() => { navigator.mediaDevices.getUserMedia =
                () => Promise.reject(new DOMException('', 'NotAllowedError')); }""")
            press("#pages [aria-current=true]")
            press("#mic")
            expect(page.locator("#hint")).to_contain_text("Microphone blocked")
            page.keyboard.press("Escape")
            expect(page.locator("#menu")).to_be_hidden()
            expect(page.locator("#mic")).to_be_enabled()
            widgets(page, name, press, gemini)
            # Face only in the window leaves the browser alone. The other one fills the screen.
            press("#window")
            expect(page.locator("#status")).to_be_hidden()
            assert not page.evaluate("Boolean(document.fullscreenElement)")
            assert page.locator("#stage").bounding_box() == dict(x=0, y=0, width=width, height=height)
            page.wait_for_timeout(300)
            page.screenshot(path=f"screens/{name}-face-only.png")
            press("#exit")
            press("#full")
            page.wait_for_function("document.fullscreenElement")
            expect(page.locator("#status")).to_be_hidden()
            press("#exit")
            expect(page.locator("#status")).to_be_visible()
            spotify(page, name, press, gemini)
            by_voice(page, name, press, gemini)
            ordering(page, name, press, gemini)
            petting(page, name)
            by_name(page, name, press, gemini)
            by_camera(page, name, press, gemini)
            in_writing(page, name, press, gemini)
            coding(page, name, press, gemini)
            closed(page, name, press, gemini)
            by_itself(page, name, press, gemini)
            if name == "desktop":
                two_devices(page, name, press, gemini)
                stale(browser)
            assert not errors, errors
            print(name, "passed")
        finally:
            print(name, "taps without a click:", page.evaluate("caught"))
            page.screenshot(path=f"screens/{name}-end.png")
            page.close()
    browser.close()
