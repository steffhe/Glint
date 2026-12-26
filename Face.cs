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
    private static readonly IBrush Light = Brush("#A7CBE2");
    private static readonly IBrush Gold = Brush("#FFF0C2");
    private static readonly IBrush Pink = Brush("#FF8FB0");
    private static readonly IBrush Cheek = Brush("#5C3348");
    private const int Samples = Skin.Points;
    private static readonly Pen Wave = new(Light, 24, lineCap: PenLineCap.Round);
    private static readonly Pen Snore = new(Light, .24, lineCap: PenLineCap.Round, lineJoin: PenLineJoin.Round);
    private static readonly Geometry Zed = Geometry.Parse("M -.5,-.6 L .5,-.6 L -.5,.6 L .5,.6");
    private static readonly Geometry Star = Geometry.Parse(
        "M 0,-1 C .13,-.25 .21,-.15 .82,0 C .21,.15 .13,.25 0,1 " +
        "C -.13,.25 -.21,.15 -.82,0 C -.21,-.15 -.13,-.25 0,-1 Z");

    private static readonly Pen Swirl = new(Glass, 21, lineCap: PenLineCap.Round, lineJoin: PenLineJoin.Round);
    private static readonly Geometry Spiral = Coil();

    private readonly Companion buddy;
    private readonly Expression motion;
    private bool wasReduced;
    private double last;
    public bool Reduced { get; set; }
    // The web page has a star of its own, which flies where this one would be.
    public bool HidesStar { get; init; }

    // Moves the features sideways to make room for a widget. At -1 or 1 they are off the screen.
    private double slide;
    public double Slide
    {
        get => slide;
        set
        {
            if (slide == value) return;
            slide = value;
            InvalidateVisual();
        }
    }

    // How much of the screen the big moments may use, from 0 to 1.
    public double Roam { get; set; } = 1;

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
                2 * p.Y / Max(1, Bounds.Height) - 1, last, true);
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
        if (Bounds.Width > 0 && Bounds.Height > 0)
            (motion.EdgeX, motion.EdgeY) = (Bounds.Width / 2 / Fit, Bounds.Height / 2 / Fit);
        // On the way to another page, the eyes stay together.
        motion.Roam = slide == 0 ? Roam : 0;
        motion.Advance(buddy, now, Reduced);
        InvalidateVisual();
    }

    public override void Render(DrawingContext dc)
    {
        base.Render(dc);
        if (Bounds.Width <= 0 || Bounds.Height <= 0) return;
        dc.FillRectangle(Glass, new Rect(Bounds.Size));
        double scale = Fit;
        using var centered = dc.PushTransform(new Matrix(scale, 0, 0, scale, Bounds.Width / 2, Bounds.Height / 2));
        if (Abs(slide) >= 1) return;
        using var moved = dc.PushTransform(Matrix.CreateTranslation(slide * Bounds.Width / scale, 0));
        Features(dc);
    }

    // Room for the features, their sparkles and a thought beside them. Only big moments use the rest of the screen.
    private double Fit => Min(Bounds.Width / 1500, Bounds.Height / 900);

    private void Features(DrawingContext dc)
    {
        Pose pose = motion.Current;
        double t = motion.Time;
        double breath = Reduced ? 0 : Sin(t * 1.7) * (4 + 9 * Max(0, pose.Doze));
        using (dc.PushTransform(Matrix.CreateRotation(motion.Tilt)))
        {
            Extras(dc, pose, t);
            DrawEye(dc, -1, pose, breath);
            DrawEye(dc, 1, pose, breath);
            DrawMouth(dc, pose, t);
        }
        if (pose.Joy > .001) Celebrate(dc, pose.Joy);
        if (!HidesStar) Spark(dc, motion.StarX, motion.StarY, motion.StarSize, .28 * Sin(5 * t), Gold);
    }

    // Every expression bends the same outline, so one eye shape flows into the next.
    private void DrawEye(DrawingContext dc, int side, Pose p, double breath)
    {
        // The eyes hop one after the other.
        double hop = Max(0, motion.Age - (side > 0 ? .07 : 0));
        double bounce = Reduced ? 0 : Sin(15 * hop) * Exp(-4.2 * hop);
        // While Glint thinks, the eye on the side it looks to narrows and the other one grows.
        double narrow = Clamp(.5 - .5 * side * motion.Turn, 0, 1);
        double size = Clamp(1 + side * p.Skew + p.Think * (.09 - .16 * narrow) + .08 * p.Love, .4, 1.8);
        // The eye on the leading side moves first and the other catches up.
        double lead = .5 + .5 * side * Clamp(motion.SpeedX / 250, -1, 1);
        double gazeX = motion.TrailX + (motion.X - motion.TrailX) * lead;
        double gazeY = motion.TrailY + (motion.Y - motion.TrailY) * lead;
        double cx = side * (EyeX + 10 * p.Love) + gazeX;
        double cy = EyeY + gazeY + breath + 64 * p.Doze - 11 * p.Surprise + 22 * p.Sad
            - 60 * bounce * p.Joy - 60 * side * p.Skew;
        // Laughing shakes the eyes, and a heart beats.
        double laugh = Reduced ? 0 : Max(0, p.Joy) * Max(0, p.Speak);
        cy -= 17 * laugh * Abs(Sin(9 * motion.Time + .5 * side));
        double beat = Reduced ? 0 : .08 * p.Love * Pow(Max(0, Sin(5.6 * motion.Time - .35 * side)), 3);

        double voice = Reduced || buddy.Playing ? 0 : (buddy.Voice ?? 0) * p.Listen;
        double shut = 1 - motion.Closure;
        double rx = (RadiusX + 25 * p.Surprise) * (1 + .2 * shut);
        double wide = 1 + motion.Jelly, tall = 1 / wide;
        double wink = side * motion.Wink;

        // Fast glances stretch the eye along its path without changing its area.
        double speed = Sqrt(motion.SpeedX * motion.SpeedX + motion.SpeedY * motion.SpeedY);
        double pull = Min(.2, speed / 2800) + Clamp((speed - 900) / 9000, 0, .2), ux = speed > 0 ? motion.SpeedX / speed : 1,
            uy = speed > 0 ? motion.SpeedY / speed : 0;

        // An eye that is pressed against the edge bulges along it.
        double cos = Cos(motion.Tilt), sin = Sin(motion.Tilt), atX = cx * cos - cy * sin, atY = cx * sin + cy * cos;
        double tallest = RadiusY * size, widest = rx * size;
        double pressX = Clamp((Abs(atX) + widest - motion.EdgeX + Rim) / widest, 0, 1);
        double pressY = Clamp((Max(atY - motion.EdgeY, motion.Ceiling - atY) + tallest + Rim) / tallest, 0, 1);
        double swellX = size * (1 + .4 * pressY), swellY = size * (1 + .3 * pressX);

        var skin = side < 0 ? motion.LeftSkin.Offset : motion.RightSkin.Offset;
        Pose lag = motion.Lag;
        var (open, lagOpen) = side < 0 ? (p.Left, lag.Left) : (p.Right, lag.Right);
        Span<Point> outline = stackalloc Point[Samples];
        for (int i = 0; i < Samples; i++)
        {
            double angle = 2 * PI * i / Samples, c = Skin.Cosine[i], s = Skin.Sine[i];
            // The lower edge arrives a moment after the upper one.
            double late = .5 + .5 * s;
            double think = narrow * (p.Think + (lag.Think - p.Think) * late);
            double sad = p.Sad + (lag.Sad - p.Sad) * late, cheer = p.Cheer + (lag.Cheer - p.Cheer) * late;
            double doze = p.Doze + (lag.Doze - p.Doze) * late, love = p.Love + (lag.Love - p.Love) * late;
            double arch = Max(Max(p.Joy + (lag.Joy - p.Joy) * late, p.Bliss + (lag.Bliss - p.Bliss) * late), wink);
            double ry = (RadiusY * (open + (lagOpen - open) * late) + 32 * (p.Surprise + (lag.Surprise - p.Surprise) * late))
                * (1 + .07 * voice) * motion.Closure;
            double x = rx * c, y = ry * s;
            // Soft limits press lids into the eye and leave rounded corners.
            if (Seen(think)) y += think * Press(y + .16 * ry - .1 * side * x);
            if (Seen(sad)) y += sad * Press(y + .4 * ry - .62 * side * x);
            if (Seen(cheer)) y -= cheer * Press(.2 * ry + .3 * ry * c * c - y);
            var round = new Point(x, y);
            if (Seen(arch)) (x, y) = new Point(x, y) + (Band(i, 132, 41, -104) - round) * arch;
            if (Seen(doze)) (x, y) = new Point(x, y) + (Band(i, 96, 17, 56) - round) * doze;
            if (Seen(love)) (x, y) = new Point(x, y) + (Heart(angle) * (1 + beat) - round) * love;
            if (!Reduced)
            {
                double thin = Clamp(Max(arch, doze), 0, 1);
                double ripple = 1 + (1 - .7 * thin) * (.011 * Sin(2 * angle + 1.5 * motion.Time + side)
                    + .009 * Sin(3 * angle - 1.9 * motion.Time));
                double slosh = skin[i] * (1 - .75 * thin) * motion.Closure;
                x = x * wide * ripple + slosh * c;
                y = y * tall * ripple + slosh * s;
                double along = x * ux + y * uy, across = y * ux - x * uy;
                along *= 1 + pull;
                across /= 1 + pull;
                x = along * ux - across * uy;
                y = along * uy + across * ux;
            }
            x = cx + x * swellX;
            y = cy + y * swellY;
            // The screen is straight, even when the head is tilted.
            double flatX = Within(x * cos - y * sin, -motion.EdgeX, motion.EdgeX);
            double flatY = Within(x * sin + y * cos, motion.Ceiling, motion.EdgeY);
            outline[i] = new Point(flatX * cos + flatY * sin, flatY * cos - flatX * sin);
        }
        using var dim = dc.PushOpacity(1 - .38 * Clamp(p.Doze, 0, 1));
        var shape = Blob(outline);
        dc.DrawGeometry(Light, null, shape);
        if (p.Love > .01)
        {
            using var warm = dc.PushOpacity(Min(1, p.Love));
            dc.DrawGeometry(Pink, null, shape);
        }

        // It gets smaller with the lid.
        double daze = motion.Daze * Clamp(p.Dizzy, 0, 1.2) * Min(1, motion.Closure * 1.4);
        if (daze > .05)
            using (dc.PushTransform(Matrix.CreateRotation(Reduced ? 0 : -side * 6.5 * motion.Time)
                * Matrix.CreateScale(.62 * daze * size * wide, daze * size * tall * motion.Closure) * Matrix.CreateTranslation(cx, cy)))
                dc.DrawGeometry(null, Swirl, Spiral);

        double pupil = Clamp(p.Surprise, 0, 1.2);
        if (pupil > .02)
        {
            // The pupil looks the same way, but never leaves the eye, however flat it gets.
            double low = motion.EdgeY - 100 * size, high = motion.Ceiling + 110 * size, sides = motion.EdgeX - 75 * size;
            var hole = new Point(Clamp(cx + .25 * Clamp(gazeX, -ReachX, ReachX), -sides, Max(-sides, sides)),
                Clamp(cy + 10 + .25 * Clamp(gazeY, -ReachY, ReachY), high, Max(high, low)));
            dc.DrawEllipse(Glass, null, hole, 62 * pupil * wide * size, 88 * pupil * tall * size);
            dc.DrawEllipse(Brushes.White, null, hole + new Point(21, -39) * pupil, 21 * pupil, 27 * pupil);
        }
    }

    // Two turns from the middle and out, for an eye that spins.
    private static StreamGeometry Coil()
    {
        var path = new StreamGeometry();
        using var pen = path.Open();
        pen.BeginFigure(default, false);
        for (int i = 1; i <= 48; i++) pen.LineTo(new Point(2.4 * i * Cos(4 * PI * i / 48), 2.4 * i * Sin(4 * PI * i / 48)));
        pen.EndFigure(false);
        return path;
    }

    // How far from the edge an eye begins to flatten.
    private const double Rim = 12;

    // Bends a coordinate away from both edges. A hard push still gets through, and out of view.
    private static double Within(double at, double low, double high) => at - Yield(at - high + Rim) + Yield(low - at + Rim);

    private static double Yield(double over)
    {
        const double soft = 70;
        if (over <= -soft) return 0;
        double excess = over < soft ? (over + soft) * (over + soft) / (4 * soft) : over;
        return 150 * (1 - Exp(-excess / 150));
    }

    // The mouth follows the eyes, but not as far. On long trips it stays closer to them.
    private static double Drag(double gaze, double near) => .55 * gaze + .35 * (gaze - Clamp(gaze, -near, near));

    // Weights settle towards zero without reaching it. Skip the invisible remainder.
    private static bool Seen(double weight) => Abs(weight) > .0005;

    // How far a point must move to stay behind a soft limit.
    private static double Press(double gap) => .5 * (Sqrt(gap * gap + 2600) - gap);

    // A heart traced from its right side downwards, like the eye outline.
    private static Point Heart(double angle)
    {
        double a = angle + PI / 2, s = Sin(a);
        double y = -8.6 * (13 * Cos(a) - 5 * Cos(2 * a) - 2 * Cos(3 * a) - Cos(4 * a)) - 14;
        // Blunt the tip, so it looks like a drop and not a thorn.
        double tip = y - 104;
        return new(8.4 * 16 * s * s * s, y - .5 * (Sqrt(tip * tip + 1500) + tip));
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
    private void DrawMouth(DrawingContext dc, Pose now, double t)
    {
        Pose p = now + (motion.Lag + now * -1) * .5;
        double gasp = Max(0, p.Surprise), think = Max(0, p.Think);
        double speak = Max(0, p.Speak), doze = Max(0, p.Doze), listen = Max(0, p.Listen);
        double joy = Max(0, p.Joy) * (1 - .8 * Min(1, speak));
        gasp *= 1 - .8 * Min(1, speak);
        double open = Reduced ? .5 : buddy.Speech ?? Syllable(t), breath = 1 + .22 * Sin(t * 1.7);
        double smile = p.Smile, grin = Max(0, smile);
        // A smile stretches the speaking mouth and a laugh opens it further.
        double laugh = Max(0, p.Joy) * Min(1, speak);
        double talkX = 88 - 34 * open + 9 * Sin(5.3 * t) + (26 + 14 * open) * grin + 8 * laugh;
        double talkY = 15 + (58 + 22 * laugh) * open;
        // A silent feeling keeps a small line of a mouth.
        double daze = motion.Daze * Clamp(p.Dizzy, 0, 1), rest = Clamp(2 * Abs(smile) + 1.3 * daze, 0, 1.3) * (1 - Min(1, speak + joy + doze + think)) * (1 - Min(1, gasp));
        double width = joy * 132 + gasp * 47 + speak * talkX + doze * 27 + think * 46 + rest * 61;
        double cx = -55 * think * motion.Turn + Drag(motion.TrailX, ReachX);
        double cy = 208 - 12 * joy - 3 * think + 6 * speak + 16 * Max(0, p.Sad) + Drag(motion.TrailY, ReachY);
        double wide = 1 + 1.4 * motion.Jelly;

        var skin = motion.MouthSkin.Offset;
        Span<Point> outline = stackalloc Point[Samples];
        double size = 0, low = 0, high = 0;
        for (int i = 0; i < Samples; i++)
        {
            double c = Skin.Cosine[i], s = Skin.Sine[i];
            double x = joy * 132 * c + gasp * 47 * c + speak * talkX * c + doze * 27 * breath * c;
            // Smiling flattens the upper lip and drops the lower one.
            double lip = s > 0 ? 1 + .22 * grin : 1 - .42 * grin;
            double y = joy * (s > 0 ? 84 * s : 13 * s) + gasp * 58 * s
                + speak * talkY * lip * s + doze * 19 * breath * s;
            if (Seen(think + rest))
            {
                Point flat = Band(i, 48, 12, 0);
                x += think * (flat.X - .18 * motion.Turn * flat.Y) + rest * flat.X;
                y += think * (flat.Y + .18 * motion.Turn * flat.X) + rest * flat.Y;
            }
            // Corners rise with a smile and fall with a frown.
            double reach = x / Max(1, width), curl = Min(1, width / 90) * (1 - .7 * Min(1, doze + think));
            y += Clamp(1.5 * smile, -1.2, 1.2) * curl * (11 - 32 * reach * reach);
            // A dizzy mouth has waves.
            if (Seen(daze)) y += 13 * daze * Sin(.075 * x + (Reduced ? 0 : 9 * t));
            double slosh = Reduced ? 0 : .7 * skin[i] * Min(1, joy + speak + gasp);
            x = x * wide + slosh * c;
            y = y / wide + slosh * s;
            size = Max(size, Abs(x));
            low = Max(low, y);
            high = Min(high, y);
            outline[i] = new Point(cx + x, cy + y);
        }
        if (size < 2) return;
        using var dim = dc.PushOpacity(1 - .38 * Min(1, doze));
        var shape = Blob(outline);
        // A stroke in the same paint rounds the corners.
        dc.DrawGeometry(Light, new Pen(Light, 12 * (1 - Min(1, doze)), lineJoin: PenLineJoin.Round), shape);
        double hollow = gasp * gasp * (1 - Min(1, speak));
        if (hollow > .02) dc.DrawEllipse(Glass, null, new Point(cx, cy), 27 * hollow * wide, 36 * hollow / wide);
        // An open, happy mouth shows its tongue.
        double tongue = Clamp((low - high - 46) / 50, 0, 1) * Min(1, joy + speak * grin);
        if (tongue < .02) return;
        using var inside = dc.PushGeometryClip(shape);
        dc.DrawEllipse(Pink, null, new Point(cx, cy + low + 6 + .5 * (1 - tongue) * (low - high)), .56 * size, .5 * (low - high));
    }

    // Two unrelated rhythms open and round the mouth like syllables.
    private static double Syllable(double t)
    {
        double beat = Sin(8.5 * t) * Cos(3.1 * t);
        return Sqrt(beat * beat + .01) - .1;
    }

    private void Extras(DrawingContext dc, Pose p, double t)
    {
        if (p.Blush > .01)
        {
            using var warm = dc.PushOpacity(Min(1, p.Blush));
            for (int side = -1; side <= 1; side += 2)
                dc.DrawEllipse(Cheek, null, new Point(side * 420 + .7 * motion.TrailX, 78 + .7 * motion.TrailY), 62, 34);
        }
        if (p.Listen > .01) SoundWaves(dc, Min(1, p.Listen), t);
        if (p.Think > .01) Ponder(dc, Clamp(p.Think, 0, 1.15), t);
        if (p.Sad > .3) Tear(dc, Min(1, (p.Sad - .3) / .6), t);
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

    // Three loose drops rise from the raised eye to a thought. A wave runs through them,
    // but they never touch.
    private void Ponder(DrawingContext dc, double amount, double t)
    {
        ReadOnlySpan<(double X, double Y, double R)> drops = [(446, -156, 18), (519, -200, 28), (616, -242, 43)];
        for (int i = 0; i < drops.Length; i++)
        {
            double wave = Reduced ? 0 : Sin(3.4 * t - 1.1 * i), squash = Reduced ? 0 : .06 * Sin(7 * t - i);
            // Each drop pops out a little after the one before it.
            double size = drops[i].R * Clamp(1.5 * amount * Abs(motion.Turn) - .25 * i, 0, 1.1) * (1 + .1 * wave);
            if (size < .5) continue;
            var at = new Point(Sign(motion.Turn) * drops[i].X + .9 * motion.X,
                Max(drops[i].Y + .9 * motion.Y - 7 * wave, drops[i].R + 20 - motion.EdgeY));
            dc.DrawEllipse(Light, null, at, size * (1 + squash), size * (1 - squash));
        }
    }

    // A tear gathers under one eye, stretches and lets go.
    private void Tear(DrawingContext dc, double amount, double t)
    {
        double phase = Reduced ? .3 : (t * .3) % 1;
        double grow = Ease(phase / .35) * amount, fall = Max(0, phase - .35) / .65;
        var from = new Point(-EyeX - 42 + motion.TrailX, EyeY + motion.TrailY + 94);
        var at = from + new Point(-6, 44 * grow + 250 * fall * fall);
        double r = 21 * grow;
        using var fade = dc.PushOpacity(1 - Ease((fall - .7) / .3));
        Neck(dc, from, 40, at, r, 105);
        var drop = new StreamGeometry();
        using (var pen = drop.Open())
        {
            double tip = r * (1.25 + 1.1 * Min(1, 3 * fall));
            pen.BeginFigure(at + new Point(0, -tip), true);
            pen.CubicBezierTo(at + new Point(.25 * r, -.9 * r), at + new Point(r, -.55 * r), at + new Point(r, .1 * r));
            pen.CubicBezierTo(at + new Point(r, 1.3 * r), at + new Point(-r, 1.3 * r), at + new Point(-r, .1 * r));
            pen.CubicBezierTo(at + new Point(-r, -.55 * r), at + new Point(-.25 * r, -.9 * r), at + new Point(0, -tip));
            pen.EndFigure(true);
        }
        if (r > 1) dc.DrawGeometry(Light, null, drop);
    }

    // The bridge between two drops that are close enough to touch. It thins until it snaps.
    private static void Neck(DrawingContext dc, Point a, double ra, Point b, double rb, double reach)
    {
        Point line = b - a;
        double d = Sqrt(line.X * line.X + line.Y * line.Y);
        if (ra < 1 || rb < 1 || d >= reach || d <= Abs(ra - rb) + .1) return;
        double grip = .62 * Sqrt(1 - d / reach), u = 0, w = 0;
        if (d < ra + rb)
        {
            u = Acos(Clamp((ra * ra + d * d - rb * rb) / (2 * ra * d), -1, 1));
            w = Acos(Clamp((rb * rb + d * d - ra * ra) / (2 * rb * d), -1, 1));
        }
        double facing = Atan2(line.Y, line.X), touch = Acos((ra - rb) / d);
        double openA = u + (touch - u) * grip, openB = PI - w - (PI - w - touch) * grip;
        static Point Around(Point c, double angle, double r) => c + new Point(r * Cos(angle), r * Sin(angle));
        Point a1 = Around(a, facing + openA, ra), a2 = Around(a, facing - openA, ra);
        Point b1 = Around(b, facing + openB, rb), b2 = Around(b, facing - openB, rb);
        Point gap = b1 - a1;
        double pull = Min(1.2 * grip, Sqrt(gap.X * gap.X + gap.Y * gap.Y) / (ra + rb)) * Min(1, 2 * d / (ra + rb));
        var path = new StreamGeometry();
        using (var pen = path.Open())
        {
            pen.BeginFigure(a1, true);
            pen.CubicBezierTo(Around(a1, facing + openA - PI / 2, pull * ra), Around(b1, facing + openB + PI / 2, pull * rb), b1);
            pen.LineTo(b2);
            pen.CubicBezierTo(Around(b2, facing - openB - PI / 2, pull * rb), Around(a2, facing - openA + PI / 2, pull * ra), a2);
            pen.EndFigure(true);
        }
        dc.DrawGeometry(Light, null, path);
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
        using var scale = dc.PushTransform(Matrix.CreateScale(size, size));
        dc.DrawGeometry(paint, null, Star);
    }
}
