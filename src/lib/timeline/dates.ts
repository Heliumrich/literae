/** A position on the axis, never a replacement for the catalogue's own date. */
export function datePosition(value: unknown): number | null {
  const text = String(value ?? '').normalize('NFKC').toLowerCase()
    .split(/[;(]/, 1)[0].trim();
  const years = [...text.matchAll(/\b(\d{3,4})\b/g)].map(match => Number(match[1]));
  if (years.length > 1) return midpoint(years[0], years.at(-1)!);
  if (years.length) {
    if (/années/.test(text)) return years[0] + Math.round(9 * fraction(text));
    return years[0];
  }

  if (!text.includes('siècle')) return null;
  const centuries = [...text.matchAll(/\b([xiv]+)(?:e|ème|er)\b/g)]
    .map(match => romanCenturies.indexOf(match[1]));
  if (!centuries.length || centuries.some(n => n <= 0)) return null;
  const first = (centuries[0] - 1) * 100;
  if (centuries.length > 1) return midpoint(first, centuries.at(-1)! * 100);
  return first + Math.round(100 * fraction(text));
}

const romanCenturies = ' i ii iii iv v vi vii viii ix x xi xii xiii xiv xv xvi xvii xviii xix xx xxi'.split(' ');

function fraction(text: string) {
  if (/premier quart/.test(text)) return 0.125;
  if (/deuxième quart|second quart/.test(text)) return 0.375;
  if (/troisième quart/.test(text)) return 0.625;
  if (/dernier quart|quatrième quart/.test(text)) return 0.875;
  if (/première moitié/.test(text)) return 0.25;
  if (/seconde moitié|deuxième moitié/.test(text)) return 0.75;
  if (/début/.test(text)) return 0.15;
  if (/fin/.test(text)) return 0.85;
  return 0.5;
}

function midpoint(a: number, b: number) {
  return Math.round((a + b) / 2);
}

export function artistPosition(birth: unknown, death: unknown, works: number[]) {
  const start = datePosition(birth);
  const end = datePosition(death);
  const life = [birth || '?', death || '?'].join(' – ');
  if (start && end) return { year: midpoint(start, end), date: life, life: [start, end] as [number, number] };
  if (start || end) return { year: start ?? end, date: start ? 'Naissance · ' + birth : 'Décès · ' + death };
  if (!works.length) return { year: null, date: 'Dates inconnues' };
  const first = Math.min(...works);
  const last = Math.max(...works);
  return {
    year: midpoint(first, last),
    date: 'D’après les œuvres datées · ' + (first === last ? first : first + '–' + last),
  };
}
