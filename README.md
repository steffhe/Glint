# Glint

An expressive AI desk companion inspired by the drones in [Capshots](https://github.com/steffhe/Capshots).

**[Open Glint in your browser](https://steffhe.github.io/Glint/)** on desktop or mobile. No installation or sign-in is needed.

Glint is a face simulator. It animates the face without recording audio, calling a model or saving conversations. In the browser it can react to your voice through the microphone. Thinking and speaking are visual simulations.

## Browser controls

Tap the face to celebrate or wake Glint. Drag to guide the eyes. Choose an expression, play the demo or try **Chase sparkle**. **Face only** fills the screen where supported or hides the controls in the current tab. Tap to reveal the exit button, double-tap or press Escape to return. Motion starts off when your device requests reduced motion.

Turn on **Mic** (or press V) and talk. Glint listens while you speak, the waves beside its eyes follow your volume, and speech wakes it from sleep. The page only measures loudness. Audio is never recorded and never leaves your device. The microphone starts off and turns off when you hide the tab. With motion off, Glint still switches to listening but the waves stay still.

The browser project shares the desktop renderer, expressions and behavior. GitHub Actions tests the published site on a desktop and two phone layouts before deploying pushes to `main`. Pull requests only run the checks. Pages uses GitHub Actions as its source.

To test the WebAssembly build locally with the .NET 10 SDK and Python 3, run

```sh
dotnet workload install wasm-tools
dotnet publish Browser/Glint.Browser.csproj -c Release
python3 -m http.server 8028 --bind 127.0.0.1 --directory Browser/bin/Release/net10.0-browser/publish/wwwroot
```

Open http://127.0.0.1:8028/ in a browser. Anything shipped to the browser is public. Keep API keys out of the build.

## Desktop

Install the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0), then run these commands from the repository root.

```sh
dotnet run --project Glint.Simulator.csproj
```

Try **Play demo** to see a 9.5-second conversation. Move the pointer over the visor to guide the eyes. Tap to celebrate, or select **Sleep** and tap to wake Glint. While idle, Glint follows a wandering sparkle and winks. Moving the pointer takes priority. After two minutes without input in Classic, Glint falls asleep.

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

[Capshots Classic](https://github.com/steffhe/Capshots/blob/main/Assets/Scripts/Core/FaceDesigns.cs) has two solid oval eyes and no resting mouth. Glint keeps their 2:3 proportions, separation and limited gaze on a dark elliptical visor. A win turns the eyes into soft arches with a grin and four-point glints. A surprised wake-up shows wide eyes with pupils. Listening tilts the head and sends sound waves out beside the eyes, thinking narrows one eye under a rising thought, speaking opens a mouth in syllables, and sleep closes the lids with drifting z's.

Every movement runs on springs. Eyes and mouth are each one soft outline that morphs between expressions, stretches along fast glances and wobbles as it settles. The eye behind the glance and the mouth catch up a moment later.

## Development

The simulator uses C# and Avalonia. `Companion.cs` owns the state and timing, `Expression.cs` runs the gaze and pose springs, `Face.cs` renders the visor and `Program.cs` wires up the desktop controls. The deterministic checks in `Checks.cs` run without opening a window. A nonzero exit code indicates failure.

```sh
dotnet build -c Release
dotnet run --no-build -c Release -- --self-test
```

Next, connect speech recognition, a model and spoken replies to the same states, then try the interface on a Raspberry Pi touchscreen. Keep provider keys outside source control.

## Preview motion

Run `dotnet run -- --preview-frames` on a desktop display to render a repeatable 18-second sequence at 30 fps. This writes 540 numbered PNGs in `previews/motion/` and replaces frames with matching names. The sequence shows Classic, the chase, a simulated conversation, a celebration, sleep and a tap to wake. It uses a fixed random seed and the same face renderer as the interactive simulator.
