using System.Text.RegularExpressions;

namespace Leo;

/// <summary>Der Link zu einer Online-Besprechung, wie er im Termin steht. Es zählen nur Adressen der bekannten Anbieter: Einen Termin kann jeder schicken.</summary>
public static partial class Treffpunkt
{
    public static string? Link(params string?[] texte) => texte.Where(t => t is not null).Select(t => Muster().Match(t!)).FirstOrDefault(m => m.Success)?.Value.TrimEnd('.', ',', ';', ':', '!', '?');

    [GeneratedRegex(@"https://(?:[a-z0-9-]+\.)*(?:teams\.microsoft\.com|teams\.live\.com|zoom\.us|meet\.google\.com|webex\.com|whereby\.com|meet\.jit\.si|gotomeeting\.com|meet\.goto\.com)/[^\s<>""'„“)\]]+", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)] private static partial Regex Muster();
}
