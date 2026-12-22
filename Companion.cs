namespace Glint;

internal enum Mood { Classic, Listening, Thinking, Speaking, Happy, Sleeping, Surprised }

// All input times are monotonic seconds. A manual action always interrupts the demo.
internal sealed class Companion
{
    public Mood MoodNow { get; private set; }
    public bool Playing { get; private set; }
    public double Since { get; private set; }
    public int Revision { get; private set; }
    // Smoothed microphone volume from 0 to 1, or null while the microphone is off.
    public double? Voice { get; private set; }
    private double demoStart, lastActivity;
    private double heardAt, quietSince, noise;
    private double? voiceStart;
    private bool hearing;

    public void Activity(double now) => lastActivity = now;
    private double? returnAt;

    public void Select(Mood mood, double now)
    {
        Playing = false;
        returnAt = null;
        hearing = false;
        voiceStart = null;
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

    // Feed the microphone's RMS amplitude on every frame. Speech is judged against
    // the quietest recent sound, so a steady fan or hum fades into the background.
    public void Hear(double rms, double now)
    {
        double db = Math.Clamp(20 * Math.Log10(Math.Max(rms, 1e-5)), -70, 0);
        if (Voice is null)
        {
            Voice = 0;
            noise = Math.Min(db, -40);
            heardAt = now;
        }
        double dt = Math.Clamp(now - heardAt, 0, .1);
        heardAt = now;
        noise = db < noise ? noise + (db - noise) * (1 - Math.Exp(-8 * dt)) : Math.Min(db, noise + 1.5 * dt);

        double above = db - noise;
        double level = Math.Clamp((above - 6) / 30, 0, 1);
        Voice += (level - Voice) * (1 - Math.Exp(-(level > Voice ? 25 : 7) * dt));

        if (above >= (hearing ? 6 : 12) && db > -55)
        {
            voiceStart ??= now;
            quietSince = now;
        }
        else if (!hearing) voiceStart = null;

        if (hearing && now - quietSince >= 1.2) Select(Mood.Classic, now);
        else if (!hearing && !Playing && now - voiceStart >= .12)
        {
            if (MoodNow == Mood.Sleeping) Tap(now);
            else if (MoodNow == Mood.Classic)
            {
                Select(Mood.Listening, now);
                hearing = true;
            }
        }
    }

    public void Deafen(double now)
    {
        Voice = null;
        voiceStart = null;
        if (hearing) Select(Mood.Classic, now);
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
