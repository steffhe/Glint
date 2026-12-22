namespace Glint;

internal static class Checks
{
    public static int Run()
    {
        var c = new Companion();
        void Expect(double time, Mood mood, bool playing = false)
        {
            c.Update(time);
            if (c.MoodNow != mood || c.Playing != playing)
                throw new InvalidOperationException($"At {time}s expected {mood}, got {c.MoodNow}, demo={c.Playing}");
        }

        Expect(0, Mood.Classic);
        c.ToggleDemo(1);
        Expect(2, Mood.Listening, true);
        Expect(4, Mood.Thinking, true);
        Expect(6, Mood.Speaking, true);
        Expect(9, Mood.Happy, true);
        Expect(10.5, Mood.Classic);
        c.ToggleDemo(12);
        c.Select(Mood.Sleeping, 13);
        Expect(20, Mood.Sleeping);
        c.Tap(21);
        Expect(21.5, Mood.Surprised);
        Expect(22, Mood.Classic);
        c.Tap(23);
        Expect(24, Mood.Happy);
        Expect(25, Mood.Classic);
        Expect(145, Mood.Sleeping);
        c.ToggleDemo(150);
        c.ToggleDemo(151);
        Expect(155, Mood.Classic);

        if (Companion.Blink(-1) != 1 || Companion.Blink(.07) > .06 || Companion.Blink(.18) != 1)
            throw new InvalidOperationException("Blink did not close and reopen.");
        if (Companion.RadiusX * 3 != Companion.RadiusY * 2 ||
            Companion.EyeX / Companion.VisorX != .3 || Companion.EyeY != -88)
            throw new InvalidOperationException("Classic proportions changed.");
        Motion();
        Voice();
        return 0;
    }

    private static void Voice()
    {
        const double quiet = .001, hum = .02, speech = .1;
        var c = new Companion();
        double now = 0;
        void Hear(double seconds, double rms, Mood mood, string message)
        {
            for (double end = now + seconds; now < end; now += .016)
            {
                c.Hear(rms, now);
                c.Update(now);
            }
            if (c.MoodNow != mood) throw new InvalidOperationException($"{message} Got {c.MoodNow}.");
        }

        Hear(1, quiet, Mood.Classic, "Silence started listening.");
        Hear(.06, speech, Mood.Classic, "A click started listening.");
        Hear(.5, quiet, Mood.Classic, "A click started listening.");
        Hear(.5, speech, Mood.Listening, "Speech was ignored.");
        double loud = c.Voice!.Value;
        Hear(.7, quiet, Mood.Listening, "A short pause ended listening.");
        if (loud < .8 || c.Voice > .1) throw new InvalidOperationException("Volume did not rise and fall.");
        Hear(.7, quiet, Mood.Classic, "Silence did not end listening.");

        c.Select(Mood.Sleeping, now);
        Hear(.3, speech, Mood.Surprised, "Speech did not wake Glint.");
        Hear(1.2, speech, Mood.Listening, "Glint woke without listening.");
        c.Deafen(now);
        if (c.MoodNow != Mood.Classic || c.Voice != null)
            throw new InvalidOperationException("Listening outlived the microphone.");

        Hear(1, hum, Mood.Classic, "Background hum counted as speech.");
        Hear(.5, 8 * hum, Mood.Listening, "Speech over a hum was ignored.");
        Hear(1.5, hum, Mood.Classic, "A hum held Glint's attention.");
        Hear(1, quiet, Mood.Classic, "Quiet started listening.");
        Hear(30, hum, Mood.Classic, "A new steady hum was never ignored.");

        c.Select(Mood.Thinking, now);
        Hear(1, 8 * hum, Mood.Thinking, "Speech overrode a chosen expression.");
        c.Select(Mood.Listening, now);
        Hear(3, quiet, Mood.Listening, "Silence overrode a chosen expression.");
        c.ToggleDemo(now);
        Hear(4, speech, Mood.Thinking, "Speech interrupted the demo.");
    }

    private static void Motion()
    {
        var buddy = new Companion();
        var motion = new Expression(new Random(27));
        void At(double t, bool reduce = false)
        {
            buddy.Update(t);
            motion.Advance(buddy, t, reduce);
            if (Math.Abs(motion.X) > Companion.ReachX || Math.Abs(motion.Y) > Companion.ReachY)
                throw new InvalidOperationException("Gaze escaped the Classic face bounds.");
        }

        At(0);
        motion.Follow(2, -3, .01);
        At(.1);
        if (motion.X <= 0 || motion.Y >= 0 || motion.Tilt <= 0)
            throw new InvalidOperationException("Glint did not follow the pointer.");
        At(6.4);
        if (motion.StarSize <= 0) throw new InvalidOperationException("Idle chase did not start.");
        At(8.45);
        if (Math.Abs(motion.Wink) < .99) throw new InvalidOperationException("Missing wink.");
        motion.Follow(-1, 1, 8.46);
        At(8.5);
        if (motion.StarSize != 0 || motion.Wink != 0)
            throw new InvalidOperationException("Pointer did not interrupt the chase.");

        At(8.99);
        buddy.Select(Mood.Happy, 9);
        At(9);
        At(9.1);
        var half = motion.Current;
        if (half.Joy is < .1 or > .9) throw new InvalidOperationException("Incorrect spring.");
        buddy.Select(Mood.Thinking, 9.1);
        At(9.1);
        if (motion.Current != half) throw new InvalidOperationException("Interrupted pose jumped.");
        At(9.11);
        if (motion.Current.Joy <= half.Joy) throw new InvalidOperationException("Interrupted pose lost its momentum.");
        double peak = 0;
        for (double t = 9.12; t < 10.5; t += .016)
        {
            At(t);
            peak = Math.Max(peak, motion.Current.Think);
        }
        if (peak is < 1.02 or > 1.25) throw new InvalidOperationException("Pose did not overshoot softly.");
        if (Math.Abs(motion.Current.Think - 1) > .01 || Math.Abs(motion.Current.Joy) > .01)
            throw new InvalidOperationException("Stale celebration.");
        buddy.Select(Mood.Classic, 10.5);
        At(10.5);
        motion.Chase(10.5);
        At(10.9);
        if (motion.StarSize <= 0) throw new InvalidOperationException("Manual chase failed.");
        At(11, true);
        At(16.5, true);
        if (motion.X != 0 || motion.Y != 0 || motion.Tilt != 0 || motion.Jelly != 0 || motion.Closure != 1 ||
            motion.Wink != 0 || motion.StarSize != 0 || motion.Current != Pose.For(Mood.Classic))
            throw new InvalidOperationException("Motion persisted with motion off.");
        buddy.Activity(125);
        At(131);
        if (buddy.MoodNow != Mood.Classic) throw new InvalidOperationException("Slept during interaction.");
        At(245);
        if (buddy.MoodNow != Mood.Sleeping) throw new InvalidOperationException("Idle sleep failed.");
    }
}
