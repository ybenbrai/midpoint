import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROUNDS, TIERS, allMissions } from '@engine';
import { TIPS } from '@/game/coach';
import { EMOTES } from '@/game/emotes';
import { PIECES } from '@/lib/pieces';

/** Every text the game can show: those written inside t(...) and the ones kept in lists. */
function texts() {
  const found = new Set<string>();
  const read = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${f.name}`;
      if (f.isDirectory()) { if (!/src\/(admin|lang)/.test(path)) read(path); continue; }
      const code = readFileSync(path, 'utf8');
      for (const [, text] of code.matchAll(/\b(?:t|say|rich)\(\s*'((?:[^'\\]|\\.)*)'/g)) found.add(text!.replaceAll("\\'", "'"));
    }
  };
  read('src');
  // Messages from the server, and those chosen by a condition before being translated.
  for (const [file, pattern] of [
    ['supabase/functions/_shared/service.ts', /UserError\((?:[a-zA-Z]+ \? )?'((?:[^'\\]|\\.)*)'(?: : '((?:[^'\\]|\\.)*)')?/g],
    ['supabase/functions/_shared/serve.ts', /error: '((?:[^'\\]|\\.)*)'/g],
    ['supabase/functions/_shared/engine/rules.ts', /IllegalMove\('((?:[^'\\]|\\.)*)'/g],
    ['src/lib/backend.ts', /\|\| '((?:[^'\\]|\\.)*)'\)/g],
    ['src/lib/backend.ts', /^  [a-z_]+: '((?:[^'\\]|\\.)*)',$/gm],
    ['src/screens/Account.tsx', /(?:register|login|forgot): '([^']*)'/g],
    ['src/screens/Legal.tsx', /(?:privacy|terms): '([^']*)'/g],
    ['src/screens/Home.tsx', /name: '([^']*)'/g], ['src/screens/Home.tsx', /<Item [^>]*? name="([^"]*)"/g],
    ['src/screens/Profile.tsx', /\['([^']*)', /g], ['src/screens/Tournament.tsx', /\['([^']*)', /g],
    ['src/store/profile.ts', /name: '([^']*)', goal/g], ['src/store/profile.ts', /goal: '([^']*)'/g], ['src/ui/Card.tsx', /\{ name: '([^']*)', color/g],
    ['src/game/unlocks.ts', /'(\{0\} [a-z]+)'/g], ['src/screens/Settings.tsx', /name: '([^']*)'/g],
  ] as [string, RegExp][])
    for (const [, a, b] of readFileSync(file, 'utf8').matchAll(pattern)) for (const x of [a, b]) if (x) found.add(x.replaceAll("\\'", "'"));
  for (const x of [...ROUNDS, ...TIERS.map((x) => x.name), ...allMissions.map((m) => m.text), ...Object.values(TIPS), ...EMOTES, ...PIECES.map((p) => p.mood), 'easy', 'medium', 'hard', 'The House ({0})']) found.add(x);
  // Only seen in builds without a server, or by someone tampering with requests.
  return [...found].filter((x) => !/^Unknown |online build of the game|^This build has no server|not set up in this build/.test(x)).sort();
}
const all = texts();
const slots = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();

it('finds the texts', () => {
  expect(all.length).toBeGreaterThan(300);
  if (process.env.LIST) console.log(all.join('\n'));
});
describe.each(['fr', 'ar', 'es', 'de', 'pt'])('%s', async (id) => {
  const words: Record<string, string> = (await import(`../src/lang/${id}.ts`)).default;
  it('has every text, and nothing left over', () => {
    expect(all.filter((k) => !words[k])).toEqual([]);
    expect(Object.keys(words).filter((k) => !all.includes(k))).toEqual([]);
  });
  it('keeps every {number} in place', () => expect(all.filter((k) => words[k] && slots(k) !== slots(words[k]!))).toEqual([]));
});
