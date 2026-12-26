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
        Liquid();
        Edges();
        Voice();
        Conversation();
        Touching();
        return 0;
    }

    private static void Touching()
    {
        var buddy = new Companion();
        var finger = new Touch(buddy);
        double now = 1;
        void Rub(double seconds, double wide, double high = 0)
        {
            finger.Down(300, 300, now);
            for (double start = now; now < start + seconds; now += .016)
            {
                double at = Math.Sin(9 * (now - start));
                finger.Move(300 + wide * at, 300 + high * at, now);
                finger.Update(now);
                buddy.Update(now);
            }
            finger.Up();
        }
        void Expect(Feeling feeling, string message)
        {
            if (buddy.Feeling != feeling) throw new InvalidOperationException($"{message} Got {buddy.Feeling}.");
        }
        void Rest(double seconds) => buddy.Update(now += seconds);

        Rub(.3, 80);
        Expect(Feeling.None, "A swipe counted as a stroke.");
        if (finger.Taken) throw new InvalidOperationException("A swipe was taken.");
        Rest(1);
        Rub(1.4, 80);
        Expect(Feeling.Content, "Glint did not enjoy a stroke.");
        if (!finger.Taken) throw new InvalidOperationException("A stroke counted as a tap.");
        Rub(1.6, 0, 60);
        Expect(Feeling.Loving, "Glint did not love a long stroke.");
        Rest(2.1);
        Expect(Feeling.None, "The love never faded.");

        Rub(.4, 3);
        Expect(Feeling.None, "A tap counted as a hold.");
        Rub(.8, 3);
        Expect(Feeling.Curious, "Glint ignored a finger that rested.");
        if (!finger.Taken || finger.Holding) throw new InvalidOperationException("The hold did not end.");
        Rest(.9);
        Expect(Feeling.None, "Glint stayed curious.");

        for (int i = 0; i < 5; i++) buddy.Tap(now += .2);
        if (buddy.MoodNow != Mood.Happy) throw new InvalidOperationException("Some taps made Glint dizzy.");
        buddy.Tap(now += .2);
        Expect(Feeling.Dizzy, "Many taps did not make Glint dizzy.");
        buddy.Tap(now += .2);
        Expect(Feeling.Dizzy, "Another tap cured it.");
        Rest(Companion.DizzyFor);
        Expect(Feeling.None, "Glint stayed dizzy.");
        for (int i = 0; i < 8; i++) buddy.Tap(now += .7);
        Expect(Feeling.None, "Slow taps made Glint dizzy.");

        // The star circles the head, and leaves before Glint shakes it off.
        var motion = new Expression(new Random(3));
        buddy.Select(Mood.Classic, now += 2);
        for (int i = 0; i < 6; i++) buddy.Tap(now += .1);
        double low = 0, high = 0, start = now;
        for (; now < start + Companion.DizzyFor; now += .016)
        {
            buddy.Update(now);
            motion.Advance(buddy, now, false);
            if (now - start is > .5 and < 2.5)
            {
                if (motion.StarSize < 20) throw new InvalidOperationException("No star around a dizzy head.");
                (low, high) = (Math.Min(low, motion.StarX), Math.Max(high, motion.StarX));
            }
        }
        if (low > -400 || high < 400 || motion.StarSize > 0) throw new InvalidOperationException("The star did not circle and leave.");
    }

    private static void Conversation()
    {
        const double quiet = .001, voice = .1;
        var c = new Companion();
        double now = 0;
        void Talk(double seconds, double rms, double speech, Mood mood, string message)
        {
            for (double end = now + seconds; now < end; now += .016)
            {
                c.Converse(rms, speech, now);
                c.Update(now);
            }
            if (c.MoodNow != mood) throw new InvalidOperationException($"{message} Got {c.MoodNow}.");
        }

        Talk(1, quiet, -1, Mood.Classic, "A silent conversation did not rest.");
        Talk(1.5, voice, -1, Mood.Listening, "Glint did not listen.");
        Talk(.4, quiet, -1, Mood.Listening, "A short pause ended the turn.");
        Talk(.4, quiet, -1, Mood.Thinking, "Glint did not think about a sentence.");
        Talk(1, quiet, .12, Mood.Speaking, "Glint did not speak.");
        if (c.Speech is not > .5) throw new InvalidOperationException("The mouth ignored the voice.");
        Talk(.4, quiet, 0, Mood.Speaking, "A pause between words ended the reply.");
        if (c.Speech is not < .1) throw new InvalidOperationException("The mouth stayed open.");
        Talk(1, voice, .12, Mood.Speaking, "An echo interrupted the reply.");
        Talk(.05, quiet, -1, Mood.Classic, "The reply did not end.");
        Talk(.5, voice, -1, Mood.Listening, "Glint did not hear an interruption.");
        Talk(1, quiet, -1, Mood.Thinking, "Glint forgot the interruption.");
        Talk(8, quiet, -1, Mood.Classic, "Glint waited forever.");
        Talk(.2, voice, -1, Mood.Listening, "Glint ignored a cough.");
        Talk(.8, quiet, -1, Mood.Classic, "Glint pondered a cough.");
        c.Tap(now);
        Talk(1, quiet, -1, Mood.Happy, "A tap was ignored.");
        Talk(130, quiet, -1, Mood.Classic, "Glint fell asleep mid-conversation.");
        Talk(.5, quiet, .1, Mood.Speaking, "Glint did not speak first.");
        c.Feel(Feeling.Loving, now);
        Talk(5, quiet, .1, Mood.Speaking, "A feeling stopped the reply.");
        if (c.Feeling != Feeling.Loving) throw new InvalidOperationException("A feeling ended mid-reply.");
        Talk(.5, quiet, -1, Mood.Classic, "A feeling held the reply.");
        if (c.Feeling != Feeling.Loving) throw new InvalidOperationException("A feeling did not linger.");
        Talk(1.2, quiet, -1, Mood.Classic, "A feeling changed the mood.");
        if (c.Feeling != Feeling.None) throw new InvalidOperationException("A feeling never faded.");
        c.Feel(Feeling.Sad, now);
        Talk(.4, voice, -1, Mood.Listening, "A feeling stopped Glint listening.");
        if (c.Feeling != Feeling.None) throw new InvalidOperationException("An old feeling met a new sentence.");
        c.Show(Feeling.Curious, now);
        if (!c.Showing) throw new InvalidOperationException("A chosen face did not show.");
        c.Update(now += 60);
        if (!c.Showing || c.MoodNow != Mood.Classic) throw new InvalidOperationException("A chosen face faded.");
        c.Select(Mood.Happy, now);
        if (c.Showing) throw new InvalidOperationException("A chosen face never left.");
        c.Deafen(now);
        if (c.MoodNow != Mood.Classic || c.Conversing || c.Speech != null || c.Voice != null)
            throw new InvalidOperationException("The conversation did not end.");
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

    private static void Liquid()
    {
        var skin = new Skin();
        double Peak() => skin.Offset.ToArray().Max(Math.Abs);
        for (int i = 0; i < 24; i++) skin.Step(40000, 0, 0, 0, 1 / 240.0);
        if (skin.Offset[Skin.Points / 2] < 4) throw new InvalidOperationException("The liquid did not trail.");
        if (Math.Abs(skin.Offset.ToArray().Sum()) > 25) throw new InvalidOperationException("The liquid changed volume.");
        skin.Kick(150);
        for (int i = 0; i < 24; i++) skin.Step(0, 0, 0, 0, 1 / 240.0);
        if (Peak() < 2) throw new InvalidOperationException("The liquid froze.");
        for (int i = 0; i < 960; i++) skin.Step(0, 0, 0, 0, 1 / 240.0);
        if (Peak() > .1) throw new InvalidOperationException("The liquid never settled.");
    }

    // The eyes move further in big moments, and stay near the middle otherwise.
    private static void Edges()
    {
        const double touch = Companion.EyeX + Companion.RadiusX;
        // The farthest the eyes get to the sides and up.
        static (double X, double Up) Reach(Action<Companion, Expression> begin, double roam, double seconds = 3)
        {
            var buddy = new Companion();
            var motion = new Expression(new Random(5)) { Roam = roam };
            double x = 0, up = 0, start = 1;
            for (double t = 0; t < start + seconds; t += .016)
            {
                if (t >= start && buddy.Revision == 0 && x == 0) begin(buddy, motion);
                buddy.Update(t);
                motion.Advance(buddy, t, false);
                if (t < start) continue;
                (x, up) = (Math.Max(x, Math.Abs(motion.X)), Math.Max(up, -motion.Y));
            }
            return (x, up);
        }

        if (Reach((c, _) => c.Select(Mood.Thinking, 1), 1, 10).X is var away && (away < 1.5 * Companion.ReachX || away + touch > 750))
            throw new InvalidOperationException("Thinking looked away too little or too far.");
        if (Reach((c, _) => c.Select(Mood.Surprised, 1), 1, .5).Up is < 60 or > 160)
            throw new InvalidOperationException("Glint did not make a small jump.");
        if (Reach((_, m) => m.Follow(1, 0, 1, true), 1, 1.5).X + touch < 750)
            throw new InvalidOperationException("A finger did not guide the eyes to the edge.");
        if (Reach((_, m) => m.Follow(1, 0, 1), 1, 1.5).X > 1.2 * Companion.ReachX)
            throw new InvalidOperationException("A glance went too far.");
        if (Reach((c, m) => { c.Select(Mood.Speaking, 1); m.Follow(1, -1, 1, true); }, 1).X > 1.2 * Companion.ReachX)
            throw new InvalidOperationException("Glint looked away while it spoke.");
        foreach (var mood in Enum.GetValues<Mood>())
        {
            var (x, up) = Reach((c, _) => c.Select(mood, 1), 0);
            if (x > Companion.ReachX || up > Companion.ReachY)
                throw new InvalidOperationException($"{mood} needed more room than there is.");
        }
    }

    private static void Motion()
    {
        var buddy = new Companion();
        var motion = new Expression(new Random(27));
        void At(double t, bool reduce = false)
        {
            buddy.Update(t);
            motion.Advance(buddy, t, reduce);
            if (Math.Abs(motion.X) > motion.EdgeX || Math.Abs(motion.Y) > motion.EdgeY)
                throw new InvalidOperationException("Gaze escaped the screen.");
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
        if (motion.Lag != motion.Current || motion.LeftSkin.Offset.ContainsAnyExcept(0))
            throw new InvalidOperationException("Liquid moved with motion off.");
        buddy.Activity(125);
        At(131);
        if (buddy.MoodNow != Mood.Classic) throw new InvalidOperationException("Slept during interaction.");
        At(245);
        if (buddy.MoodNow != Mood.Sleeping) throw new InvalidOperationException("Idle sleep failed.");
    }
}
