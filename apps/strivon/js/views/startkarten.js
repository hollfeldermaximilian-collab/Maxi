// Weitere Startseiten-Karten (außer den eingebauten in today.js). Jede Karte meldet sich mit registerStartCard an:
//   registerStartCard({ key, title, icon, desc, sizes: ['s','t','m','l'], size, after, default, available, render(size), mount(body, size) })
// Neue Karten erscheinen bei allen automatisch hinter `after` (wer sie entfernt, bekommt sie nicht ungefragt zurück).
import { registerStartCard } from '../core/startlayout.js';
import { wetterKarte, wetterMount } from './wetter.js';

registerStartCard({
  key: 'wetter', title: 'Wetter-Tipp', icon: 'cloud', desc: 'Bestes Zeitfenster heute zum Draußen-Training (Open-Meteo).',
  sizes: ['s', 't', 'm', 'l'], size: 'm', after: 'week', default: true,
  render: s => wetterKarte(s), mount: (body, s) => wetterMount(body, s)
});
