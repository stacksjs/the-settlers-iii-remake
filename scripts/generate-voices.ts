#!/usr/bin/env bun
/**
 * Generate pre-rendered character voice packs for The Settlers III Remake using `zig-tts`.
 *
 * Reads all campaign prologues, faction heralds (Marcus, Imhotep, Master Shen, Lyra),
 * and localized tactical alerts (`en`, `de`, `fr`) directly from `resources/game/`, writes
 * `storage/voices/settlers-manifest.json`, and invokes `tts batch` to emit compressed FLAC + WAV
 * assets and `public/audio/voices/manifest.json`.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { CAMPAIGN_ARCS } from '../resources/game/campaign-story'
import { HERALD_PERSONAS, HERALD_STEPS, heraldOutcomeLine, heraldStepLine } from '../resources/game/herald-tutorial'
import { t, type SupportedLocale } from '../resources/game/i18n'
import { registerGameLocales } from './lib/game-locales'

interface BatchEntry {
  id: string
  voice: string
  locale: SupportedLocale
  style?: string
  text: string
}

const DEITY_VOICE_MAP: Record<string, string> = {
  Jupiter: 'settlers.jupiter',
  Horus: 'settlers.horus',
  "Ch'ih-Yu": 'settlers.chih_yu',
  "Q'nqüra": 'settlers.qnqura',
  'The Council': 'settlers.council',
}

const HERALD_VOICE_MAP = {
  roman: 'settlers.marcus',
  egyptian: 'settlers.imhotep',
  asian: 'settlers.master_shen',
  amazon: 'settlers.lyra',
} as const

const ALERT_KEYS = ['preview', 'victory', 'defeat', 'objective', 'under-attack', 'diplomacy'] as const
const LOCALES: readonly SupportedLocale[] = ['en', 'de', 'fr']

function buildEntries(): BatchEntry[] {
  registerGameLocales()
  const entries: BatchEntry[] = []

  // 1. Localized tactical settlement alerts (`en` / `de` / `fr`)
  for (const locale of LOCALES) {
    for (const key of ALERT_KEYS) {
      entries.push({
        id: `alert.${locale}.${key}`,
        voice: `settlers.alert_${locale}`,
        locale,
        style: key === 'under-attack' ? 'urgent' : key === 'victory' ? 'celebrating' : undefined,
        text: t(`audio.${key}`, locale),
      })
    }
  }

  // 2. Campaign arc prologues voiced by each faction's patron deity
  for (const [arcId, arc] of Object.entries(CAMPAIGN_ARCS)) {
    const voice = DEITY_VOICE_MAP[arc.deityVoice] ?? 'settlers.council'
    entries.push({
      id: `prologue.${arcId}`,
      voice,
      locale: 'en',
      style: 'commanding',
      text: arc.prologue,
    })
  }

  // 3. Faction Herald tutorial chapters & victory/defeat epilogues
  for (const [race, persona] of Object.entries(HERALD_PERSONAS) as Array<[keyof typeof HERALD_VOICE_MAP, typeof HERALD_PERSONAS.roman]>) {
    const voice = HERALD_VOICE_MAP[race]
    for (const step of HERALD_STEPS) {
      entries.push({
        id: `herald.${race}.${step.id}`,
        voice,
        locale: 'en',
        style: step.mood,
        text: heraldStepLine(step, persona),
      })
    }
    entries.push({
      id: `herald.${race}.won`,
      voice,
      locale: 'en',
      style: 'celebrating',
      text: heraldOutcomeLine(persona, 'won'),
    })
    entries.push({
      id: `herald.${race}.lost`,
      voice,
      locale: 'en',
      style: 'advising',
      text: heraldOutcomeLine(persona, 'lost'),
    })
  }

  return entries
}

const root = join(import.meta.dir, '..')
const manifestDir = join(root, 'storage', 'voices')
mkdirSync(manifestDir, { recursive: true })

const manifestPath = join(manifestDir, 'settlers-manifest.json')
const manifest = {
  schema: 'zig-tts/batch/v1',
  pack: 'settlers-iii',
  sample_rate: 24000,
  formats: ['flac', 'wav'],
  vtt: true,
  out_dir: join(root, 'public', 'audio', 'voices'),
  manifest_out: join(root, 'public', 'audio', 'voices', 'manifest.json'),
  entries: buildEntries(),
}

await Bun.write(manifestPath, JSON.stringify(manifest, null, 2))
console.log(`Wrote ${manifest.entries.length} Settlers III voice cues -> ${manifestPath}`)

if (process.argv.includes('--manifest-only')) {
  process.exit(0)
}

const ttsCandidates = [
  process.env.ZIG_TTS_BIN,
  '/Users/chris/Code/Libraries/zig-tts/zig-out/bin/tts',
  Bun.which('tts'),
].filter((p): p is string => !!p && existsSync(p))

const ttsBin = ttsCandidates[0]
if (!ttsBin) {
  console.error('Could not find `tts` binary. Build zig-tts (`cd /Users/chris/Code/Libraries/zig-tts && zig build -Doptimize=fast`) or set ZIG_TTS_BIN.')
  process.exit(1)
}

const engineArg = process.argv.find(a => a.startsWith('--engine='))?.slice('--engine='.length) ?? 'auto'
const workersArg = process.argv.find(a => a.startsWith('--workers='))?.slice('--workers='.length) ?? '2'
const extraFlags = process.argv.includes('--force') ? ['--force'] : []
console.log(`Compiling Settlers III voice pack via ${ttsBin} (engine=${engineArg}, workers=${workersArg})...`)

const proc = Bun.spawn([ttsBin, 'batch', manifestPath, '--engine', engineArg, '--workers', workersArg, ...extraFlags], {
  cwd: root,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const code = await proc.exited
if (code !== 0) process.exit(code)

// Render stereo multi-speaker "Trial of the Gods" showcase cutscene + WebVTT captions
const dialoguePath = join(manifestDir, 'trial-of-the-gods.dialogue.json')
const dialogueOutWav = join(root, 'public', 'audio', 'voices', 'scene.trial-of-the-gods.wav')
const dialogueOutVtt = join(root, 'public', 'audio', 'voices', 'scene.trial-of-the-gods.vtt')
const dialogueOutSrt = join(root, 'public', 'audio', 'voices', 'scene.trial-of-the-gods.srt')
const dialogueScript = {
  sample_rate: 24000,
  stereo: true,
  turns: [
    {
      voice: 'settlers.jupiter',
      speaker: 'Jupiter',
      style: 'commanding',
      text: 'The wager is cast! Roman stone and disciplined legions shall prove whose mortals deserve the laurels.',
      pan: -0.48,
      pause_after_ms: 240,
    },
    {
      voice: 'settlers.horus',
      speaker: 'Horus',
      style: 'solemn',
      text: 'Boast not of stone, Jupiter. Beneath the golden sun, the Nile raises monuments that outlive empires.',
      pan: 0.48,
      pause_after_ms: 240,
    },
    {
      voice: 'settlers.chih_yu',
      speaker: "Ch'ih-Yu",
      style: 'commanding',
      text: 'While you quarrel over marble and sand, our kilns and foundries forge steel in quiet harmony.',
      pan: -0.24,
      pause_after_ms: 240,
    },
    {
      voice: 'settlers.qnqura',
      speaker: "Q'nqüra",
      style: 'proud',
      text: 'Then let the Trial begin! The highland sisters need no permission from Olympus to claim the crown.',
      pan: 0.24,
      pause_after_ms: 0,
    },
  ],
}
await Bun.write(dialoguePath, JSON.stringify(dialogueScript, null, 2))
console.log(`Rendering stereo Trial of the Gods scene -> ${dialogueOutWav}...`)
const dlgProc = Bun.spawn([ttsBin, 'dialogue', dialoguePath, '-o', dialogueOutWav, '--vtt', dialogueOutVtt, '--srt', dialogueOutSrt, '--engine', engineArg], {
  cwd: root,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const dlgCode = await dlgProc.exited
if (dlgCode !== 0) process.exit(dlgCode)
