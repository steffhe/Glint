using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Controls.Primitives;
using Avalonia.Input;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Styling;
using Avalonia.Themes.Fluent;
using Avalonia.Threading;
using System.Diagnostics;

namespace Glint;

public sealed class Program : Application
{
    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Contains("--self-test")) return Checks.Run();
        if (args.Contains("--preview-frames"))
        {
            AppBuilder.Configure<Program>().UsePlatformDetect().SetupWithoutStarting();
            Preview.Render();
            return 0;
        }
        return AppBuilder.Configure<Program>().UsePlatformDetect().StartWithClassicDesktopLifetime(args);
    }

    public override void Initialize()
    {
        Styles.Add(new FluentTheme());
        RequestedThemeVariant = ThemeVariant.Dark;
    }

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
            desktop.MainWindow = new Simulator();
        base.OnFrameworkInitializationCompleted();
    }
}

internal sealed class Simulator : Window
{
    private readonly Companion buddy = new();
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private bool closed;
    private readonly Face face;
    private readonly Touch finger;
    private readonly DockPanel layout = new();
    private readonly Grid header = new() { ColumnDefinitions = new("*,Auto,Auto,Auto"), Margin = new(14, 10) };
    private readonly UniformGrid controls = new() { Columns = 6, Rows = 1, Margin = new(10, 0, 10, 10) };
    private readonly Button play = ActionButton("Play demo");
    private readonly Button motion = ActionButton("Motion on");
    private readonly Button expand = ActionButton("Face only");
    private readonly TextBlock status = new()
    {
        VerticalAlignment = VerticalAlignment.Center, FontWeight = FontWeight.SemiBold,
        FontSize = 16, Foreground = new SolidColorBrush(Color.Parse("#FFD77F"))
    };
    private readonly Button[] choices = new Button[6];
    private readonly SolidColorBrush accent = new(Color.Parse("#ACDEFF"));
    private readonly SolidColorBrush ink = new(Color.Parse("#0A0D14"));
    private WindowState previous;
    private int revision = -1;

    public Simulator()
    {
        Title = "Glint";
        Width = 720; Height = 540; MinWidth = 480; MinHeight = 330;
        Background = ink;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        face = new Face(buddy);
        finger = new Touch(buddy);
        header.Children.Add(status);
        foreach (Button b in new[] { play, motion, expand })
        {
            Grid.SetColumn(b, header.Children.Count);
            header.Children.Add(b);
        }

        string[] labels = ["Classic", "Listen", "Think", "Speak", "Happy", "Sleep"];
        for (int i = 0; i < choices.Length; i++)
        {
            var mood = (Mood)i;
            var button = choices[i] = ActionButton(labels[i]);
            button.Click += (_, _) => Select(mood);
            controls.Children.Add(button);
        }

        play.Click += (_, _) => ToggleDemo();
        motion.Click += (_, _) => ToggleMotion();
        expand.Click += (_, _) => ToggleFaceOnly();
        face.DoubleTapped += (_, _) => { if (!header.IsVisible) ToggleFaceOnly(); };
        face.PointerPressed += (_, e) =>
        {
            if (!e.GetCurrentPoint(face).Properties.IsLeftButtonPressed) return;
            face.Focus();
            finger.Down(e.GetPosition(face).X, e.GetPosition(face).Y, clock.Elapsed.TotalSeconds);
        };
        face.PointerMoved += (_, e) => finger.Move(e.GetPosition(face).X, e.GetPosition(face).Y, clock.Elapsed.TotalSeconds);
        face.PointerReleased += (_, e) =>
        {
            if (e.InitialPressMouseButton != MouseButton.Left) return;
            finger.Up();
            if (!finger.Taken) buddy.Tap(clock.Elapsed.TotalSeconds);
            Tick();
        };
        DockPanel.SetDock(header, Dock.Top);
        DockPanel.SetDock(controls, Dock.Bottom);
        layout.Children.Add(header);
        layout.Children.Add(controls);
        layout.Children.Add(face);
        Content = layout;
        KeyDown += OnShortcut;
        Opened += (_, _) => { face.Focus(); Animate(); };
        Closed += (_, _) => closed = true;
    }

    // Follow the display's refresh rate. Static poses need only an occasional check.
    private void Animate()
    {
        if (closed) return;
        Tick();
        if (face.Reduced) DispatcherTimer.RunOnce(Animate, TimeSpan.FromMilliseconds(100));
        else RequestAnimationFrame(_ => Animate());
    }

    private static Button ActionButton(string text) => new()
    {
        Content = text, Margin = new Thickness(3), Padding = new Thickness(7, 8),
        HorizontalAlignment = HorizontalAlignment.Stretch,
        HorizontalContentAlignment = HorizontalAlignment.Center,
        MinHeight = 40, FontSize = 13, CornerRadius = new CornerRadius(10)
    };

    private void Select(Mood mood) { buddy.Select(mood, clock.Elapsed.TotalSeconds); Tick(); }
    private void ToggleDemo() { buddy.ToggleDemo(clock.Elapsed.TotalSeconds); Tick(); }
    private void ToggleMotion()
    {
        face.Reduced = !face.Reduced;
        motion.Content = face.Reduced ? "Motion off" : "Motion on";
        Tick();
    }

    private void ToggleFaceOnly()
    {
        bool entering = header.IsVisible;
        if (entering) previous = WindowState;
        header.IsVisible = controls.IsVisible = !entering;
        WindowState = entering ? WindowState.FullScreen : previous;
        face.Focus();
    }

    private void OnShortcut(object? sender, KeyEventArgs e)
    {
        if (e.KeyModifiers != KeyModifiers.None) return;
        int index = (int)e.Key - (int)Key.D1;
        if (index >= 0 && index < choices.Length) Select((Mood)index);
        else if (e.Key == Key.Escape && !header.IsVisible) ToggleFaceOnly();
        else if (e.Key == Key.Escape) Select(Mood.Classic);
        else if (e.Key == Key.F || e.Key == Key.F11) ToggleFaceOnly();
        else if (e.Key == Key.C) { face.Chase(clock.Elapsed.TotalSeconds); Tick(); }
        else if (e.Key == Key.M) ToggleMotion();
        else if (e.Key == Key.D || (e.Key == Key.Space && face.IsFocused)) ToggleDemo();
        else return;
        e.Handled = true;
    }

    private void Tick()
    {
        double now = clock.Elapsed.TotalSeconds;
        finger.Update(now);
        buddy.Update(now);
        bool changed = revision != buddy.Revision;
        if (changed)
        {
            revision = buddy.Revision;
            status.Text = "✦  " + buddy.MoodNow;
            play.Content = buddy.Playing ? "Stop demo" : "Play demo";
            for (int i = 0; i < choices.Length; i++)
            {
                var b = choices[i];
                if (i == (int)buddy.MoodNow) { b.Background = accent; b.Foreground = ink; }
                else { b.ClearValue(BackgroundProperty); b.ClearValue(ForegroundProperty); }
            }
        }
        face.Advance(now, changed);
    }
}
