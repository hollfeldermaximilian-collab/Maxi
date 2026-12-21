// Öffentliche Datenschutzerklärung (datenschutz.html): ohne Konto erreichbar, auch als Datenschutz-URL für den App Store.
// Betreiberangaben kommen nur aus legal.json des eigenen Servers (wie Impressum in der App) – nie erfunden.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Hell/Dunkel wie das System (die App selbst startet dunkel, Hell ist wählbar)
const mq = window.matchMedia?.('(prefers-color-scheme: light)');
const applyTheme = () => { document.documentElement.dataset.theme = mq?.matches ? 'light' : 'dark'; };
applyTheme();
mq?.addEventListener?.('change', applyTheme);

/** Text für „Verantwortlicher“ aus legal.json; null = keine Angaben hinterlegt. */
export function whoHTML(d) {
  const pick = k => (typeof d?.[k] === 'string' ? d[k].trim() : '');
  const name = pick('operator_name'), address = pick('address'), email = pick('email'), phone = pick('phone');
  if (!name && !address && !email) return null;
  const gap = l => `<span class="ds-gap">[${l} – wird vom Betreiber ergänzt]</span>`;
  return `${name ? `<b>${esc(name)}</b>` : gap('Name')}<br>${address ? esc(address).replace(/\s*[;|]\s*/g, '<br>') : gap('Anschrift')}<br>`
    + `E-Mail: ${email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : gap('E-Mail')}${phone ? `<br>Telefon: ${esc(phone)}` : ''}`;
}

async function loadWho() {
  const box = document.getElementById('ds-who');
  if (!box) return;
  try {
    const r = await fetch(new URL('../legal.json', import.meta.url), { cache: 'no-cache', credentials: 'omit' });
    if (!r.ok) return;
    const html = whoHTML(await r.json());
    if (html) box.innerHTML = html;
  } catch { /* keine Angaben: Platzhalter bleibt stehen */ }
}

/** „Zur App“ nur zeigen, wenn neben der Seite auch die Web-App liegt (auf der Hauptdomain gibt es nur diese Seite). */
async function checkBack() {
  const a = document.getElementById('ds-back');
  if (!a) return;
  try {
    const r = await fetch(new URL('../', import.meta.url), { method: 'HEAD', cache: 'no-cache', credentials: 'omit' });
    if (!r.ok) a.remove();
  } catch { a.remove(); }
}

function start() { loadWho(); checkBack(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
