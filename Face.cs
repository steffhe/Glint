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
    private static readonly Pen Smile = new(Light, 92, lineCap: PenLineCap.Round);
    private static readonly Pen Lid = new(Dim, 38, lineCap: PenLineCap.Round);
    private static readonly Pen Mouth = new(Light, 22);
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
                dc.DrawEllipse(Halo, null, eye, rx + 9, ry + 9);
                dc.DrawEllipse(Light, null, eye, rx, ry);
            }
            else DrawChevron(dc, cx, cy, rx, ry, smile);
            if (p.Surprise > .001)
            {
                dc.DrawEllipse(Glass, null, eye, 93.5 * p.Surprise, ry * .794 * p.Surprise);
                dc.DrawEllipse(Light, null, eye, 38.5 * p.Surprise, ry * .265 * p.Surprise);
            }
        }
        if (p.Doze <= .001) return;
        using var fade = dc.PushOpacity(p.Doze);
        dc.DrawLine(Lid, new Point(cx - 112, cy), new Point(cx + 112, cy));
        dc.DrawEllipse(Dim, null, new Point(cx, cy + 63 * p.Doze), 102, 22);
    }

    // The oval first squashes to a narrow bar, then bends up into a round-ended chevron.
    private static void DrawChevron(DrawingContext dc, double x, double y, double rx, double ry, double amount)
    {
        const double radius = 46;
        double bend = Ease((amount - .38) / .62);
        double squeeze = Ease(amount / .55);
        double scaleX = 1 + (rx / radius - 1) * (1 - squeeze);
        double scaleY = 1 + (ry / radius - 1) * (1 - squeeze);
        double span = Max(.01, (rx + (202 - rx) * amount) / scaleX - radius);
        using var transform = dc.PushTransform(new Matrix(scaleX, 0, 0, scaleY, x, y));
        var peak = new Point(0, -52 * bend);
        dc.DrawLine(Smile, peak, new Point(-span, 46 * bend));
        dc.DrawLine(Smile, peak, new Point(span, 46 * bend));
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
            dc.DrawEllipse(null, Mouth, new Point(motion.X / 2, 209 + motion.Y / 2), 30, 36);
        }
        if (p.Listen > .001 && buddy.Voice is double voice && !buddy.Playing && !Reduced)
        {
            // With a live microphone, volume opens the rings instead of the clock.
            for (int i = 0; i < 3; i++)
            {
                double radius = 14 + (i + 1) / 3.0 * 70 * voice;
                using var opacity = dc.PushOpacity((1 - .3 * i) * Visibility(p.Listen));
                dc.DrawEllipse(null, Mouth, new Point(0, 226), radius, radius);
            }
        }
        else if (p.Listen > .001)
        {
            for (int i = 0; i < 3; i++)
            {
                double phase = (t * .9 + i / 3.0) % 1;
                using var opacity = dc.PushOpacity((1 - phase) * Visibility(p.Listen));
                dc.DrawEllipse(null, Mouth, new Point(0, 226), 11 + 73 * phase, 11 + 73 * phase);
            }
        }
        if (p.Think > .001)
        {
            using var opacity = dc.PushOpacity(Visibility(p.Think));
            for (int i = -1; i <= 1; i++)
            {
                double wave = Max(0, Sin(6 * t - 1.4 * i));
                dc.DrawEllipse(Gold, null, new Point(70 * i, 218 - 22 * wave), 18 + 9 * wave, 18 + 9 * wave);
            }
        }
        if (p.Speak > .001)
        {
            using var opacity = dc.PushOpacity(Visibility(p.Speak));
            for (int i = -4; i <= 4; i++)
            {
                double h = 18 + (64 - 10 * Abs(i)) * Abs(Sin(10 * t + i * .78) * Cos(4 * t - i));
                dc.DrawRectangle(Light, null, new Rect(46 * i - 13, 218 - h, 26, 2 * h), 13, 13);
            }
        }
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
