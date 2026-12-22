using Avalonia;
using Avalonia.Media.Imaging;

namespace Glint;

// Replay the real renderer at a fixed time step so motion can be reviewed on CI.
internal static class Preview
{
    public static void Render()
    {
        const int fps = 30;
        const string folder = "previews/motion";
        Directory.CreateDirectory(folder);
        var buddy = new Companion();
        var motion = new Expression(new Random(7));
        var face = new Face(buddy, motion) { Bare = true };
        var size = new Size(960, 540);
        face.Measure(size);
        face.Arrange(new Rect(size));
        using var image = new RenderTargetBitmap(new PixelSize(960, 540));
        for (int frame = 0; frame < 18 * fps; frame++)
        {
            double time = (double)frame / fps;
            switch (frame)
            {
                case 30: motion.Chase(time); break;
                case 126: buddy.ToggleDemo(time); break;
                case 429: buddy.Select(Mood.Sleeping, time); break;
                case 486: buddy.Tap(time); break;
            }
            buddy.Update(time);
            face.Advance(time, true);
            image.Render(face);
            image.Save(Path.Combine(folder, $"{frame:D4}.png"));
        }
    }
}
