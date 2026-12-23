using System.Diagnostics;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using Avalonia;
using Avalonia.Browser;
using Avalonia.Controls.ApplicationLifetimes;

[assembly: SupportedOSPlatform("browser")]

namespace Glint;

// HTML handles accessible controls and fullscreen. The model and every pixel
// of the animated face come from the same three files as the desktop simulator.
public sealed partial class WebApp : Application
{
    private static readonly Companion Buddy = new();
    private static readonly Expression Motion = new();
    private static readonly Stopwatch Clock = new();
    private static Face face = null!;
    private static int lastRevision = -1;

    public static async Task Main()
    {
        await AppBuilder.Configure<WebApp>().WithInterFont().StartBrowserAppAsync("visor");
    }

    public override void OnFrameworkInitializationCompleted()
    {
        face = new Face(Buddy, Motion);
        ((ISingleViewApplicationLifetime)ApplicationLifetime!).MainView = face;
        Clock.Start();
        base.OnFrameworkInitializationCompleted();
    }

    [JSExport]
    public static void Select(string action)
    {
        double now = Clock.Elapsed.TotalSeconds;
        switch (action)
        {
            case "demo": Buddy.ToggleDemo(now); break;
            case "tap": Buddy.Tap(now); break;
            case "chase": face.Chase(now); break;
            case "release": Motion.Release(); break;
            default:
                if (Enum.TryParse<Mood>(action, out var mood) && Enum.IsDefined(mood))
                    Buddy.Select(mood, now);
                break;
        }
    }

    [JSExport]
    public static void Look(double x, double y)
    {
        double now = Clock.Elapsed.TotalSeconds;
        Buddy.Activity(now);
        Motion.Follow(x, y, now);
    }

    // Keeps Glint from falling asleep.
    [JSExport]
    public static void Stir() => Buddy.Activity(Clock.Elapsed.TotalSeconds);

    // A negative amplitude means the microphone is off.
    [JSExport]
    public static void Hear(double rms)
    {
        double now = Clock.Elapsed.TotalSeconds;
        if (rms < 0) Buddy.Deafen(now);
        else Buddy.Hear(rms, now);
    }

    // Speech is the amplitude of Glint's voice, or negative while it is silent.
    [JSExport]
    public static void Converse(double rms, double speech) =>
        Buddy.Converse(rms, speech, Clock.Elapsed.TotalSeconds);

    // Unknown names are ignored, because they come from a language model.
    [JSExport]
    public static void Feel(string name)
    {
        if (Enum.TryParse<Feeling>(name, true, out var feeling) && Enum.IsDefined(feeling))
            Buddy.Feel(feeling, Clock.Elapsed.TotalSeconds);
    }

    [JSExport]
    public static void Options(bool reduced)
    {
        face.Reduced = reduced;
        lastRevision = -1;
    }

    // How far the face has slid off the screen, as a share of its width.
    [JSExport]
    public static void Slide(double offset) => face.Slide = offset;

    // A null return avoids new strings and DOM work on unchanged frames.
    [JSExport]
    public static string? Tick()
    {
        double now = Clock.Elapsed.TotalSeconds;
        Buddy.Update(now);
        bool changed = Buddy.Revision != lastRevision;
        face.Advance(now, changed);
        if (!changed) return null;
        lastRevision = Buddy.Revision;
        return (Buddy.Playing ? "demo:" : "") + Buddy.MoodNow;
    }
}
