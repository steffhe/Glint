using static System.Math;
using static Glint.Companion;

namespace Glint;

// Continuous weights let a new gesture start from the pose already on screen.
internal readonly record struct Pose(double Left, double Right, double Joy = 0,
    double Doze = 0, double Surprise = 0, double Listen = 0, double Think = 0, double Speak = 0,
    double Love = 0, double Sad = 0, double Cheer = 0, double Smile = 0, double Blush = 0,
    double Skew = 0, double Bliss = 0, double Dizzy = 0)
{
    // Skew makes the right eye larger and the left one smaller.
    // A feeling reshapes the eyes and bends the mouth of whatever Glint is doing.
    public static Pose For(Mood mood, Feeling feeling) => For(mood) + feeling switch
    {
        Feeling.Happy => new(.06, .06, Cheer: 1, Smile: 1, Blush: .8, Skew: .05),
        Feeling.Amused => new(0, 0, Joy: 1, Smile: 1, Blush: 1, Skew: .08),
        Feeling.Surprised => new(0, 0, Surprise: .85, Skew: .05),
        Feeling.Loving => new(0, 0, Love: 1, Smile: .9, Blush: 1, Skew: -.04),
        Feeling.Sad => new(-.1, -.1, Sad: 1, Smile: -1, Skew: .05),
        Feeling.Curious => new(-.16, .1, Smile: .35, Skew: .12),
        Feeling.Content => new(0, 0, Smile: 1, Blush: 1, Skew: .03, Bliss: 1),
        Feeling.Dizzy => new(-.12, .02, Skew: .07, Dizzy: 1),
        _ => default
    };

    public static Pose For(Mood mood) => mood switch
    {
        Mood.Listening => new(1.08, 1.08, Listen: 1, Smile: .5, Skew: .03),
        Mood.Thinking => new(1, 1, Think: 1),
        Mood.Speaking => new(1, 1, Speak: 1),
        Mood.Happy => new(1, 1, Joy: 1, Smile: 1, Blush: 1, Skew: .04),
        Mood.Sleeping => new(1, 1, Doze: 1),
        Mood.Surprised => new(1, 1, Surprise: 1, Skew: .05),
        _ => new(1, 1)
    };

    public static Pose operator +(Pose a, Pose b) => new(a.Left + b.Left, a.Right + b.Right,
        a.Joy + b.Joy, a.Doze + b.Doze, a.Surprise + b.Surprise,
        a.Listen + b.Listen, a.Think + b.Think, a.Speak + b.Speak,
        a.Love + b.Love, a.Sad + b.Sad, a.Cheer + b.Cheer, a.Smile + b.Smile, a.Blush + b.Blush,
        a.Skew + b.Skew, a.Bliss + b.Bliss, a.Dizzy + b.Dizzy);

    public static Pose operator *(Pose a, double k) => new(a.Left * k, a.Right * k,
        a.Joy * k, a.Doze * k, a.Surprise * k, a.Listen * k, a.Think * k, a.Speak * k,
        a.Love * k, a.Sad * k, a.Cheer * k, a.Smile * k, a.Blush * k, a.Skew * k,
        a.Bliss * k, a.Dizzy * k);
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

// The skin of a drop: a ring of coupled points. A push at one side travels around as a
// wave and settles, the way a water balloon does.
internal sealed class Skin
{
    public const int Points = 48;
    public static readonly double[] Cosine = Table(Cos), Sine = Table(Sin);
    private readonly double[] offset = new double[Points], speed = new double[Points];
    // Outward displacement of each point, starting at the right and going clockwise.
    public ReadOnlySpan<double> Offset => offset;

    private static double[] Table(Func<double, double> wave) =>
        [.. Enumerable.Range(0, Points).Select(i => wave(2 * PI * i / Points))];

    // Positive widens the drop and gives it a slight three-sided wobble.
    public void Kick(double amount)
    {
        for (int i = 0; i < Points; i++)
            speed[i] += amount * (Cosine[2 * i % Points] + .45 * Sine[3 * i % Points]);
    }

    // Acceleration throws the liquid against the far side. Buzz shivers the surface.
    public void Step(double pushX, double pushY, double buzz, double time, double dt)
    {
        double mean = 0;
        for (int i = 0; i < Points; i++)
        {
            double around = offset[(i + 1) % Points] + offset[(i + Points - 1) % Points] - 2 * offset[i];
            double thrown = Max(0, -(pushX * Cosine[i] + pushY * Sine[i]));
            double shiver = buzz == 0 ? 0 : buzz * Sin(2 * PI * 5 * i / Points - 26 * time);
            speed[i] += (2700 * around - 40 * offset[i] - 5.5 * speed[i] + .13 * thrown + shiver) * dt;
        }
        for (int i = 0; i < Points; i++) mean += (offset[i] += speed[i] * dt) / Points;
        // Liquid keeps its volume: a bulge here is a dent elsewhere.
        for (int i = 0; i < Points; i++) offset[i] = Clamp(offset[i] - mean, -30, 30);
    }

    public void Rest()
    {
        Array.Clear(offset);
        Array.Clear(speed);
    }
}

// Coordinates use the same flat visor plane as Companion. No timers or UI dependencies.
internal sealed class Expression
{
    private readonly Random random;
    private double last, blinkAt = 3.2, glanceAt = 1.6, doubleAt = -1;
    private double glanceX, glanceY, pointerX, pointerY, followUntil;
    private double joyAt = -10, feltAt;
    private double playAt = 6, side = 1;
    private int revision = -1;
    private bool reduced;
    private Pose speed, lagSpeed;
    private Feeling feeling;
    private double shoveX, shoveY, skinTime;
    public Skin LeftSkin { get; } = new();
    public Skin RightSkin { get; } = new();
    public Skin MouthSkin { get; } = new();
    // The same pose a moment later. Lower edges follow upper ones, like something poured.
    public Pose Lag { get; private set; } = Pose.For(Mood.Classic);
    private Spring x, y, trailX, trailY, tilt, jelly, turn;
    private bool far;
    private double thinkSide = -1;
    private double roam = 1, peekAt = double.NegativeInfinity, peekX, peekY;
    // How far the screen reaches from the middle of the face, in its own coordinates.
    public double EdgeX { get; set; } = 750;
    public double EdgeY { get; set; } = 450;
    // How much of that the big moments may use. At 1 the eyes press against the edge, at 0 they stay near the middle.
    public double Roam { get; set; } = 1;
    // Usually the top of the screen. While Glint peeks at an alert, it is the alert.
    public double Ceiling { get; private set; } = -450;
    // The side of the raised eye and the thought, from -1 to 1. Glint looks the other way.
    public double Turn => turn.Value;
    private double LimitX => ReachX + roam * Max(0, EdgeX - ReachX);
    private double LimitY => ReachY + roam * Max(0, EdgeY - ReachY);
    public Pose Current { get; private set; } = Pose.For(Mood.Classic);
    public double X => Clamp(x.Value, -LimitX, LimitX);
    public double Y => Clamp(y.Value, -LimitY, LimitY);
    public double SpeedX => x.Speed;
    public double SpeedY => y.Speed;
    // The trailing eye and the mouth follow the gaze a moment later.
    public double TrailX => Clamp(trailX.Value, -LimitX, LimitX);
    public double TrailY => Clamp(trailY.Value, -LimitY, LimitY);
    public double Tilt => tilt.Value;
    // Positive widens the soft shapes, negative makes them taller.
    public double Jelly => jelly.Value;
    public double Closure { get; private set; } = 1;
    public double Wink { get; private set; }
    // How much of the dizziness is left. It goes away behind closed eyes.
    public double Daze { get; private set; } = 1;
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

    // A finger or a pointer can guide the eyes all the way to the edge. Anything else only earns a glance.
    public void Follow(double x, double y, double now, bool far = false)
    {
        this.far = far;
        pointerX = Clamp(x, -1, 1);
        pointerY = Clamp(y, -1, 1);
        followUntil = now + 1.65;
        if (now >= playAt) Schedule(now);
    }

    public void Release() => followUntil = 0;

    // Keeps looking at a finger that rests.
    public void Stay(double now) => followUntil = Max(followUntil, now + .3);

    // Looks up towards something above the face, whose lower edge is at y.
    public void Peek(double x, double y, double now)
    {
        (peekX, peekY) = (x, y);
        peekAt = now;
    }

    // Small moves stay small. Only the last stretch goes for the edge.
    private static double Stretch(double at, double near, double far) => at * near + at * at * at * Max(0, far - near);

    // A long dart doesn't throw the liquid harder than it can take.
    private static double Soften(double push) => 40000 * Tanh(push / 40000);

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
        roam += (Clamp(Roam, 0, 1) - roam) * (1 - Exp(-6 * dt));
        if (Abs(Roam - roam) < .001) roam = Roam;
        if (changed)
        {
            // Unless a thought is still fading, the next one starts on the other side.
            if (mood == Mood.Thinking && revision >= 0 && Current.Think < .05)
                turn = new Spring { Value = thinkSide = -thinkSide };
            if (mood == Mood.Happy && model.Feeling == Feeling.None) joyAt = model.Since;
            if (model.Feeling == Feeling.Amused && feeling != Feeling.Amused) joyAt = now;
            if (feeling != model.Feeling) feltAt = now;
            feeling = model.Feeling;
            if (revision >= 0)
            {
                playAt = now + 6;
                jelly.Speed += mood switch
                {
                    Mood.Happy => 3.4, Mood.Surprised => -3.6, Mood.Sleeping => .8, _ => 1.7
                };
                double kick = mood == Mood.Sleeping ? 50 : 150;
                LeftSkin.Kick(kick);
                RightSkin.Kick(-kick);
                MouthSkin.Kick(.6 * kick);
            }
            revision = model.Revision;
            blinkAt = now + 2.3 + random.NextDouble() * 2.4;
            doubleAt = -1;
        }

        Time = reduce ? .45 : now;
        Age = reduce ? 1.5 : Max(0, now - model.Since);
        JoyAge = reduce ? 1.5 : now - joyAt;
        var goal = Pose.For(mood, feeling);
        if (reduce || reduced)
        {
            Current = Lag = goal;
            speed = lagSpeed = default;
        }
        StarSize = Wink = 0;
        Closure = 1;
        if (reduce)
        {
            x = y = trailX = trailY = tilt = jelly = default;
            turn = new Spring { Value = 1 };
            Daze = 1;
            Ceiling = -EdgeY;
            LeftSkin.Rest();
            RightSkin.Rest();
            MouthSkin.Rest();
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
        // Wide eyes still follow what surprised them.
        if (mood is Mood.Sleeping or Mood.Happy || mood == Mood.Surprised && !following) dx = dy = lean = 0;
        switch (feeling)
        {
            case Feeling.Curious: lean = .14; break;
            case Feeling.Sad: dy = 1; lean = -.06; break;
            case Feeling.Loving or Feeling.Amused: (dx, dy) = (.4 * dx, .4 * dy); break;
            // It leans into your hand.
            case Feeling.Content: (dx, dy, lean) = (.6 * dx, .4 * dy, .13 * dx); break;
        }

        if (mood == Mood.Classic && feeling == Feeling.None && now >= playAt)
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

        // How far the eyes can go before they touch the edge, and a little further.
        double push = Max(0, roam - .6) / .4;
        double farX = ReachX + roam * (Clamp(EdgeX - EyeX - RadiusX, ReachX, 800) - ReachX) + 40 * push;
        double farUp = ReachY + roam * (Clamp(EdgeY + EyeY - RadiusY, ReachY, 480) - ReachY) + 45 * push;
        double farDown = ReachY + roam * (Clamp(EdgeY - EyeY - RadiusY, ReachY, 480) - ReachY) + 45 * push;
        double goX = dx * ReachX, goY = dy * ReachY, turning = thinkSide;
        bool attentive = mood is Mood.Listening or Mood.Speaking;
        if (StarSize > 0) goX *= 1 + 1.6 * roam;
        else if (following && far && mood == Mood.Classic)
            (goX, goY) = (Stretch(dx, ReachX, farX), Stretch(dy, ReachY, dy < 0 ? farUp : farDown));
        else if (!attentive && !following && feeling == Feeling.None) (goX, goY) = (goX * (1 + .8 * roam), goY * (1 + .5 * roam));
        if (feeling == Feeling.Sad) goY += 28;
        double pace = 17;
        if (mood == Mood.Thinking)
        {
            // It looks away without going to the edge. A long thought slowly changes sides.
            if ((int)(Age / 7) % 2 == 1) turning = -turning;
            goX = -turning * Max(ReachX, .45 * farX);
            goY = -Max(ReachY, .35 * Min(farUp, 330));
            lean = -.05 * turning;
            pace = 7;
        }
        // A small jump.
        if (mood == Mood.Surprised && Age < .26) (goX, goY) = (0, -Max(ReachY, .4 * Min(farUp, 300)));
        double dazed = feeling == Feeling.Dizzy ? now - feltAt : -1;
        if (dazed >= 0)
        {
            // The eyes roll while the star circles the head. Then Glint shakes it off.
            Daze = 1 - Ease((dazed - ShakeAt - .1) / .15);
            double shake = dazed - ShakeAt, roll = 7 * dazed;
            StarX = 440 * Cos(4.6 * dazed);
            StarY = -300 + 62 * Sin(4.6 * dazed);
            StarSize = 44 * Ease(dazed / .3) * (1 - Ease((dazed - ShakeAt + .2) / .3)) * (1 + .22 * Sin(4.6 * dazed));
            (goX, goY, lean) = shake < 0 ? (62 * Cos(roll), 40 * Sin(roll), .09 * Sin(.5 * roll))
                : (190 * Sin(25 * shake) * Exp(-3 * shake), 0, .1 * Sin(25 * shake - .6) * Exp(-3 * shake));
            pace = 26;
            blinkAt = now + 1.2;
            doubleAt = -1;
        }
        double peek = now - peekAt;
        Ceiling = -EdgeY;
        // One look at the alert, then back at you.
        if (peek is > .75 and < 2.1)
        {
            Ceiling = Max(-EdgeY, peekY);
            goX = Clamp(.3 * peekX, -farX, farX);
            pace = 11;
            goY = Min(-ReachY, .5 * (Ceiling - EyeY + RadiusY)) * roam;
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
        double buzz = 1500 * (model.Playing || mood != Mood.Listening ? 0 : model.Voice ?? 0);
        int steps = (int)Ceiling(dt * 240);
        double h = steps > 0 ? dt / steps : 0;
        for (int i = 0; i < steps; i++)
        {
            speed += ((goal + Current * -1) * (frequency * frequency) + speed * (-2 * damping * frequency)) * h;
            Current += speed * h;
            lagSpeed += ((Current + Lag * -1) * (22 * 22) + lagSpeed * (-2 * .55 * 22)) * h;
            Lag += lagSpeed * h;
            double fromX = x.Speed, fromY = y.Speed;
            x.Step(goX, pace, .68, h);
            y.Step(goY, pace, .68, h);
            trailX.Step(x.Value, 19, .6, h);
            trailY.Step(y.Value, 19, .6, h);
            turn.Step(turning, 8, .8, h);
            tilt.Step(lean, 8.5, .5, h);
            jelly.Step(0, 16, .2, h);
            shoveX += x.Speed - fromX;
            shoveY += y.Speed - fromY;
            skinTime += h;
            // The skins are heavier to compute and stay smooth at half the rate.
            if (skinTime < .006) continue;
            double pushX = Soften(shoveX / skinTime), pushY = Soften(shoveY / skinTime);
            LeftSkin.Step(pushX, pushY, buzz, now, skinTime);
            RightSkin.Step(pushX, pushY, buzz, now, skinTime);
            MouthSkin.Step(.6 * pushX, .6 * pushY, 0, now, skinTime);
            shoveX = shoveY = skinTime = 0;
        }
        if (now > blinkAt + .18)
        {
            doubleAt = random.NextDouble() < .2 ? blinkAt + .29 : -1;
            jelly.Speed -= .9;
            LeftSkin.Kick(70);
            RightSkin.Kick(70);
            blinkAt = now + 2.6 + random.NextDouble() * 3.2;
        }
        if (mood is Mood.Classic or Mood.Listening or Mood.Thinking or Mood.Speaking)
            Closure = Min(Blink(now - blinkAt), Blink(now - doubleAt));
        // It squeezes its eyes shut to shake its head.
        if (dazed > ShakeAt - .15) Closure = 1 - .8 * Ease((dazed - ShakeAt + .15) / .15) * (1 - Ease((dazed - DizzyFor + .25) / .2));
        // Arched and heart-shaped eyes stay open.
        if (feeling is Feeling.Amused or Feeling.Loving or Feeling.Content) Closure = 1;
    }
}
