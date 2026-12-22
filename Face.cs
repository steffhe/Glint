using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using static Glint.Companion;
using static Glint.Expression;
using static System.Math;

namespace Glint;

internal sealed class Face : Control
{
    private static readonly IBrush Glass = Brush("#0A0D14");
    private static readonly IBrush Rim = Brush("#2A3B50");
    private static readonly IBrush Edge = Brush("#50657A");
    private static readonly IBrush Light = Brush("#A7CBE2");
    private static readonly IBrush Gold = Brush("#FFF0C2");
    private static readonly IBrush Halo = Brush("#0E9CDFFF");
    private static readonly IBrush Aura = Brush("#1AFFCD62");
    private const int Samples = 48;
    private static readonly Pen Glow = new(Halo, 18);
    private static readonly Pen Wave = new(Light, 24, lineCap: PenLineCap.Round);
    private static readonly Pen Snore = new(Light, .24, lineCap: PenLineCap.Round, lineJoin: PenLineJoin.Round);
    private static readonly Geometry Zed = Geometry.Parse("M -.5,-.6 L .5,-.6 L -.5,.6 L .5,.6");
    private static readonly Point Origin = new(0, 0);
    private static readonly Geometry Star = Geometry.Parse(
        "M 0,-1 C .13,-.25 .21,-.15 .82,0 C .21,.15 .13,.25 0,1 " +
        "C -.13,.25 -.21,.15 -.82,0 C -.21,-.15 -.13,-.25 0,-1 Z");

    private readonly Companion buddy;
    private readonly Expression motion;
    private bool wasReduced;
    private double last;
    public bool Reduced { get; set; }
    public bool Bare { get; set; }

    public Face(Companion model, Expression? expression = null)
    {
        buddy = model;
        motion = expression ?? new Expression();
        Focusable = true;
        ClipToBounds = true;
        PointerMoved += (_, e) =>
        {
            Point p = e.GetPosition(this);
            buddy.Activity(last);
            motion.Follow(2 * p.X / Max(1, Bounds.Width) - 1,
                2 * p.Y / Max(1, Bounds.Height) - 1, last);
        };
        PointerExited += (_, _) => motion.Release();
        PointerReleased += (_, e) =>
        {
            if (e.Pointer.Type != Avalonia.Input.PointerType.Mouse) motion.Release();
        };
    }

    private static IBrush Brush(string hex) => new SolidColorBrush(Color.Parse(hex));

    public void Chase(double now)
    {
        if (Reduced) return;
        buddy.Select(Mood.Classic, now);
        motion.Advance(buddy, now, false);
        motion.Chase(now);
    }

    public void Advance(double now, bool changed)
    {
        last = now;
        if (Reduced && wasReduced && !changed) return;
        wasReduced = Reduced;
        motion.Advance(buddy, now, Reduced);
        InvalidateVisual();
    }

    public override void Render(DrawingContext dc)
    {
        base.Render(dc);
        if (Bounds.Width <= 0 || Bounds.Height <= 0) return;
        dc.FillRectangle(Bare ? Glass : Brushes.Transparent, new Rect(Bounds.Size));
        double scale = Min(Bounds.Width / 1860, Bounds.Height / 1090);
        using var centered = dc.PushTransform(new Matrix(scale, 0, 0, scale, Bounds.Width / 2, Bounds.Height / 2));
        if (!Bare)
        {
            dc.DrawEllipse(Edge, null, Origin, VisorX + 23, VisorY + 23);
            dc.DrawEllipse(Rim, null, new Point(0, 4), VisorX + 20, VisorY + 19);
            dc.DrawEllipse(Glass, null, Origin, VisorX, VisorY);
        }

        Pose pose = motion.Current;
        double t = motion.Time;
        double breath = Reduced ? 0 : Sin(t * 1.7) * (4 + 9 * Max(0, pose.Doze));
        double bounce = Reduced ? 0 : Sin(17 * motion.Age) * Exp(-5 * motion.Age);
        using (dc.PushTransform(Matrix.CreateRotation(motion.Tilt)))
        {
            DrawEye(dc, -1, pose, breath, bounce);
            DrawEye(dc, 1, pose, breath, bounce);
            DrawMouth(dc, pose, t);
            Extras(dc, pose, t);
        }
        if (pose.Joy > .001) Celebrate(dc, pose.Joy);
        Spark(dc, motion.StarX, motion.StarY, motion.StarSize, .28 * Sin(5 * t), Gold);
    }

    // Every expression bends the same outline, so one eye shape flows into the next.
    private void DrawEye(DrawingContext dc, int side, Pose p, double breath, double bounce)
    {
        // The eye on the leading side moves first and the other catches up.
        double lead = .5 + .5 * side * Clamp(motion.SpeedX / 250, -1, 1);
        double gazeX = motion.TrailX + (motion.X - motion.TrailX) * lead;
        double gazeY = motion.TrailY + (motion.Y - motion.TrailY) * lead;
        double cx = side * EyeX + gazeX;
        double cy = EyeY + gazeY + breath + 64 * p.Doze - 11 * p.Surprise - 42 * bounce * p.Joy;

        double arch = side * motion.Wink > p.Joy ? side * motion.Wink : p.Joy;
        double voice = Reduced || buddy.Playing ? 0 : (buddy.Voice ?? 0) * p.Listen;
        double shut = 1 - motion.Closure;
        double rx = (RadiusX + 22 * p.Surprise) * (1 + .2 * shut);
        double ry = (RadiusY * (side < 0 ? p.Left : p.Right) + 22 * p.Surprise)
            * (1 + .07 * voice) * motion.Closure;
        double lid = side < 0 ? p.Think : 0;
        double wide = 1 + motion.Jelly, tall = 1 / wide;

        // Fast glances stretch the eye along its path without changing its area.
        double speed = Sqrt(motion.SpeedX * motion.SpeedX + motion.SpeedY * motion.SpeedY);
        double pull = Min(.2, speed / 2800), ux = speed > 0 ? motion.SpeedX / speed : 1,
            uy = speed > 0 ? motion.SpeedY / speed : 0;

        Span<Point> outline = stackalloc Point[Samples];
        for (int i = 0; i < Samples; i++)
        {
            double angle = 2 * PI * i / Samples;
            double x = rx * Cos(angle), y = ry * Sin(angle);
            if (lid != 0)
            {
                // A soft maximum presses the lid down and leaves rounded corners.
                double edge = -.14 * ry, gap = y - edge;
                y += lid * (.5 * (Sqrt(gap * gap + 1600) - gap));
            }
            Point arched = Band(i, 138, 40, -98), closed = Band(i, 96, 17, 56);
            x += arch * (arched.X - x) + p.Doze * (closed.X - x);
            y += arch * (arched.Y - y) + p.Doze * (closed.Y - y);
            if (!Reduced)
            {
                double ripple = 1 + (1 - .7 * p.Doze) * (.011 * Sin(2 * angle + 1.5 * motion.Time + side)
                    + .009 * Sin(3 * angle - 1.9 * motion.Time)) + .3 * motion.Jelly * Cos(3 * angle + side);
                x *= wide * ripple;
                y *= tall * ripple;
                double along = x * ux + y * uy, across = y * ux - x * uy;
                along *= 1 + pull;
                across /= 1 + pull;
                x = along * ux - across * uy;
                y = along * uy + across * ux;
            }
            outline[i] = new Point(cx + x, cy + y);
        }
        using var dim = dc.PushOpacity(1 - .38 * Clamp(p.Doze, 0, 1));
        var shape = Blob(outline);
        dc.DrawGeometry(Light, Glow, shape);

        double pupil = Max(0, p.Surprise);
        if (pupil <= .02) return;
        var hole = new Point(cx + .25 * gazeX, cy + 14 + .25 * gazeY);
        dc.DrawEllipse(Glass, null, hole, 72 * pupil * wide, 105 * pupil * tall);
        dc.DrawEllipse(Light, null, hole + new Point(24, -48) * pupil, 25 * pupil, 31 * pupil);
    }

    // A rounded bar bent into an arch (negative bend) or a closed lid (positive bend).
    private static Point Band(int index, double half, double radius, double bend)
    {
        double cap = PI * radius, length = 4 * half + 2 * cap;
        double at = length * index / Samples, x, y;
        if (at < cap / 2 || at >= length - cap / 2)
        {
            double a = (at < cap / 2 ? at : at - length) / radius;
            (x, y) = (half + radius * Cos(a), radius * Sin(a));
        }
        else if ((at -= cap / 2) < 2 * half) (x, y) = (half - at, radius);
        else if ((at -= 2 * half) < cap)
        {
            double a = PI / 2 + at / radius;
            (x, y) = (-half + radius * Cos(a), radius * Sin(a));
        }
        else (x, y) = (-half + at - cap, -radius);

        // Offset along the curve's normal so the bar keeps an even thickness.
        double spine = Clamp(x, -half, half), slope = -2 * bend * spine / (half * half);
        double norm = Sqrt(1 + slope * slope), ahead = x - spine;
        return new((spine + (ahead - y * slope) / norm),
            bend * (.5 - spine * spine / (half * half)) + (ahead * slope + y) / norm);
    }

    // A closed Catmull-Rom curve through the outline.
    private static StreamGeometry Blob(ReadOnlySpan<Point> outline)
    {
        var path = new StreamGeometry();
        using var pen = path.Open();
        int n = outline.Length;
        pen.BeginFigure(outline[0], true);
        for (int i = 0; i < n; i++)
        {
            Point before = outline[(i + n - 1) % n], from = outline[i];
            Point to = outline[(i + 1) % n], after = outline[(i + 2) % n];
            pen.CubicBezierTo(from + (to - before) / 6, to - (after - from) / 6, to);
        }
        pen.EndFigure(true);
        return path;
    }

    // One mouth grows from a drop, changes shape and shrinks away again.
    private void DrawMouth(DrawingContext dc, Pose p, double t)
    {
        double joy = Max(0, p.Joy), gasp = Max(0, p.Surprise), think = Max(0, p.Think);
        double speak = Max(0, p.Speak), doze = Max(0, p.Doze);
        double open = Reduced ? .5 : buddy.Speech ?? Syllable(t), breath = 1 + .22 * Sin(t * 1.7);
        double talkX = 92 - 36 * open + 12 * Sin(5.3 * t), talkY = 15 + 60 * open;
        double cx = 55 * think + .55 * motion.TrailX;
        double cy = 208 - 16 * joy - 3 * think + 6 * speak + .55 * motion.TrailY;
        double wide = 1 + 1.4 * motion.Jelly;

        Span<Point> outline = stackalloc Point[Samples];
        double size = 0;
        for (int i = 0; i < Samples; i++)
        {
            double angle = 2 * PI * i / Samples, c = Cos(angle), s = Sin(angle);
            double x = joy * 143 * c + gasp * 50 * c + speak * talkX * c + doze * 27 * breath * c;
            double y = joy * (s > 0 ? 90 * s : -14 * s) + gasp * 58 * s
                + speak * talkY * s + doze * 19 * breath * s;
            Point flat = Band(i, 46, 12, 0);
            x += think * (flat.X + .18 * flat.Y);
            y += think * (flat.Y - .18 * flat.X);
            x *= wide;
            y /= wide;
            size = Max(size, Abs(x));
            outline[i] = new Point(cx + x, cy + y);
        }
        if (size < 2) return;
        using var dim = dc.PushOpacity(1 - .38 * Min(1, doze));
        dc.DrawGeometry(Light, null, Blob(outline));
        if (gasp > .02) dc.DrawEllipse(Glass, null, new Point(cx, cy), 27 * gasp * wide, 34 * gasp / wide);
    }

    // Two unrelated rhythms open and round the mouth like syllables.
    private static double Syllable(double t)
    {
        double beat = Sin(8.5 * t) * Cos(3.1 * t);
        return Sqrt(beat * beat + .01) - .1;
    }

    private void Extras(DrawingContext dc, Pose p, double t)
    {
        if (p.Listen > .01) SoundWaves(dc, Min(1, p.Listen), t);
        if (p.Think > .01)
        {
            // Drops leave the raised eye one after another and gather into a thought.
            for (int i = 0; i < 3; i++)
            {
                double grow = Ease(1.5 * p.Think - .25 * i);
                double wave = Sin(3.2 * t - 1.1 * i);
                double r = (17 + 9 * i + 3 * wave) * grow;
                var home = new Point(EyeX + motion.X + 40, EyeY + motion.Y - 90);
                var away = new Point(470 + 56 * i, -188 - 38 * i - 8 * wave);
                if (r > .5) dc.DrawEllipse(Gold, null, home + (away - home) * grow, r, r);
            }
        }
        if (p.Doze > .01)
        {
            for (int i = 0; i < 2; i++)
            {
                double phase = Reduced ? .35 + .4 * i : (t * .28 + .5 * i) % 1;
                double size = (26 + 34 * phase) * Ease(p.Doze);
                using var fade = dc.PushOpacity(Sin(PI * phase) * Ease(p.Doze));
                using var move = dc.PushTransform(new Matrix(size, 0, 0, size,
                    410 + 170 * phase + 14 * Sin(6 * phase), -110 - 190 * phase));
                dc.DrawGeometry(null, Snore, Zed);
            }
        }
    }

    // Ripples leave the eyes and fade. A live microphone pushes them out with your volume.
    private void SoundWaves(DrawingContext dc, double amount, double t)
    {
        double? voice = buddy.Playing || Reduced ? null : buddy.Voice;
        for (int i = 0; i < 3; i++)
        {
            double phase = (t * .6 + i / 3.0) % 1, glow, reach;
            if (Reduced) (glow, reach) = (1 - .28 * i, 12 + 62 * i);
            else if (voice is double v) (glow, reach) = (.14 + .86 * Ease(3.2 * v - i), 8 + (18 + 48 * i) * (.5 + .8 * v));
            else (glow, reach) = (Sin(PI * phase), 170 * phase);
            double radius = 120 + (58 + reach) * amount;
            using var opacity = dc.PushOpacity(glow * amount);
            for (int side = -1; side <= 1; side += 2)
            {
                double x = side * (285 + radius * Cos(.56)), y = radius * Sin(.56);
                double bulge = side * (285 + radius * (2 - Cos(.56)));
                using var follow = dc.PushTransform(Matrix.CreateTranslation(.4 * motion.TrailX, EyeY + .4 * motion.TrailY));
                dc.DrawGeometry(null, Wave, Curve(new Point(x, -y), new Point(bulge, 0), new Point(x, y)));
            }
        }
    }

    private static StreamGeometry Curve(Point from, Point control, Point to)
    {
        var path = new StreamGeometry();
        using var pen = path.Open();
        pen.BeginFigure(from, false);
        pen.QuadraticBezierTo(control, to);
        pen.EndFigure(false);
        return path;
    }

    private void Celebrate(DrawingContext dc, double amount)
    {
        double age = motion.JoyAge;
        for (int side = -1; side <= 1; side += 2)
        {
            double phase = age * 5 + side;
            double pulse = Reduced ? 1 : .92 + .1 * Sin(phase);
            double turn = Reduced ? 0 : side * (Ease(age / .55) - 1) * PI / 3;
            Spark(dc, side * 517, -264, 65 * pulse * amount, turn, Gold);
            Spark(dc, side * 622, -139, 30 * amount / pulse, -turn, Gold);
            if (Reduced || age > 1.2) continue;
            for (int i = 0; i < 6; i++)
            {
                double t = (age - .07 * i - .04 * (side + 1)) / .74;
                if (t <= 0 || t >= 1) continue;
                double angle = -1.75 + .63 * i;
                double travel = 245 * (1 - (1 - t) * (1 - t));
                double x = side * (457 + travel * Cos(angle));
                double y = -82 + travel * Sin(angle) + 65 * t * t;
                double size = (i % 2 == 0 ? 31 : 19) * Sin(PI * t) * amount;
                Spark(dc, x, y, size, side * t * PI / 3, t < .45 ? Brushes.White : Gold);
            }
        }
    }

    private static void Spark(DrawingContext dc, double x, double y, double size, double angle, IBrush paint)
    {
        if (size < .5) return;
        using var move = dc.PushTransform(Matrix.CreateTranslation(x, y));
        using var turn = dc.PushTransform(Matrix.CreateRotation(angle));
        dc.DrawEllipse(Aura, null, Origin, .7 * size, .7 * size);
        using var scale = dc.PushTransform(Matrix.CreateScale(size, size));
        dc.DrawGeometry(paint, null, Star);
    }
}
