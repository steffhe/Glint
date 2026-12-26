<h1 align="center"><img src="docs/logo.svg" alt="Glint" width="300"></h1>

<p align="center">
  A small AI desk companion with an expressive face.<br>
  <b><a href="https://steffhe.github.io/glint/">Open Glint in your browser</a></b> on desktop or mobile. No installation or sign-in is needed, but you can [install it as an app](#glint-as-an-app).
</p>

<p align="center"><img src="docs/screens.png" alt="Glint laughing, its clock, the AI coding keys and a game of chess" width="840"></p>

Glint is inspired by the drones in [Capshots](https://github.com/steffhe/Capshots). It can:

- **Talk with you** in English and Norwegian, with a [real voice](#real-conversation) and a [memory](#memory)
- **[Look at what you show it](#show-glint-something)** through your phone's camera, and answer questions about it
- **Keep an eye on your day:** [calendars](#your-calendars), weather, trains, [reminders and notes](#widgets), and a [morning and an evening brief](#morning-brief)
- **Help you code:** your [builds and pull requests](#your-github), and your [Claude, Codex and Copilot sessions](#ai-coding-sessions)
- **[Speak up](#glint-speaks-up)** when a meeting starts soon, it is time to leave, a build fails or a coding session needs you
- **Be an app on your phone,** with [notifications when it is closed](#glint-as-an-app)
- **Keep you company** with [Spotify](#spotify), [YouTube](#youtube-search), a [keypad](#keys) and a game of [chess](#chess)

The face, clock, timer, keypad, chess, reminders, notes, weather and departures work right away. Talking, calendars, GitHub, coding sessions and sharing between devices need [a small Cloudflare Worker of your own](#real-conversation), which is free. Without it, thinking and speaking are only shown on the face. What leaves your device is described under each feature.

## Browser controls

Tap the face to celebrate or wake Glint, or [stroke it](#touch). Drag to guide the eyes, and swipe sideways for [widgets](#widgets). Tap the [star](#the-star) at the bottom to choose one of ten faces, play the demo, try **Chase**, [choose your pages](#your-pages), or switch the microphone or the motion on and off. **Face only** hides the controls and fills the window, and **Full screen** fills the whole screen where the browser supports it. On a phone they are the two icons at the top right. The W and F keys do the same. The number keys 1 to 9 and 0 choose the faces. Tap to reveal the exit button, double-tap or press Escape to return. Motion starts off when your device requests reduced motion.

Turn on **Mic** behind the star (or press V) and talk. Glint listens while you speak, the waves beside its eyes follow your volume, and speech wakes it from sleep. The page only measures loudness. Audio is never recorded and never leaves your device. The microphone starts off and turns off when you hide the tab. With motion off, Glint still switches to listening but the waves stay still.

### Touch

- **Stroke** Glint by rubbing the face back and forth. It closes its eyes and leans into your hand, and soon it has hearts in its eyes.
- **Tap six times quickly**, and it gets dizzy. The star circles its head until it shakes it off.
- **Rest a finger** on the face, and Glint gets curious and looks at it.

A mouse does the same with its button held down. During a conversation, only stroking has an effect, and it goes straight to the hearts.

### The star

One yellow star keeps Glint company, and it always has something to do:

- It stands on the dot of the open page and hops along when you swipe. Tap it for the faces and the switches, and tap it again, tap anywhere else or press Escape to put them away.
- It brings [alerts](#glint-speaks-up): it flies up and the alert stretches out of it. Glint watches it on its way.
- It turns and changes shape while you wait for a search, a view or an answer.
- It bursts into small stars when a timer ends, when you tick off a to-do, and when a build passes or a long coding session is done.
- In night mode it hangs above the sleeping face and blinks slowly.

With the motion off, it simply stands where it belongs.

### Widgets

Swipe left or right on the face to go around a clock, Today, reminders and notes, music, YouTube, keys, GitHub, Glint's memory, and chess. The dots below it, where the star shows the open page, and the arrow keys do the same. Choosing an expression or starting **Talk** brings the face back.

- **Clock** follows your device's time zone and language, and always shows 24-hour time. Swipe up for a calendar with today marked, and use its arrows to see other months. Below it are [your own events](#your-calendars). Tap a day to list what comes from then on.
- **Timer** is above the clock. Swipe down, set the minutes and tap the drop to start or pause it. It empties as time runs out, and then Glint looks surprised and rings. Keep the page open, because a phone may not ring from a closed page or with the screen off.
- **Today** shows the weather, your next event and a to-do list. Tap a to-do to tick it off. There is room for three, and the button beside them shows all of them and adds new ones. The list is saved in your browser and [shared with your other devices](#your-devices). Swipe up for departures from your stop in Norway, which you choose by tapping the weather. Swipe down for trains from another station. Its list shows only trains, so buses that replace them are left out.
- **Reminders and notes** keeps what Glint should remember for you. Press + to add a reminder, which can repeat, or [ask Glint](#real-conversation). Tap the circle when it is done, or the text to change it. Swipe up for your notes. Both are saved in your browser and [shared with your other devices](#your-devices).
- **Music** controls [Spotify](#spotify), or plays audio files you choose from your device. The files are never uploaded, and you choose them again after a reload. Swipe down for volume, shuffle and repeat, and swipe up for your playlists or files. The up and down arrow keys work too, here and on the clock.
- **YouTube** finds videos when you [add a key](#youtube-search), and plays videos and playlists you save by pasting their links. Hold a result to save it, or a saved one to change or remove it. The list is saved in your browser. YouTube's own player opens in a plain screen, because [its rules](https://developers.google.com/youtube/terms/required-minimum-functionality) don't allow anything to cover it, and it may show ads. Some owners don't allow their videos outside YouTube, so there is a link to open them there. Music pauses when a video starts.
- **Keys** is a [keypad](#keys) with nine keys on each layout. Swipe up for the next layout.
- **GitHub** shows [your contributions](#your-github). Swipe up for the latest builds and for open pull requests, and tap one to open it.
- **Memory** shows [what Glint remembers](#memory) about you. Swipe up for your earlier conversations. Tap a long note to read all of it, and tap its cross twice to delete it. The last page deletes everything.
- **Chess** is last to begin with, so it is also one swipe right from the face. Glint sits by the board and is your [opponent](#chess).

### Your pages

Tap the star and then **Pages** (or press P) to choose what you swipe through. Untick a page to hide it, and drag the handle to change the order, or use the up and down arrows on it. The face always comes first. Each device keeps its own choice.

A hidden page still does its work. Its reminders and alerts still come, and it opens when you ask Glint for it, tap an alert or use a key that leads there. It leaves again when you go to another page.

### Chess

Tap a piece and then a square, or drag the piece. Glint thinks about its answer, the star lands on the square it moved to, and its face shows how it feels about the game. **New game** lets you choose one of five levels and your colour, and the arrow beside it takes your last move back. The game is saved in your browser, goes on after a reload and [follows you to your other devices](#your-devices).

Tap Glint for a hint, and the star hops between a good move's piece and its square. When the game is over, tap Glint to see the move that decided it and what would have been better, and once more to go back to the end. **New game** also shows how many games you have won and lost on each level, and turns the board's sounds on and off. The board is silent while Glint listens to you.

Glint plays by itself on your device, without a chess service or an account, so it also works offline once the page has loaded. The rules and its way of thinking are in `chess.js`, which runs in a worker (`thinker.js`), and the board is in `game.js`. `sound.js` makes the sounds. In a conversation you can ask how the game is going, but moves are made by touch only.

### Keys

The keypad has four layouts, and you swipe up or down between them:

- **Everyday:** the timer, Focus, night mode, your next train, the weather, your next event, and play, next song and a playlist for [Spotify](#spotify).
- **Developer:** your three newest builds, pull requests waiting for your review, your own pull requests, today's contributions, Focus, alerts and a link to GitHub. It uses [your GitHub](#your-github).
- **AI coding:** one key for each [Claude Code, Codex and Copilot session](#ai-coding-sessions), and one that counts those that need you.
- **Links:** websites. The shortcuts you had before the keypad are here.

Hold a key, or right-click it, to choose something else for it or to remove it. Tap an empty one to fill it. A build key can follow the newest builds or always the same repository. Your keys are saved in your browser. A key that needs a station, a calendar or GitHub helps you connect it when you tap it.

**Focus** starts the timer, 25 minutes unless you change the key, and turns on night mode. Reminders, failed builds and AI sessions wait until it is over, but meetings and the departure you asked for still come through. Tap the key again to end it early. Your own timer length comes back afterwards.

What the keys show is only kept up to date while you look at them. `keys.js` lists the layouts and everything a key can do, `keypad.js` draws them and `focus.js` keeps track of Focus.

### AI coding sessions

The **AI coding** layout shows your sessions with [Claude Code](https://code.claude.com/docs/en/hooks), [Codex](https://learn.chatgpt.com/docs/hooks) and [Copilot](https://docs.github.com/en/copilot/reference/hooks-reference). The dots mean that one is working, the tick that it is done, and a key that turns yellow with an exclamation mark needs you. When that lasts more than a few seconds, [Glint tells you](#glint-speaks-up). Tap a key to see how long it has been going on, or a finished one to put it away.

A small helper on your computer reports the sessions to the Worker you set up for [Talk](#real-conversation). It works on Windows, Mac and Linux and needs Node.js 22 or later:

1. In Glint, open the **AI coding** layout, press any key and copy the command. Run it in a terminal on the computer where you code, and type Glint's passcode there. Do the same on every computer you use.
2. Restart the tools. Codex then asks whether to trust the new hooks.

The helper adds itself to the hooks of the tools it finds, in `~/.claude/settings.json`, `~/.codex/hooks.json` and `~/.copilot/hooks/glint.json`, and keeps a copy of a file it changes. Run it again after installing another one of the tools. `node ~/.glint/helper.mjs remove` takes everything away. Only the tool, the name of the project's folder and the state are sent, never what you or the tools write. The passcode is not saved on the computer, only a key made from it that can report but not read anything.

Some things to know:

- A session shows up from your first message in it, and stays until you close it. One that is closed the hard way is forgotten after 3 hours if it was working, and otherwise after 12.
- After you approve a command, the key says **needs you** until that command has finished, because the tools don't tell when you answered.
- Copilot has no event for a turn you interrupt, so its key keeps working until your next message.
- The helper is made for the terminal versions. The editors share these hook files, but may leave out some of the events. Sessions in the cloud don't show up.

`glint-helper.mjs` holds the address of the Worker, `agents.js` asks it and `Server/agents.js` keeps the states.

### Your devices

Reminders, notes, to-dos, the chess game and your chess record are the same on every device where you have entered the passcode for [Talk](#real-conversation) or the Memory page. There is nothing to turn on:

- What you change shows up on the others within about half a minute, or as soon as you open Glint there. A game follows along once Glint has answered your move.
- The first time, what each device already had is put together, and the same thing is listed only once. There is one game, so one that is under way wins over a finished one, and then the longer one wins.
- Without a connection each device works as usual and catches up later. If you changed the same thing on two devices, the change that arrived first counts, but a note is kept in both versions.
- A reminder goes off on every device where Glint is open or [allowed to send notifications](#glint-as-an-app). Ticking it off on one takes it away on all of them, and closing the alert only counts for that device.

They are kept in the storage of your own Worker, like the [memory](#memory), and are deleted there when you delete them. Without the passcode nothing leaves your browser. Keys, saved videos, your stops and the timer stay on each device. `sync.js` compares the browser's storage with what the devices last agreed on, and `Server/shared.js` keeps the shared copy.

### Glint as an app

On an Android phone, Glint can have its own icon and open without the browser's bar:

1. Open [Glint](https://steffhe.github.io/glint/) in Chrome, press the menu and choose **Add to Home screen**, then **Install**.
2. Open Glint from its new icon, choose what it may tell you, and press **Allow notifications**. This needs the Worker you set up for [Talk](#real-conversation) and its passcode.

Glint then sends [what it would have told you](#glint-speaks-up) as notifications when it is closed, and tapping one opens the view it is about. While you have Glint in front of you, it tells you itself instead.

- **Reminders** come at the time you chose.
- **Meetings** come ten minutes before. The Worker reads [your calendars](#your-calendars) every ten minutes, so one you add shortly before it starts may come later.
- **When to leave** follows the departure you tapped, also when it is delayed or cancelled.
- **Failed builds** come within about five minutes, from [your GitHub](#your-github). Builds that had failed before you turned this on don't count.
- **AI sessions** come when [Claude, Codex or Copilot](#ai-coding-sessions) has needed you for about eight seconds, also if you are at the computer. Night mode and Focus don't hold back notifications, but the phone's own Do Not Disturb does.

The bell at the top turns the notifications on and off along with the rest. Turn it off and on to choose again what Glint may tell you, or if you answered **Not now**. That also works in a browser without installing anything, for example on a computer. Notifications may come a little late when a phone saves power, and they need a connection. A reminder you add without one is sent to the Worker the next time Glint is open and online.

The Worker wakes up when something is due and sends it through the push service of your browser, which is Google's for Chrome. The text is encrypted, so only your device can read it. The service sees that a message comes from Glint's address, and when. The Worker keeps an address for each device, the departure you chose, your meetings for the next three hours and the keys for this in its storage, so there is nothing to set up. It only looks at your calendars and GitHub by itself while a device wants to know about them.

The app is the same web page and keeps no copy of it, so it is always the latest version and needs a connection to open. Browsers may hold on to some files for ten minutes, so if Glint can't start right after an update, it fetches all of them again. `manifest.webmanifest` describes the app, `push.js` asks for permission, `sw.js` shows the notifications, `Server/notify.js` decides when to send one and `Server/push.js` sends it.

### Glint speaks up

Glint also tells you things by itself while the page is open:

- **Meetings:** ten minutes before an event in [your calendars](#your-calendars), Glint opens its eyes wide. Whole days don't count.
- **Builds:** Glint looks sad when one of [your builds](#your-github) fails. Builds that had failed before it first looked don't count.
- **AI sessions:** when [Claude, Codex or Copilot](#ai-coding-sessions) has needed you for a few seconds. In night mode this waits until morning.
- **When to leave:** tap a train or another departure and say how many minutes you need to get there. Glint tells you five minutes before you have to go, and again when it is time. It follows delays and tells you if the departure is cancelled. It keeps track of one departure at a time.
- **Reminders:** at the time you chose, and until you tap the alert or swipe it away. If the page was closed then, Glint tells you when you open it. The list keeps the reminder until you tick it off, with a button to hear it again in ten minutes.

The star brings a line at the top that says what it is about. Tap it to open that view and put the alert away, or swipe it up (or press Escape) to put it away and stay where you are. Meetings, departures and AI sessions also ring one soft bell and reminders ring two. Meetings, departures and reminders wake Glint from night mode, while a failed build waits quietly until morning. If you are talking, writing or using a view, Glint shows only the line. The bell button at the top, or the B key, turns all of this on and off.

When the page is closed, or the phone has stopped it because the screen is off, you need [notifications](#glint-as-an-app). After a reload, the browser may keep the bell silent until you touch the page.

### Spotify

The music widget shows what your Spotify account is playing and can play, pause, skip, change the volume, shuffle and repeat on whichever device is playing. Tap one of your first 20 playlists to shuffle it, or type in the search bar and tap a song to play it, followed by the rest of its album. Some devices don't let Spotify change their volume. Glint makes no Spotify sound itself. You need Spotify Premium and your own free app in Spotify's dashboard:

1. Swipe to **Music** and press **Connect Spotify**. It shows the steps and the Redirect URI to copy.
2. Create an app in [Spotify's dashboard](https://developer.spotify.com/dashboard) with **Web API** and that Redirect URI, which is `https://steffhe.github.io/glint/` on the public site. It must match to the letter, also in small and capital letters.
3. Paste the app's Client ID into Glint and approve the login.

To skip the pasting on your other devices, let the Worker you set up for [Talk](#real-conversation) keep the Client ID. In its **Settings**, under **Variables and Secrets**, add it as `SPOTIFY_CLIENT_ID`. Glint then finds it on every device where you have entered the passcode, and you only approve the login there. The Client ID is not a secret, but choose the type **Secret** anyway, because Cloudflare deletes other variables when the Worker is deployed again. Without a Worker, you can put the ID in the `glint-spotify` tag in `index.html` instead. Glint never needs the app's Client Secret.

The app is limited to you and up to five people you add in the dashboard. Spotify asks you to log in again after 180 days.

Your login is stored only in your browser and is sent only to Spotify. Glint asks what is playing only while the widget is in view, looks for new playlists at most every ten minutes, and asks once before **Talk** so it can pause the music. To disconnect, tap the song title and press **Disconnect Spotify**, which deletes the login. [Spotify's policy](https://developer.spotify.com/policy) doesn't allow voice control or AI assistants to control it, so **Talk** has no access to the music beyond pausing it.

**Night mode**, the moon at the top, shows a dim clock with Glint asleep. It keeps the screen on where the browser allows it. Tap anywhere to wake Glint.

Departures come from [Entur](https://developer.entur.no/) ([NLOD](https://data.norge.no/nlod/en/2.0)) and the weather from [MET Norway](https://api.met.no/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Your browser asks both directly, only while you look at them. A departure you want to be reminded of is also checked in the background. The weather is for the stop's position rounded to about a kilometre.

### Your calendars

The calendar can show events from Google and Outlook, through the private link each of them offers. The links are kept as secrets in the Worker you set up for [Talk](#real-conversation), and the same passcode opens them:

1. **Google:** on a computer, open Google Calendar's settings, choose your calendar and copy the [Secret address in iCal format](https://support.google.com/calendar/answer/37648).
2. **Outlook:** open the calendar settings, then **Shared calendars**, publish your calendar and copy the ICS link. You choose how much detail it shows. A work account may [not allow this](https://learn.microsoft.com/en-us/troubleshoot/exchange/outlook-on-the-web-issues/publish-calendar-option-missing-from-calendar-settings).
3. In the Worker's **Settings**, under **Variables and Secrets**, add them as secrets named `GOOGLE_CALENDAR` and `OUTLOOK_CALENDAR`. One is enough.
4. In Glint, swipe up twice from the clock and press **Connect calendars**.

Anyone with such a link can read that calendar, so never put it in the code. Both services can replace a link that got out. The Worker passes the events to your browser and stores nothing, unless you want [notifications](#glint-as-an-app) about meetings. Glint reads them at most every ten minutes, to [tell you about meetings](#glint-speaks-up), while the calendar is open or when you ask **Talk** about your day. With alerts off, it doesn't read them in the background. Only when you ask do the events that the view lists go to Gemini. [ical.js](https://github.com/kewisch/ical.js) reads the files (MPL 2.0).

### Your GitHub

The Worker you set up for [Talk](#real-conversation) can also keep a read-only GitHub token, which the same passcode opens:

1. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for all your repositories or the ones you want. Under the repository permissions, add **Actions** and **Pull requests**, both read-only.
2. In the Worker's **Settings**, under **Variables and Secrets**, add it as a secret named `GITHUB_TOKEN`.
3. In Glint, open the **GitHub** page and press **Connect GitHub**.

A build is the newest commit with GitHub Actions runs in each of the six repositories you pushed to last. Requests for your review come before your own pull requests. A fine-grained token covers one account or organization, and a company may have to approve it. Glint asks every two minutes while the page is visible, or every minute while something builds. With [alerts](#glint-speaks-up) off, it asks only while you look at the GitHub view. The Worker can't change anything on GitHub with this token, and stores nothing except the addresses of failed builds it has [told you about](#glint-as-an-app).

### YouTube search

Pasted links work without any setup. To search as well, let the Worker you set up for [Talk](#real-conversation) keep a free key, which the same passcode opens:

1. In Google Cloud, enable the [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
2. Create an [API key](https://console.cloud.google.com/apis/credentials) in the same project, and restrict it to that API.
3. In the Worker's **Settings**, under **Variables and Secrets**, add it as a secret named `YOUTUBE_API_KEY`.
4. In Glint, type in the search bar on the YouTube page and press Enter. The first time, it asks for the passcode.

Google allows [100 searches a day](https://developers.google.com/youtube/data/determine_quota_cost). The Worker sends Google your search and your country, and stores nothing. Only videos that may play outside YouTube show up. [YouTube's terms](https://www.youtube.com/t/terms) and [Google's privacy policy](https://policies.google.com/privacy) apply.

The text is set in [Barlow](https://github.com/jpt/barlow) (SIL Open Font License): Condensed Bold for headings, SemiBold for values and times, Medium for the interface and Regular for descriptions. It is part of the site in `Browser/wwwroot/fonts`. The clock's digits are drawn as lines, so they can bend into each other.

To add a widget, put a `section` in `#widgets` and a dot in `#pages` in `index.html`, then add it to the list of pages and to `views` in `main.js`. `pager.js` handles the swiping, and `pages.js` which pages you see. `star.js` moves the star and `main.js` decides where it is needed, while `liquid.js` lets lists and dialogs grow out of what you tapped. The desktop app has no widgets yet.

The browser project shares the desktop renderer, expressions and behavior. GitHub Actions tests the published site on a desktop and two phone layouts, side by side, before deploying pushes to `main`. Pull requests only run the checks. Pages uses GitHub Actions as its source.

To test the WebAssembly build locally with the .NET 10 SDK and Python 3, run

```sh
Browser/get-ear.sh
dotnet workload install wasm-tools
dotnet publish Browser/Glint.Browser.csproj -c Release
python3 -m http.server 8028 --bind 127.0.0.1 --directory Browser/bin/Release/net10.0-browser/publish/wwwroot
```

Open http://127.0.0.1:8028/ in a browser. Anything shipped to the browser is public. Keep API keys out of the build.

## Real conversation

**Talk** connects the browser to [Gemini Live](https://aistudio.google.com/docs/models/gemini-4-live). Glint listens, thinks and answers out loud, and its mouth follows the real voice. You can interrupt it. Gemini also picks a feeling when a reply has one, so Glint looks happy, amused, surprised, loving, sad or curious as it talks. Your voice is sent to Google while you talk. The conversation ends when you say goodbye, such as "goodbye Glint" or "ha det, Glint", press **End talk**, hide the tab, start music or a video, or stay quiet for three minutes.

To start without a tap, turn on **Hey Glint** behind the star, or press H, and say "Hey Glint" or "Hei Glint". You can go on in the same breath, such as "Hey Glint, when is my next train?". It starts turned off, and your browser remembers the choice. The microphone stays on while Glint is on the screen, but a small speech model inside the page does the listening, so no sound leaves your device until you say the words. From then on it is a normal conversation. The screen stays on too, because a phone stops the page when it sleeps, so keep it charging. Glint doesn't listen while the tab is hidden or a video plays, and after a reload the browser may want one tap first. A similar name, such as "Hey Glenn", can start it too. The first time, it fetches about 10 to 20 MB. `Browser/get-ear.sh` puts [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), as built for browsers by [sherpaw](https://github.com/sumimakito/sherpaw), and its English keyword model into the site (both Apache 2.0). Without them, only this switch stops working.

**Subtitles** show what Glint says in step with its voice, under the face or the view, also with **Face only**. Switch them off with the button beside **End talk**, or with the S key. Your browser remembers the choice.

Swipe up or down on the face, or press **Write** (or /), to type instead. Glint moves to the left and the conversation fills the rest of the screen. On a phone held upright, Glint moves to the top. This works with **Face only** and **Full screen** too, and another swipe on the face closes it. Glint answers in text and doesn't use the microphone. The speaker button beside the text field reads the answers aloud as well, and your browser remembers the choice. You can type while you talk as well, or press **Talk** to go on by voice. A new conversation continues the last one if it ended less than ten minutes ago. What you write is sent to Google, and the text on the page is gone after a reload, apart from [what Glint remembers](#memory). Gemini's voice model only answers with speech, so the written answer is Google's own transcript of it and may now and then misspell a name.

Speak or write English or Norwegian, and Glint is told to answer in the language of your last sentence. You can switch at any time.

Glint can also open its views and answer from them. For example:

- "When is my next train?" or "Når går neste trikk?"
- "What's on today?", "Hva skal jeg på fredag?" or "Will it rain tomorrow?"
- "Good morning" or "God morgen" for a [morning brief](#morning-brief)
- "Good night" or "God natt" for an [evening brief](#evening-brief), and then night mode
- "Set a timer for ten minutes", then "add two minutes", "pause it" or "stop it"
- "Add milk to my list" or "Kryss av melk"
- "Remind me to call mum at four", "Minn meg på å ta ut søpla hver mandag klokka åtte" or "Remind me again in ten minutes"
- "Note that the key is under the mat" or "Hva har jeg notert?"
- "Did my build pass?" or "Find videos about lava lamps"
- "Remember that I like strong coffee", "Hva husker du om meg?" or "Glem at jeg liker kaffe"
- "Show me your face" to go back

When you ask, what that view shows is sent to Gemini so that it can answer. This can include event titles, to-dos, reminders, notes, the names of your stops, and repository and pull request titles. Nothing is sent from views you don't ask about. Music and videos are started by touch, and nothing about Spotify is sent.

A small Cloudflare Worker in `Server/` holds the API key. It checks your passcode and gives the page a token that can only open this one kind of voice session. Audio goes straight to Google and does not pass through the Worker.

To set it up once:

1. Create a key in [Google AI Studio](https://aistudio.google.com/apikey). Leave billing off to stay on the free tier.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Workers & Pages**, create an application from this GitHub repository, name it `glint-voice` and set the root directory to `Server`.
3. In the Worker's **Settings**, under **Variables and Secrets**, add two entries of type **Secret**: `GEMINI_API_KEY` and `PASSCODE`. Choose a long passcode.
4. Put the Worker's `workers.dev` address in the `glint-voice` tag in `Browser/wwwroot/index.html`. The address is not a secret. **Talk** stays hidden while the tag is empty.

Google's [terms](https://ai.google.dev/gemini-api/terms) require the paid tier for apps offered to other people in the EEA, Switzerland or the UK, so keep the passcode to yourself on the free tier.

### Show Glint something

Press **Camera** (or L), point at something and ask about it out loud: "What plant is this?", "What does this letter want from me?" or "Hva kan jeg lage av dette?". This starts **Talk** if it isn't on already. During a conversation you can also say "take a look at this" or "close the camera". The round arrows switch to the other camera.

Glint moves aside and the picture takes the rest of the screen. What you see there is exactly what Gemini gets. The page sends single pictures and no video: one when you begin to speak, one a second later, and then one every four seconds for as long as you speak. When Glint opens the camera because you asked, it also sends one right away. The picture gives a small nudge each time. Nothing is sent while you are quiet, and the camera closes with the conversation.

The pictures go straight to Google and are stored neither by the page nor by your Worker, but what you say about them can end up in Glint's [memory](#memory). On the free tier, Google's [terms](https://ai.google.dev/gemini-api/terms) ask you not to send sensitive or personal information, so think twice before you show it private letters.

### Morning brief

Say or write "good morning" or "god morgen", and Glint opens **Today** and tells you about the weather, the rest of today's events, your reminders for today, the next train and your to-dos. Without a train station, it uses the departures from your stop. It leaves out what you haven't set up, and it doesn't wait more than five seconds for a service that is slow. You get the brief once in a conversation, unless you ask for it again. All of this is sent to Gemini when you say good morning.

### Evening brief

Say "good night" or "god natt", and Glint tells you about tomorrow: the first event and how many more there are, the weather, and your reminders. Then it says good night, the conversation ends and night mode starts. After midnight, the brief is about the day that has just begun. Talk while Glint is telling you, and the conversation goes on instead. Say good night once more to end it.

To hear it without going to sleep, ask for your evening brief. If you write good night instead of saying it, you get the brief but no night mode, so that you can read it. All of this is sent to Gemini when you ask.

### The free limit

Google [limits](https://aistudio.google.com/docs/rate-limits) `gemini-4-live` to 65,000 tokens a minute on the free tier and sets no limit per day. Every answer counts the whole conversation again, so long talks use the most. A picture from the [camera](#show-glint-something) counts about as much as twenty seconds of speech. Glint drops the oldest part of a conversation as it grows. If the limit is reached anyway, Glint takes a break of 20 to 65 seconds, goes on where you were, and keeps conversations shorter for the next ten minutes. The [memory](#memory) notes use another model with limits of its own, and a second one when those run out. Limits can change. [AI Studio](https://aistudio.google.com/rate-limit) shows yours.

### Memory

Glint remembers your name, what you like and what you have talked about, on every device where you use the passcode. Ask it to remember or forget something, or let it pick things up by itself: when a conversation ends, or you leave the tab while writing, its text goes through your Worker to Google's `gemini-3.5-flash-lite`, or `gemini-3.1-flash-lite` when that has no free requests left, which answers with new facts and one line about the conversation. Only those notes are kept, in your own Worker's storage, up to 45 facts and the 12 latest conversations. The conversation itself is not stored there. Every new conversation sends the notes to Gemini, so Glint knows you from the start.

Glint is told never to save passwords or codes, and to save things such as health only if you ask. It can misjudge that, so look through the **Memory** page now and then. What you delete is gone from the notes at once, but a conversation that is still open may mention it until it ends. [Google's terms](https://ai.google.dev/gemini-api/terms) let it use what is sent on the free tier to improve its products, but not from people in the EEA, Switzerland or the UK.

The storage, also for what [your devices](#your-devices) share, is a [Durable Object](https://developers.cloudflare.com/durable-objects/platform/pricing/), which Cloudflare's free plan includes. Deploying the Worker creates it, so there is nothing to set up.

Gemini learns what it can do from `Server/worker.js`, and `Browser/wwwroot/voice.js` carries it out. Change both together.

`npm test --prefix Server` checks the Worker and the voice actions. The browser check uses a stand-in for both services and needs no key.

## Desktop

Install the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0), then run these commands from the repository root.

```sh
dotnet run --project Glint.Simulator.csproj
```

Try **Play demo** to see a 9.5-second conversation. Move the pointer over the face to guide the eyes. Tap to celebrate, or select **Sleep** and tap to wake Glint. While idle, Glint follows a wandering sparkle and winks. Moving the pointer takes priority. After two minutes without input in Classic, Glint falls asleep.

| Action | Shortcut |
| --- | --- |
| Classic, listen, think, speak, happy or sleep | 1–6 |
| Start or interrupt the demo | D |
| Replay the sparkle chase and wink (motion on) | C |
| Toggle motion | M |
| Show only the face, full screen | F or F11 |
| Leave full screen | Esc or double-tap |
| Return to Classic in windowed mode | Esc |

## Design

[Capshots Classic](https://github.com/steffhe/Capshots/blob/main/Assets/Scripts/Core/FaceDesigns.cs) has two solid oval eyes and no resting mouth. Glint keeps their 2:3 proportions, separation, and fills a dark screen without an outline. A win turns the eyes into soft arches with a grin and four-point glints. A surprised wake-up shows wide eyes with pupils. Listening tilts the head and sends sound waves out beside the eyes, thinking narrows one eye under a rising thought, speaking opens a mouth in syllables, and sleep closes the lids with drifting z's.

Most of the time the gaze is limited too, so Glint seems to look at you, also while you talk together. In bigger moments the eyes move further: a thought makes Glint look away to one side, a surprise makes it hop, and an alert makes it look up. Only your finger or pointer takes them all the way to the edge of the screen, where they flatten and slip a little out of view. In feelings, the two eyes differ a little in size, most of all when Glint is curious.

Every movement runs on springs. Eyes and mouth are each one soft outline that morphs between expressions, stretches along fast glances and wobbles as it settles. The eye behind the glance and the mouth catch up a moment later.

## Development

The simulator uses C# and Avalonia. `Companion.cs` owns the state and timing, `Expression.cs` runs the gaze and pose springs, `Face.cs` renders the face and `Program.cs` wires up the desktop controls. The deterministic checks in `Checks.cs` run without opening a window. A nonzero exit code indicates failure.

```sh
dotnet build -c Release
dotnet run --no-build -c Release -- --self-test
```

Keep provider keys outside source control.

## Preview motion

Run `dotnet run -- --preview-frames` on a desktop display to render a repeatable 18-second sequence at 30 fps. This writes 540 numbered PNGs in `previews/motion/` and replaces frames with matching names. The sequence shows Classic, the chase, a simulated conversation, a celebration, sleep and a tap to wake. It uses a fixed random seed and the same face renderer as the interactive simulator.
