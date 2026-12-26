namespace Glint;

// What a finger or a pressed mouse button does to the face, in screen pixels. A tap is left to the caller.
internal sealed class Touch(Companion buddy)
{
    private double startX, startY, fromX, fromY, farX, farY, downAt, turnedAt;
    private int turns;
    private bool down, moved;
    public bool Stroking { get; private set; }
    // A finger that stays where it is.
    public bool Holding { get; private set; }
    // Whether this touch became something else than a tap, a drag or a swipe.
    public bool Taken { get; private set; }

    public void Down(double x, double y, double now)
    {
        (startX, startY) = (fromX, fromY) = (farX, farY) = (x, y);
        downAt = now;
        turns = 0;
        down = true;
        moved = Stroking = Holding = Taken = false;
    }

    // Rubbing back and forth, or around, is a stroke. One way is a swipe, and there and back may be a change of mind.
    public void Move(double x, double y, double now)
    {
        if (!down) return;
        moved |= double.Hypot(x - startX, y - startY) > 10;
        double far = double.Hypot(farX - fromX, farY - fromY), back = double.Hypot(x - farX, y - farY);
        if (double.Hypot(x - fromX, y - fromY) >= far) (farX, farY) = (x, y);
        else if (far >= 24 && back >= 14)
        {
            turns = now - turnedAt < 1 ? turns + 1 : 1;
            turnedAt = now;
            (fromX, fromY) = (farX, farY);
            (farX, farY) = (x, y);
        }
        Stroking |= turns >= 2;
        if (!Stroking) return;
        Holding = false;
        Taken = true;
        buddy.Stroke(now);
    }

    // Call on every frame.
    public void Update(double now)
    {
        if (!down || Stroking) return;
        Holding |= !moved && now - downAt >= .5;
        if (!Holding) return;
        Taken = true;
        buddy.Hold(now);
    }

    public void Up() => down = Stroking = Holding = false;
}
