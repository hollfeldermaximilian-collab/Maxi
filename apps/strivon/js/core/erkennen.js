// Erkennung auf dem Gerät (iOS-App, Apple Vision) → STRIVON. Rein und testbar: kein DOM, kein Netz, keine Kosten.
// 1) essenVorschlaege(labels): Bildklassen von Vision (englisch, z. B. „french_fries“) → bis zu 5 deutsche Vorschläge,
//    jeweils mit Katalog-ID (js/data/foods.js) oder Suchbegriff (deutsch für Katalog/eigene, englisch für USDA).
//    Sammelbegriffe (food, fruit, vegetable …) sind nur Hinweise, nie Vorschläge.
// 2) naehrwerteLesen(zeilen): Texterkennung einer Nährwerttabelle ({text, conf, x, y, w, h}, normiert, Ursprung oben links)
//    → Werte je 100 g/ml, Portionsgröße, welche Felder sicher gelesen sind. Unlesbares bleibt null (nie 0).

// ------------------------------------------------------------------ 1) Essensfoto
/** Vision-Bezeichnung normalisieren: klein, „_“/„-“ = Leerzeichen, letztes Wort in Einzahl. */
export function labelNorm(s) {
  const w = String(s || '').toLowerCase().replace(/[_\-/]+/g, ' ').replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim().split(' ');
  if (!w[0]) return '';
  w[w.length - 1] = einzahl(w[w.length - 1]);
  return w.join(' ');
}
function einzahl(x) {
  if (x.length < 4) return x;
  if (/ies$/.test(x)) return `${x.slice(0, -3)}y`;
  if (/(oes|ches|shes|sses|xes)$/.test(x)) return x.slice(0, -2);
  if (/s$/.test(x) && !/(ss|us|is)$/.test(x)) return x.slice(0, -1);
  return x;
}

// [deutsch, Katalog-ID | null, englischer USDA-Suchbegriff | null, Zustand] – Zustand hilft roh/gegart zu unterscheiden.
const C = (de, id, en = null, state = 'unknown') => ({ de, id, en, state });
const ROH = [
  // Obst
  ['apple', C('Apfel', 'apple')], ['banana', C('Banane', 'banana')], ['orange', C('Orange', 'orange')], ['citrus fruit', C('Orange', 'orange')],
  ['mandarin', C('Mandarine', null, 'tangerines raw')], ['tangerine', C('Mandarine', null, 'tangerines raw')], ['clementine', C('Mandarine', null, 'tangerines raw')],
  ['lemon', C('Zitrone', null, 'lemons raw without peel')], ['lime', C('Limette', null, 'limes raw')], ['grapefruit', C('Grapefruit', null, 'grapefruit raw pink and red')],
  ['strawberry', C('Erdbeeren', 'strawberries')], ['blueberry', C('Heidelbeeren', 'blueberries')], ['raspberry', C('Himbeeren', 'raspberries')],
  ['blackberry', C('Brombeeren', null, 'blackberries raw')], ['berry', C('Beeren', null, 'berries raw')], ['cherry', C('Kirschen', null, 'cherries sweet raw')],
  ['grape', C('Weintrauben', 'grapes')], ['kiwi', C('Kiwi', 'kiwi')], ['kiwi fruit', C('Kiwi', 'kiwi')], ['pear', C('Birne', 'pear')], ['pineapple', C('Ananas', 'pineapple')],
  ['mango', C('Mango', 'mango')], ['watermelon', C('Wassermelone', 'watermelon')], ['melon', C('Honigmelone', null, 'melons honeydew raw')],
  ['cantaloupe', C('Cantaloupe-Melone', null, 'melons cantaloupe raw')], ['peach', C('Pfirsich', null, 'peaches raw')], ['nectarine', C('Nektarine', null, 'nectarines raw')],
  ['plum', C('Pflaume', null, 'plums raw')], ['apricot', C('Aprikose', null, 'apricots raw')], ['pomegranate', C('Granatapfel', null, 'pomegranates raw')],
  ['fig', C('Feige', null, 'figs raw')], ['coconut', C('Kokosnuss', null, 'nuts coconut meat raw')], ['papaya', C('Papaya', null, 'papayas raw')],
  ['avocado', C('Avocado', 'avocado')], ['raisin', C('Rosinen', 'raisins')],
  // Gemüse
  ['tomato', C('Tomate', 'tomato')], ['cherry tomato', C('Tomate', 'tomato')], ['cucumber', C('Salatgurke', 'cucumber')], ['carrot', C('Karotte', 'carrot')],
  ['broccoli', C('Brokkoli', 'broccoli')], ['cauliflower', C('Blumenkohl', 'cauliflower')], ['lettuce', C('Blattsalat', 'lettuce')], ['salad', C('Gemischter Salat', 'mixed_salad')],
  ['green salad', C('Gemischter Salat', 'mixed_salad')], ['spinach', C('Spinat', 'spinach')], ['onion', C('Zwiebel', 'onion')], ['garlic', C('Knoblauch', 'garlic')],
  ['mushroom', C('Champignons', 'mushrooms')], ['bell pepper', C('Paprika', 'bell_pepper')], ['pepper veggie', C('Paprika', 'bell_pepper')], ['capsicum', C('Paprika', 'bell_pepper')],
  ['chili pepper', C('Chili', null, 'peppers hot chili red raw')], ['jalapeno', C('Jalapeño', null, 'peppers jalapeno raw')],
  ['zucchini', C('Zucchini', 'zucchini')], ['courgette', C('Zucchini', 'zucchini')], ['corn', C('Mais', 'corn')], ['sweet corn', C('Mais', 'corn')], ['corn on the cob', C('Maiskolben', null, 'corn sweet yellow cooked boiled', 'cooked')],
  ['potato', C('Kartoffeln', 'potato_boiled')], ['sweet potato', C('Süßkartoffel', 'sweet_potato')], ['pumpkin', C('Kürbis', null, 'pumpkin raw')], ['squash', C('Kürbis', null, 'pumpkin raw')],
  ['eggplant', C('Aubergine', null, 'eggplant raw')], ['aubergine', C('Aubergine', null, 'eggplant raw')], ['green bean', C('Grüne Bohnen', 'green_beans')], ['pea', C('Erbsen', 'peas')],
  ['asparagus', C('Spargel', null, 'asparagus raw')], ['cabbage', C('Weißkohl', null, 'cabbage raw')], ['brussels sprout', C('Rosenkohl', null, 'brussels sprouts raw')],
  ['kale', C('Grünkohl', null, 'kale raw')], ['celery', C('Staudensellerie', null, 'celery raw')], ['radish', C('Radieschen', null, 'radishes raw')],
  ['beet', C('Rote Bete', null, 'beets raw')], ['beetroot', C('Rote Bete', null, 'beets raw')], ['artichoke', C('Artischocke', null, 'artichokes globe or french raw')],
  ['olive', C('Oliven', null, 'olives ripe canned')], ['leek', C('Lauch', null, 'leeks bulb and lower leaf portion raw')], ['sauerkraut', C('Sauerkraut', 'sauerkraut')],
  // Brot & Gebäck
  ['bread', C('Brot', 'bread_mixed')], ['loaf', C('Brot', 'bread_mixed')], ['whole wheat bread', C('Vollkornbrot', 'bread_whole')], ['toast', C('Toastbrot', 'bread_toast')],
  ['baguette', C('Baguette', null, 'bread french or vienna')], ['bread roll', C('Brötchen', 'roll_wheat')], ['bun', C('Brötchen', 'roll_wheat')], ['croissant', C('Croissant', 'croissant')],
  ['pretzel', C('Laugenbrezel', 'pretzel')], ['bagel', C('Bagel', null, 'bagels plain enriched')], ['cracker', C('Cracker', null, 'crackers standard snack type regular')],
  ['crispbread', C('Knäckebrot', 'crispbread')], ['muffin', C('Muffin', null, 'muffins blueberry commercially prepared')], ['cupcake', C('Muffin', null, 'muffins blueberry commercially prepared')],
  ['cake', C('Kuchen', null, 'cake yellow commercially prepared')], ['cheesecake', C('Käsekuchen', 'cheesecake')], ['pie', C('Obstkuchen', null, 'pie apple commercially prepared')],
  ['cookie', C('Kekse', 'biscuits')], ['biscuit', C('Kekse', 'biscuits')], ['donut', C('Donut', null, 'doughnuts yeast leavened glazed')], ['doughnut', C('Donut', null, 'doughnuts yeast leavened glazed')],
  ['waffle', C('Waffel', null, 'waffles plain prepared from recipe')], ['pancake', C('Pfannkuchen', 'pancakes')], ['crepe', C('Pfannkuchen', 'pancakes')],
  ['brownie', C('Brownie', null, 'brownies commercially prepared')], ['pastry', C('Gebäck', null, 'danish pastry fruit')],
  // Gerichte
  ['pizza', C('Pizza', 'pizza_margherita')], ['hamburger', C('Hamburger', 'hamburger')], ['burger', C('Hamburger', 'hamburger')], ['cheeseburger', C('Hamburger', 'hamburger')],
  ['sandwich', C('Sandwich', null, 'sandwich')], ['hot dog', C('Hotdog', 'wiener')], ['hotdog', C('Hotdog', 'wiener')],
  ['french fries', C('Pommes frites', 'fries')], ['fries', C('Pommes frites', 'fries')], ['potato chip', C('Kartoffelchips', 'chips')], ['crisp', C('Kartoffelchips', 'chips')],
  ['pasta', C('Nudeln (gekocht)', 'pasta_cooked')], ['spaghetti', C('Nudeln (gekocht)', 'pasta_cooked')], ['noodle', C('Nudeln (gekocht)', 'pasta_cooked')], ['macaroni', C('Nudeln (gekocht)', 'pasta_cooked')],
  ['spaghetti bolognese', C('Spaghetti Bolognese', 'spaghetti_bolognese')], ['lasagna', C('Lasagne', 'lasagne')], ['lasagne', C('Lasagne', 'lasagne')],
  ['ramen', C('Ramen', null, 'soup ramen noodle')], ['rice', C('Reis (gekocht)', 'rice_white_cooked')], ['fried rice', C('Gebratener Reis', null, 'rice fried', 'cooked')],
  ['risotto', C('Risotto', null, 'rice white cooked')], ['sushi', C('Sushi', 'sushi_maki')], ['sashimi', C('Lachs', 'salmon')],
  ['burrito', C('Burrito', null, 'burrito beef')], ['taco', C('Taco', null, 'taco')], ['nacho', C('Nachos', null, 'nachos cheese')],
  ['kebab', C('Döner', 'doener')], ['doner kebab', C('Döner', 'doener')], ['shawarma', C('Döner', 'doener')], ['gyro', C('Döner', 'doener')],
  ['falafel', C('Falafel', 'falafel')], ['hummus', C('Hummus', 'hummus')], ['curry', C('Curry', null, 'curry chicken')], ['soup', C('Suppe', null, 'soup')],
  ['stew', C('Eintopf', 'goulash')], ['goulash', C('Gulasch', 'goulash')], ['chili con carne', C('Chili con Carne', 'chili_con_carne')],
  ['dumpling', C('Teigtaschen', null, 'dumpling')], ['spring roll', C('Frühlingsrolle', null, 'egg rolls')], ['egg roll', C('Frühlingsrolle', null, 'egg rolls')],
  // Eier, Fleisch, Fisch
  ['egg', C('Ei', 'egg')], ['boiled egg', C('Ei (gekocht)', 'egg')], ['fried egg', C('Spiegelei', null, 'egg whole cooked fried', 'cooked')],
  ['scrambled egg', C('Rührei', 'scrambled_eggs')], ['omelet', C('Omelett', null, 'egg whole cooked omelet', 'cooked')], ['omelette', C('Omelett', null, 'egg whole cooked omelet', 'cooked')],
  ['bacon', C('Bacon', 'bacon')], ['sausage', C('Bratwurst', 'bratwurst')], ['bratwurst', C('Bratwurst', 'bratwurst')], ['salami', C('Salami', 'salami')], ['pepperoni', C('Salami', 'salami')],
  ['ham', C('Kochschinken', 'ham_cooked')], ['steak', C('Steak', null, 'beef steak cooked', 'cooked')], ['meat', C('Fleisch', null, 'beef cooked', 'cooked')],
  ['chicken', C('Hähnchen', 'chicken_breast_cooked')], ['chicken breast', C('Hähnchenbrust', 'chicken_breast_cooked')], ['roast chicken', C('Brathähnchen', null, 'chicken roasting meat and skin cooked roasted', 'cooked')],
  ['fried chicken', C('Hähnchen paniert', null, 'chicken fried', 'cooked')], ['chicken wing', C('Chicken Wings', null, 'chicken wing meat and skin cooked', 'cooked')],
  ['turkey', C('Pute', null, 'turkey breast meat roasted', 'cooked')], ['pork', C('Schweinefleisch', null, 'pork loin cooked', 'cooked')], ['pork chop', C('Schweinekotelett', null, 'pork loin chop cooked', 'cooked')],
  ['schnitzel', C('Schnitzel', 'pork_schnitzel')], ['cutlet', C('Schnitzel', 'pork_schnitzel')], ['meatball', C('Fleischbällchen', null, 'meatballs', 'cooked')],
  ['fish', C('Fisch', null, 'fish cooked', 'cooked')], ['salmon', C('Lachs', null, 'fish salmon atlantic farmed cooked dry heat', 'cooked')], ['tuna', C('Thunfisch', 'tuna_water')],
  ['shrimp', C('Garnelen', 'shrimp')], ['prawn', C('Garnelen', 'shrimp')], ['crab', C('Krabbe', null, 'crab cooked', 'cooked')], ['lobster', C('Hummer', null, 'lobster northern cooked', 'cooked')],
  ['oyster', C('Austern', null, 'oyster raw')], ['mussel', C('Miesmuscheln', null, 'mussel blue cooked', 'cooked')], ['clam', C('Venusmuscheln', null, 'clam cooked', 'cooked')],
  ['squid', C('Tintenfisch', null, 'squid fried', 'cooked')], ['calamari', C('Calamari', null, 'squid fried', 'cooked')], ['seafood', C('Meeresfrüchte', null, 'shrimp cooked', 'cooked')],
  ['fish finger', C('Fischstäbchen', 'fish_fingers')], ['fish stick', C('Fischstäbchen', 'fish_fingers')], ['tofu', C('Tofu', 'tofu')],
  // Milch & Süßes
  ['cheese', C('Käse', 'gouda')], ['mozzarella', C('Mozzarella', 'mozzarella')], ['feta', C('Feta', 'feta')], ['parmesan', C('Parmesan', 'parmesan')],
  ['yogurt', C('Joghurt', 'yogurt_35')], ['yoghurt', C('Joghurt', 'yogurt_35')], ['milk', C('Milch', 'milk_35')], ['ice cream', C('Eis', 'ice_cream')], ['gelato', C('Eis', 'ice_cream')],
  ['butter', C('Butter', 'butter')], ['whipped cream', C('Schlagsahne', 'cream')], ['chocolate', C('Schokolade', 'milk_chocolate')], ['candy', C('Fruchtgummi', 'gummy_candy')],
  ['gummy bear', C('Fruchtgummi', 'gummy_candy')], ['honey', C('Honig', 'honey')], ['jam', C('Marmelade', 'jam')], ['pudding', C('Pudding', null, 'puddings vanilla ready to eat')],
  // Frühstück, Nüsse, Hülsenfrüchte
  ['cereal', C('Müsli', 'muesli')], ['muesli', C('Müsli', 'muesli')], ['granola', C('Knuspermüsli', 'granola')], ['oatmeal', C('Haferflocken', 'oats')], ['porridge', C('Haferflocken', 'oats')],
  ['nut', C('Nüsse', null, 'nuts mixed nuts dry roasted')], ['almond', C('Mandeln', 'almonds')], ['walnut', C('Walnüsse', 'walnuts')], ['peanut', C('Erdnüsse', 'peanuts')],
  ['cashew', C('Cashewkerne', 'cashews')], ['hazelnut', C('Haselnüsse', 'hazelnuts')], ['pistachio', C('Pistazien', null, 'nuts pistachio nuts dry roasted')],
  ['peanut butter', C('Erdnussbutter', 'peanut_butter')], ['bean', C('Bohnen', 'kidney_beans')], ['lentil', C('Linsen', 'lentils_cooked')], ['chickpea', C('Kichererbsen', 'chickpeas')],
  ['popcorn', C('Popcorn', null, 'snacks popcorn air popped')], ['granola bar', C('Müsliriegel', 'cereal_bar')], ['energy bar', C('Müsliriegel', 'cereal_bar')],
  ['ketchup', C('Ketchup', 'ketchup')], ['mayonnaise', C('Mayonnaise', 'mayonnaise')], ['mustard', C('Senf', 'mustard')],
  // Getränke
  ['coffee', C('Kaffee', 'coffee')], ['espresso', C('Kaffee', 'coffee')], ['cappuccino', C('Cappuccino', 'cappuccino')], ['latte', C('Cappuccino', 'cappuccino')],
  ['tea', C('Tee', 'tea')], ['beer', C('Bier', 'beer')], ['wine', C('Rotwein', 'wine_red')], ['red wine', C('Rotwein', 'wine_red')], ['white wine', C('Weißwein', 'wine_white')],
  ['juice', C('Orangensaft', 'orange_juice')], ['orange juice', C('Orangensaft', 'orange_juice')], ['apple juice', C('Apfelsaft', 'apple_juice')],
  ['soda', C('Cola', 'cola')], ['soft drink', C('Cola', 'cola')], ['cola', C('Cola', 'cola')], ['hot chocolate', C('Kakao', 'cocoa_milk')], ['cocoa', C('Kakao', 'cocoa_milk')],
  ['smoothie', C('Smoothie', null, 'smoothie fruit')], ['milkshake', C('Milchshake', null, 'milk shakes thick vanilla')]
];
/** Vision-Bezeichnung (normalisiert) → Ziel. */
export const VISION_ESSEN = new Map(ROH.map(([k, v]) => [labelNorm(k), v]));
/** Sammelbegriffe: zeigen „Essen erkannt“, werden aber nie vorgeschlagen. Wert = Suchhinweis. */
export const VISION_SAMMEL = new Map([
  ['food', ''], ['dish', ''], ['meal', ''], ['cuisine', ''], ['ingredient', ''], ['produce', 'Obst'], ['fruit', 'Obst'], ['vegetable', 'Gemüse'],
  ['dessert', 'Dessert'], ['baked good', 'Gebäck'], ['baked goods', 'Gebäck'], ['snack', ''], ['beverage', ''], ['drink', ''], ['breakfast', ''], ['lunch', ''], ['dinner', ''], ['fast food', '']
].map(([k, v]) => [labelNorm(k), v]));

/**
 * Vision-Labels → Vorschläge.
 * labels: [{id, conf}] (wie StrivonNative.essenErkennen sie liefert). Ergebnis:
 * { vorschlaege:[{label, conf, de, id, en, state}] (≤ max, nach conf), hinweise:[{label, conf, de}], essen:boolean, suchbegriff }
 */
export function essenVorschlaege(labels, { max = 5, min = 0.05 } = {}) {
  const liste = (Array.isArray(labels) ? labels : [])
    .map(l => ({ label: labelNorm(l?.id ?? l?.identifier ?? l?.label), conf: Number(l?.conf ?? l?.confidence) }))
    .filter(l => l.label && Number.isFinite(l.conf) && l.conf > 0)
    .sort((a, b) => b.conf - a.conf);
  const vorschlaege = [], hinweise = [], schon = new Set();
  for (const l of liste) {
    if (VISION_SAMMEL.has(l.label)) { if (l.conf >= min) hinweise.push({ label: l.label, conf: l.conf, de: VISION_SAMMEL.get(l.label) }); continue; }
    const z = VISION_ESSEN.get(l.label);
    if (!z || l.conf < min) continue;
    const key = z.id || z.de;
    if (schon.has(key)) continue;
    schon.add(key);
    if (vorschlaege.length < max) vorschlaege.push({ label: l.label, conf: l.conf, ...z });
  }
  const suchbegriff = vorschlaege[0]?.de || hinweise.find(h => h.de)?.de || '';
  return { vorschlaege, hinweise, essen: vorschlaege.length > 0 || hinweise.length > 0, suchbegriff };
}

// ------------------------------------------------------------------ 2) Nährwerttabelle
export const NW_KEYS = ['kcal', 'fat', 'satfat', 'carbs', 'sugar', 'fiber', 'protein', 'salt'];
const KJ_PRO_KCAL = 4.184;
const NAME = { kcal: 'Energie', fat: 'Fett', satfat: 'Gesättigte Fettsäuren', carbs: 'Kohlenhydrate', sugar: 'Zucker', fiber: 'Ballaststoffe', protein: 'Eiweiß', salt: 'Salz' };
const MAX = { kcal: 900, fat: 100, satfat: 100, carbs: 100, sugar: 100, fiber: 100, protein: 100, salt: 100 };

/** Zeilentext → Nährstoff (oder 'ignore' für Werte, die nicht gebraucht werden, aber nichts anderes sind). */
function nutrientOf(t) {
  const s = t.toLowerCase();
  if (/ungesätt|ungesaett|unsaturat|einfach|mehrfach|trans|cholesterin|cholesterol|stärke|staerke|starch|polyol|mehrwertige|alkohole|vitamin|calcium|kalzium|eisen|iron|kalium|potassium|magnesium|added|zugesetzt|includes/.test(s)) return 'ignore';
  if (/gesätt|gesaett|gesatt|saturate|ges\.\s*fett/.test(s)) return 'satfat';
  if (/brennwert|energie|energy|énergie|kalorien|calories|\bkj\b|\bkcal\b/.test(s)) return 'kcal';
  if (/zucker|sugar/.test(s)) return 'sugar';
  if (/ballaststoff|fibre|fiber/.test(s)) return 'fiber';
  if (/eiwei|protein/.test(s)) return 'protein';
  if (/kohlenhydrat|carbohydrate|\bcarbs\b/.test(s)) return 'carbs';
  if (/natrium|sodium/.test(s)) return 'sodium';
  if (/salz|\bsalt\b/.test(s)) return 'salt';
  if (/\bfett|\bfat\b|lipide|fettsäuren|fatty acids/.test(s)) return /fettsäuren|fettsaeuren|fatty acids/.test(s) ? 'fattyacids' : 'fat';
  return null;
}

const NUM_RE = /(<|≤|<=|ca\.?|~)?\s*(\d+(?:[.,]\d+)?)\s*(kj|kcal|mg|µg|mcg|g|ml|%)?(?![a-zäöüß])/gi;
/** Zahlen eines Textstücks mit geschätzter x-Mitte (Box anteilig nach Zeichenposition). */
function zahlenIn(o) {
  let text = String(o.text || '')
    .replace(/(\d)[oO](?=\b|[,.\s])/g, '$10').replace(/\b[oO](?=[,.]\d)/g, '0') // OCR: O statt 0
    .replace(/(\d{1,2})[ .'](\d{3})\s*(kj|kcal)/gi, '$1$2 $3') // 1 520 kJ / 1.520 kJ
    .replace(/(?:pro|je|per|\/)\s*100\s*(g|ml)\b/gi, m => ' '.repeat(m.length)) // Kopf „pro 100 g“
    .replace(/\(\s*\d+(?:[.,]\d+)?\s*(g|ml)\s*\)/gi, m => ' '.repeat(m.length)); // „Portion (30 g)“
  const out = [];
  for (const m of text.matchAll(NUM_RE)) {
    const v = Number(m[2].replace(',', '.'));
    if (!Number.isFinite(v)) continue;
    const mid = (m.index + m[0].length / 2) / Math.max(1, text.length);
    out.push({ v, unit: (m[3] || '').toLowerCase().replace('mcg', 'µg'), lt: !!m[1] && /<|≤/.test(m[1]), x: (o.x ?? 0) + (o.w ?? 1) * mid, conf: Number(o.conf ?? 1) });
  }
  const label = text.replace(NUM_RE, ' ').replace(/\s+/g, ' ').trim();
  // Etikett und Zahlen in einem Textstück („Fat 17g 6.0g“): Spalte nach Reihenfolge statt nach Position wählen
  if (/[a-zäöü]{3,}/i.test(label)) for (const t of out) t.inline = true;
  return { out, label };
}

/** Beobachtungen zu Tabellenzeilen gruppieren (gleiche Höhe), jede Zeile von links nach rechts. */
function zeilenBilden(zeilen) {
  const obs = (Array.isArray(zeilen) ? zeilen : []).filter(z => z && String(z.text || '').trim())
    .map((z, i) => ({ ...z, x: num(z.x, 0), y: num(z.y, i * 0.04), w: num(z.w, 1), h: num(z.h, 0.03), conf: num(z.conf, 1) }))
    .map(z => ({ ...z, cy: z.y + z.h / 2 }))
    .sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const o of obs) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(o.cy - r.cy) < 0.55 * Math.min(o.h, r.h)) { r.items.push(o); r.cy = (r.cy * (r.items.length - 1) + o.cy) / r.items.length; r.h = Math.max(r.h, o.h); }
    else rows.push({ cy: o.cy, h: o.h, items: [o] });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows;
}
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Spalten aus dem Tabellenkopf: x-Mitte von „100 g/ml“ und von „Portion“. */
function kopf(rows) {
  let x100 = null, xPortion = null, einheit = 'g';
  for (const r of rows) for (const o of r.items) {
    const t = String(o.text);
    const m = t.match(/100\s*(g|ml)\b/i);
    if (m && x100 == null) { x100 = o.x + o.w * ((m.index + m[0].length / 2) / t.length); einheit = m[1].toLowerCase(); }
    const p = t.match(/portion|serving|riegel|stück|stueck|scheibe|per bar|per pack/i);
    if (p && xPortion == null && !/größe|groesse|size/i.test(t.slice(0, p.index + 12)) ) xPortion = o.x + o.w * ((p.index + p[0].length / 2) / t.length);
  }
  // Reihenfolge der Spalten: steht „Portion“ links von „100 g“, ist 100 g die zweite Zahl
  const ord100 = x100 != null && xPortion != null && xPortion < x100 ? 1 : 0;
  return { x100, xPortion, einheit, ord100 };
}

/** Portionsgröße in g/ml aus dem ganzen Text („Portion (30 g)“, „Serving size 2/3 cup (55g)“, „1 Riegel = 35 g“). */
export function portionLesen(text) {
  const t = String(text || '');
  const res = [
    /(?:portion|serving|riegel|stück|stueck|scheibe|per bar|per pack)[^()\n]{0,40}\(\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\s*\)/i,
    /(?:portion(?:sgr(?:ö|oe)(?:ß|ss)e)?|serving size|serving|riegel|stück|stueck|scheibe)\s*(?:[:=à]|von|of|ca\.?)?\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i,
    /(\d+(?:[.,]\d+)?)\s*(g|ml)\s*=\s*(?:1\s*)?(?:portion|serving)/i
  ];
  for (const re of res) {
    const m = t.match(re);
    if (m) { const v = Number(m[1].replace(',', '.')); if (v >= 1 && v <= 1000) return v; }
  }
  return null;
}

/**
 * Nährwerttabelle aus der Texterkennung lesen.
 * zeilen: [{text, conf, x, y, w, h}] → { je100:{kcal,fat,satfat,carbs,sugar,fiber,protein,salt}, portion_g, sicher:[…], kleiner:[…], einheit, basis, hinweise:[…] }
 */
export function naehrwerteLesen(zeilen) {
  const rows = zeilenBilden(zeilen);
  const all = rows.map(r => r.items.map(o => o.text).join(' ')).join('\n');
  const { x100, xPortion, einheit, ord100 } = kopf(rows);
  const usStyle = /nutrition facts|serving size|amount per serving/i.test(all) && x100 == null;
  const portion_g = portionLesen(all);
  const hinweise = [];

  // 1) Zeilen → {key, tokens[]}; Zeilen ohne Zahlen geben ihr Etikett an die nächste Zeile weiter („davon gesättigte“ / „Fettsäuren 2,0 g“).
  const found = {}; // key → [{tokens, conf}]
  let pending = null, prefix = '', lastKey = null;
  for (const r of rows) {
    const toks = [], labelParts = [];
    for (const o of r.items) { const z = zahlenIn(o); toks.push(...z.out); if (z.label) labelParts.push(z.label); }
    const own = labelParts.join(' ');
    let label = own, key = nutrientOf(own);
    // „Kohlenhy-“ / „drate 59 g“: Zeilenrest davor nur nutzen, wenn die Zeile allein kein Etikett hat
    if (!key && prefix) { label = `${prefix} ${own}`.replace(/([a-zäöü])-\s+([a-zäöü])/gi, '$1$2').trim(); key = nutrientOf(label); }
    const vals = toks.filter(t => t.unit !== '%');
    if (!vals.length) {
      if (key && key !== 'ignore' && key !== 'fattyacids') { pending = key; prefix = ''; }
      else if (key === 'fattyacids' && pending) { /* „gesättigte“ + „Fettsäuren“: bleibt pending */ }
      else if (!key && /[a-zäöü]{3,}/i.test(label) && label.length < 30 && !/nährwert|nutrition|durchschnitt|average|typical|angaben|pro |per |je /i.test(label)) prefix = label;
      else prefix = '';
      continue;
    }
    prefix = '';
    if (key === 'fattyacids') key = pending && pending !== 'kcal' ? pending : 'satfat';
    if (!key) {
      // Zeile nur mit Zahlen: gehört zum offenen Etikett oder – mit kcal/kJ – zur Energie davor
      if (pending) key = pending;
      else if (lastKey === 'kcal' && vals.every(t => t.unit === 'kcal' || t.unit === 'kj')) key = 'kcal';
      else { lastKey = null; continue; }
    }
    pending = null;
    if (key === 'ignore') { lastKey = null; continue; }
    (found[key] ||= []).push({ toks: vals, label });
    lastKey = key;
  }

  const pick = list => {
    if (!list.length) return null;
    if (x100 == null) return list[0];
    if (list.every(t => t.inline)) return list[ord100] ?? null;
    const t = list.reduce((a, b) => (Math.abs(b.x - x100) < Math.abs(a.x - x100) ? b : a));
    // nur die Portionsspalte gelesen? Dann lieber leer lassen als den falschen Wert nehmen
    if (xPortion != null && Math.abs(t.x - xPortion) < Math.abs(t.x - x100)) return null;
    return t;
  };
  const je100 = Object.fromEntries(NW_KEYS.map(k => [k, null]));
  const sicher = new Set(), kleiner = new Set();
  const setze = (k, t, faktor = 1) => {
    if (!t) return;
    let v = t.v * faktor;
    if (usStyle) { if (!portion_g) return; v = v * 100 / portion_g; }
    v = k === 'kcal' || v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100; // Salz braucht zwei Nachkommastellen
    if (!(v >= 0) || v > MAX[k]) { hinweise.push(`${NAME[k]}: ${String(t.v).replace('.', ',')} je 100 g ist unplausibel und wurde nicht übernommen.`); return; }
    je100[k] = v;
    if (t.conf >= 0.5) sicher.add(k);
    if (t.lt) kleiner.add(k);
  };

  // 2) Energie: kcal direkt, sonst aus kJ; beide da → gegenprüfen
  const en = (found.kcal || []).flatMap(f => {
    const ts = f.toks;
    if (ts.some(t => t.unit === 'kj' || t.unit === 'kcal')) return ts.filter(t => t.unit === 'kj' || t.unit === 'kcal');
    // Einheiten nur im Etikett („Brennwert kJ/kcal 1520/362“, „Calories 230“)
    const l = f.label.toLowerCase(), iKj = l.indexOf('kj'), iKc = l.search(/kcal|calories|kalorien/);
    if (iKj >= 0 && iKc >= 0) return ts.map((t, i) => ({ ...t, unit: (i % 2 === 0) === (iKj < iKc) ? 'kj' : 'kcal' }));
    return ts.map(t => ({ ...t, unit: iKj >= 0 ? 'kj' : 'kcal' }));
  });
  const kc = pick(en.filter(t => t.unit === 'kcal')), kj = pick(en.filter(t => t.unit === 'kj'));
  if (kc) {
    setze('kcal', kc);
    if (kj && je100.kcal != null && Math.abs(kj.v / KJ_PRO_KCAL - kc.v) > Math.max(8, kc.v * 0.06)) { sicher.delete('kcal'); hinweise.push('kJ und kcal passen nicht zusammen – bitte Energie prüfen.'); }
  } else if (kj) setze('kcal', kj, 1 / KJ_PRO_KCAL);

  // 3) Makros: Gramm (ohne Einheit = g); Natrium in mg/g → Salz (× 2,5)
  for (const k of ['fat', 'satfat', 'carbs', 'sugar', 'fiber', 'protein', 'salt']) {
    const ts = (found[k] || []).flatMap(f => f.toks).filter(t => t.unit === 'g' || t.unit === '' || (k === 'salt' && t.unit === 'mg'));
    const t = pick(ts);
    if (t) setze(k, t, t.unit === 'mg' ? 0.001 : 1);
  }
  if (je100.salt == null && found.sodium) {
    const t = pick(found.sodium.flatMap(f => f.toks).filter(x => x.unit === 'mg' || x.unit === 'g' || x.unit === ''));
    if (t) { setze('salt', t, (t.unit === 'g' ? 1 : 0.001) * 2.5); sicher.delete('salt'); hinweise.push('Salz aus Natrium berechnet (× 2,5).'); }
  }

  // 4) Plausibilität untereinander
  if (je100.satfat != null && je100.fat != null && je100.satfat > je100.fat + 0.05) { sicher.delete('satfat'); hinweise.push('Gesättigte Fettsäuren größer als Fett – bitte prüfen.'); }
  if (je100.sugar != null && je100.carbs != null && je100.sugar > je100.carbs + 0.05) { sicher.delete('sugar'); hinweise.push('Zucker größer als Kohlenhydrate – bitte prüfen.'); }
  const summe = ['fat', 'carbs', 'protein', 'fiber', 'salt'].reduce((a, k) => a + (je100[k] || 0), 0);
  if (summe > 105) { for (const k of ['fat', 'carbs', 'protein', 'fiber', 'salt']) sicher.delete(k); hinweise.push('Zusammen über 100 g je 100 g – Spalte prüfen.'); }
  if (je100.kcal != null && je100.fat != null && je100.carbs != null && je100.protein != null && je100.kcal > 40) {
    const est = 9 * je100.fat + 4 * je100.carbs + 4 * je100.protein + 2 * (je100.fiber || 0);
    if (Math.abs(est - je100.kcal) / je100.kcal > 0.25) { sicher.delete('kcal'); hinweise.push('Energie passt nicht zu Fett, Kohlenhydraten und Eiweiß – bitte prüfen.'); }
  }
  if (usStyle) hinweise.push(portion_g ? `Tabelle pro Portion (${portion_g} g) – auf 100 g umgerechnet.` : 'Tabelle nur pro Portion, Portionsgröße nicht lesbar – bitte Werte je 100 g eintragen.');
  if (!usStyle && xPortion != null && x100 == null) hinweise.push('Spalte „pro 100 g“ nicht gefunden – bitte prüfen.');

  return { je100, portion_g, sicher: NW_KEYS.filter(k => sicher.has(k) && je100[k] != null), kleiner: NW_KEYS.filter(k => kleiner.has(k) && je100[k] != null), einheit, basis: usStyle ? 'portion' : '100g', hinweise };
}
