using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Media.Imaging;

namespace Glint;

// Replay the real renderer at a fixed time step so motion can be reviewed on CI.
internal static class Preview
{
    public static void Render()
    {
        CheckEdges();
        const int fps = 30;
        const string folder = "previews/motion";
        Directory.CreateDirectory(folder);
        var buddy = new Companion();
        var motion = new Expression(new Random(7));
        var face = new Face(buddy, motion);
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

    // Beside a conversation the face gets a narrow box. Nothing it draws may be cut off there.
    private static void CheckEdges()
    {
        const int width = 364, height = 600;
        var buddy = new Companion();
        var motion = new Expression(new Random(7));
        var face = new Face(buddy, motion) { Roam = 0 };
        var size = new Size(width, height);
        face.Measure(size);
        face.Arrange(new Rect(size));
        using var image = new RenderTargetBitmap(new PixelSize(width, height));
        var pixels = new int[width * height];
        var pin = GCHandle.Alloc(pixels, GCHandleType.Pinned);
        double time = 0;
        foreach (var mood in Enum.GetValues<Mood>())
        {
            buddy.Select(mood, time);
            for (double end = time + 3; time < end; time += 1 / 30.0)
            {
                buddy.Update(time);
                face.Advance(time, true);
                image.Render(face);
                image.CopyPixels(new PixelRect(image.PixelSize), pin.AddrOfPinnedObject(), pixels.Length * 4, width * 4);
                for (int y = 0; y < height; y++)
                    if (pixels[y * width] != pixels[0] || pixels[y * width + width - 1] != pixels[0])
                        throw new InvalidOperationException($"{mood} is cut off at the edge at {time:F2}s.");
            }
        }
        pin.Free();
    }
}
