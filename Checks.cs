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
        return 0;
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

        buddy.Select(Mood.Happy, 9);
        At(9);
        At(9.14);
        var half = motion.Current;
        if (Math.Abs(half.Joy - .5) > .001) throw new InvalidOperationException("Incorrect easing.");
        buddy.Select(Mood.Thinking, 9.14);
        At(9.14);
        if (motion.Current != half) throw new InvalidOperationException("Interrupted pose jumped.");
        At(9.5);
        if (motion.Current.Think != 1 || motion.Current.Joy != 0)
            throw new InvalidOperationException("Stale celebration.");
        buddy.Select(Mood.Classic, 10);
        At(10);
        motion.Chase(10);
        At(10.4);
        if (motion.StarSize <= 0) throw new InvalidOperationException("Manual chase failed.");
        At(10.5, true);
        At(16.5, true);
        if (motion.X != 0 || motion.Y != 0 || motion.Tilt != 0 || motion.Closure != 1 ||
            motion.Wink != 0 || motion.StarSize != 0 || motion.Current != Pose.For(Mood.Classic))
            throw new InvalidOperationException("Motion persisted with motion off.");
        buddy.Activity(125);
        At(131);
        if (buddy.MoodNow != Mood.Classic) throw new InvalidOperationException("Slept during interaction.");
        At(245);
        if (buddy.MoodNow != Mood.Sleeping) throw new InvalidOperationException("Idle sleep failed.");
    }
}
