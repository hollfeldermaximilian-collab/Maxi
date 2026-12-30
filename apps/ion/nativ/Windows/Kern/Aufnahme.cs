namespace Ion;

/// <summary>Macht aus Gesprochenem Text. Wird auf dem Tonfaden gerufen und muss sofort zurückkehren. Zu jedem begonnenen Satz kommt genau einmal „fertig“, außer er wurde verworfen.</summary>
public interface IErkenner
{
    /// <summary>Satz <paramref name="nr"/> beginnt; <paramref name="vorlauf"/> ist der Ton kurz davor.</summary>
    void Beginne(int nr, float[] vorlauf);
    void Nimm(float[] ton);
    /// <summary>Der Satz ist zu Ende gesprochen.</summary>
    void Ende();
    /// <summary>Alles Gehörte vergessen, ohne Ergebnis.</summary>
    void Verwirf();
}
/// <summary>Findet „Hey Ion“ im laufenden Ton, ohne Spracherkennung und sparsam genug für den ganzen Tag.</summary>
public interface IRufwache
{
    /// <returns><c>null</c>: nichts. Sonst wurde das Rufwort eben fertig gesprochen; falsch heißt, am Text gegenprüfen.</returns>
    bool? Nimm(float[] ton);
    void Leere();
}

/// <summary>Nimmt 16-kHz-Mono entgegen, misst es und reicht es weiter, aber nur solange jemand spricht. Was davor war, liegt höchstens zwei Sekunden im Speicher. Regeln wie in <c>Aufnahme.swift</c>.</summary>
public sealed class Aufnahme
{
    public const int Rate = 16_000;
    private readonly Lock sperre = new();
    private readonly Ringpuffer ring = new(Rate * 2);
    private Sprechpause pause = new();
    private double ruhe = 0.7, dauer;
    private IErkenner? erkenner;
    private IRufwache? wache;
    private Action<int, bool>? beiRuf;
    private bool nurRuf, fliesst;
    private int nr;
    private float pegel;

    /// <summary>0 bis 1, der wirkliche Pegel.</summary>
    public float Pegel { get { lock (sperre) return pegel; } }
    public bool Spricht { get { lock (sperre) return fliesst; } }
    public bool HatWache { get { lock (sperre) return wache is not null; } }
    /// <summary>Nummer des laufenden oder zuletzt begonnenen Satzes.</summary>
    public int Satz { get { lock (sperre) return nr; } }
    public void Setze(IRufwache? w, Action<int, bool> ruf) { lock (sperre) (wache, beiRuf) = (w, ruf); }
    public IErkenner? Erkenner
    {
        get { lock (sperre) return erkenner; }
        set { IErkenner? alt; lock (sperre) { if (erkenner == value) return; fliesst = false; (alt, erkenner) = (erkenner, value); } alt?.Verwirf(); }
    }
    /// <summary>Nur auf das Rufwort achten. Mit einer Wache geht bis dahin kein Ton an die Spracherkennung.</summary>
    public bool NurRuf { get { lock (sperre) return nurRuf; } set { lock (sperre) { if (value && !nurRuf) wache?.Leere(); nurRuf = value; } } }
    /// <summary>Stille, nach der ein neuer Satz endet. <see cref="Geduld"/> ändert sie nur für den laufenden.</summary>
    public double Grundruhe { set { lock (sperre) { ruhe = value; if (!fliesst) pause.Ende = value; } } }
    public void Geduld(int satz, double sekunden) { lock (sperre) if (fliesst && satz == nr) pause.Ende = sekunden; }

    /// <summary>Ein anderes Mikrofon: Das Rauschen kann ein anderes sein.</summary>
    public void Leere() => Brich(true, () => { pause = new(ende: ruhe); ring.Leere(); pegel = 0; wache?.Leere(); });
    /// <summary>Alles bisher Gehörte vergessen, ohne Ergebnis.</summary>
    public void Vergiss() => Brich(false, () => { ring.Leere(); wache?.Leere(); });
    /// <summary>Ab jetzt zählt es: Was jemand schon eine Weile sagt, ist vergessen, die letzte halbe Sekunde bleibt für den Satzanfang.</summary>
    public void BeginneNeu() => Brich(false, () => ring.Behalte(Rate / 2));
    /// <summary>Der Satz gilt als beendet.</summary>
    public void Schneide() => Brich(true, ring.Leere);
    private void Brich(bool ergebnis, Action dazu)
    {
        IErkenner? e;
        lock (sperre) { var lief = fliesst; fliesst = false; pause.VonVorn(ruhe); dazu(); e = lief || !ergebnis ? erkenner : null; }
        if (ergebnis) e?.Ende(); else e?.Verwirf();
    }

    /// <summary>In kleinen Stücken sind Anfang und Ende eines Satzes genauer zu finden.</summary>
    public void Nimm(ReadOnlySpan<float> ton) { for (var i = 0; i < ton.Length; i += 320) Stueck(ton[i..Math.Min(ton.Length, i + 320)].ToArray()); }

    private void Stueck(float[] ton)
    {
        var sek = (double)ton.Length / Rate;
        IErkenner? e;
        float[]? vorlauf = null;
        bool? ruf = null;
        bool weiter = false, ende = false;
        int n;
        Action<int, bool>? melde;
        lock (sperre)
        {
            ring.Nimm(ton);
            var db = Sprechpause.Pegel(ton);
            pegel = (float)Math.Clamp((db + 55) / 45, 0, 1);
            var m = pause.Nimm(db, sek);
            void neuerSatz() { fliesst = true; dauer = 0; nr++; vorlauf = ring.Inhalt; }
            if (nurRuf && !fliesst && wache is { } w)
            {
                if ((ruf = w.Nimm(ton)) is null) return;
                pause.SprichtNun();
                neuerSatz();
            }
            else if (m == true && !fliesst) neuerSatz();
            else if (!fliesst) return;
            else if (m == false) { ende = true; fliesst = false; pause.Ende = ruhe; ring.Leere(); }
            // Nach fünfzig Sekunden ohne Pause frisch beginnen, sonst wird die Erkennung träge.
            else if ((dauer += sek) > 50) { ende = true; fliesst = false; pause.VonVorn(ruhe); ring.Leere(); }
            else weiter = true;
            (e, n, melde) = (erkenner, nr, beiRuf);
        }
        if (vorlauf is not null) { if (ruf is { } sicher) melde?.Invoke(n, sicher); e?.Beginne(n, vorlauf); }
        else if (weiter) e?.Nimm(ton);
        else if (ende) { e?.Nimm(ton); e?.Ende(); }
    }
}
