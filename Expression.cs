using static System.Math;
using static Glint.Companion;

namespace Glint;

// Continuous weights let a new gesture start from the pose already on screen.
internal readonly record struct Pose(double Left, double Right, double Joy = 0,
    double Doze = 0, double Surprise = 0, double Listen = 0, double Think = 0, double Speak = 0)
{
    public static Pose For(Mood mood) => mood switch
    {
        Mood.Listening => new(1.08, 1.08, Listen: 1),
        Mood.Thinking => new(1, 1.04, Think: 1),
        Mood.Speaking => new(1, 1, Speak: 1),
        Mood.Happy => new(1, 1, Joy: 1),
        Mood.Sleeping => new(.12, .12, Doze: 1),
        Mood.Surprised => new(1, 1, Surprise: 1),
        _ => new(1, 1)
    };

    public Pose Toward(Pose goal, double amount)
    {
        double Mix(double a, double b) => a + (b - a) * amount;
        return new(Mix(Left, goal.Left), Mix(Right, goal.Right),
            Mix(Joy, goal.Joy), Mix(Doze, goal.Doze), Mix(Surprise, goal.Surprise),
            Mix(Listen, goal.Listen), Mix(Think, goal.Think), Mix(Speak, goal.Speak));
    }
}

// Coordinates use the same flat visor plane as Companion. No timers or UI dependencies.
internal sealed class Expression
{
    private readonly Random random;
    private double last, changedAt, blinkAt = 3.2, glanceAt = 1.6, doubleAt = -1;
    private double glanceX, glanceY, pointerX, pointerY, followUntil;
    private double joyAt = -10;
    private double playAt = 6, side = 1;
    private int revision = -1;
    private bool reduced;
    private Pose start;
    public Pose Current { get; private set; } = Pose.For(Mood.Classic);
    public double X { get; private set; }
    public double Y { get; private set; }
    public double Tilt { get; private set; }
    public double Closure { get; private set; } = 1;
    public double Wink { get; private set; }
    public double Time { get; private set; }
    public double Age { get; private set; }
    public double JoyAge { get; private set; }
    public double StarX { get; private set; }
    public double StarY { get; private set; }
    public double StarSize { get; private set; }

    public Expression(Random? random = null) => this.random = random ?? Random.Shared;

    public static double Ease(double t)
    {
        t = Clamp(t, 0, 1);
        return t * t * (3 - 2 * t);
    }

    public void Follow(double x, double y, double now)
    {
        pointerX = Clamp(x, -1, 1);
        pointerY = Clamp(y, -1, 1);
        followUntil = now + 1.65;
        if (now >= playAt) Schedule(now);
    }

    public void Release() => followUntil = 0;

    public void Chase(double now)
    {
        Release();
        playAt = now;
        side = -side;
        blinkAt = now + 3.4;
    }

    private void Schedule(double now)
    {
        playAt = now + 13 + random.NextDouble() * 12;
        side = -side;
    }

    public void Advance(Companion model, double now, bool reduce)
    {
        double dt = Clamp(now - last, 0, .1);
        last = now;
        var mood = model.MoodNow;
        bool changed = model.Revision != revision;
        if (changed)
        {
            start = Current;
            if (mood == Mood.Happy) joyAt = model.Since;
            changedAt = now;
            if (revision >= 0) playAt = now + 6;
            revision = model.Revision;
            blinkAt = now + 2.3 + random.NextDouble() * 2.4;
            doubleAt = -1;
        }

        Time = reduce ? .45 : now;
        Age = reduce ? 1.5 : Max(0, now - model.Since);
        JoyAge = reduce ? 1.5 : now - joyAt;
        double duration = mood == Mood.Sleeping ? .56 : mood == Mood.Surprised ? .16 : .28;
        var goal = Pose.For(mood);
        Current = reduce || reduced ? goal : start.Toward(goal, Ease((now - changedAt) / duration));
        StarSize = Wink = 0;
        Closure = 1;
        if (reduce)
        {
            X = Y = Tilt = 0;
            reduced = true;
            return;
        }
        if (reduced)
        {
            playAt = now + 6;
            start = goal;
            Release();
            reduced = false;
        }
        if (now >= glanceAt)
        {
            glanceAt = now + 1.5 + random.NextDouble() * 2.5;
            bool center = random.NextDouble() < .5;
            glanceX = center ? 0 : random.NextDouble() * 1.4 - .7;
            glanceY = center ? 0 : random.NextDouble() - .5;
        }

        double dx = glanceX, dy = glanceY, tilt = 0;
        bool following = now < followUntil;
        if (following)
        {
            dx = pointerX;
            dy = pointerY;
            tilt = dx * .065;
        }
        if (mood == Mood.Listening && !following) tilt = .05;
        if (mood == Mood.Thinking) { dx = .75; dy = -.9; tilt = -.045; }
        if (mood is Mood.Sleeping or Mood.Happy or Mood.Surprised) dx = dy = tilt = 0;

        if (mood == Mood.Classic && now >= playAt)
        {
            double t = now - playAt;
            if (following || t >= 3) Schedule(now);
            else
            {
                // A glint crosses above the eyes, swoops down the far side and earns a wink.
                double arc = Ease((t - .35) / 1.65);
                StarX = side * (550 - 1130 * arc);
                double lift = Ease((560 - Abs(StarX)) / 160);
                StarY = -190 - (174 + 32 * Cos(StarX / 300)) * lift + 235 * Ease((t - 1.84) / .46);
                StarSize = 48 * Ease(t / .25) * (1 - Ease((t - 2.24) / .36)) * (1 + .14 * Sin(t * 11));
                double focus = 1 - Ease((t - 2.48) / .5);
                dx = Clamp(StarX / 450, -1, 1) * focus;
                dy = Clamp(StarY / 315, -1, 1) * focus;
                tilt = dx * .07;
                Wink = -side * Ease((t - 2.25) / .12) * (1 - Ease((t - 2.55) / .18));
                blinkAt = now + 1.1;
                doubleAt = -1;
            }
        }

        // The eyes lead the tilt. A still pointer eventually releases attention.
        double blend = 1 - Exp(-16 * dt);
        X += (dx * ReachX - X) * blend;
        Y += (dy * ReachY - Y) * blend;
        Tilt += (tilt - Tilt) * (1 - Exp(-7 * dt));
        if (now > blinkAt + .18)
        {
            doubleAt = random.NextDouble() < .2 ? blinkAt + .29 : -1;
            blinkAt = now + 2.6 + random.NextDouble() * 3.2;
        }
        if (mood is Mood.Classic or Mood.Listening or Mood.Thinking or Mood.Speaking)
            Closure = Min(Blink(now - blinkAt), Blink(now - doubleAt));
    }
}
