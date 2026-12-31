import type { Race } from './engine/faction-names'
import type { AudioBackend, AudioCue, AudioPlaybackHandle } from './audio-scheduler'
import { t } from './i18n'
import { playVoicePackCue, stopActiveVoiceLine } from './voice-pack'

interface ToneLayer {
  freq: number
  endFreq?: number
  type: OscillatorType
  delay?: number
  duration: number
  gain: number
  attack?: number
}

interface NoiseLayer {
  filterType: BiquadFilterType
  frequency: number
  q?: number
  delay?: number
  duration: number
  gain: number
}

interface FoleyRecipe {
  tones?: readonly ToneLayer[]
  noise?: readonly NoiseLayer[]
}

/** Multi-layered procedural sound design recipes (foley + musical stingers). */
const FOLEY_RECIPES: Record<string, FoleyRecipe> = {
  'sfx.building-complete': {
    tones: [
      { freq: 140, endFreq: 92, type: 'triangle', duration: 0.14, gain: 0.18 },
      { freq: 523.25, type: 'triangle', delay: 0.02, duration: 0.22, gain: 0.14 },
      { freq: 659.25, type: 'triangle', delay: 0.09, duration: 0.24, gain: 0.14 },
      { freq: 783.99, type: 'sine', delay: 0.16, duration: 0.34, gain: 0.16 },
    ],
  },
  'sfx.hammer': {
    tones: [
      { freq: 310, endFreq: 145, type: 'triangle', duration: 0.085, gain: 0.2 },
      { freq: 890, endFreq: 520, type: 'sine', duration: 0.045, gain: 0.11 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 1650, q: 2.2, duration: 0.06, gain: 0.18 }],
  },
  'sfx.hammer-double': {
    tones: [
      { freq: 310, endFreq: 145, type: 'triangle', duration: 0.08, gain: 0.19 },
      { freq: 340, endFreq: 160, type: 'triangle', delay: 0.15, duration: 0.08, gain: 0.17 },
      { freq: 940, endFreq: 560, type: 'sine', delay: 0.15, duration: 0.04, gain: 0.1 },
    ],
    noise: [
      { filterType: 'bandpass', frequency: 1650, q: 2.2, duration: 0.055, gain: 0.17 },
      { filterType: 'bandpass', frequency: 1850, q: 2.4, delay: 0.15, duration: 0.05, gain: 0.15 },
    ],
  },
  'sfx.site-levelled': {
    tones: [
      { freq: 240, endFreq: 130, type: 'triangle', duration: 0.09, gain: 0.16 },
      { freq: 440, type: 'triangle', delay: 0.07, duration: 0.16, gain: 0.14 },
      { freq: 587.33, type: 'sine', delay: 0.13, duration: 0.22, gain: 0.15 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 1200, q: 1.8, duration: 0.06, gain: 0.12 }],
  },
  'sfx.wood-chop': {
    tones: [{ freq: 185, endFreq: 88, type: 'triangle', duration: 0.09, gain: 0.14 }],
    noise: [{ filterType: 'bandpass', frequency: 1150, q: 2.1, duration: 0.065, gain: 0.14 }],
  },
  'sfx.tree-fall': {
    tones: [
      { freq: 140, endFreq: 48, type: 'triangle', duration: 0.32, gain: 0.18 },
      { freq: 92, endFreq: 38, type: 'sine', delay: 0.14, duration: 0.24, gain: 0.16 },
    ],
    noise: [
      { filterType: 'bandpass', frequency: 740, q: 0.9, duration: 0.36, gain: 0.16 },
      { filterType: 'lowpass', frequency: 420, delay: 0.16, duration: 0.22, gain: 0.15 },
    ],
  },
  'sfx.stone-chop': {
    tones: [{ freq: 1320, endFreq: 960, type: 'triangle', duration: 0.06, gain: 0.1 }],
    noise: [{ filterType: 'highpass', frequency: 2400, duration: 0.045, gain: 0.1 }],
  },
  'sfx.dig': {
    tones: [
      { freq: 165, endFreq: 86, type: 'triangle', duration: 0.11, gain: 0.16 },
      { freq: 115, endFreq: 68, type: 'sine', delay: 0.05, duration: 0.1, gain: 0.13 },
    ],
    noise: [
      { filterType: 'bandpass', frequency: 920, q: 1.2, duration: 0.13, gain: 0.2 },
      { filterType: 'lowpass', frequency: 520, delay: 0.04, duration: 0.12, gain: 0.16 },
    ],
  },
  'sfx.saw': {
    tones: [
      { freq: 290, endFreq: 245, type: 'sawtooth', duration: 0.14, gain: 0.08 },
      { freq: 260, endFreq: 305, type: 'sawtooth', delay: 0.16, duration: 0.14, gain: 0.07 },
    ],
    noise: [
      { filterType: 'bandpass', frequency: 1850, q: 1.6, duration: 0.14, gain: 0.15 },
      { filterType: 'bandpass', frequency: 2050, q: 1.7, delay: 0.16, duration: 0.13, gain: 0.13 },
    ],
  },
  'sfx.demolish': {
    tones: [
      { freq: 132, endFreq: 42, type: 'triangle', duration: 0.34, gain: 0.24 },
      { freq: 88, endFreq: 34, type: 'sine', delay: 0.06, duration: 0.32, gain: 0.18 },
    ],
    noise: [
      { filterType: 'lowpass', frequency: 680, duration: 0.34, gain: 0.22 },
      { filterType: 'bandpass', frequency: 1900, q: 1.5, delay: 0.05, duration: 0.18, gain: 0.11 },
    ],
  },
  'sfx.geologist': {
    tones: [
      { freq: 880, endFreq: 932, type: 'sine', duration: 0.12, gain: 0.11 },
      { freq: 1318.5, type: 'triangle', delay: 0.08, duration: 0.18, gain: 0.12 },
    ],
    noise: [{ filterType: 'highpass', frequency: 3200, duration: 0.04, gain: 0.05 }],
  },
  'sfx.healer': {
    tones: [
      { freq: 523.25, type: 'sine', duration: 0.26, gain: 0.1 },
      { freq: 659.25, type: 'sine', delay: 0.07, duration: 0.28, gain: 0.1 },
      { freq: 783.99, type: 'sine', delay: 0.14, duration: 0.36, gain: 0.11 },
    ],
  },
  'sfx.recruit': {
    tones: [
      { freq: 392, type: 'triangle', duration: 0.16, gain: 0.14 },
      { freq: 523.25, type: 'triangle', delay: 0.09, duration: 0.22, gain: 0.15 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 920, q: 1.6, duration: 0.07, gain: 0.09 }],
  },
  'sfx.promotion': {
    tones: [
      { freq: 523.25, type: 'triangle', duration: 0.22, gain: 0.15 },
      { freq: 783.99, type: 'triangle', delay: 0.1, duration: 0.26, gain: 0.16 },
      { freq: 1046.5, type: 'sine', delay: 0.2, duration: 0.44, gain: 0.18 },
      { freq: 523.25, type: 'sawtooth', delay: 0.2, duration: 0.36, gain: 0.05 },
    ],
  },
  'sfx.combat-clash': {
    tones: [
      { freq: 920, endFreq: 640, type: 'sawtooth', duration: 0.09, gain: 0.09 },
      { freq: 1580, endFreq: 1120, type: 'triangle', duration: 0.12, gain: 0.08 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 2600, q: 2.2, duration: 0.08, gain: 0.13 }],
  },
  'sfx.arrow-shot': {
    tones: [{ freq: 270, endFreq: 135, type: 'triangle', duration: 0.09, gain: 0.1 }],
    noise: [{ filterType: 'highpass', frequency: 2400, delay: 0.02, duration: 0.085, gain: 0.09 }],
  },
  'sfx.weapon-spear': {
    tones: [
      { freq: 340, endFreq: 180, type: 'triangle', duration: 0.085, gain: 0.11 },
      { freq: 1120, endFreq: 780, type: 'sine', delay: 0.015, duration: 0.07, gain: 0.07 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 1850, q: 1.9, duration: 0.075, gain: 0.11 }],
  },
  'sfx.weapon-egyptian-bow': {
    tones: [
      { freq: 360, endFreq: 190, type: 'triangle', duration: 0.095, gain: 0.11 },
      { freq: 520, endFreq: 280, type: 'sine', delay: 0.018, duration: 0.07, gain: 0.06 },
    ],
    noise: [{ filterType: 'highpass', frequency: 2950, delay: 0.02, duration: 0.085, gain: 0.09 }],
  },
  'sfx.death-amazon': {
    tones: [
      { freq: 620, endFreq: 370, type: 'sine', duration: 0.22, gain: 0.09 },
      { freq: 493.88, endFreq: 293.66, type: 'triangle', delay: 0.04, duration: 0.24, gain: 0.07 },
    ],
  },
  'sfx.death-standard': {
    tones: [
      { freq: 210, endFreq: 96, type: 'triangle', duration: 0.22, gain: 0.11 },
      { freq: 146.8, endFreq: 72, type: 'sine', delay: 0.03, duration: 0.24, gain: 0.09 },
    ],
  },
  'sfx.bee-buzz': {
    tones: [
      { freq: 196, endFreq: 204, type: 'sawtooth', duration: 0.42, gain: 0.016, attack: 0.08 },
      { freq: 294, endFreq: 286, type: 'triangle', delay: 0.04, duration: 0.38, gain: 0.012, attack: 0.08 },
    ],
  },
  'sfx.siege-impact': {
    tones: [
      { freq: 102, endFreq: 32, type: 'sine', duration: 0.42, gain: 0.3 },
      { freq: 168, endFreq: 54, type: 'triangle', duration: 0.28, gain: 0.18 },
    ],
    noise: [{ filterType: 'lowpass', frequency: 520, duration: 0.38, gain: 0.26 }],
  },
  'sfx.divine-intervention': {
    tones: [
      { freq: 440, type: 'sine', duration: 0.55, gain: 0.13, attack: 0.06 },
      { freq: 659.25, type: 'sine', delay: 0.05, duration: 0.55, gain: 0.12, attack: 0.06 },
      { freq: 880, type: 'triangle', delay: 0.12, duration: 0.62, gain: 0.12, attack: 0.06 },
      { freq: 1318.5, type: 'sine', delay: 0.18, duration: 0.52, gain: 0.08, attack: 0.08 },
    ],
  },
  'sfx.spell-bless': {
    tones: [
      { freq: 523.25, type: 'sine', duration: 0.48, gain: 0.13, attack: 0.05 },
      { freq: 659.25, type: 'sine', delay: 0.06, duration: 0.52, gain: 0.12, attack: 0.05 },
      { freq: 783.99, type: 'triangle', delay: 0.12, duration: 0.58, gain: 0.12, attack: 0.05 },
      { freq: 1046.5, type: 'sine', delay: 0.18, duration: 0.55, gain: 0.1, attack: 0.06 },
    ],
  },
  'sfx.spell-freeze': {
    tones: [
      { freq: 1760, endFreq: 1320, type: 'sine', duration: 0.24, gain: 0.1 },
      { freq: 2349, endFreq: 1975, type: 'triangle', delay: 0.05, duration: 0.28, gain: 0.09 },
      { freq: 2793, endFreq: 2093, type: 'sine', delay: 0.11, duration: 0.32, gain: 0.08 },
    ],
    noise: [{ filterType: 'highpass', frequency: 4200, duration: 0.18, gain: 0.09 }],
  },
  'sfx.spell-curse': {
    tones: [
      { freq: 196, endFreq: 138.6, type: 'sawtooth', duration: 0.46, gain: 0.1, attack: 0.04 },
      { freq: 277.2, endFreq: 185, type: 'triangle', delay: 0.04, duration: 0.48, gain: 0.11, attack: 0.04 },
    ],
    noise: [{ filterType: 'lowpass', frequency: 420, duration: 0.4, gain: 0.13 }],
  },
  'sfx.ship-launch': {
    tones: [
      { freq: 220, endFreq: 330, type: 'sine', duration: 0.34, gain: 0.14 },
      { freq: 440, endFreq: 523.25, type: 'triangle', delay: 0.06, duration: 0.3, gain: 0.1 },
    ],
    noise: [{ filterType: 'bandpass', frequency: 760, q: 0.9, duration: 0.32, gain: 0.13 }],
  },
  'sfx.ship-sink': {
    tones: [{ freq: 170, endFreq: 52, type: 'sawtooth', duration: 0.42, gain: 0.14 }],
    noise: [{ filterType: 'lowpass', frequency: 620, duration: 0.45, gain: 0.2 }],
  },
  'sfx.donkey-bell': {
    tones: [
      { freq: 880, type: 'sine', duration: 0.14, gain: 0.1 },
      { freq: 1174.66, type: 'sine', delay: 0.08, duration: 0.18, gain: 0.1 },
    ],
  },
  'sfx.anvil-clang': {
    tones: [
      { freq: 1180, endFreq: 1140, type: 'triangle', duration: 0.18, gain: 0.09 },
      { freq: 1775, endFreq: 1710, type: 'sine', duration: 0.15, gain: 0.06 },
      { freq: 2890, endFreq: 2720, type: 'sine', duration: 0.09, gain: 0.04 },
    ],
  },
  'sfx.harbor-bell': {
    tones: [
      { freq: 659.25, endFreq: 652, type: 'sine', duration: 0.42, gain: 0.08 },
      { freq: 1318.5, type: 'sine', duration: 0.28, gain: 0.04 },
    ],
  },
  'sfx.ui-reject': {
    tones: [
      { freq: 196, endFreq: 148, type: 'triangle', duration: 0.14, gain: 0.14 },
      { freq: 146.8, endFreq: 118, type: 'sine', delay: 0.06, duration: 0.14, gain: 0.12 },
    ],
  },
  'sfx.ui-click': {
    tones: [{ freq: 540, endFreq: 310, type: 'triangle', duration: 0.038, gain: 0.08 }],
    noise: [{ filterType: 'bandpass', frequency: 1800, q: 2, duration: 0.022, gain: 0.05 }],
  },
  'sfx.ui-place': {
    tones: [
      { freq: 180, endFreq: 96, type: 'triangle', duration: 0.11, gain: 0.15 },
      { freq: 392, type: 'sine', delay: 0.02, duration: 0.09, gain: 0.08 },
    ],
    noise: [{ filterType: 'lowpass', frequency: 900, duration: 0.07, gain: 0.09 }],
  },
  'sfx.ui-select': {
    tones: [{ freq: 440, endFreq: 587.33, type: 'sine', duration: 0.085, gain: 0.09 }],
  },
  'sfx.ui-order': {
    tones: [
      { freq: 329.63, type: 'triangle', duration: 0.1, gain: 0.11 },
      { freq: 493.88, type: 'triangle', delay: 0.055, duration: 0.14, gain: 0.12 },
    ],
  },
  'sfx.ui-rally': {
    tones: [
      { freq: 440, type: 'triangle', duration: 0.12, gain: 0.12 },
      { freq: 659.25, type: 'triangle', delay: 0.07, duration: 0.18, gain: 0.13 },
    ],
  },
  'sfx.ui-flare': {
    tones: [
      { freq: 587.33, type: 'triangle', duration: 0.16, gain: 0.14 },
      { freq: 880, type: 'sine', delay: 0.09, duration: 0.24, gain: 0.14 },
      { freq: 1174.66, type: 'sine', delay: 0.18, duration: 0.26, gain: 0.11 },
    ],
  },
  'sfx.ui-milestone': {
    tones: [
      { freq: 523.25, type: 'triangle', duration: 0.2, gain: 0.13 },
      { freq: 659.25, type: 'triangle', delay: 0.08, duration: 0.22, gain: 0.13 },
      { freq: 783.99, type: 'triangle', delay: 0.16, duration: 0.28, gain: 0.14 },
      { freq: 1046.5, type: 'sine', delay: 0.24, duration: 0.42, gain: 0.15 },
    ],
  },
  'sfx.monument-fanfare': {
    tones: [
      { freq: 392, type: 'triangle', duration: 0.26, gain: 0.14 },
      { freq: 523.25, type: 'triangle', delay: 0.1, duration: 0.28, gain: 0.14 },
      { freq: 659.25, type: 'triangle', delay: 0.2, duration: 0.3, gain: 0.15 },
      { freq: 783.99, type: 'sine', delay: 0.3, duration: 0.52, gain: 0.16 },
      { freq: 1046.5, type: 'sine', delay: 0.34, duration: 0.56, gain: 0.12 },
    ],
  },
  'sfx.ui-ready': {
    tones: [
      { freq: 659.25, type: 'sine', duration: 0.14, gain: 0.12 },
      { freq: 987.77, type: 'sine', delay: 0.09, duration: 0.22, gain: 0.13 },
    ],
  },
  'voice.preview': {
    tones: [
      { freq: 493.88, type: 'triangle', duration: 0.2, gain: 0.16 },
      { freq: 659.25, type: 'triangle', delay: 0.12, duration: 0.28, gain: 0.17 },
    ],
  },
  'voice.objective': {
    tones: [
      { freq: 587.33, type: 'triangle', duration: 0.18, gain: 0.16 },
      { freq: 783.99, type: 'triangle', delay: 0.1, duration: 0.28, gain: 0.17 },
    ],
  },
  'voice.diplomacy': {
    tones: [
      { freq: 392, type: 'sine', duration: 0.18, gain: 0.14 },
      { freq: 493.88, type: 'sine', delay: 0.09, duration: 0.24, gain: 0.15 },
    ],
  },
  'voice.victory': {
    tones: [
      { freq: 523.25, type: 'triangle', duration: 0.24, gain: 0.18 },
      { freq: 659.25, type: 'triangle', delay: 0.14, duration: 0.24, gain: 0.18 },
      { freq: 783.99, type: 'triangle', delay: 0.28, duration: 0.28, gain: 0.2 },
      { freq: 1046.5, type: 'sine', delay: 0.42, duration: 0.65, gain: 0.22 },
    ],
  },
  'voice.defeat': {
    tones: [
      { freq: 349.23, type: 'triangle', duration: 0.26, gain: 0.18 },
      { freq: 311.13, type: 'triangle', delay: 0.18, duration: 0.28, gain: 0.18 },
      { freq: 261.63, endFreq: 196, type: 'sine', delay: 0.36, duration: 0.56, gain: 0.2 },
    ],
  },
  'voice.under-attack': {
    tones: [
      { freq: 349.23, endFreq: 311.13, type: 'sawtooth', duration: 0.2, gain: 0.12 },
      { freq: 261.63, type: 'triangle', delay: 0.04, duration: 0.26, gain: 0.16 },
      { freq: 392, endFreq: 349.23, type: 'sawtooth', delay: 0.16, duration: 0.22, gain: 0.11 },
    ],
  },
}

/** Modal plucked-instrument background scales per civilization (Hz). */
export const FACTION_SCALES: Record<Race, readonly number[]> = {
  // Roman: warm pastoral D Dorian / Lydian lute motif
  roman: [293.66, 329.63, 369.99, 440.0, 493.88, 440.0, 369.99, 329.63],
  // Egyptian: Phrygian dominant desert oud motif
  egyptian: [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 440.0, 369.99],
  // Asian: Yo pentatonic koto/flute motif
  asian: [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 493.88, 440.0],
  // Amazon: Aeolian forest harp motif
  amazon: [329.63, 392.0, 440.0, 493.88, 587.33, 493.88, 440.0, 392.0],
}

// All 101 unique audible original 1998 Settlers III sound groups (190 total recordings
// including every multi-variant alternative) extracted from Siedler3_00.dat.
export const DEMO_WAV_MAP: Record<string, string> = {
  'sfx.wood-chop': 'wood',
  'sfx.tree-fall': 'fallingTree',
  'sfx.forester': 'forester',
  'sfx.hammer': 'build',
  'sfx.hammer-double': 'build',
  'sfx.site-levelled': 'build',
  'sfx.building-complete': 'buildingComplete',
  'sfx.monument-fanfare': 'spellFanfare',
  'sfx.dig': 'dig',
  'sfx.stone-chop': 'stone',
  'sfx.saw': 'sawmill',
  'sfx.anvil-clang': 'smith',
  'sfx.smith-weapon': 'smithWeapon',
  'sfx.iron-smelter': 'ironSmelter',
  'sfx.melter': 'melter',
  'sfx.charcoal-burner': 'charcoalBurner',
  'sfx.mill': 'mill',
  'sfx.bakery': 'bakery',
  'sfx.waterworks': 'waterworks',
  'sfx.winery': 'winery',
  'sfx.miner': 'miner',
  'sfx.mine-cart': 'mineCart',
  'sfx.pigs': 'pigs',
  'sfx.pasture': 'pasture',
  'sfx.butcher': 'butcher',
  'sfx.fisherman': 'fisherman',
  'sfx.fisherman-cast': 'fishermanCast',
  'sfx.fisherman-catch': 'fishermanCatch',
  'sfx.farmer-sow': 'farmerSow',
  'sfx.farmer-harvest': 'farmerHarvest',
  'sfx.farmer-action': 'farmerAction',
  'sfx.pioneer-border': 'pioneerBorder',
  'sfx.geologist': 'geologist',
  'sfx.healer': 'healer',
  'sfx.donkey-bell': 'donkey',
  'sfx.bee-buzz': 'bees',
  'sfx.ship-launch': 'shipLaunch',
  'sfx.ship-sail': 'shipSail',
  'sfx.ship-sink': 'shipSink',
  'sfx.harbor-bell': 'harbor',
  'sfx.tower-horn': 'towerHorn',
  'sfx.thief-steal': 'thiefSteal',
  'sfx.shield-block': 'shieldBlock',
  'sfx.fire-burn': 'fireBurn',
  'sfx.burning-collapse': 'burningCollapse',
  'sfx.combat-clash': 'swordsmanStrike',
  'sfx.combat-impact': 'combatImpact',
  'sfx.weapon-spear': 'pikemanThrust',
  'sfx.arrow-shot': 'bowShot',
  'sfx.weapon-egyptian-bow': 'egyptianBowShot',
  'sfx.arrow-flight': 'arrow',
  'sfx.death-standard': 'combat',
  'sfx.death-amazon': 'amazonDeath',
  'sfx.catapult': 'catapult',
  'sfx.catapult-load': 'catapultLoad',
  'sfx.cannon-shot': 'cannonShot',
  'sfx.cannon-impact': 'cannonImpact',
  'sfx.war-gong': 'amazonGong',
  'sfx.earth-rumble': 'earthRumble',
  'sfx.siege-impact': 'siege',
  'sfx.wildlife': 'wildlife',
  'sfx.tool-missing': 'toolMissing',
  'sfx.demolish': 'demolish',
  'sfx.divine-intervention': 'divine',
  'sfx.temple-chant': 'templeChant',
  'sfx.spell-bless': 'spellBless',
  'sfx.spell-freeze': 'spellFreeze',
  'sfx.spell-curse': 'spellCurse',
  'sfx.spell-chime': 'spellChime',
  'sfx.spell-resonance': 'spellResonance',
  'sfx.spell-transform': 'spellTransform',
  'sfx.magic-eye': 'magicEye',
  'sfx.recruit': 'towerHorn',
  'sfx.promotion': 'promotion',
  'sfx.ui-click': 'click',
  'sfx.ui-confirm': 'uiConfirm',
  'sfx.ui-tab': 'uiTab',
  'sfx.ui-panel': 'uiPanel',
  'sfx.ui-menu-open': 'uiMenuOpen',
  'sfx.ui-menu-close': 'uiMenuClose',
  'sfx.ui-select': 'uiToggle',
  'sfx.ui-toggle': 'uiToggle',
  'sfx.ui-adjust-up': 'uiAdjustUp',
  'sfx.ui-adjust-down': 'uiAdjustDown',
  'sfx.ui-scroll': 'uiScroll',
  'sfx.ui-scroll-stop': 'uiScrollStop',
  'sfx.ui-pip': 'uiPip',
  'sfx.ui-place': 'uiPlace',
  'sfx.ui-order': 'objective',
  'sfx.ui-rally': 'towerHorn',
  'sfx.ui-flare': 'alertEvent',
  'sfx.ui-milestone': 'victory',
  'sfx.ui-ready': 'alertEvent',
  'sfx.ui-reject': 'uiReject',
  'sfx.ui-work-area': 'workAreaMoved',
  'voice.under-attack': 'alertAttack',
  'voice.raid': 'raid',
  'voice.objective': 'alertEvent',
  'voice.diplomacy': 'diplomacy',
  'voice.victory': 'victory',
  'voice.defeat': 'defeat',
  'ambience.meadow': 'birds',
  'ambience.forest': 'forest',
  'ambience.coast': 'river',
  'ambience.sea': 'sea',
  'ambience.desert': 'desert',
  'ambience.mountain': 'mountain',
  'ambience.swamp': 'swamp',
  'weather.rain': 'rain',
}

// Per-cue playback rate offsets (only slight cadence accents where one original sample plays twice).
const WAV_RATE_MAP: Record<string, number> = {
  'sfx.hammer-double': 1.04,
}

// Full Gold sound mapping (identical to DEMO_WAV_MAP now that all 54 original groups ship directly).
export const GOLD_WAV_MAP: Record<string, string> = {
  ...DEMO_WAV_MAP,
}

export interface CustomMusicTrack {
  id: string
  mime: string
  bytes: ArrayBuffer
}

interface WebAudioBackend extends AudioBackend {
  prepare: () => Promise<void>
  prewarm?: () => void
  setSpokenAlerts: (enabled: boolean) => void
  setCustomSounds?: (wavs: Record<string, ArrayBuffer> | null) => Promise<void>
  setCustomMusic?: (tracks: Partial<Record<Race, CustomMusicTrack[]>> | null) => Promise<void>
}

/**
 * Selects a variant index from `[0, count)` avoiding back-to-back repeats when `count > 1`,
 * matching the original 1998 Blue Byte multi-sample sound bank behavior.
 */
export function selectVariantIndex(count: number, lastIndex: number | undefined, rng: () => number = Math.random): number {
  if (count <= 1) return 0
  if (lastIndex === undefined || lastIndex < 0 || lastIndex >= count) {
    return Math.floor(rng() * count) % count
  }
  const pick = Math.floor(rng() * (count - 1)) % (count - 1)
  return pick >= lastIndex ? pick + 1 : pick
}

/** Resolves the base sound group key for a manifest entry (folding `birds2` into `birds`). */
export function baseSoundKeyFor(entryKey: string): string {
  const splitAt = entryKey.indexOf('__v')
  const base = splitAt >= 0 ? entryKey.slice(0, splitAt) : entryKey
  return base === 'birds2' ? 'birds' : base
}

export function createWebAudioBackend(): WebAudioBackend {
  let context: AudioContext | null = null
  let masterBus: AudioNode | null = null
  let breezeBuffer: AudioBuffer | null = null
  let noiseBuffer: AudioBuffer | null = null
  let rainBuffer: AudioBuffer | null = null
  const buffers = new Map<string, AudioBuffer>()
  const variantBuffers = new Map<string, AudioBuffer[]>()
  const lastVariantIndex = new Map<string, number>()
  const prefetchedWavs = new Map<string, ArrayBuffer>()
  let prefetchPromise: Promise<void> | undefined
  const customBuffers = new Map<string, AudioBuffer>()
  const customMusic = new Map<Race, AudioBuffer[]>()
  let pendingCustomWavs: Record<string, ArrayBuffer> | null = null
  let pendingCustomMusic: Partial<Record<Race, CustomMusicTrack[]>> | null = null
  const active = new Set<AudioPlaybackHandle>()
  const lifetime = new AbortController()
  let loading: Promise<void> | undefined
  let disposed = false, suspended = false, spoken = false

  function ensureMasterBus(ctx: AudioContext): AudioNode {
    if (masterBus) return masterBus
    try {
      const bus = ctx.createGain()
      bus.gain.value = 1
      let tail: AudioNode = bus
      if (typeof ctx.createBiquadFilter === 'function') {
        const warmth = ctx.createBiquadFilter()
        warmth.type = 'lowpass'
        warmth.frequency.value = 10500
        warmth.Q.value = 0.5
        tail.connect(warmth)
        tail = warmth
      }
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor()
        comp.threshold.value = -14
        comp.knee.value = 18
        comp.ratio.value = 4
        comp.attack.value = 0.004
        comp.release.value = 0.18
        tail.connect(comp)
        tail = comp
      }
      tail.connect(ctx.destination)
      masterBus = bus
      return bus
    }
    catch {
      return ctx.destination
    }
  }

  function ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (noiseBuffer) return noiseBuffer
    const len = Math.max(1024, Math.floor(ctx.sampleRate * 0.6))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1
    noiseBuffer = buf
    return buf
  }

  function ensureRainBuffer(ctx: AudioContext): AudioBuffer {
    if (rainBuffer) return rainBuffer
    const len = Math.max(4096, Math.floor(ctx.sampleRate * 3))
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c)
      let b0 = 0, b1 = 0, b2 = 0
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        const droplet = Math.random() < 0.0018 ? (Math.random() * 0.45) : 0
        ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.04 + droplet) * 1.15))
      }
    }
    rainBuffer = buf
    return buf
  }

  async function fetchSampleBytes(): Promise<void> {
    if (typeof fetch !== 'function') return
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)])
      : lifetime.signal
    try {
      const response = await fetch('/assets/settlers-original/sounds.json', { cache: 'force-cache', signal })
      if (!response.ok) return
      const files = await response.json() as Record<string, string>
      const wantedBases = new Set(Object.values(DEMO_WAV_MAP))
      const keysToFetch = Object.keys(files).filter(entryKey => wantedBases.has(baseSoundKeyFor(entryKey)))
      // Also prefetch the 2 high-sample-rate (44.1 kHz) Amazon War Gong recordings extracted from Siedler3_01.dat.
      const extraMp3Keys = ['amazonGong', 'amazonGong__v1']
      await Promise.allSettled([
        ...keysToFetch.map(async key => {
          if (files[key] !== key + '.wav' || prefetchedWavs.has(key)) return
          // Prefer compact compressed MP3 delivery copy, falling back to canonical PCM WAV.
          for (const url of [`/audio/sfx/${key}.mp3`, `/assets/settlers-original/${files[key]}`]) {
            try {
              const res = await fetch(url, { cache: 'force-cache', signal })
              if (!res.ok) continue
              const bytes = await res.arrayBuffer()
              if (!disposed) prefetchedWavs.set(key, bytes)
              return
            }
            catch { /* fall through to canonical WAV */ }
          }
        }),
        ...extraMp3Keys.map(async key => {
          if (prefetchedWavs.has(key)) return
          try {
            const res = await fetch(`/audio/sfx/${key}.mp3`, { cache: 'force-cache', signal })
            if (!res.ok) return
            const bytes = await res.arrayBuffer()
            if (!disposed) prefetchedWavs.set(key, bytes)
          }
          catch { /* Ignore offline/missing secondary bank clip. */ }
        }),
      ])
    }
    catch { /* Ignore offline/missing samples. */ }
  }

  async function loadSamples(ctx: AudioContext): Promise<void> {
    try {
      await (prefetchPromise ??= fetchSampleBytes())
      if (disposed || prefetchedWavs.size === 0) return
      const entries = [...prefetchedWavs.entries()]
      await Promise.allSettled(entries.map(async ([key, bytes]) => {
        if (buffers.has(key)) return
        const buffer = await ctx.decodeAudioData(bytes.slice(0))
        if (!disposed) {
          buffers.set(key, buffer)
          const base = baseSoundKeyFor(key)
          let list = variantBuffers.get(base)
          if (!list) { list = []; variantBuffers.set(base, list) }
          list.push(buffer)
          prefetchedWavs.delete(key)
        }
      }))
    }
    catch { /* Missing samples use the multi-layered procedural foley generators. */ }
  }

  function pickBuffer(cueId: string, mappedKey: string): AudioBuffer | undefined {
    const custom = customBuffers.get(mappedKey)
    if (custom) return custom
    const base = DEMO_WAV_MAP[cueId] ?? mappedKey
    if (!base) return undefined
    const pool = variantBuffers.get(base)
    if (pool && pool.length > 1) {
      const idx = selectVariantIndex(pool.length, lastVariantIndex.get(base))
      lastVariantIndex.set(base, idx)
      return pool[idx]
    }
    return buffers.get(base)
  }

  function play(cue: AudioCue): AudioPlaybackHandle {
    const cleanup: Array<() => void> = []
    const ctx = context
    const silentOneShot = !ctx && !cue.loop
    const handle: AudioPlaybackHandle = {
      cue, stopped: disposed || silentOneShot, suspended,
      stop() {
        if (handle.stopped) return
        handle.stopped = true
        active.delete(handle)
        for (const release of cleanup.splice(0)) release()
      },
      suspend() { handle.suspended = true },
      resume() { handle.suspended = false },
    }
    if (disposed || silentOneShot) return handle
    active.add(handle)
    if (!ctx) return handle

    const output = ctx.createGain()
    const targetBus = ensureMasterBus(ctx)
    const now0 = ctx.currentTime
    // Smooth fade-in on looping channels eliminates click pops on biome/music changes.
    if (cue.loop) {
      output.gain.setValueAtTime(0.0001, now0)
      output.gain.linearRampToValueAtTime(Math.max(0.0001, cue.gain), now0 + 0.65)
    }
    else {
      output.gain.setValueAtTime(cue.gain, now0)
    }

    // Subtle acoustic low-pass attenuation for distant off-screen spatial SFX
    let sourceOut: AudioNode = output
    let lpf: BiquadFilterNode | null = null
    if (cue.channel === 'sfx' && cue.distance !== undefined && cue.distance > 0.25 && typeof ctx.createBiquadFilter === 'function') {
      try {
        lpf = ctx.createBiquadFilter()
        lpf.type = 'lowpass'
        const d = Math.max(0.25, Math.min(1, cue.distance))
        lpf.frequency.setValueAtTime(Math.max(950, 14500 * (1 - d * 0.82)), now0)
        lpf.Q.setValueAtTime(0.65, now0)
        output.connect(lpf)
        sourceOut = lpf
      }
      catch {
        lpf = null
        sourceOut = output
      }
    }

    let panner: StereoPannerNode | null = null
    if ((cue.loop || (cue.pan && Math.abs(cue.pan) > 0.02)) && typeof ctx.createStereoPanner === 'function') {
      try {
        panner = ctx.createStereoPanner()
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, cue.pan ?? 0)), now0)
        sourceOut.connect(panner)
        panner.connect(targetBus)
      }
      catch {
        panner = null
        sourceOut.connect(targetBus)
      }
    }
    else {
      sourceOut.connect(targetBus)
    }

    handle.setGain = gain => {
      try { output.gain.setTargetAtTime(Math.max(0.0001, gain), ctx.currentTime, 0.04) }
      catch { output.gain.value = gain }
    }
    handle.setPan = pan => {
      if (!panner) return
      const clamped = Math.max(-1, Math.min(1, pan))
      try { panner.pan.setTargetAtTime(clamped, ctx.currentTime, 0.08) }
      catch { panner.pan.value = clamped }
    }
    handle.fadeOut = seconds => {
      if (handle.stopped) return
      handle.stopped = true
      active.delete(handle)
      const dur = Math.max(0.08, seconds)
      try {
        const tNow = ctx.currentTime
        output.gain.cancelScheduledValues(tNow)
        output.gain.setValueAtTime(Math.max(0.0001, output.gain.value), tNow)
        output.gain.exponentialRampToValueAtTime(0.0001, tNow + dur)
      }
      catch { /* Fallback to immediate release below */ }
      const timer = setTimeout(() => {
        for (const release of cleanup.splice(0)) release()
      }, Math.ceil(dur * 1000) + 40)
      cleanup.push(() => clearTimeout(timer))
    }
    cleanup.push(() => {
      output.disconnect()
      if (lpf) lpf.disconnect()
      if (panner) panner.disconnect()
    })

    // Each handle owns all of its currently sounding notes. Stopping a
    // loop also cuts its tails, even when the next note is already queued.
    const sources = new Map<AudioScheduledSourceNode, AudioNode[]>()
    cleanup.push(() => {
      for (const [source, chain] of sources) {
        source.onended = null
        try { source.stop() }
        catch { /* Already stopped or ended. */ }
        source.disconnect()
        for (const node of chain) node.disconnect()
      }
      sources.clear()
    })

    const start = (source: AudioScheduledSourceNode, level: GainNode, duration?: number, delay = 0, extraNodes: AudioNode[] = []) => {
      let last: AudioNode = source
      for (const n of extraNodes) {
        last.connect(n)
        last = n
      }
      last.connect(level)
      level.connect(output)
      const chain = [...extraNodes, level]
      sources.set(source, chain)
      source.onended = () => {
        sources.delete(source)
        source.disconnect()
        for (const n of chain) n.disconnect()
        if (!cue.loop && sources.size === 0) handle.stop()
      }
      const begin = ctx.currentTime + Math.max(0, delay)
      source.start(begin)
      if (duration) source.stop(begin + duration)
    }

    const repeat = (fn: () => void, interval: number) => {
      fn()
      const timer = setInterval(() => {
        if (!handle.stopped && !handle.suspended && ctx.state === 'running') fn()
      }, interval)
      cleanup.push(() => clearInterval(timer))
    }

    const sample = (buffer: AudioBuffer, volume: number, loop = false, pitchJitter = false, baseRate = 1, delay = 0) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = loop
      if (pitchJitter && !loop) {
        source.playbackRate.value = baseRate * (0.94 + Math.random() * 0.12)
      }
      else if (baseRate !== 1) {
        source.playbackRate.value = baseRate
      }
      const level = ctx.createGain()
      level.gain.value = pitchJitter ? volume * (0.92 + Math.random() * 0.14) : volume
      start(source, level, undefined, delay)
    }

    const playRecipe = (recipe: FoleyRecipe) => {
      const baseTime = ctx.currentTime
      if (recipe.tones) {
        for (const layer of recipe.tones) {
          const osc = ctx.createOscillator()
          osc.type = layer.type
          const d = layer.delay ?? 0
          const startAt = baseTime + d
          const jitter = cue.channel === 'sfx' ? (0.985 + Math.random() * 0.03) : 1
          osc.frequency.setValueAtTime(layer.freq * jitter, startAt)
          if (layer.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, layer.endFreq * jitter), startAt + layer.duration)
          const level = ctx.createGain()
          const attack = Math.min(layer.attack ?? 0.008, layer.duration * 0.35)
          level.gain.setValueAtTime(0.0001, startAt)
          level.gain.linearRampToValueAtTime(layer.gain, startAt + attack)
          level.gain.exponentialRampToValueAtTime(0.0001, startAt + layer.duration)
          start(osc, level, layer.duration + 0.03, d)
        }
      }
      if (recipe.noise) {
        const nb = ensureNoiseBuffer(ctx)
        for (const nLayer of recipe.noise) {
          const src = ctx.createBufferSource()
          src.buffer = nb
          const d = nLayer.delay ?? 0
          const startAt = baseTime + d
          const extras: AudioNode[] = []
          if (typeof ctx.createBiquadFilter === 'function') {
            const filter = ctx.createBiquadFilter()
            filter.type = nLayer.filterType
            filter.frequency.setValueAtTime(nLayer.frequency, startAt)
            if (nLayer.q) filter.Q.setValueAtTime(nLayer.q, startAt)
            extras.push(filter)
          }
          const level = ctx.createGain()
          level.gain.setValueAtTime(0.0001, startAt)
          level.gain.linearRampToValueAtTime(nLayer.gain, startAt + 0.006)
          level.gain.exponentialRampToValueAtTime(0.0001, startAt + nLayer.duration)
          start(src, level, nLayer.duration + 0.02, d, extras)
        }
      }
    }

    if (cue.channel === 'music') {
      const battleMode = cue.id.startsWith('music.battle.')
      const race = ((battleMode ? cue.id.slice('music.battle.'.length) : cue.id.slice(6)) as Race) || 'roman'
      const raceTracks = !battleMode ? customMusic.get(race) : undefined
      if (raceTracks?.length) {
        let trackIdx = 0
        const playNextTrack = () => {
          if (handle.stopped || disposed || !raceTracks.length) return
          const buf = raceTracks[trackIdx % raceTracks.length]!
          trackIdx++
          const source = ctx.createBufferSource()
          source.buffer = buf
          const level = ctx.createGain()
          level.gain.value = 0.72
          source.connect(level)
          level.connect(output)
          sources.set(source, [level])
          source.onended = () => {
            sources.delete(source)
            source.disconnect()
            level.disconnect()
            if (!handle.stopped && !disposed) playNextTrack()
          }
          source.start()
        }
        playNextTrack()
        return handle
      }
      const scale = FACTION_SCALES[race] ?? FACTION_SCALES.roman
      const phrases: Record<Race, readonly number[]> = {
        roman: [0, 2, 4, 3, 2, 4, 5, 4, 3, 2, 1, 2, 0, 4, 2, 1],
        egyptian: [0, 1, 2, 4, 5, 4, 2, 1, 0, 2, 3, 2, 1, 0, 4, 1],
        asian: [0, 2, 4, 5, 4, 2, 3, 2, 0, 4, 5, 6, 5, 4, 2, 0],
        amazon: [0, 1, 3, 4, 5, 3, 2, 1, 0, 3, 4, 6, 5, 4, 2, 1],
      }
      const pattern = phrases[race] ?? phrases.roman
      let step = 0
      const note = (frequency: number, bass: boolean, harmonic = false, when = ctx.currentTime) => {
        const osc = ctx.createOscillator()
        osc.type = bass ? 'sine' : harmonic ? 'sine' : 'triangle'
        osc.frequency.value = frequency
        const level = ctx.createGain()
        const peak = bass ? 0.044 : harmonic ? 0.025 : 0.064
        const attack = bass ? 0.1 : 0.028
        const decay = bass ? 1.65 : harmonic ? 1.15 : 0.82
        level.gain.setValueAtTime(0.0001, when)
        level.gain.linearRampToValueAtTime(peak, when + attack)
        level.gain.exponentialRampToValueAtTime(0.0001, when + decay)
        start(osc, level, decay + 0.04, Math.max(0, when - ctx.currentTime))
      }
      const drum = (accent: boolean, when = ctx.currentTime) => {
        const osc = ctx.createOscillator()
        osc.type = 'triangle'
        const level = ctx.createGain()
        osc.frequency.setValueAtTime(accent ? 124 : 96, when)
        osc.frequency.exponentialRampToValueAtTime(42, when + 0.2)
        level.gain.setValueAtTime(0.0001, when)
        level.gain.linearRampToValueAtTime(accent ? 0.095 : 0.06, when + 0.012)
        level.gain.exponentialRampToValueAtTime(0.0001, when + 0.24)
        start(osc, level, 0.26, Math.max(0, when - ctx.currentTime))
      }
      // Schedule beats ahead on AudioContext.currentTime so rhythm never drifts under render load.
      const beatSec = battleMode ? 0.5 : 0.86
      let nextBeatAt = ctx.currentTime
      const scheduleLookahead = () => {
        const horizon = ctx.currentTime + 0.18
        if (nextBeatAt < ctx.currentTime - beatSec) nextBeatAt = ctx.currentTime
        while (nextBeatAt <= horizon) {
          const degree = pattern[step % pattern.length]! % scale.length
          note(scale[degree]!, false, false, nextBeatAt)
          if (battleMode && step % 2 === 0) drum(step % 4 === 0, nextBeatAt)
          if (step % 4 === 0) note(scale[0]! / 2, true, false, nextBeatAt)
          else if (step % 4 === 2) note(scale[(degree + 2) % scale.length]! * 0.5, false, true, nextBeatAt)
          step++
          nextBeatAt += beatSec
        }
      }
      repeat(scheduleLookahead, 120)
      return handle
    }

    const assetCueId = cue.asset.startsWith('audio/sfx/') ? 'sfx.' + cue.asset.slice(10) : cue.id
    const mappedKey = GOLD_WAV_MAP[cue.id] ?? DEMO_WAV_MAP[cue.id] ?? GOLD_WAV_MAP[assetCueId] ?? DEMO_WAV_MAP[assetCueId] ?? ''
    const decoded = pickBuffer(cue.id, mappedKey)
    if (cue.channel === 'ambience') {
      if (cue.id === 'weather.rain') {
        if (decoded) {
          sample(decoded, 0.24, true)
          return handle
        }
        const rain = ensureRainBuffer(ctx)
        const src = ctx.createBufferSource()
        src.buffer = rain
        src.loop = true
        const extras: AudioNode[] = []
        if (typeof ctx.createBiquadFilter === 'function') {
          const lp = ctx.createBiquadFilter()
          lp.type = 'lowpass'
          lp.frequency.value = 3400
          extras.push(lp)
        }
        const level = ctx.createGain()
        level.gain.value = 0.22
        start(src, level, undefined, 0, extras)
        // Soft distant thunder roll every ~18s.
        repeat(() => {
          if (Math.random() < 0.45) {
            playRecipe({
              tones: [{ freq: 62, endFreq: 34, type: 'sine', duration: 1.4, gain: 0.08, attack: 0.25 }],
              noise: [{ filterType: 'lowpass', frequency: 240, duration: 1.6, gain: 0.09 }],
            })
          }
        }, 18000)
        return handle
      }
      if (cue.id === 'weather.dusk') {
        // Gentle twilight crickets chirp loop.
        repeat(() => {
          playRecipe({
            tones: [
              { freq: 3920, type: 'sine', duration: 0.06, gain: 0.018 },
              { freq: 3960, type: 'sine', delay: 0.09, duration: 0.06, gain: 0.016 },
              { freq: 3920, type: 'sine', delay: 0.18, duration: 0.07, gain: 0.014 },
            ],
          })
        }, 4200)
        return handle
      }
      if (cue.id === 'weather.mist') {
        const nb = ensureNoiseBuffer(ctx)
        const src = ctx.createBufferSource()
        src.buffer = nb
        src.loop = true
        const extras: AudioNode[] = []
        if (typeof ctx.createBiquadFilter === 'function') {
          const bp = ctx.createBiquadFilter()
          bp.type = 'bandpass'
          bp.frequency.value = 460
          bp.Q.value = 2.5
          extras.push(bp)
        }
        const level = ctx.createGain()
        level.gain.value = 0.055
        start(src, level, undefined, 0, extras)
        return handle
      }

      if (decoded && (cue.id === 'ambience.coast' || cue.id === 'ambience.sea' || cue.id === 'ambience.desert' || cue.id === 'ambience.mountain' || cue.id === 'ambience.swamp')) {
        sample(decoded, cue.id === 'ambience.coast' || cue.id === 'ambience.sea' ? 0.22 : 0.16, true)
      }
      else {
        if (!breezeBuffer) {
          const breeze = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
          const data = breeze.getChannelData(0)
          let last = 0
          for (let i = 0; i < data.length; i++) {
            last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04
            data[i] = last * 1.8
          }
          breezeBuffer = breeze
        }
        sample(breezeBuffer, cue.id === 'ambience.mountain' ? 0.056 : 0.03, true)
        if (decoded) {
          repeat(() => {
            const birdSample = pickBuffer(cue.id, mappedKey) ?? decoded
            sample(birdSample, 0.28, false, true)
          }, 12500)
        }
      }
      return handle
    }

    const fallback = () => {
      if (handle.stopped || suspended || disposed) { handle.stop(); return }
      if (decoded) {
        const usingCustom = customBuffers.has(mappedKey)
        const rate = usingCustom ? 1 : (WAV_RATE_MAP[cue.id] ?? 1)
        if (cue.id === 'sfx.hammer-double') {
          sample(decoded, 0.68, false, true, rate, 0)
          sample(decoded, 0.58, false, true, rate * 1.08, 0.15)
          return
        }
        if (cue.id === 'sfx.building-complete' || cue.id === 'sfx.site-levelled') {
          sample(decoded, 0.56, false, false, rate, 0)
          const recipe = FOLEY_RECIPES[cue.id]
          if (recipe) playRecipe(recipe)
          return
        }
        const vol = cue.id === 'sfx.hammer' ? 0.72 : cue.id === 'sfx.tree-fall' ? 0.56 : 0.48
        sample(decoded, vol, false, true, rate)
        if (cue.id === 'sfx.hammer' && !usingCustom) {
          // Layer a crisp wood-and-nail transient so hammering cuts cleanly over meadow music.
          playRecipe({
            tones: [{ freq: 860, endFreq: 490, type: 'sine', duration: 0.04, gain: 0.09 }],
            noise: [{ filterType: 'bandpass', frequency: 1720, q: 2.3, duration: 0.045, gain: 0.11 }],
          })
        }
        return
      }
      const recipe = FOLEY_RECIPES[cue.id]
      if (!recipe) { handle.stop(); return }
      playRecipe(recipe)
    }

    // Prefer pre-generated zig-tts voice pack cues when present, falling back cleanly
    // to installed local browser speechSynthesis and then procedural tone stingers.
    if (cue.channel === 'voice' && spoken && cue.locale) {
      const cueKey = `alert.${cue.locale}.${cue.id.slice(6)}`
      void playVoicePackCue(ctx, targetBus, cueKey, cue.gain, () => handle.stop(), lifetime.signal).then(played => {
        if (played || handle.stopped || disposed) return
        if (typeof speechSynthesis !== 'undefined') {
          try {
            const voice = speechSynthesis.getVoices().find(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === cue.locale)
            if (voice && !speechSynthesis.speaking && !speechSynthesis.pending) {
              const line = new SpeechSynthesisUtterance(t('audio.' + cue.id.slice(6), cue.locale!))
              line.voice = voice
              line.lang = voice.lang
              line.volume = cue.gain
              let playing = true
              line.onend = () => { playing = false; handle.stop() }
              line.onerror = () => { playing = false; fallback() }
              speechSynthesis.speak(line)
              const timeout = setTimeout(() => handle.stop(), 10000)
              cleanup.push(() => {
                clearTimeout(timeout)
                line.onend = line.onerror = null
                if (playing) speechSynthesis.cancel()
              })
              return
            }
          }
          catch { /* Fall back to procedural tone stinger below. */ }
        }
        fallback()
      })
      cleanup.push(() => stopActiveVoiceLine())
      handle.suspend = () => handle.stop()
      return handle
    }
    fallback()
    return handle
  }

  async function decodeCustomSounds(ctx: AudioContext, wavs: Record<string, ArrayBuffer> | null): Promise<void> {
    customBuffers.clear()
    if (!wavs || disposed) return
    await Promise.allSettled(Object.entries(wavs).map(async ([key, data]) => {
      try {
        const buffer = await ctx.decodeAudioData(data.slice(0))
        if (!disposed) customBuffers.set(key, buffer)
      }
      catch { /* Skip invalid custom sample */ }
    }))
  }

  async function decodeCustomMusic(ctx: AudioContext, tracks: Partial<Record<Race, CustomMusicTrack[]>> | null): Promise<void> {
    customMusic.clear()
    if (!tracks || disposed) return
    await Promise.allSettled((['roman', 'egyptian', 'asian', 'amazon'] as const).map(async (race) => {
      const list = tracks[race]
      if (!list?.length || disposed) return
      const results = await Promise.allSettled(list.map(track => ctx.decodeAudioData(track.bytes.slice(0))))
      if (disposed) return
      const decodedList: AudioBuffer[] = []
      for (let i = 0; i < results.length; i++) {
        const res = results[i]!
        if (res.status === 'fulfilled') decodedList.push(res.value)
      }
      if (decodedList.length) customMusic.set(race, decodedList)
    }))
  }

  return {
    // Unlock in the button gesture, before awaiting any I/O. Share the
    // context and decoded samples across all channels and repeated toggles.
    async prepare() {
      const AudioCtor = typeof AudioContext !== 'undefined'
        ? AudioContext
        : ('AudioContext' in globalThis ? undefined : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      if (disposed || !AudioCtor) throw new Error('Audio unavailable')
      const created = !context
      const ctx = context ??= new AudioCtor()
      if (created) for (const handle of [...active]) handle.stop()
      ensureMasterBus(ctx)
      if (ctx.state !== 'running') await ctx.resume()
      if (disposed) return
      await (loading ??= loadSamples(ctx))
      if (pendingCustomWavs) await decodeCustomSounds(ctx, pendingCustomWavs)
      if (pendingCustomMusic) await decodeCustomMusic(ctx, pendingCustomMusic)
      if (!suspended && ctx.state !== 'running') throw new Error('Audio interrupted')
    },
    prewarm() {
      if (disposed || prefetchPromise) return
      prefetchPromise = fetchSampleBytes()
    },
    play,
    async setCustomSounds(wavs) {
      pendingCustomWavs = wavs
      if (context && !disposed) await decodeCustomSounds(context, wavs)
    },
    async setCustomMusic(tracks) {
      pendingCustomMusic = tracks
      if (context && !disposed) await decodeCustomMusic(context, tracks)
    },
    setSpokenAlerts(enabled) {
      if (spoken === enabled) return
      spoken = enabled
      for (const handle of active) if (handle.cue.channel === 'voice') handle.stop()
      if (enabled && typeof speechSynthesis !== 'undefined') {
        try { speechSynthesis.getVoices() }
        catch { /* Use tones if system voice enumeration is denied. */ }
      }
    },
    suspend() {
      suspended = true
      if (context) void context.suspend().catch(() => {})
    },
    resume() {
      suspended = false
      // Recover cleanly on Safari / iOS after phone calls or background interruptions.
      if (context && (context.state === 'suspended' || (context.state as string) === 'interrupted')) {
        void context.resume().catch(() => {})
      }
    },
    dispose() {
      disposed = true
      lifetime.abort()
      for (const handle of active) handle.stop()
      buffers.clear()
      variantBuffers.clear()
      lastVariantIndex.clear()
      prefetchedWavs.clear()
      customBuffers.clear()
      customMusic.clear()
      pendingCustomWavs = null
      pendingCustomMusic = null
      breezeBuffer = null
      noiseBuffer = null
      rainBuffer = null
      masterBus = null
      if (context) { void context.close().catch(() => {}); context = null }
    },
  }
}
