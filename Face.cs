using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using static Glint.Companion;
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
    private static readonly Pen Smile = new(Light, 92, lineCap: PenLineCap.Round);
    private static readonly Pen Lid = new(Dim, 38, lineCap: PenLineCap.Round);
    private static readonly Pen Mouth = new(Light, 22);
    private static readonly Point Origin = new(0, 0);

    private readonly Companion buddy;
    private double last, elapsed, blinkAt = 3.2, glanceAt = 1.6;
    private double x, y, targetX, targetY, blink = 1;
    private Point? pointer;
    private bool wasReduced;
    public bool Reduced { get; set; }
    public bool Bare { get; set; }

    public Face(Companion model)
    {
        buddy = model;
        Focusable = true;
        ClipToBounds = true;
        PointerMoved += (_, e) => pointer = e.GetPosition(this);
        PointerExited += (_, _) => pointer = null;
        PointerReleased += (_, e) =>
        {
            if (e.Pointer.Type != Avalonia.Input.PointerType.Mouse) pointer = null;
        };
    }

    private static IBrush Brush(string hex) => new SolidColorBrush(Color.Parse(hex));

    public void Advance(double now, bool changed)
    {
        double dt = Clamp(now - last, 0, .1);
        last = now;
        if (Reduced && wasReduced && !changed) return;
        wasReduced = Reduced;
        elapsed = Reduced ? .45 : Max(0, now - buddy.Since);
        if (now >= glanceAt)
        {
            glanceAt = now + 1.3 + Random.Shared.NextDouble() * 2.8;
            bool center = Random.Shared.NextDouble() < .5;
            targetX = center ? 0 : Random.Shared.NextDouble() * 1.5 - .75;
            targetY = center ? 0 : Random.Shared.NextDouble() - .5;
        }

        double dx = targetX, dy = targetY;
        if (pointer is Point p)
        {
            dx = Clamp(2 * p.X / Max(1, Bounds.Width) - 1, -1, 1);
            dy = Clamp(2 * p.Y / Max(1, Bounds.Height) - 1, -1, 1);
        }
        if (buddy.MoodNow == Mood.Thinking) { dx = .75; dy = -.9; }
        if (buddy.MoodNow is Mood.Sleeping or Mood.Happy) dx = dy = 0;
        double blend = 1 - Exp(-15 * dt);
        x = Reduced ? 0 : x + (dx * ReachX - x) * blend;
        y = Reduced ? 0 : y + (dy * ReachY - y) * blend;
        if (now > blinkAt + .18) blinkAt = now + 2.5 + Random.Shared.NextDouble() * 3;
        blink = Reduced ? 1 : Blink(now - blinkAt);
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

        double t = elapsed;
        double pop = Reduced ? 0 : Sin(18 * t) * Exp(-7 * t);
        for (int side = -1; side <= 1; side += 2)
        {
            double cx = side * EyeX + x, cy = EyeY + y;
            switch (buddy.MoodNow)
            {
                case Mood.Happy:
                    // Two short, round-ended bars per eye, like the Classic win pose.
                    double top = -140 - 45 * pop;
                    dc.DrawLine(Smile, new Point(cx - 156, top + 98), new Point(cx - 15, top));
                    dc.DrawLine(Smile, new Point(cx + 15, top), new Point(cx + 156, top + 98));
                    Spark(dc, side * 517, -264, 60, t, side);
                    Spark(dc, side * 622, -139, 29, t - .14, -side);
                    break;
                case Mood.Sleeping:
                    double level = -24 + (Reduced ? 0 : Sin(t * 1.6) * 13);
                    dc.DrawLine(Lid, new Point(cx - 112, level), new Point(cx + 112, level));
                    dc.DrawEllipse(Dim, null, new Point(cx, level + 63), 102, 22);
                    break;
                case Mood.Surprised:
                    var center = new Point(cx, cy - 11);
                    dc.DrawEllipse(Light, null, center, 132, 187);
                    dc.DrawEllipse(Glass, null, center, 93.5, 148.5);
                    dc.DrawEllipse(Light, null, center, 38.5, 49.5);
                    break;
                default:
                    double h = buddy.MoodNow switch
                    {
                        Mood.Thinking => side < 0 ? .68 : .92,
                        Mood.Listening => 1.08,
                        _ => 1
                    };
                    double ry = RadiusY * h * blink * (1 + .13 * pop);
                    var eye = new Point(cx, cy);
                    dc.DrawEllipse(Halo, null, eye, RadiusX + 9, ry + 9);
                    dc.DrawEllipse(Light, null, eye, RadiusX, ry);
                    break;
            }
        }

        switch (buddy.MoodNow)
        {
            case Mood.Happy:
                using (dc.PushClip(new Rect(-150, 187, 300, 96)))
                    dc.DrawEllipse(Light, null, new Point(0, 187), 143, 88);
                break;
            case Mood.Surprised:
                dc.DrawEllipse(null, Mouth, new Point(x / 2, 209 + y / 2), 30, 36);
                break;
            case Mood.Listening:
                for (int i = 0; i < 3; i++)
                {
                    double phase = (t * .9 + i / 3.0) % 1;
                    using var opacity = dc.PushOpacity(1 - phase);
                    dc.DrawEllipse(null, Mouth, new Point(0, 226), 11 + 73 * phase, 11 + 73 * phase);
                }
                break;
            case Mood.Thinking:
                for (int i = -1; i <= 1; i++)
                {
                    double r = 18 + 11 * Max(0, Sin(6 * t - 1.4 * i));
                    dc.DrawEllipse(Gold, null, new Point(70 * i, 218), r, r);
                }
                break;
            case Mood.Speaking:
                for (int i = -4; i <= 4; i++)
                {
                    double h = 18 + (64 - 10 * Abs(i)) * Abs(Sin(10 * t + i * .78) * Cos(4 * t - i));
                    dc.DrawRectangle(Light, null, new Rect(46 * i - 13, 218 - h, 26, 2 * h), 13, 13);
                }
                break;
        }
    }

    private void Spark(DrawingContext dc, double cx, double cy, double radius, double time, int side)
    {
        if (time < 0) return;
        double progress = Reduced ? 1 : Min(time / .55, 1);
        double size = radius * (Reduced ? 1 : .8 + .6 * Sin(PI * progress) + .13 * Cos(time * 5));
        var paint = progress < .55 ? Brushes.White : Gold;
        using var move = dc.PushTransform(Matrix.CreateTranslation(cx, cy));
        using var turn = dc.PushTransform(Matrix.CreateRotation((progress - 1) * side * PI / 3));
        dc.DrawEllipse(paint, null, Origin, .22 * size, size);
        dc.DrawEllipse(paint, null, Origin, .8 * size, .22 * size);
    }
}
