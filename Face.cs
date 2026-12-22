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
    private static readonly IBrush Dim = Brush("#67859F");
    private static readonly IBrush Halo = Brush("#0E9CDFFF");
    private static readonly IBrush Aura = Brush("#1AFFCD62");
    private static readonly Pen Smile = new(Light, 80, lineCap: PenLineCap.Round);
    private static readonly Pen Lid = new(Dim, 34, lineCap: PenLineCap.Round);
    private static readonly Pen Mouth = new(Light, 24, lineCap: PenLineCap.Round);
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
        double breath = Reduced ? 0 : Sin(t * 1.7) * (4 + 9 * pose.Doze);
        double bounce = Reduced ? 0 : Sin(17 * motion.Age) * Exp(-5 * motion.Age);
        using (dc.PushTransform(Matrix.CreateRotation(motion.Tilt)))
        {
            DrawEye(dc, -1, pose, breath, bounce);
            DrawEye(dc, 1, pose, breath, bounce);
            Indicators(dc, pose, t);
        }
        if (pose.Joy > .001) Celebrate(dc, pose.Joy);
        Spark(dc, motion.StarX, motion.StarY, motion.StarSize, .28 * Sin(5 * t), Gold);
    }

    private void DrawEye(DrawingContext dc, int side, Pose p, double breath, double bounce)
    {
        double cx = side * EyeX + motion.X;
        double cy = EyeY + motion.Y + breath + 64 * p.Doze - 11 * p.Surprise - 38 * bounce * p.Joy;
        double smile = Max(p.Joy, Max(0, side * motion.Wink));
        double h = side < 0 ? p.Left : p.Right;
        double rx = RadiusX + 22 * p.Surprise;
        double ry = (RadiusY * h + 22 * p.Surprise) * motion.Closure * (1 + .12 * bounce);
        var eye = new Point(cx, cy);
        using (dc.PushOpacity(1 - p.Doze))
        {
            if (smile <= .001)
            {
                // Thinking lowers a flat lid over the doubtful eye.
                double lid = side < 0 ? .42 * p.Think : 0;
                using var brow = dc.PushClip(new Rect(cx - rx - 20, cy - ry - 20 + lid * (2 * ry + 20),
                    2 * rx + 40, 2 * ry + 40));
                dc.DrawEllipse(Halo, null, eye, rx + 9, ry + 9);
                dc.DrawEllipse(Light, null, eye, rx, ry);
            }
            else DrawArch(dc, cx, cy, rx, ry, smile);
            if (p.Surprise > .001)
            {
                dc.DrawEllipse(Glass, null, new Point(cx, cy + 14), 72 * p.Surprise, ry * .56 * p.Surprise);
                dc.DrawEllipse(Light, null, new Point(cx + 24, cy - 34), 25 * p.Surprise, 31 * p.Surprise);
            }
        }
        if (p.Doze <= .001) return;
        using var fade = dc.PushOpacity(p.Doze);
        dc.DrawGeometry(null, Lid, Curve(new Point(cx - 108, cy), new Point(cx, cy + 104), new Point(cx + 108, cy)));
    }

    // The oval first squashes to a narrow bar, then bends up into a soft arch.
    private static void DrawArch(DrawingContext dc, double x, double y, double rx, double ry, double amount)
    {
        const double radius = 40;
        double bend = Ease((amount - .38) / .62);
        double squeeze = Ease(amount / .55);
        double scaleX = 1 + (rx / radius - 1) * (1 - squeeze);
        double scaleY = 1 + (ry / radius - 1) * (1 - squeeze);
        double span = Max(.01, (rx + (180 - rx) * amount) / scaleX - radius);
        using var transform = dc.PushTransform(new Matrix(scaleX, 0, 0, scaleY, x, y));
        dc.DrawGeometry(null, Smile, Curve(new Point(-span, 50 * bend),
            new Point(0, -170 * bend), new Point(span, 50 * bend)));
    }

    // The outgoing indicator disappears before the incoming one occupies the same space.
    private static double Visibility(double weight) => Ease(2 * weight - 1);

    private void Indicators(DrawingContext dc, Pose p, double t)
    {
        if (p.Joy > .001)
        {
            using var opacity = dc.PushOpacity(Visibility(p.Joy));
            using var clip = dc.PushClip(new Rect(-150, 187, 300, 96));
            dc.DrawEllipse(Light, null, new Point(0, 187), 143 * p.Joy, 88 * p.Joy);
        }
        if (p.Surprise > .001)
        {
            using var opacity = dc.PushOpacity(Visibility(p.Surprise));
            dc.DrawEllipse(null, Mouth, new Point(motion.X / 2, 212 + motion.Y / 2), 38, 46);
        }
        if (p.Listen > .001) SoundWaves(dc, Visibility(p.Listen), t);
        if (p.Think > .001)
        {
            // A sideways mouth, and a thought drifting up from the raised eye.
            using var opacity = dc.PushOpacity(Visibility(p.Think));
            dc.DrawLine(Mouth, new Point(6, 214), new Point(104, 196));
            for (int i = 0; i < 3; i++)
            {
                double wave = Max(0, Sin(4 * t - 1.1 * i));
                double r = 15 + 9 * i + 5 * wave;
                dc.DrawEllipse(Gold, null, new Point(470 + 56 * i, -188 - 38 * i - 12 * wave), r, r);
            }
        }
        if (p.Speak > .001)
        {
            // Two unrelated rhythms open and round the mouth like syllables.
            using var opacity = dc.PushOpacity(Visibility(p.Speak));
            double open = Abs(Sin(8.5 * t) * Cos(3.1 * t));
            double w = 96 - 34 * open + 14 * Sin(5.3 * t), h = 15 + 62 * open;
            dc.DrawRectangle(Light, null, new Rect(-w, 214 - h, 2 * w, 2 * h), Min(w, h), Min(w, h));
        }
        if (p.Doze > .001)
        {
            using var opacity = dc.PushOpacity(Visibility(p.Doze));
            double breath = 1 + .22 * Sin(t * 1.7);
            dc.DrawEllipse(Dim, null, new Point(0, 206), 27 * breath, 19 * breath);
            for (int i = 0; i < 2; i++)
            {
                double phase = Reduced ? .35 + .4 * i : (t * .28 + .5 * i) % 1;
                double size = 26 + 34 * phase;
                using var fade = dc.PushOpacity(Sin(PI * phase));
                using var move = dc.PushTransform(new Matrix(size, 0, 0, size,
                    410 + 170 * phase + 14 * Sin(6 * phase), -110 - 190 * phase));
                dc.DrawGeometry(null, Snore, Zed);
            }
        }
    }

    // Arcs beside the eyes. A live microphone lights them from the inside out.
    private void SoundWaves(DrawingContext dc, double amount, double t)
    {
        double? voice = buddy.Playing || Reduced ? null : buddy.Voice;
        for (int i = 0; i < 3; i++)
        {
            double glow = voice is double v ? .16 + .84 * Ease(3.2 * v - i)
                : Reduced ? 1 - .28 * i
                : .25 + .75 * Max(0, Sin(4.5 * t - 1.1 * i));
            double radius = 190 + 62 * i + 14 * (voice ?? 0);
            using var opacity = dc.PushOpacity(glow * amount);
            for (int side = -1; side <= 1; side += 2)
            {
                double x = side * (285 + radius * Cos(.56)), y = radius * Sin(.56);
                double bulge = side * (285 + radius * (2 - Cos(.56)));
                dc.DrawGeometry(null, Mouth, Curve(new Point(x, EyeY - y),
                    new Point(bulge, EyeY), new Point(x, EyeY + y)));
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
