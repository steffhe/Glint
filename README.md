# Glint

An expressive AI desk companion inspired by the drones in [Capshots](https://github.com/steffhe/Capshots).

This first build is an **offline desktop simulator**. It animates the face without recording audio, calling a model or saving conversations. Listening and speaking are visual simulations.

## Run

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

[Capshots Classic](https://github.com/steffhe/Capshots/blob/main/Assets/Scripts/Core/FaceDesigns.cs) has two solid oval eyes and no resting mouth. Glint keeps their 2:3 proportions, separation and limited gaze on a dark elliptical visor. A win brings out the chevrons, a small grin and four-point glints. A surprised wake-up uses ring eyes. Listening, thinking and speaking add small indicators below the eyes.

## Development

The simulator uses C# and Avalonia. `Companion.cs` owns the state and timing, `Expression.cs` controls gaze and blends poses, `Face.cs` renders the visor and `Program.cs` wires up the desktop controls. The deterministic checks in `Checks.cs` run without opening a window. A nonzero exit code indicates failure.

```sh
dotnet build -c Release
dotnet run --no-build -c Release -- --self-test
```

Next, connect real speech and model events to the same states, then try the interface on a Raspberry Pi touchscreen. Keep provider keys outside source control.

## Preview motion

Run `dotnet run -- --preview-frames` on a desktop display to render a repeatable 18-second sequence at 30 fps. This writes 540 numbered PNGs in `previews/motion/` and replaces frames with matching names. The sequence shows Classic, the chase, a simulated conversation, a celebration, sleep and a tap to wake. It uses a fixed random seed and the same face renderer as the interactive simulator.
