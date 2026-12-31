/**
 * Authentic original Settlers III goods artwork (4x xBR Retina upscaled from
 * the original 18x18 carved blue-slate GUI plaques in Siedler3_03/14 and
 * original world stack sprites) plus readable names and icon fallback classes.
 */
const ORIGINAL_GOOD_KEYS = new Set([
  'log', 'plank', 'stone', 'grain', 'flour', 'water', 'bread', 'pig', 'meat', 'fish',
  'coal', 'ironore', 'goldore', 'iron', 'gold', 'hammer', 'shovel', 'axe', 'saw',
  'pickaxe', 'scythe', 'fishingrod', 'sword', 'spear', 'bow', 'wine', 'mead', 'honey',
  'gems', 'keg', 'rice', 'sulfur', 'liquor', 'gunpowder',
])

const GOOD_IMAGE_ALIASES: Record<string, string> = {
  'beer': 'keg',
  'rice-wine': 'liquor',
}

const ICONS: Record<string, string> = {
  log: 'i-hugeicons-pine-tree', plank: 'i-hugeicons-layers-01', stone: 'i-hugeicons-stone',
  grain: 'i-hugeicons-wheat', flour: 'i-hugeicons-package-01', water: 'i-hugeicons-glass-water',
  bread: 'i-hugeicons-bread-01', pig: 'i-hugeicons-piggy-bank', meat: 'i-hugeicons-cooking-pot', fish: 'i-hugeicons-fish',
  coal: 'i-hugeicons-fire', ironore: 'i-hugeicons-mountain', goldore: 'i-hugeicons-gold', iron: 'i-hugeicons-anvil', gold: 'i-hugeicons-gold-ingots',
  hammer: 'i-hugeicons-hammer', shovel: 'i-hugeicons-shovel', axe: 'i-hugeicons-axe', saw: 'i-hugeicons-tools', pickaxe: 'i-hugeicons-pickaxe',
  scythe: 'i-hugeicons-scissors', fishingrod: 'i-hugeicons-fishing-rod', sword: 'i-hugeicons-sword-01', spear: 'i-hugeicons-arrow-up-right-01',
  bow: 'i-hugeicons-bow-arrow', wine: 'i-hugeicons-bottle-wine', beer: 'i-hugeicons-beer', 'rice-wine': 'i-hugeicons-bottle-wine', gunpowder: 'i-hugeicons-fire',
}

const NAMES: Record<string, string> = { ironore: 'iron ore', goldore: 'gold ore', fishingrod: 'fishing rod', 'rice-wine': 'rice wine' }

export const goodImage = (key: string): string => {
  const asset = GOOD_IMAGE_ALIASES[key] ?? key
  return ORIGINAL_GOOD_KEYS.has(asset) ? `/images/hud-hd/goods/${asset}.webp` : '/images/hud-hd/goods/plank.webp'
}
export const goodIcon = (key: string): string => ICONS[key] ?? 'i-hugeicons-package-01'
export const goodName = (key: string): string => NAMES[key] ?? key
