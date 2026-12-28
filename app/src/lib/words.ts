import type { Check } from './types';

export type Tone = 'FLEX' | 'FUNNY' | 'CURIOUS';
export const TONES: Tone[] = ['FLEX', 'FUNNY', 'CURIOUS'];
type Mood = 'fast' | 'slow' | 'down';
type Facts = Pick<Check, 'ok' | 'score' | 'ms' | 'host' | 'status'>;

export const moodOf = (c: Pick<Check, 'ok' | 'score'>): Mood => (!c.ok ? 'down' : c.score >= 75 ? 'fast' : 'slow');

/** Lean of the slab in degrees: straight when fast, up to 28 when slow, flat when down. */
export const leanOf = (c: Pick<Check, 'ok' | 'score'>) => (c.ok ? Math.round(((100 - c.score) / 100) * 28) : 90);

export const headlineOf = (c: Pick<Check, 'ok' | 'score'>) =>
  ({ fast: 'Standing tall.', slow: 'Up, but leaning.', down: 'Flat on its face.' })[moodOf(c)];

const LINES: Record<Mood, Record<Tone, string[]>> = {
  fast: {
    FLEX: ['{host} answers in {ms} ms. Your move.', '{ms} ms. {host} does not do loading screens.', 'Checked {host}: {ms} ms. We are fine, thanks.'],
    FUNNY: ['{host} replied in {ms} ms. My group chat could never.', '{host}: {ms} ms. I have blinked slower than that.', '{host} took {ms} ms to answer. I take two business days.'],
    CURIOUS: ['{host} answers in {ms} ms. What does yours do?', 'How fast is {ms} ms, really? {host} just did it.', '{host} came back in {ms} ms. Can anyone beat that?'],
  },
  slow: {
    FLEX: ['{host} takes {ms} ms today. Watch that number drop.', '{ms} ms and still standing. {host} is getting faster from here.', 'Posting the {ms} ms for {host} now, so the after photo hits harder.'],
    FUNNY: ['{host} took {ms} ms. It stopped for a coffee.', '{ms} ms. {host} is not slow, it is thoughtful.', '{host} answered in {ms} ms, fashionably late.'],
    CURIOUS: ['{host} takes {ms} ms to answer. Where does the time go?', 'Would you wait {ms} ms? {host} is asking.', '{host}: {ms} ms. What would you fix first?'],
  },
  down: {
    FLEX: ['Knew {host} was down before the first complaint.', '{host} is down. Already on it.', 'Caught {host} on the floor. It will not stay there.'],
    FUNNY: ['{host} is having a lie down.', '{host} has left the building.', '{host} is down. Have you tried turning it off and leaving it off?'],
    CURIOUS: ['{host} is down for me. Is it down for you?', 'What happened to {host}?', '{host} is not answering. Anyone know why?'],
  },
};

export function caption(check: Facts, tone: Tone, turn = 0) {
  const lines = LINES[moodOf(check)][tone];
  return lines[turn % lines.length].replace('{host}', check.host).replace('{ms}', (check.ms ?? 0).toLocaleString('en-US'));
}

export function ago(at: number, now = Date.now()) {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  return `${Math.floor(min / 1440)} d ago`;
}

/** Never shows an imperfect rate as 100. */
export const rate = (value: number | null) =>
  value === null ? '–' : value === 100 || value === 0 ? String(value) : (Math.floor(value * 100) / 100).toFixed(2);

export function every(min: number) {
  if (min % 1440 === 0) return min === 1440 ? 'Every day' : `Every ${min / 1440} days`;
  if (min % 60 === 0) return min === 60 ? 'Every hour' : `Every ${min / 60} hours`;
  return min === 1 ? 'Every minute' : `Every ${min} minutes`;
}

export function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  return bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** What a common error means, in words anyone can follow. Null when we are not sure. */
export function explain(type: string, message: string): string | null {
  const text = `${type}: ${message}`;
  const rules: [RegExp, string][] = [
    [/(undefined|null) \(reading|undefined is not an object|null is not an object/i, 'The code tried to use something that was not there. Often the data had not arrived, or came back empty.'],
    [/is not a function/i, 'The code tried to run something that cannot be run. Often a name is misspelled or a file is out of date.'],
    [/is not defined/i, 'The code used a name that does not exist. Often a script did not load.'],
    [/failed to fetch|network ?error|load failed/i, 'The app could not reach a server. The visitor may be offline, or the server may be down.'],
    [/timeout|timed out|did not answer/i, 'Something took too long, so the app gave up waiting.'],
    [/invalid (time|date)/i, 'The code was given a date it cannot read. Some browsers accept fewer date formats than others.'],
    [/JSON/i, 'The app expected data and got something else, often an error page.'],
    [/chunk|dynamically imported module/i, 'Part of the app did not load. This often follows an update while the page was open.'],
    [/maximum call stack|too much recursion/i, 'Some code kept calling itself and never stopped.'],
    [/quota/i, 'The browser ran out of storage space for this site.'],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

export const LABELS: Record<string, string> = { new: 'New', ongoing: 'Ongoing', escalating: 'Getting worse', regressed: 'Came back', resolved: 'Fixed', archived: 'Hidden' };

export const daysLeft = (until: number, now = Date.now()) => count(Math.max(0, Math.ceil((until - now) / 86_400_000)), 'day');
export const duration = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
