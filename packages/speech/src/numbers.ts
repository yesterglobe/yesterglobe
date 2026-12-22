/** Numbers as people say them. Voices disagree about figures, so they only ever get words. */

const DE_SMALL =
  'null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn'.split(
    ' ',
  );
const DE_TENS = '  zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig'.split(' ');

function deBelowThousand(n: number): string {
  if (n >= 100) {
    const rest = n % 100;
    const hundreds = Math.floor(n / 100);
    return `${hundreds === 1 ? 'ein' : DE_SMALL[hundreds]}hundert${rest ? deBelowThousand(rest) : ''}`;
  }
  if (n < 20) return DE_SMALL[n] ?? '';
  const one = n % 10;
  const tens = DE_TENS[Math.floor(n / 10)] ?? '';
  return one ? `${one === 1 ? 'ein' : DE_SMALL[one]}und${tens}` : tens;
}

function deCardinal(n: number): string {
  if (n < 1000) return deBelowThousand(n);
  if (n < 1e6) {
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    // "eintausend", "einundzwanzigtausend", but "hunderteinstausend" loses its s as well.
    const head = deBelowThousand(thousands).replace(/eins$/, 'ein');
    return `${head}tausend${rest ? deBelowThousand(rest) : ''}`;
  }
  const millions = Math.floor(n / 1e6);
  const rest = n % 1e6;
  const head = millions === 1 ? 'eine Million' : `${deCardinal(millions)} Millionen`;
  return rest ? `${head} ${deCardinal(rest)}` : head;
}

/** The stem of an ordinal: "zehnt", "zwanzigst". The caller adds the ending. */
function deOrdinal(n: number): string {
  const irregular: Record<number, string> = { 1: 'erst', 3: 'dritt', 7: 'siebt', 8: 'acht' };
  const last = n % 100;
  if (last < 20 && irregular[last]) return (n > 100 ? deCardinal(n - last) : '') + irregular[last];
  return `${deCardinal(n)}${last > 0 && last < 20 ? 't' : 'st'}`;
}

function deYear(n: number): string {
  if (n < 1100 || n >= 2000) return deCardinal(n);
  const rest = n % 100;
  return `${deBelowThousand(Math.floor(n / 100))}hundert${rest ? deBelowThousand(rest) : ''}`;
}

const EN_SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const EN_TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

function enBelowHundred(n: number): string {
  if (n < 20) return EN_SMALL[n] ?? '';
  const one = n % 10;
  return `${EN_TENS[Math.floor(n / 10)]}${one ? `-${EN_SMALL[one]}` : ''}`;
}

function enCardinal(n: number): string {
  if (n < 100) return enBelowHundred(n);
  if (n < 1000) {
    const rest = n % 100;
    return `${EN_SMALL[Math.floor(n / 100)]} hundred${rest ? ` and ${enBelowHundred(rest)}` : ''}`;
  }
  const [unit, name] = n < 1e6 ? [1000, 'thousand'] : [1e6, 'million'];
  const rest = n % unit;
  const tail =
    rest === 0 ? '' : rest < 100 ? ` and ${enBelowHundred(rest)}` : ` ${enCardinal(rest)}`;
  return `${enCardinal(Math.floor(n / unit))} ${name}${tail}`;
}

function enOrdinal(n: number): string {
  const irregular: Record<string, string> = {
    one: 'first',
    two: 'second',
    three: 'third',
    five: 'fifth',
    eight: 'eighth',
    nine: 'ninth',
    twelve: 'twelfth',
  };
  return enCardinal(n).replace(/[a-z]+$/, (word) => {
    if (irregular[word]) return irregular[word];
    return word.endsWith('y') ? `${word.slice(0, -1)}ieth` : `${word}th`;
  });
}

function enYear(n: number): string {
  if (n < 100 || (n >= 1000 && n < 1100) || (n >= 2000 && n < 2010)) return enCardinal(n);
  const rest = n % 100;
  const century = enBelowHundred(Math.floor(n / 100));
  if (rest === 0) return `${century} hundred`;
  return `${century} ${rest < 10 ? 'oh ' : ''}${enBelowHundred(rest)}`;
}

export const german = { cardinal: deCardinal, ordinal: deOrdinal, year: deYear };
export const english = { cardinal: enCardinal, ordinal: enOrdinal, year: enYear };
/** The figures after a decimal point, one by one. */
export const digits = (text: string, names: { cardinal: (n: number) => string }) =>
  [...text].map((d) => names.cardinal(Number(d))).join(' ');
