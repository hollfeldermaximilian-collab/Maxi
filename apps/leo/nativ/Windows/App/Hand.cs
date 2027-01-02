using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Leo;

/// <summary>Bewegt Maus und Tasten wie eine Hand. Vor jeder Bewegung fragt sie, ob es noch weitergehen darf.</summary>
/// <param name="zeiger">Leos eigener Zeiger. Er zeigt den Weg, der Mauszeiger selbst springt erst zum Klick dorthin.</param>
internal sealed class Hand(Action weiter, Func<Zeiger?>? zeiger = null, Func<Tempo>? tempo = null)
{
    private Point? vorher, hier;
    private const uint bewegt = 1, linksAn = 2, linksAus = 4, rechtsAn = 8, rechtsAus = 16, rad = 0x800, querrad = 0x1000, ganzerTisch = 0x4000, genau = 0x8000;

    private static unsafe void Schick(params ReadOnlySpan<Win32.Eingabe> e)
    {
        fixed (Win32.Eingabe* p = e) if (Win32.SendInput((uint)e.Length, p, sizeof(Win32.Eingabe)) != e.Length) throw LeoFehler.Fehler("Windows nimmt gerade keine Eingaben an.");
    }
    private static Win32.Eingabe Maus(uint wie, Point? p = null, int rad = 0)
    {
        var e = new Win32.Eingabe { MausWie = wie, Rad = rad, MausMarke = Waechter.Marke };
        if (p is { } o)
        {
            var t = SystemInformation.VirtualScreen;
            e.X = (int)Math.Round((o.X - t.X) * 65535.0 / Math.Max(1, t.Width - 1));
            e.Y = (int)Math.Round((o.Y - t.Y) * 65535.0 / Math.Max(1, t.Height - 1));
            e.MausWie |= bewegt | ganzerTisch | genau;
        }
        return e;
    }
    private static Win32.Eingabe Taste(int nr, bool los, IntPtr tastatur)
    {
        var weit = nr is >= 0x21 and <= 0x28 or 0x2D or 0x2E or 0x5B;
        return new() { Art = 1, Taste = (ushort)nr, Zeichen = (ushort)Win32.MapVirtualKeyEx((uint)nr, 0, tastatur), TasteWie = (los ? 2u : 0) | (weit ? 1u : 0), TasteMarke = Waechter.Marke };
    }
    /// <summary>Rührt die Maus um keinen Punkt. Danach darf Leo ein anderes Fenster nach vorn holen.</summary>
    public static unsafe void Regung() { var e = Maus(bewegt); Win32.SendInput(1, &e, sizeof(Win32.Eingabe)); }

    /// <summary>Zum Ziel: erst der Lichtpunkt, dann sein Aufleuchten, zuletzt die Maus.</summary>
    private async Task Hin(Point p, bool leuchten = true)
    {
        if (zeiger?.Invoke() is not { } z) { await Gleite(p); await Task.Delay(50); return; }
        var t = tempo?.Invoke() ?? Tempo.Ausgewogen;
        await z.Gleite(p, t, weiter);
        if (leuchten) await z.Leuchte(t.Leuchten, weiter);
        weiter();
        vorher ??= Cursor.Position;
        // Der kleine Umweg zeigt dem Programm darunter eine echte Bewegung. Manches klappt sonst nicht auf.
        Schick(Maus(0, new Point(p.X - 2, p.Y - 1)));
        await Task.Delay(12);
        weiter();
        Schick(Maus(0, p));
        hier = p;
        await Task.Delay(30);
    }
    /// <summary>Legt die Maus dorthin zurück, wo der Nutzer sie gelassen hat. Hat er sie inzwischen selbst bewegt, bleibt sie bei ihm.</summary>
    public void Zurueck()
    {
        if (vorher is { } v && hier is { } h && Cursor.Position is var c && Math.Abs(c.X - h.X) + Math.Abs(c.Y - h.Y) < 4) try { Schick(Maus(0, v)); } catch (LeoFehler) { }
        Vergiss();
    }
    public void Vergiss() => vorher = hier = null;

    /// <summary>Der Zeiger gleitet, damit man sieht, wohin er will.</summary>
    private async Task Gleite(Point nach, Zeiger? mit = null)
    {
        var von = Cursor.Position;
        var weit = Math.Sqrt(Math.Pow(nach.X - von.X, 2) + Math.Pow(nach.Y - von.Y, 2));
        var n = weit < 4 ? 1 : Fenster.Ruhig ? 2 : (int)Math.Clamp(weit / 60, 6, 18);
        for (var i = 1; i <= n; i++)
        {
            double t = (double)i / n, w = t * t * (3 - 2 * t);
            weiter();
            var p = new Point(von.X + (int)Math.Round((nach.X - von.X) * w), von.Y + (int)Math.Round((nach.Y - von.Y) * w));
            Schick(Maus(0, p));
            mit?.Setze(p);
            await Task.Delay(11);
        }
    }
    public async Task Klicke(Point p, Steuern.Klick art)
    {
        await Hin(p);
        // Wer links und rechts vertauscht hat, meint mit einem Klick trotzdem den Klick.
        var rechts = art == Steuern.Klick.Rechts != SystemInformation.MouseButtonsSwapped;
        for (var mal = 0; mal < (art == Steuern.Klick.Doppelt ? 2 : 1); mal++)
        {
            weiter();
            Schick(Maus(rechts ? rechtsAn : linksAn));
            // Losgelassen wird immer, auch wenn genau dazwischen angehalten wurde.
            try { await Task.Delay(45); } finally { Schick(Maus(rechts ? rechtsAus : linksAus)); }
        }
    }
    public async Task Ziehe(Point von, Point nach)
    {
        await Hin(von);
        await Task.Delay(50);
        weiter();
        var getauscht = SystemInformation.MouseButtonsSwapped;
        Schick(Maus(getauscht ? rechtsAn : linksAn));
        try { await Task.Delay(120); await Gleite(nach, zeiger?.Invoke()); hier = nach; await Task.Delay(120); } finally { Schick(Maus(getauscht ? rechtsAus : linksAus)); }
    }
    /// <param name="menge">Zeilen; eine Raste sind drei.</param>
    public async Task Rolle(Point p, Steuern.Richtung r, int menge)
    {
        await Hin(p, false);
        for (var i = 0; i < Math.Max(1, (menge + 1) / 3); i++)
        {
            weiter();
            Schick(Maus(r is Steuern.Richtung.Hoch or Steuern.Richtung.Runter ? rad : querrad, null, r is Steuern.Richtung.Hoch or Steuern.Richtung.Rechts ? 120 : -120));
            await Task.Delay(30);
        }
    }
    public async Task Druecke(Tastendruck t)
    {
        var tastatur = Win32.GetKeyboardLayout(Win32.GetWindowThreadProcessId(Win32.GetForegroundWindow(), out _));
        var (n, zu) = (t.Nummer, t.Zu);
        if (n == 0 && t.Zeichen is { } c)
        {
            // Wo ein Zeichen auf der eingestellten Tastatur liegt. „z“ und „y“ tauschen auf einer deutschen den Platz.
            var k = Win32.VkKeyScanEx(c, tastatur);
            if (k == -1) throw LeoFehler.NichtDa("Diese Taste gibt es auf dieser Tastatur nicht.");
            n = k & 0xFF;
            if ((k & 0x100) != 0) zu |= Zusatz.Umschalt;
            if ((k & 0x200) != 0) zu |= Zusatz.Strg;
            if ((k & 0x400) != 0) zu |= Zusatz.Alt;
        }
        List<int> l = [];
        foreach (var (z, nr) in new[] { (Zusatz.Strg, 0x11), (Zusatz.Umschalt, 0x10), (Zusatz.Alt, 0x12), (Zusatz.Win, 0x5B) }) if (zu.HasFlag(z)) l.Add(nr);
        if (n != 0) l.Add(n);
        weiter();
        List<int> unten = [];
        try { foreach (var nr in l) { Schick(Taste(nr, false, tastatur)); unten.Add(nr); await Task.Delay(12); } }
        finally { for (var i = unten.Count; i-- > 0;) Schick(Taste(unten[i], true, tastatur)); }
    }
    /// <summary>Wie viele Zeichen des letzten Texts wirklich hinausgingen.</summary>
    public int Getippt { get; private set; }
    public async Task Tippe(string text)
    {
        Getippt = 0;
        foreach (var c in text)
        {
            if (c is '\n' or '\t') { await Druecke(new(c == '\n' ? Tastendruck.Eingabe : Tastendruck.Tab)); Getippt++; continue; }
            weiter();
            Win32.Eingabe z(uint los) => new() { Art = 1, Zeichen = c, TasteWie = 4 | los, TasteMarke = Waechter.Marke };
            Schick(z(0), z(2));
            Getippt++;
            if (!char.IsHighSurrogate(c)) await Task.Delay(7);
        }
    }
}

/// <summary>
/// Merkt sofort, wenn der Nutzer selbst Maus oder Tastatur benutzt. Dann hält Leo an, bis wieder Ruhe ist; mit Escape ist Schluss.
/// Läuft auf einem eigenen Faden, damit er auch dann aufpasst, wenn Leo gerade rechnet.
/// </summary>
internal sealed partial class Waechter : IDisposable
{
    /// <summary>So sind Leos eigene Bewegungen gekennzeichnet.</summary>
    public static readonly IntPtr Marke = 0x494F4E21;
    private readonly Innehalten innehalten = new(Jetzt);
    private readonly Lock sperre = new();
    private readonly Win32.HakenRuf maus, taste;
    private readonly Action<bool> melde;
    private readonly Thread faden;
    private uint nummer;
    private Point zuletzt = Cursor.Position;
    private volatile bool aus;
    private static double Jetzt => Stopwatch.GetTimestamp() / (double)Stopwatch.Frequency;

    /// <summary>Darf Leo gerade handeln?</summary>
    public bool Ruhig => !aus && !Haelt;
    public bool Haelt { get { lock (sperre) return innehalten.Haelt; } }
    public bool Aus => aus;
    /// <summary>Im Takt zu rufen, solange er anhält. Wahr, sobald der Nutzer still ist.</summary>
    public bool Weiter()
    {
        // Eine gedrückt gehaltene Maustaste ist keine Ruhe.
        var unten = Win32.GetAsyncKeyState(1) < 0 || Win32.GetAsyncKeyState(2) < 0;
        lock (sperre) { if (unten) innehalten.Ruehrt(Jetzt); return !aus && innehalten.Weiter(Jetzt); }
    }
    public bool ZuLang { get { lock (sperre) return innehalten.ZuLang(Jetzt); } }

    /// <param name="melde">wahr bei Escape, dann ist Schluss; falsch, wenn der Nutzer übernimmt. Kommt auf dem Faden des Wächters.</param>
    public Waechter(Action<bool> melde)
    {
        this.melde = melde;
        maus = SiehMaus;
        taste = SiehTaste;
        using var bereit = new ManualResetEventSlim();
        var geht = false;
        faden = new(() =>
        {
            nummer = GetCurrentThreadId();
            IntPtr m = Win32.SetWindowsHookEx(14, maus, GetModuleHandle(0), 0), t = Win32.SetWindowsHookEx(13, taste, GetModuleHandle(0), 0);
            geht = m != 0 && t != 0;
            bereit.Set();
            while (geht && GetMessage(out _, 0, 0, 0) > 0) { }
            if (m != 0) Win32.UnhookWindowsHookEx(m);
            if (t != 0) Win32.UnhookWindowsHookEx(t);
        }) { IsBackground = true, Name = "Leo Wächter", Priority = ThreadPriority.Highest };
        faden.Start();
        bereit.Wait();
        // Kann er nicht merken, dass jemand eingreift, fängt Leo nicht an.
        if (!geht) throw LeoFehler.Fehler("Ich könnte nicht merken, wenn Sie selbst eingreifen. Deshalb fange ich nicht an.");
    }
    public void Dispose() { aus = true; PostThreadMessage(nummer, 0x12, 0, 0); }

    /// <returns>wahr, wenn es Escape war</returns>
    private bool Melde(Innehalten.Ruf r)
    {
        if (aus || r == Innehalten.Ruf.Nichts) return false;
        if (r == Innehalten.Ruf.Ende) aus = true;
        melde(aus);
        return aus;
    }
    private unsafe IntPtr SiehMaus(int nr, IntPtr w, IntPtr l)
    {
        if (nr == 0 && !aus)
        {
            var e = *(Win32.Maushaken*)l;
            var p = new Point(e.Ort.X, e.Ort.Y);
            if (e.Marke != Marke)
            {
                Innehalten.Ruf r;
                lock (sperre) r = w == 0x200 ? innehalten.Maus(p.X - zuletzt.X, p.Y - zuletzt.Y, Jetzt) : w is 0x201 or 0x204 or 0x207 or 0x20B or 0x20A or 0x20E ? innehalten.Taste(false, Jetzt) : Innehalten.Ruf.Nichts;
                Melde(r);
            }
            zuletzt = p;
        }
        return Win32.CallNextHookEx(0, nr, w, l);
    }
    private unsafe IntPtr SiehTaste(int nr, IntPtr w, IntPtr l)
    {
        if (nr == 0 && !aus && w is 0x100 or 0x104)
        {
            var e = *(Win32.Tastenhaken*)l;
            var esc = e.Taste == Tastendruck.Esc;
            // Escape galt Leo und nicht dem Programm darunter.
            if (e.Marke != Marke)
            {
                Innehalten.Ruf r;
                lock (sperre) r = innehalten.Taste(esc, Jetzt);
                if (Melde(r)) return 1;
            }
        }
        return Win32.CallNextHookEx(0, nr, w, l);
    }

    [StructLayout(LayoutKind.Sequential)] internal struct Meldung { public IntPtr Fenster; public uint Was; public IntPtr W, L; public uint Zeit; public Win32.Punkt Ort; }
    [LibraryImport("user32.dll", EntryPoint = "GetMessageW")] internal static partial int GetMessage(out Meldung m, IntPtr f, uint von, uint bis);
    [LibraryImport("user32.dll", EntryPoint = "PostThreadMessageW")] [return: MarshalAs(UnmanagedType.Bool)] internal static partial bool PostThreadMessage(uint faden, uint was, IntPtr w, IntPtr l);
    [LibraryImport("kernel32.dll")] internal static partial uint GetCurrentThreadId();
    [LibraryImport("kernel32.dll", EntryPoint = "GetModuleHandleW")] internal static partial IntPtr GetModuleHandle(IntPtr name);
}
