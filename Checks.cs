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
        return 0;
    }
}
