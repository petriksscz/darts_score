/**
 * Převod české řeči (výstup rozpoznávače) na číslo 0–999.
 *
 * Podporuje:
 *  - číslice od rozpoznávače: "65", "140"
 *  - slovní tvary: "šedesát pět", "sto čtyřicet", "sto osmdesát"
 *  - inverzní tvary: "pětašedesát", "pět a šedesát", "sto pětačtyřicet"
 *  - smíšené: "sto 40"
 * Odmítá vše, co není čisté číslo (vrací null) – kvůli bezpečnosti zápisu.
 */

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const UNITS: Record<string, number> = {
  nula: 0,
  jedna: 1,
  jeden: 1,
  jedno: 1,
  jednu: 1,
  dva: 2,
  dve: 2,
  tri: 3,
  ctyri: 4,
  pet: 5,
  sest: 6,
  sedm: 7,
  osm: 8,
  devet: 9,
};

const TEENS: Record<string, number> = {
  deset: 10,
  jedenact: 11,
  dvanact: 12,
  trinact: 13,
  ctrnact: 14,
  patnact: 15,
  sestnact: 16,
  sedmnact: 17,
  osmnact: 18,
  devatenact: 19,
};

const TENS: Record<string, number> = {
  dvacet: 20,
  tricet: 30,
  ctyricet: 40,
  padesat: 50,
  sedesat: 60,
  sedmdesat: 70,
  osmdesat: 80,
  devadesat: 90,
};

const HUNDREDS: Record<string, number> = { sto: 100, dveste: 200, tristo: 300 };

/** Jednotky použitelné v inverzním tvaru "pětašedesát". */
const INVERTED_UNITS: Record<string, number> = {
  jedna: 1,
  dva: 2,
  tri: 3,
  ctyri: 4,
  pet: 5,
  sest: 6,
  sedm: 7,
  osm: 8,
  devet: 9,
};

type Slot = 100 | 10 | 1;
interface Part {
  value: number;
  /** Nejvyšší řád, který část obsazuje. */
  slot: Slot;
  /** Nejnižší obsazený řád (po něm může přijít jen menší). */
  low: Slot | 0;
}

function inverted(word: string): number | null {
  for (const [u, uv] of Object.entries(INVERTED_UNITS)) {
    // "pět|a|šedesát"; u "jedna" už spojku obsahuje: "jedna|dvacet"
    const prefixes = u.endsWith('a') ? [u + 'a', u] : [u + 'a'];
    for (const pre of prefixes) {
      if (!word.startsWith(pre)) continue;
      const t = TENS[word.slice(pre.length)];
      if (t !== undefined) return t + uv;
    }
  }
  return null;
}

function digitsPart(n: number): Part {
  if (n >= 100) return { value: n, slot: 100, low: n % 100 === 0 ? 100 : n % 10 === 0 ? 10 : 0 };
  if (n >= 10) return { value: n, slot: 10, low: n % 10 === 0 ? 10 : 0 };
  return { value: n, slot: 1, low: 0 };
}

/** Jedno slovo → část čísla (může vrátit více částí u slepených tvarů "stoosmdesat"). */
function wordToParts(word: string): Part[] | null {
  if (/^\d+$/.test(word)) return [digitsPart(parseInt(word, 10))];
  if (word in UNITS) return [{ value: UNITS[word], slot: 1, low: 0 }];
  if (word in TEENS) return [{ value: TEENS[word], slot: 10, low: 0 }];
  if (word in TENS) return [{ value: TENS[word], slot: 10, low: 10 }];
  if (word in HUNDREDS) return [{ value: HUNDREDS[word], slot: 100, low: 100 }];
  const inv = inverted(word);
  if (inv !== null) return [{ value: inv, slot: 10, low: 0 }];
  // Slepené "stoosmdesat", "stopetadvacet"
  for (const [h, hv] of Object.entries(HUNDREDS)) {
    if (word.startsWith(h) && word.length > h.length) {
      const rest = wordToParts(word.slice(h.length));
      if (rest && rest.every((p) => p.slot < 100)) return [{ value: hv, slot: 100, low: 100 }, ...rest];
    }
  }
  // Slepené "sedesatpet"
  for (const [t, tv] of Object.entries(TENS)) {
    if (word.startsWith(t) && word.length > t.length) {
      const u = UNITS[word.slice(t.length)];
      if (u !== undefined && u > 0) return [{ value: tv + u, slot: 10, low: 0 }];
    }
  }
  return null;
}

/**
 * Převede posloupnost slov na číslo. Všechna slova musí být číselná
 * (případně spojka "a" v inverzním tvaru), jinak vrací null.
 */
export function parseCzechNumberTokens(tokens: string[]): number | null {
  if (tokens.length === 0) return null;
  const parts: Part[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    // "pět a šedesát"
    if (w === 'a') {
      const prev = parts[parts.length - 1];
      const next = tokens[i + 1];
      if (!prev || prev.slot !== 1 || prev.value === 0 || !next || !(next in TENS)) return null;
      parts[parts.length - 1] = { value: TENS[next] + prev.value, slot: 10, low: 0 };
      i++;
      continue;
    }
    const p = wordToParts(w);
    if (!p) return null;
    parts.push(...p);
  }

  let total = 0;
  let allowedBelow: number = Infinity; // další část musí mít slot < allowedBelow
  for (const p of parts) {
    if (p.slot >= allowedBelow) return null;
    // samotná nula smí být jen jako celé číslo
    if (p.value === 0 && parts.length > 1) return null;
    total += p.value;
    allowedBelow = p.low === 0 ? 1 : p.low;
  }
  return total;
}

export function parseCzechNumber(text: string): number | null {
  const tokens = normalize(text).split(' ').filter(Boolean);
  return parseCzechNumberTokens(tokens);
}
