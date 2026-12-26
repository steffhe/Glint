namespace Glint;

internal enum Mood { Classic, Listening, Thinking, Speaking, Happy, Sleeping, Surprised }

// How Glint feels about what it is saying. The mood still decides what the face is doing.
internal enum Feeling { None, Happy, Amused, Surprised, Loving, Sad, Curious, Content, Dizzy }

// All input times are monotonic seconds. A manual action always interrupts the demo.
internal sealed class Companion
{
    public Mood MoodNow { get; private set; }
    public Feeling Feeling { get; private set; }
    public bool Playing { get; private set; }
    public double Since { get; private set; }
    public int Revision { get; private set; }
    // Smoothed microphone volume from 0 to 1, or null while the microphone is off.
    public double? Voice { get; private set; }
    // Smoothed volume of Glint's own voice, or null when no real voice is playing.
    public double? Speech { get; private set; }
    // A live conversation follows both voices instead of the timed demo.
    public bool Conversing { get; private set; }
    private double demoStart, lastActivity, feelUntil;
    private double heardAt, quietSince, noise;
    private double? voiceStart, waitingSince;
    private bool hearing;
    private double tappedAt = -10, strokedAt = -10, strokeStart;
    private int taps;

    public void Activity(double now) => lastActivity = now;
    private double? returnAt;

    public void Select(Mood mood, double now)
    {
        Feeling = Feeling.None;
        Stroked = false;
        Shift(mood, now);
    }

    // A feeling colours the reply it belongs to and lingers a moment after the last word.
    public void Feel(Feeling feeling, double now)
    {
        feelUntil = now + 3;
        if (Feeling == feeling) return;
        Feeling = feeling;
        Stroked = false;
        Revision++;
    }

    // A face you chose, which stays until something else happens.
    public void Show(Feeling feeling, double now)
    {
        Select(Mood.Classic, now);
        Feel(feeling, now);
        feelUntil = double.PositiveInfinity;
    }

    // Whether the feeling comes from a stroke.
    public bool Stroked { get; private set; }

    public bool Showing => Feeling != Feeling.None && double.IsPositiveInfinity(feelUntil);

    private void Shift(Mood mood, double now)
    {
        Playing = false;
        returnAt = null;
        hearing = false;
        voiceStart = null;
        waitingSince = null;
        Enter(mood, now);
    }

    // How long Glint is dizzy, and when it begins to shake that off.
    public const double DizzyFor = 3.7, ShakeAt = 2.9;

    public void Tap(double now)
    {
        // It has to come to its senses first.
        if (Feeling == Feeling.Dizzy) return;
        taps = now - tappedAt < .5 ? taps + 1 : 1;
        tappedAt = now;
        if (taps >= 6 && !Conversing)
        {
            taps = 0;
            Select(Mood.Classic, now);
            Feel(Feeling.Dizzy, now);
            feelUntil = now + DizzyFor;
            return;
        }
        bool waking = MoodNow == Mood.Sleeping;
        Select(waking ? Mood.Surprised : Mood.Happy, now);
        returnAt = now + (waking ? .85 : 1.55);
    }

    // Call for every bit of a stroke. Glint enjoys it, and soon it is love.
    public void Stroke(double now)
    {
        if (now - strokedAt > 1.5) strokeStart = now;
        strokedAt = now;
        if (!Conversing && (Playing || MoodNow != Mood.Classic)) Select(Mood.Classic, now);
        lastActivity = now;
        Feel(Conversing || now - strokeStart > 1.4 ? Feeling.Loving : Feeling.Content, now);
        Stroked = !Conversing;
        feelUntil = now + 2;
    }

    // Call on every frame while a finger rests on the face.
    public void Hold(double now)
    {
        if (Conversing || MoodNow == Mood.Sleeping || Feeling == Feeling.Dizzy) return;
        if (Playing || MoodNow != Mood.Classic) Select(Mood.Classic, now);
        lastActivity = now;
        Feel(Feeling.Curious, now);
        feelUntil = now + .8;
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
            else if (elapsed >= 8)
            {
                Feeling = Feeling.None;
                EnterIfChanged(Mood.Happy, demoStart + 8);
            }
            else if (elapsed >= 4.6)
            {
                EnterIfChanged(Mood.Speaking, demoStart + 4.6);
                Feel(elapsed < 5.5 ? Feeling.None : elapsed < 6.7 ? Feeling.Curious : Feeling.Loving, now);
            }
            else if (elapsed >= 2.6) EnterIfChanged(Mood.Thinking, demoStart + 2.6);
        }
        else if (returnAt is double end && now >= end) Select(Mood.Classic, now);
        else if (!Conversing && MoodNow == Mood.Classic && now - Math.Max(Since, lastActivity) >= 120) Select(Mood.Sleeping, now);
        if (Feeling != Feeling.None && now >= feelUntil) Feel(Feeling.None, now);
    }

    // Feed the microphone's RMS amplitude on every frame. Speech is judged against
    // the quietest recent sound, so a steady fan or hum fades into the background.
    public void Hear(double rms, double now)
    {
        Measure(rms, now);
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

    // One frame of a conversation. Speech is the amplitude of Glint's voice, or
    // negative while it is silent.
    public void Converse(double rms, double speech, double now)
    {
        if (!Conversing)
        {
            Select(Mood.Classic, now);
            Conversing = true;
        }
        double dt = Math.Clamp(now - heardAt, 0, .1);
        Measure(rms, now);
        if (speech >= 0)
        {
            double level = Math.Clamp((20 * Math.Log10(Math.Max(speech, 1e-5)) + 45) / 33, 0, 1);
            Speech = (Speech ?? 0) + (level - (Speech ?? 0)) * (1 - Math.Exp(-(level > Speech ? 38 : 20) * dt));
            // Whatever the microphone hears now may be an echo, so start over afterwards.
            if (MoodNow != Mood.Speaking) Shift(Mood.Speaking, now);
            feelUntil = Math.Max(feelUntil, now + 1.4);
            hearing = false;
            voiceStart = null;
            return;
        }
        Speech = null;
        if (MoodNow == Mood.Speaking) Shift(Mood.Classic, now);
        if (returnAt != null) return;
        if (!hearing && now - voiceStart >= .12)
        {
            double? start = voiceStart;
            if (MoodNow != Mood.Listening) Select(Mood.Listening, now);
            (hearing, voiceStart) = (true, start);
        }
        else if (hearing && now - quietSince >= .6)
        {
            // A cough earns a glance. A sentence earns some thought.
            bool sentence = quietSince - voiceStart >= .4;
            Select(sentence ? Mood.Thinking : Mood.Classic, now);
            if (sentence) waitingSince = now;
        }
        else if (now - waitingSince >= 8) Select(Mood.Classic, now);
    }

    private void Measure(double rms, double now)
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
    }

    public void Deafen(double now)
    {
        Voice = null;
        Speech = null;
        voiceStart = null;
        if (hearing || Conversing) Select(Mood.Classic, now);
        Conversing = false;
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

    // Mapping from the Capshots Classic face plane into a flat plane.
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
