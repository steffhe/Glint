namespace Glint;

internal enum Mood { Classic, Listening, Thinking, Speaking, Happy, Sleeping, Surprised }

// All input times are monotonic seconds. A manual action always interrupts the demo.
internal sealed class Companion
{
    public Mood MoodNow { get; private set; }
    public bool Playing { get; private set; }
    public double Since { get; private set; }
    public int Revision { get; private set; }
    private double demoStart, lastActivity;

    public void Activity(double now) => lastActivity = now;
    private double? returnAt;

    public void Select(Mood mood, double now)
    {
        Playing = false;
        returnAt = null;
        Enter(mood, now);
    }

    public void Tap(double now)
    {
        bool waking = MoodNow == Mood.Sleeping;
        Select(waking ? Mood.Surprised : Mood.Happy, now);
        returnAt = now + (waking ? .85 : 1.55);
    }

    public void ToggleDemo(double now)
    {
        if (Playing) { Select(Mood.Classic, now); return; }
        Select(Mood.Listening, now);
        demoStart = now;
        Playing = true;
    }

    public void Update(double now)
    {
        if (Playing)
        {
            double elapsed = now - demoStart;
            if (elapsed >= 9.5) Select(Mood.Classic, now);
            else if (elapsed >= 8) EnterIfChanged(Mood.Happy, demoStart + 8);
            else if (elapsed >= 4.6) EnterIfChanged(Mood.Speaking, demoStart + 4.6);
            else if (elapsed >= 2.6) EnterIfChanged(Mood.Thinking, demoStart + 2.6);
        }
        else if (returnAt is double end && now >= end) Select(Mood.Classic, now);
        else if (MoodNow == Mood.Classic && now - Math.Max(Since, lastActivity) >= 120) Select(Mood.Sleeping, now);
    }

    private void EnterIfChanged(Mood mood, double now)
    {
        if (MoodNow != mood) Enter(mood, now);
    }

    private void Enter(Mood mood, double now)
    {
        MoodNow = mood;
        Since = now;
        Revision++;
    }

    // Mapping from the Capshots Classic face plane into a flat visor.
    // Screen radii .88 and .506, centre Y -.14, features scaled by 1.1.
    public const double VisorX = 880, VisorY = 506;
    public const double EyeX = 264, EyeY = -88, RadiusX = 110, RadiusY = 165;
    public const double ReachX = 70, ReachY = 45;

    public static double Blink(double elapsed)
    {
        if (elapsed < 0 || elapsed >= .18) return 1;
        double t = elapsed < .07 ? 1 - elapsed / .07 : (elapsed - .07) / .11;
        return .055 + .945 * t * t * (3 - 2 * t);
    }
}
