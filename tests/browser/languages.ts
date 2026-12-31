import { mkdir, mkdtemp } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { playUrl, signInArgs } from './session'

/** Switches the running game through every language and back, then reloads in the last one. */
const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const defaults = dirname(Bun.resolveSync('@stacksjs/defaults/package.json', process.cwd()))
const driver = resolve(defaults, 'ai/skills/stacks-browse/scripts/browse.ts')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const capture = resolve(await mkdtemp(resolve(shots, 'languages-')), 'languages.png')

const helpers = String.raw`
  const until = async (read, what) => {
    const start = performance.now();
    for (;;) {
      const value = read();
      if (value) return value;
      if (performance.now() - start > 8000) throw new Error('Timed out waiting for ' + what);
      await new Promise(done => setTimeout(done, 50));
    }
  };
  const shell = () => document.querySelector('.game-shell');
  const shows = async (locale, get) => {
    const words = await (await get('/locales/' + locale + '.json')).json();
    await until(() => shell()?.lang === locale, locale + ' to be the page language');
    await until(() => document.querySelector('.new-island')?.textContent.includes(words['hud.new']), locale + ' button labels: ' + words['hud.new']);
    await until(() => shell().innerHTML.includes(words['tab.settlers']), locale + ' menu names: ' + words['tab.settlers']);
    const plank = locale === 'en' ? /\d plank/ : words['good.plank'] + ' ×';
    await until(() => [...document.querySelectorAll('.building-choice small')].some(cost => typeof plank === 'string' ? cost.textContent.includes(plank) : plank.test(cost.textContent)), locale + ' building costs: ' + plank);
    return words['hud.new'];
  };`
const steps = [
  { action: 'assert', selector: '.new-island:enabled', text: 'New settlement', timeoutMs: 16000 },
  {
    action: 'evaluate',
    expression: `(async () => {${helpers}
      const get = window.fetch, requested = [];
      window.fetch = (input, init) => {
        const locale = /\\/locales\\/(\\w+)\\.json/.exec(String(input?.url ?? input))?.[1];
        if (!locale) return get(input, init);
        requested.push(locale);
        // A slow connection: the game draws several times before the language arrives.
        return new Promise(done => setTimeout(done, 400)).then(() => get(input, init));
      };
      const guide = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Guide' || button.title === 'Guide');
      if (!document.querySelector('button[title=Polski]')) guide?.click();
      const shown = {};
      for (const [title, locale] of [['Deutsch', 'de'], ['Français', 'fr'], ['Polski', 'pl'], ['English', 'en'], ['Polski', 'pl']]) {
        (await until(() => document.querySelector('button[title="' + title + '"]'), title + ' button')).click();
        shown[locale] = await shows(locale, get);
      }
      window.fetch = get;
      if (requested.join() !== 'de,fr,pl') throw new Error('Each language should be fetched once and English never, but the game fetched ' + requested);
      return { shown, requested };
    })()`,
  },
  { action: 'evaluate', expression: `setTimeout(() => location.reload(), 0)` },
  { action: 'wait', ms: 1500 },
  { action: 'assert', selector: '.game-shell[lang=pl] .new-island:enabled', text: 'Nowa osada', timeoutMs: 16000 },
]

const run = Bun.spawn([
  process.execPath, driver, 'scenario', playUrl(base), ...await signInArgs(base),
  '--viewport', '1440x960', '--out', capture,
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe' })
const [code, output, errors] = await Promise.all([run.exited, new Response(run.stdout).text(), new Response(run.stderr).text()])
if (errors) console.error(errors)
if (code !== 0) throw new Error(`The language check failed.\n${output}`)
console.log(`Languages verified: German, French, Polish and English on the running page, and Polish after a reload.\n${output}`)
