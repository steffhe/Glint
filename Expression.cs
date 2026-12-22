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
        Mood.Sleeping => new(1, 1, Doze: 1),
        Mood.Surprised => new(1, 1, Surprise: 1),
        _ => new(1, 1)
    };

    public static Pose operator +(Pose a, Pose b) => new(a.Left + b.Left, a.Right + b.Right,
        a.Joy + b.Joy, a.Doze + b.Doze, a.Surprise + b.Surprise,
        a.Listen + b.Listen, a.Think + b.Think, a.Speak + b.Speak);

    public static Pose operator *(Pose a, double k) => new(a.Left * k, a.Right * k,
        a.Joy * k, a.Doze * k, a.Surprise * k, a.Listen * k, a.Think * k, a.Speak * k);
}

// A damped spring keeps its velocity when the target changes, so motion never restarts.
internal struct Spring
{
    public double Value, Speed;

    public void Step(double target, double frequency, double damping, double dt)
    {
        Speed += ((target - Value) * frequency * frequency - 2 * damping * frequency * Speed) * dt;
        Value += Speed * dt;
    }
}

// Coordinates use the same flat visor plane as Companion. No timers or UI dependencies.
internal sealed class Expression
{
    private readonly Random random;
    private double last, blinkAt = 3.2, glanceAt = 1.6, doubleAt = -1;
    private double glanceX, glanceY, pointerX, pointerY, followUntil;
    private double joyAt = -10;
    private double playAt = 6, side = 1;
    private int revision = -1;
    private bool reduced;
    private Pose speed;
    private Spring x, y, trailX, trailY, tilt, jelly;
    public Pose Current { get; private set; } = Pose.For(Mood.Classic);
    public double X => Clamp(x.Value, -ReachX, ReachX);
    public double Y => Clamp(y.Value, -ReachY, ReachY);
    public double SpeedX => x.Speed;
    public double SpeedY => y.Speed;
    // The trailing eye and the mouth follow the gaze a moment later.
    public double TrailX => Clamp(trailX.Value, -ReachX, ReachX);
    public double TrailY => Clamp(trailY.Value, -ReachY, ReachY);
    public double Tilt => tilt.Value;
    // Positive widens the soft shapes, negative makes them taller.
    public double Jelly => jelly.Value;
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
        double dt = Clamp(now - last, 0, .25);
        last = now;
        var mood = model.MoodNow;
        bool changed = model.Revision != revision;
        if (changed)
        {
            if (mood == Mood.Happy) joyAt = model.Since;
            if (revision >= 0)
            {
                playAt = now + 6;
                jelly.Speed += mood switch
                {
                    Mood.Happy => 3.4, Mood.Surprised => -3.6, Mood.Sleeping => .8, _ => 1.7
                };
            }
            revision = model.Revision;
            blinkAt = now + 2.3 + random.NextDouble() * 2.4;
            doubleAt = -1;
        }

        Time = reduce ? .45 : now;
        Age = reduce ? 1.5 : Max(0, now - model.Since);
        JoyAge = reduce ? 1.5 : now - joyAt;
        var goal = Pose.For(mood);
        if (reduce || reduced)
        {
            Current = goal;
            speed = default;
        }
        StarSize = Wink = 0;
        Closure = 1;
        if (reduce)
        {
            x = y = trailX = trailY = tilt = jelly = default;
            reduced = true;
            return;
        }
        if (reduced)
        {
            playAt = now + 6;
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

        double dx = glanceX, dy = glanceY, lean = 0;
        bool following = now < followUntil;
        if (following)
        {
            dx = pointerX;
            dy = pointerY;
            lean = dx * .075;
        }
        if (mood == Mood.Listening && !following) lean = .05;
        if (mood == Mood.Thinking) { dx = .75; dy = -.9; lean = -.045; }
        if (mood is Mood.Sleeping or Mood.Happy or Mood.Surprised) dx = dy = lean = 0;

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
                lean = dx * .08;
                Wink = -side * Ease((t - 2.25) / .12) * (1 - Ease((t - 2.55) / .18));
                blinkAt = now + 1.1;
                doubleAt = -1;
            }
        }

        // The eyes lead the tilt. A still pointer eventually releases attention.
        // Small fixed steps make the springs behave alike at any frame rate.
        var (frequency, damping) = mood switch
        {
            Mood.Sleeping => (6.5, .85),
            Mood.Surprised => (24.0, .48),
            Mood.Happy => (16.0, .5),
            _ => (13.0, .6)
        };
        int steps = (int)Ceiling(dt * 240);
        double h = steps > 0 ? dt / steps : 0;
        for (int i = 0; i < steps; i++)
        {
            speed += ((goal + Current * -1) * (frequency * frequency) + speed * (-2 * damping * frequency)) * h;
            Current += speed * h;
            x.Step(dx * ReachX, 17, .68, h);
            y.Step(dy * ReachY, 17, .68, h);
            trailX.Step(x.Value, 19, .6, h);
            trailY.Step(y.Value, 19, .6, h);
            tilt.Step(lean, 8.5, .5, h);
            jelly.Step(0, 16, .2, h);
        }
        if (now > blinkAt + .18)
        {
            doubleAt = random.NextDouble() < .2 ? blinkAt + .29 : -1;
            jelly.Speed -= .9;
            blinkAt = now + 2.6 + random.NextDouble() * 3.2;
        }
        if (mood is Mood.Classic or Mood.Listening or Mood.Thinking or Mood.Speaking)
            Closure = Min(Blink(now - blinkAt), Blink(now - doubleAt));
    }
}
