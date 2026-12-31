import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { createSaveCopy } from '../../resources/game/saved-games'
import { save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { anchors, session } from '../fixtures/engine'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, button, press, control, shot } = touchControls(cdp, shots, 'audio', steps)
let failure: string | undefined
let levels: unknown

// Give the second swordsman to a computer for a local match. This fresh
// browser owns its own storage. Load through the normal checkpoint path.
const duel = session({ players: [40, 43].map((x, i) => ({
  name: String(i), civilization: 'roman', controller: i === 0 ? 'human' : 'computer', start: anchors.castle,
  scenario: { buildings: [], settlers: [{ profession: 'swordsman', x, y: 70 }] },
})) })
const text = JSON.stringify(save(duel))
duel.dispose()
const duelHash = Bun.SHA256.hash(text, 'hex')
const duelFile = resolve(shots, 'audio-duel.settlers.json')
await writeFile(duelFile, JSON.stringify(createSaveCopy('Sword duel', 'Two Roman swordsmen', text, new CampaignProgress())))
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'

// Tap the actual Web Audio outputs in parallel. Preserve native playback,
// report numerical peaks and durations only and never save sample data.
const meter = `(() => {
  const connect = AudioNode.prototype.connect;
  const start = AudioBufferSourceNode.prototype.start;
  const note = OscillatorNode.prototype.start;
  const playMedia = HTMLMediaElement.prototype.play;
  const m = globalThis.meter = { contexts: [], samples: [], notes: 0, musicTracks: 0, clashes: 0, analysers: [],
    peak() {
      let peak = 0;
      const data = new Float32Array(2048);
      for (const node of this.analysers) {
        node.getFloatTimeDomainData(data);
        for (const x of data) peak = Math.max(peak, Math.abs(x));
      }
      return peak;
    },
  };
  AudioNode.prototype.connect = function(...args) {
    const connected = connect.apply(this, args);
    if (args[0] === this.context.destination) {
      const ctx = this.context;
      if (!m.contexts.includes(ctx)) {
        m.contexts.push(ctx);
        m.analysers.push(ctx.createAnalyser());
      }
      connect.call(this, m.analysers[m.contexts.indexOf(ctx)]);
    }
    return connected;
  };
  AudioBufferSourceNode.prototype.start = function(...args) {
    const result = start.apply(this, args);
    const ms = Math.round(this.buffer.duration * 1000);
    m.samples.push(ms);
    if (ms >= 220 && ms <= 1300) m.clashes++;
    return result;
  };
  OscillatorNode.prototype.start = function(...args) {
    const result = note.apply(this, args);
    m.notes++;
    if (this.type === 'sawtooth') m.clashes++;
    return result;
  };
  HTMLMediaElement.prototype.play = function(...args) {
    if (this.src && this.src.includes('/audio/music/')) m.musicTracks++;
    return playMedia.apply(this, args);
  };
  return true;
})()`

async function slider(channel: string, value: number) {
  await cdp.evaluate(`(() => {
    const input = document.querySelector('[data-channel="${channel}"]');
    input.focus();
    input.value = '${value}';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
  await check(channel + ' level ' + value, `document.querySelector('[data-channel="${channel}"]').getAttribute('aria-valuetext') === '${value}%'`)
}

try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('Game ready', "!!document.querySelector('.new-island:enabled')", 20000)
  await cdp.evaluate(meter)
  await button('.map-controls', 'Pause')
  await button('header', 'Guide')
  await control('.sound-mixer summary')
  await check('Four labelled touch sliders fit the phone', `(() => {
    const panel = document.querySelector('.guide-panel')
    const controls = [...panel.querySelectorAll('[data-channel]')]
    return controls.length === 4 && panel.scrollWidth <= panel.clientWidth && controls.every(x => x.getBoundingClientRect().height >= 44 && x.getAttribute('aria-label'))
  })()`)
  await cdp.evaluate('globalThis.supportedAudio = AudioContext; globalThis.AudioContext = undefined; true')
  await button('.sound-mixer', 'Sound off')
  await check('Unsupported playback stays off and reports the problem', "document.querySelector('[role=status]').textContent.includes('Sound is unavailable') && document.querySelector('.sound-mixer button').getAttribute('aria-pressed') === 'false'")
  await check('Audio error is visible inside the Guide', "document.querySelector('.sound-mixer [role=alert]')?.textContent.includes('Sound is unavailable')")
  await cdp.evaluate('globalThis.AudioContext = globalThis.supportedAudio; delete globalThis.supportedAudio; true')
  await button('.sound-mixer', 'Sound off')
  await check('One active context, audible output and live music', "meter.contexts.length === 1 && meter.contexts[0].state === 'running' && meter.peak() > 0.001 && (meter.notes > 0 || meter.musicTracks > 0)")
  await check('Successful retry clears the error', "!document.querySelector('[role=status]').textContent.includes('Sound is unavailable') && !document.querySelector('.sound-mixer [role=alert]') && !document.querySelector('.sound-mixer button').disabled")
  await check('All ten supplied sound files loaded once', "(() => { const sfx = performance.getEntriesByType('resource').filter(r => (r.name.includes('/audio/sfx/') && r.name.endsWith('.mp3')) || (r.name.includes('/settlers-original/') && r.name.endsWith('.wav'))).map(r => r.name); return sfx.length >= 10 && new Set(sfx).size === sfx.length })()")
  await slider('music', 51)
  await press('ArrowLeft')
  await check('Keyboard lowers volume one step', "document.querySelector('[data-channel=music]').getAttribute('aria-valuetext') === '50%'")
  await slider('music', 0)
  await slider('ambience', 0)
  await check('Muting both loops silences the output', 'meter.peak() === 0')
  await slider('sfx', 70)
  await slider('voice', 35)
  await button('.guide-panel', 'Back to the settlement')
  const samplesBeforeBuild = await cdp.evaluate<number>('meter.samples.length')
  await control('.building-choice:has(img[src$="/woodcutter.png"])')
  await control('.place-suggested')
  await check('One construction sample while paused', `meter.samples.length >= ${samplesBeforeBuild + 1} && meter.samples.slice(${samplesBeforeBuild}).some(ms => ms >= 100 && ms <= 450)`)
  const samplesAfterPlace = await cdp.evaluate<number>('meter.samples.length')
  await button('.map-controls', '4x')
  await check('One completion sample from a real building', `meter.samples.slice(${samplesAfterPlace}).some(ms => ms >= 900 && ms <= 2100)`, 40000)
  await button('.map-controls', 'Pause')
  await check('Construction audio finished', 'meter.peak() === 0')
  await button('header', 'Saved games')
  await check('Duel import available', "!!document.querySelector('#save-file:enabled')")
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#save-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [duelFile] })
  await check('Review the duel', "document.querySelector('.save-preview')?.textContent.includes('Sword duel')")
  const clashesBeforeDuel = await cdp.evaluate<number>('meter.clashes')
  await button('.save-preview', 'Load settlement')
  await check('Duel loaded without playing the historical log', `document.querySelector('.advisor p')?.textContent.includes('Settlement saved on this device.') && meter.clashes === ${clashesBeforeDuel}`, 12000)
  await button('.map-controls', '4x')
  await check('Repeated combat audible at 4x with background channels muted', `meter.clashes >= ${clashesBeforeDuel + 2} && meter.peak() > 0.001`, 10000)
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await check('Duel saved after combat', `document.querySelector('.advisor p')?.textContent.includes('Settlement saved on this device.') && JSON.parse(JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text).tick > 1`, 12000)
  const after = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
  try {
    const own = [...after.state.settlers.values()].find(p => p.owner === 1)
    if (!own?.soldier || own.soldier.health >= 100) throw new Error('The sounding duel did not inflict damage')
    steps.push('Verified health loss in the checkpoint')
  }
  finally { after.dispose() }
  await button('header', 'Guide')
  if (!await cdp.evaluate<boolean>("document.querySelector('.sound-mixer').open")) await control('.sound-mixer summary')
  await check('Mixer usable after a construction order', "document.querySelector('[data-channel=music]').getClientRects().length > 0")
  await slider('music', 42)
  await slider('ambience', 28)
  await check('Reactivating channels restarts the loops', 'meter.peak() > 0.001')
  await cdp.evaluate("dispatchEvent(new PageTransitionEvent('pagehide')); true")
  await check('Page hide suspends context', "meter.contexts[0].state === 'suspended'")
  const notes = await cdp.evaluate<number>('meter.notes + meter.musicTracks')
  await Bun.sleep(1200)
  await check('No notes start during suspension', '(meter.notes + meter.musicTracks) === ' + notes)
  await cdp.evaluate("dispatchEvent(new PageTransitionEvent('pageshow')); true")
  await check('Music resumes from the same context', "meter.contexts.length === 1 && meter.contexts[0].state === 'running' && (meter.notes + meter.musicTracks) > " + notes)
  await button('.sound-mixer', 'Sound on')
  await check('Master mute cuts sounding notes', 'meter.peak() === 0')
  const buildSamplesBefore = await cdp.evaluate<number>('meter.samples.filter(ms => ms >= 100 && ms <= 450).length')
  await button('.sound-mixer', 'Sound off')
  await check('Re-enable without replaying the construction log', `meter.contexts.length === 1 && meter.peak() > 0.001 && meter.samples.filter(ms => ms >= 100 && ms <= 450).length === ${buildSamplesBefore}`)
  await button('.sound-mixer', 'Speak alerts')
  await button('.preferences', 'FR')
  await check('French mixer and spoken alert preference', "document.querySelector('.sound-mixer').textContent.includes('Lire les alertes') && document.querySelector('[data-channel=voice]').getAttribute('aria-label') === 'Alertes'")
  // Stub just the device voice inventory and speech output. The tone fallback
  // still uses the real AudioContext. Do not depend on installed voices in CI.
  await slider('music', 0)
  await slider('ambience', 0)
  await check('Silent before preview', 'meter.peak() === 0')
  await cdp.evaluate(`(() => {
    globalThis.voices = [{ lang: 'fr-FR', localService: false }, { lang: 'de', localService: true }]
    globalThis.lines = []
    Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => voices, speak: line => lines.push(line), cancel: () => { meter.cancelled = true }
    } })
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    return true
  })()`)
  await button('.sound-mixer', 'Tester le son')
  await check('Missing French local voice uses a tone, never the network voice', 'meter.peak() > 0.001 && lines.length === 0')
  await check('Preview finishes', 'meter.peak() === 0')
  await cdp.evaluate("voices.push({ lang: 'fr-CA', localService: true }); true")
  await button('.sound-mixer', 'Tester le son')
  await check('Local French voice receives a translated preview at the chosen level', "lines.length === 1 && lines[0].text === 'Les alertes de la colonie sont activées.' && lines[0].lang === 'fr-CA' && Math.abs(lines[0].volume - 0.35 * 0.85) < 0.001")
  await button('.preferences', 'DE')
  await check('Language change cancels a pending spoken line', 'meter.cancelled === true')
  await button('.preferences', 'FR')
  await slider('music', 42)
  await slider('ambience', 28)
  await cdp.evaluate("document.querySelector('.sound-mixer').scrollIntoView({block:'center'}); true")
  await shot('phone')
  levels = await cdp.evaluate('({ samples: meter.samples, notes: meter.notes, clashes: meter.clashes, contexts: meter.contexts.length, peak: meter.peak() })')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Reload failed')
  await check('Cold reload waits for sound activation', "[...document.querySelectorAll('header button')].some(b=>b.textContent.trim()==='Son coupé' && !b.disabled)", 16000)
  await button('header', 'Guide')
  await control('.sound-mixer summary')
  await check('Four channel volumes persisted', "Array.from(document.querySelectorAll('[data-channel]'), x=>x.value).join(',') === '42,28,70,35'")
  await check('Local speech preference persisted', "document.querySelector('.sound-mixer button[aria-pressed=true]')?.textContent.includes('Lire les alertes')")
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'audio.json'), JSON.stringify({ viewport, steps, failure, levels, duelHash, voiceEvidence: 'Scoped device voice fixture. Tone fallback measured in Web Audio.', errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} audio checks.`)
