using System.Buffers;
using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Leo;

/// <summary>JSON als Wert: das gemeinsame Format zwischen Seite, App und Modell. Fehlt etwas, ist es <see cref="Nichts"/>, nie ein Absturz.</summary>
public readonly struct Wert : IEquatable<Wert>
{
    private readonly object? w;                       // null, bool, double, string, List<Wert>, Dictionary<string, Wert>
    private Wert(object? w) => this.w = w;

    public static readonly Wert Nichts = default;
    public static readonly Wert Leer = new(new Dictionary<string, Wert>());

    public static implicit operator Wert(string? t) => new(t);
    public static implicit operator Wert(bool j) => new(j);
    public static implicit operator Wert(double z) => new(z);
    public static implicit operator Wert(int z) => new((double)z);
    public static implicit operator Wert(long z) => new((double)z);
    public static implicit operator Wert(List<Wert> l) => new(l);
    public static implicit operator Wert(Dictionary<string, Wert> o) => new(o);

    /// <summary>Objekt aus Paaren. Leeres fällt weg.</summary>
    public static Wert O(params ReadOnlySpan<(string Name, Wert Wert)> paare)
    {
        var o = new Dictionary<string, Wert>();
        foreach (var (k, v) in paare) if (!v.IstNichts) o[k] = v;
        return new(o);
    }
    public static Wert L(params ReadOnlySpan<Wert> l) => new(new List<Wert>(l.ToArray()));
    public static Wert Liste(IEnumerable<Wert> l) => new(l.ToList());

    public Wert this[string feld] => w is Dictionary<string, Wert> o && o.TryGetValue(feld, out var v) ? v : default;
    public Wert this[int stelle] => w is List<Wert> l && stelle >= 0 && stelle < l.Count ? l[stelle] : default;

    /// <summary>Text, auch aus einer Zahl. Leere Texte gelten als vorhanden.</summary>
    public string? Text => w switch { string t => t, double z => Schreib(z), _ => null };
    /// <summary>Text ohne Ränder, <c>null</c>, wenn nichts übrig bleibt.</summary>
    public string? Wort => Text?.Trim() is { Length: > 0 } t ? t : null;
    public double? Zahl => w switch
    {
        double z => z,
        string t when double.TryParse(t.Trim().Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var z) => z,
        _ => null
    };
    public int? Ganz => Zahl is { } z && double.IsFinite(z) && Math.Abs(z) < int.MaxValue ? (int)z : null;
    public bool? Ja => w as bool?;
    public IReadOnlyList<Wert> Elemente => w as List<Wert> ?? (IReadOnlyList<Wert>)[];
    public IReadOnlyDictionary<string, Wert> Felder => w as Dictionary<string, Wert> ?? leer;
    private static readonly Dictionary<string, Wert> leer = [];
    public bool IstNichts => w is null;
    public bool IstObjekt => w is Dictionary<string, Wert>;
    public bool IstZahl => w is double;

    /// <summary>Ein Pflichtfeld als Text ohne Ränder.</summary>
    public string Pflicht(string feld, string was) => this[feld].Wort ?? throw LeoFehler.Fehler($"Dazu brauche ich {was}.");
    public Wert Mit(string feld, Wert v)
    {
        var o = new Dictionary<string, Wert>(Felder);
        if (v.IstNichts) o.Remove(feld); else o[feld] = v;
        return new(o);
    }

    // ---- Schreiben

    private static readonly JsonWriterOptions knapp = new() { Encoder = Schreiber.Eins, SkipValidation = true };
    /// <summary>Kompaktes JSON. <paramref name="geordnet"/> schreibt Felder alphabetisch, damit gleiche Werte gleich aussehen (Vergleich, Zwischenspeicher).</summary>
    public string Json(bool geordnet = false) => Encoding.UTF8.GetString(Daten(geordnet));
    public byte[] Daten(bool geordnet = false)
    {
        var b = new ArrayBufferWriter<byte>(256);
        using (var s = new Utf8JsonWriter(b, knapp)) Schreib(s, geordnet);
        return b.WrittenSpan.ToArray();
    }
    private void Schreib(Utf8JsonWriter s, bool geordnet)
    {
        switch (w)
        {
            case null: s.WriteNullValue(); break;
            case bool j: s.WriteBooleanValue(j); break;
            case double z: s.WriteRawValue(Schreib(z), true); break;
            case string t: s.WriteStringValue(t); break;
            case List<Wert> l: s.WriteStartArray(); foreach (var v in l) v.Schreib(s, geordnet); s.WriteEndArray(); break;
            case Dictionary<string, Wert> o:
                s.WriteStartObject();
                foreach (var (k, v) in geordnet ? o.OrderBy(p => p.Key, StringComparer.Ordinal) : (IEnumerable<KeyValuePair<string, Wert>>)o) { s.WritePropertyName(k); v.Schreib(s, geordnet); }
                s.WriteEndObject();
                break;
        }
    }
    internal static string Schreib(double z) => !double.IsFinite(z) ? "null" : z == Math.Round(z) && Math.Abs(z) < 9_007_199_254_740_992 ? ((long)z).ToString(CultureInfo.InvariantCulture) : z.ToString("R", CultureInfo.InvariantCulture);

    /// <summary>Lässt Umlaute, wie sie sind, schreibt aber „&lt;“ um: Text darf in der Seite nie als Markierung enden.</summary>
    private sealed class Schreiber : JavaScriptEncoder
    {
        internal static readonly Schreiber Eins = new();
        private static readonly JavaScriptEncoder basis = UnsafeRelaxedJsonEscaping;
        public override int MaxOutputCharactersPerInputCharacter => basis.MaxOutputCharactersPerInputCharacter;
        public override bool WillEncode(int z) => z is '<' or 0x2028 or 0x2029 || basis.WillEncode(z);
        public override unsafe int FindFirstCharacterToEncode(char* t, int n) { for (var i = 0; i < n; i++) if (char.IsSurrogate(t[i]) ? Allein(t, n, ref i) : WillEncode(t[i])) return i; return -1; }
        private static unsafe bool Allein(char* t, int n, ref int i) { if (char.IsHighSurrogate(t[i]) && i + 1 < n && char.IsLowSurrogate(t[i + 1])) { i++; return false; } return true; }
        public override unsafe bool TryEncodeUnicodeScalar(int z, char* ziel, int n, out int geschrieben)
        {
            if (z is not ('<' or 0x2028 or 0x2029)) return basis.TryEncodeUnicodeScalar(z, ziel, n, out geschrieben);
            geschrieben = 0;
            if (n < 6) return false;
            foreach (var c in $"\\u{z:X4}") ziel[geschrieben++] = c;
            return true;
        }
    }

    // ---- Lesen

    public static Wert Lies(string json) => Lies(Encoding.UTF8.GetBytes(json));
    /// <summary>Wirft <see cref="JsonException"/>, wenn es kein JSON ist.</summary>
    public static Wert Lies(ReadOnlySpan<byte> json)
    {
        var l = new Utf8JsonReader(json, new JsonReaderOptions { MaxDepth = 256 });
        if (!l.Read()) throw new JsonException();
        var w = Lies(ref l);
        return l.Read() ? throw new JsonException() : w;
    }
    public static Wert? Versuche(ReadOnlySpan<byte> json) { try { return Lies(json); } catch (Exception e) when (e is JsonException or InvalidOperationException) { return null; } }
    public static Wert? Versuche(string json) => Versuche(Encoding.UTF8.GetBytes(json));
    private static Wert Lies(ref Utf8JsonReader l)
    {
        switch (l.TokenType)
        {
            case JsonTokenType.Null: return default;
            case JsonTokenType.True: return true;
            case JsonTokenType.False: return false;
            case JsonTokenType.Number: return l.GetDouble();
            case JsonTokenType.String: return Zeichen(ref l);
            case JsonTokenType.StartArray:
                var a = new List<Wert>();
                while (l.Read() && l.TokenType != JsonTokenType.EndArray) a.Add(Lies(ref l));
                return a;
            case JsonTokenType.StartObject:
                var o = new Dictionary<string, Wert>();
                while (l.Read() && l.TokenType != JsonTokenType.EndObject) { var k = Zeichen(ref l); l.Read(); o[k] = Lies(ref l); }
                return o;
            default: throw new JsonException();
        }
    }
    /// <summary>Ein halbes Zeichenpaar („\ud83d“ allein) darf nicht die ganze Nachricht kosten.</summary>
    private static string Zeichen(ref Utf8JsonReader l)
    {
        try { return l.GetString()!; }
        catch (InvalidOperationException)
        {
            var t = new StringBuilder();
            var roh = Encoding.UTF8.GetString(l.ValueSpan);
            for (var i = 0; i < roh.Length; i++)
            {
                if (roh[i] != '\\' || i + 1 >= roh.Length) { t.Append(roh[i]); continue; }
                i++;
                if (roh[i] == 'u' && i + 4 < roh.Length && int.TryParse(roh.AsSpan(i + 1, 4), NumberStyles.HexNumber, null, out var c)) { t.Append((char)c); i += 4; }
                else t.Append(roh[i] switch { 'n' => '\n', 'r' => '\r', 't' => '\t', 'b' => '\b', 'f' => '\f', var x => x });
            }
            return new string(t.ToString().Select((c, i) => !char.IsSurrogate(c) || char.IsHighSurrogate(c) && i + 1 < t.Length && char.IsLowSurrogate(t[i + 1]) || char.IsLowSurrogate(c) && i > 0 && char.IsHighSurrogate(t[i - 1]) ? c : '\uFFFD').ToArray());
        }
    }

    // ---- Vergleichen

    public bool Equals(Wert b) => (w, b.w) switch
    {
        (null, null) => true,
        (List<Wert> x, List<Wert> y) => x.SequenceEqual(y),
        (Dictionary<string, Wert> x, Dictionary<string, Wert> y) => x.Count == y.Count && x.All(p => y.TryGetValue(p.Key, out var v) && v.Equals(p.Value)),
        _ => Equals(w, b.w)
    };
    public override bool Equals(object? b) => b is Wert v && Equals(v);
    public override int GetHashCode() => w switch { List<Wert> l => l.Count, Dictionary<string, Wert> o => o.Count, null => 0, _ => w.GetHashCode() };
    public static bool operator ==(Wert a, Wert b) => a.Equals(b);
    public static bool operator !=(Wert a, Wert b) => !a.Equals(b);
    public override string ToString() => Json(true);
}
