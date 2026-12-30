using System.Runtime.InteropServices;

namespace Ion;

/// <summary>
/// Mikrofon ohne Ions eigene Stimme: der Sprachbaustein von Windows (Voice Capture DSP). Er nimmt selbst auf, hört dem Lautsprecher zu und zieht ab, was von dort kommt.
/// Liefert 16 kHz, ein Kanal. Läuft ganz auf seinem eigenen Faden, denn COM mag keine Wechsel.
/// </summary>
internal sealed unsafe class Echoquelle : IDisposable
{
    [ComImport, Guid("745057c7-f353-4f2d-a7ee-58434477730e")] private class Sprachbaustein;
    [ComImport, Guid("d8ad0f58-5494-4102-97c5-ec798e59bcf4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMediaObject
    {
        void GetStreamCount(out int ein, out int aus);
        void GetInputStreamInfo(int i, out int f);
        void GetOutputStreamInfo(int i, out int f);
        [PreserveSig] int GetInputType(int i, int t, void* m);
        [PreserveSig] int GetOutputType(int i, int t, void* m);
        [PreserveSig] int SetInputType(int i, void* m, int f);
        [PreserveSig] int SetOutputType(int i, in Tonart m, int f);
        [PreserveSig] int GetInputCurrentType(int i, void* m);
        [PreserveSig] int GetOutputCurrentType(int i, void* m);
        [PreserveSig] int GetInputSizeInfo(int i, out int a, out int b, out int c);
        [PreserveSig] int GetOutputSizeInfo(int i, out int a, out int b);
        [PreserveSig] int GetInputMaxLatency(int i, out long l);
        [PreserveSig] int SetInputMaxLatency(int i, long l);
        [PreserveSig] int Flush();
        [PreserveSig] int Discontinuity(int i);
        [PreserveSig] int AllocateStreamingResources();
        [PreserveSig] int FreeStreamingResources();
        [PreserveSig] int GetInputStatus(int i, out int f);
        [PreserveSig] int ProcessInput(int i, IMediaBuffer b, int f, long t, long l);
        [PreserveSig] int ProcessOutput(int f, int n, ref Ausgabe a, out int s);
        [PreserveSig] int Lock(int l);
    }
    [ComImport, Guid("59eff8b9-938c-4a26-82f2-95cb84cdc837"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMediaBuffer
    {
        [PreserveSig] int SetLength(int l);
        [PreserveSig] int GetMaxLength(out int l);
        [PreserveSig] int GetBufferAndLength(byte** b, int* l);
    }
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        void GetCount(out int n);
        void GetAt(int i, out Schluessel k);
        void GetValue(in Schluessel k, out Eigenschaft w);
        void SetValue(in Schluessel k, in Eigenschaft w);
        void Commit();
    }
    [StructLayout(LayoutKind.Sequential)] private struct Schluessel(int nr) { public Guid Art = new("6f52c567-0360-4bd2-9617-ccbf1421c939"); public int Nr = nr; }
    [StructLayout(LayoutKind.Sequential)] private struct Eigenschaft { public short Art, A, B, C; public long Wert, Rest; }
    [StructLayout(LayoutKind.Sequential, Pack = 2)] private struct Wellenform { public short Art, Kanaele; public int Rate, JeSekunde; public short Block, Bits, Mehr; }
    [StructLayout(LayoutKind.Sequential)] private struct Tonart { public Guid Haupt, Unter; public int FesteGroesse, Zeitlich, Probe; public Guid Form; public void* Unbekannt; public int Laenge; public Wellenform* Zeiger; }
    [StructLayout(LayoutKind.Sequential)] private struct Ausgabe { [MarshalAs(UnmanagedType.Interface)] public IMediaBuffer Puffer; public int Stand; public long Zeit, Dauer; }
    private sealed class Puffer : IMediaBuffer, IDisposable
    {
        public const int Groesse = 16_000;                                   // eine halbe Sekunde
        public readonly byte* Ort = (byte*)NativeMemory.Alloc(Groesse);
        public int Laenge;
        public int SetLength(int l) { if (l is < 0 or > Groesse) return unchecked((int)0x80070057); Laenge = l; return 0; }
        public int GetMaxLength(out int l) { l = Groesse; return 0; }
        public int GetBufferAndLength(byte** b, int* l) { if (b != null) *b = Ort; if (l != null) *l = Laenge; return 0; }
        public void Dispose() => NativeMemory.Free(Ort);
    }

    private readonly Action<float[]> nimm;
    private readonly Action<Exception?> zuEnde;
    private readonly TaskCompletionSource bereit = new();
    private volatile bool zu;

    /// <summary>Kehrt zurück, sobald der erste Ton da ist. Wirft, wenn dieser PC das nicht hergibt.</summary>
    /// <param name="zuEnde">Die Aufnahme riss ab, etwa weil das Mikrofon abgezogen wurde.</param>
    public Echoquelle(Action<float[]> nimm, Action<Exception?> zuEnde)
    {
        (this.nimm, this.zuEnde) = (nimm, zuEnde);
        var f = new Thread(Laufe) { IsBackground = true, Name = "Ion Mikrofon", Priority = ThreadPriority.AboveNormal };
        f.SetApartmentState(ApartmentState.MTA);
        f.Start();
        if (!bereit.Task.Wait(TimeSpan.FromSeconds(2.5))) { zu = true; throw IonFehler.NichtDa("Der Sprachbaustein von Windows antwortet nicht."); }
    }
    public void Dispose() => zu = true;

    private void Laufe()
    {
        object? roh = null;
        Exception? grund = null;
        using var p = new Puffer();
        try
        {
            roh = new Sprachbaustein();
            var e = (IPropertyStore)roh;
            e.SetValue(new Schluessel(2), new Eigenschaft { Art = 3, Wert = 0 });                      // ein Mikrofon, mit Echounterdrückung
            e.SetValue(new Schluessel(3), new Eigenschaft { Art = 11, Wert = 0xFFFF });                // nimmt selbst auf
            var o = (IMediaObject)roh;
            var w = new Wellenform { Art = 1, Kanaele = 1, Rate = Aufnahme.Rate, JeSekunde = Aufnahme.Rate * 2, Block = 2, Bits = 16 };
            Marshal.ThrowExceptionForHR(o.SetOutputType(0, new Tonart { Haupt = new("73647561-0000-0010-8000-00AA00389B71"), Unter = new("00000001-0000-0010-8000-00AA00389B71"), FesteGroesse = 1, Probe = 2, Form = new("05589f81-c356-11ce-bf01-00aa0055595a"), Laenge = sizeof(Wellenform), Zeiger = &w }, 0));
            Marshal.ThrowExceptionForHR(o.AllocateStreamingResources());
            while (!zu)
            {
                var a = new Ausgabe { Puffer = p };
                do
                {
                    p.Laenge = 0;
                    a.Stand = 0;
                    Marshal.ThrowExceptionForHR(o.ProcessOutput(0, 1, ref a, out _));
                    if (p.Laenge < 2 || zu) break;
                    var t = new float[p.Laenge / 2];
                    var s = (short*)p.Ort;
                    for (var i = 0; i < t.Length; i++) t[i] = s[i] / 32768f;
                    bereit.TrySetResult();
                    nimm(t);
                }
                while ((a.Stand & 0x01000000) != 0);
                Thread.Sleep(10);
            }
            o.FreeStreamingResources();
        }
        catch (Exception f) { grund = f; }
        finally { if (roh is not null) Marshal.FinalReleaseComObject(roh); }
        if (!bereit.TrySetException(grund ?? new OperationCanceledException()) && !zu) zuEnde(grund);
    }
}
