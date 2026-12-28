export type CodexCategory = 'chains' | 'pantheon' | 'combat' | 'graphs' | 'deeds'

export interface CodexGraphNode {
  buildingId: string
  label: string
  good: string
  active: number
  sites: number
}

export interface CodexChainEntry {
  id: string
  title: string
  factions: readonly ('roman' | 'egyptian' | 'asian' | 'amazon')[]
  steps: readonly string[]
  nodes?: readonly { buildingId: string, label: string, good: string }[]
  keyBuilding: string
  tip: string
}

export interface CodexSpellEntry {
  faction: 'roman' | 'egyptian' | 'asian' | 'amazon'
  deity: string
  name: string
  mana: number
  effect: string
}

export interface CodexTacticEntry {
  id: string
  title: string
  summary: string
}

export const CODEX_CHAINS: readonly CodexChainEntry[] = [
  {
    id: 'timber',
    title: 'Timber & Construction Loop',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Forester (plants trees)', 'Woodcutter (chops logs)', 'Sawmill (cuts planks)'],
    nodes: [
      { buildingId: 'forester', label: 'Forester', good: 'trees' },
      { buildingId: 'woodcutter', label: 'Woodcutter', good: 'log' },
      { buildingId: 'sawmill', label: 'Sawmill', good: 'plank' },
    ],
    keyBuilding: 'sawmill',
    tip: 'Place 1 Forester for every 2 Woodcutters near a Sawmill so timber never dries up. Egyptians rely heavily on Stone, so pair 2 Stonecutters early.',
  },
  {
    id: 'bread',
    title: 'Grain & Bread Provisions',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Grain Farm', 'Windmill (flour) + Waterworks (water)', 'Bakery (bread)'],
    nodes: [
      { buildingId: 'grain-farm', label: 'Grain Farm', good: 'grain' },
      { buildingId: 'mill', label: 'Windmill', good: 'flour' },
      { buildingId: 'waterworks', label: 'Waterworks', good: 'water' },
      { buildingId: 'bakery', label: 'Bakery', good: 'bread' },
    ],
    keyBuilding: 'bakery',
    tip: 'Coal miners love Bread! Keep 2 Farms per Mill and 1 Waterworks per 2 Bakeries to sustain heavy coal output.',
  },
  {
    id: 'meat',
    title: 'Meat & Leather/Rations',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Grain Farm + Waterworks', 'Pig Farm (pigs)', 'Slaughterhouse (meat)'],
    nodes: [
      { buildingId: 'grain-farm', label: 'Grain Farm', good: 'grain' },
      { buildingId: 'pig-farm', label: 'Pig Farm', good: 'pig' },
      { buildingId: 'slaughterhouse', label: 'Butcher', good: 'meat' },
    ],
    keyBuilding: 'slaughterhouse',
    tip: 'Iron miners prefer Meat and Gold miners prefer Fish. Match mine food delivery shares in the Goods panel for maximum ore yield.',
  },
  {
    id: 'iron-weapons',
    title: 'Metallurgy & Armaments',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Coal Mine + Iron Mine', 'Iron Smelter (iron bars)', 'Weaponsmith & Toolsmith', 'Barracks (soldiers)'],
    nodes: [
      { buildingId: 'coal-mine', label: 'Coal Mine', good: 'coal' },
      { buildingId: 'iron-mine', label: 'Iron Mine', good: 'ironore' },
      { buildingId: 'iron-smelter', label: 'Iron Smelter', good: 'iron' },
      { buildingId: 'weaponsmith', label: 'Weaponsmith', good: 'weapon' },
      { buildingId: 'barracks', label: 'Barracks', good: 'soldier' },
    ],
    keyBuilding: 'weaponsmith',
    tip: 'Asians can supplement scarce coal with Charcoal Burners. Always keep 1 Hammer, Saw, and Pickaxe in reserve before ramping up weapons.',
  },
  {
    id: 'gold-kampfkraft',
    title: 'Gold & Kampfkraft (Fighting Power)',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Gold Mine + Coal Mine', 'Gold Smelter (gold bars)', 'Storage Area (hoard gold)'],
    nodes: [
      { buildingId: 'gold-mine', label: 'Gold Mine', good: 'goldore' },
      { buildingId: 'gold-smelter', label: 'Gold Smelter', good: 'gold' },
      { buildingId: 'storage', label: 'Storage', good: 'power' },
    ],
    keyBuilding: 'gold-smelter',
    tip: 'Every Gold Bar (and Gem for Egyptians) raises your army Kampfkraft on a logarithmic curve — pushing fighting strength from 100% up toward 140%+!',
  },
  {
    id: 'roman-wine',
    title: 'Roman Faith: Jupiter & Wine',
    factions: ['roman'],
    steps: ['Vineyard (sunny hillside)', 'Small Temple (offer wine for mana)', 'Big Temple (train Priests)'],
    keyBuilding: 'vineyard',
    tip: 'Roman Vineyards thrive on south-facing grassy slopes. Offer Wine early to unlock Level-2 & Level-3 Swordsmen promotions.',
  },
  {
    id: 'egyptian-beer',
    title: 'Egyptian Faith: Horus & Beer',
    factions: ['egyptian'],
    steps: ['Grain Farm + Waterworks', 'Brewery (beer)', 'Small Temple & Big Temple'],
    keyBuilding: 'brewery',
    tip: 'Egyptian Breweries share Grain with your Bakeries — build a second Grain Farm before lighting up temples.',
  },
  {
    id: 'asian-rice',
    title: 'Asian Faith: Ch\'ih-Yu & Rice Wine',
    factions: ['asian'],
    steps: ['Rice Farm (swamp/wetland)', 'Rice Distillery + Waterworks', 'Small Temple & Big Temple'],
    keyBuilding: 'rice-distillery',
    tip: 'Place Rice Farms right beside wet marsh tiles and build Sulfur Mines to unlock devastating Asian cannon siege weapons.',
  },
  {
    id: 'amazon-mead',
    title: 'Amazon Faith: Q\'nqüra & Honey Mead',
    factions: ['amazon'],
    steps: ['Apiary (honey near forest)', 'Mead Maker + Waterworks', 'Small Temple & Big Temple'],
    keyBuilding: 'mead-maker',
    tip: 'Amazon Apiaries flourish beside dense trees without consuming farmland, letting you scale mana rapidly while expanding.',
  },
  {
    id: 'seafaring',
    title: 'Shipyard, Ferries & Overseas Colonies',
    factions: ['roman', 'egyptian', 'asian', 'amazon'],
    steps: ['Harbor (coastal trade)', 'Shipyard (Ferries & Cargo Ships)', 'Embark Pioneers + Carriers + Tools'],
    keyBuilding: 'shipyard',
    tip: 'Load Pioneers plus Planks, Stone, and Hammers onto a Ferry to establish a self-sustaining overseas colony on rich islands.',
  },
]

export const CODEX_SPELLS: readonly CodexSpellEntry[] = [
  // Roman (Jupiter)
  { faction: 'roman', deity: 'Jupiter', name: 'Divine Aid (Heal)', mana: 15, effect: 'Restores health to wounded Roman soldiers in the target radius.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Forest Gift', mana: 20, effect: 'Raises fresh mature timber trees to revive exhausted woodcutter zones.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Convert Barbarians', mana: 35, effect: 'Turns enemy soldiers within the circle to fight for Rome.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Shield of Jupiter', mana: 30, effect: 'Temporarily hardens Roman troops against enemy bow fire.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Stone to Iron', mana: 25, effect: 'Transmutes nearby stone piles into precious iron bars.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Disperse Fog', mana: 18, effect: 'Reveals shrouded map territory with an all-seeing Magic Eye.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Send Goods', mana: 28, effect: 'Teleports stockpiled goods directly toward the priest.' },
  { faction: 'roman', deity: 'Jupiter', name: 'Banning Foes', mana: 45, effect: 'Pushes hostile raiders back out of Roman borderland.' },
  // Egyptian (Horus)
  { faction: 'egyptian', deity: 'Horus', name: 'Blessing of Horus', mana: 20, effect: 'Boosts Egyptian fighting morale and combat strikes.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Oasis Bloom', mana: 22, effect: 'Irrigates desert ground into fertile green land.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Curse of Set', mana: 32, effect: 'Weakens enemy soldiers caught in the cursed sandstorm.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Gold Transmutation', mana: 30, effect: 'Converts surplus coal or iron into gleaming Gold Bars.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Desert Mirage', mana: 24, effect: 'Confuses hostile scouts and shields Egyptian border towers.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Eye of Horus', mana: 18, effect: 'Summons a radiant scout eye revealing distant enemy strongholds.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Sand Freeze', mana: 35, effect: 'Petrifies enemy frontline soldiers in place during a clash.' },
  { faction: 'egyptian', deity: 'Horus', name: 'Solar Fury', mana: 48, effect: 'Strikes hostile siege engines and towers with scorching light.' },
  // Asian (Ch'ih-Yu)
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Dragon Strength', mana: 22, effect: 'Empowers nearby Asian troops with heightened strike power.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Frost Binding', mana: 32, effect: 'Freezes advancing enemy troops solid so Bowmen can volley freely.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Bamboo Sprout', mana: 18, effect: 'Grows dense timber groves around the targeted site.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Sulfur Blessing', mana: 26, effect: 'Enriches mountain deposits with fresh coal and sulfur.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Wind of Iron', mana: 34, effect: 'Deflects incoming enemy arrows during fortified assaults.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Spirit Sight', mana: 16, effect: 'Pierces fog of war to reveal hidden enemy troops and docks.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Plague Mist', mana: 38, effect: 'Saps enemy soldier vitality across a contested chokepoint.' },
  { faction: 'asian', deity: 'Ch\'ih-Yu', name: 'Emperor\'s Mandate', mana: 50, effect: 'Converts weakened rival troops under the dragon banner.' },
  // Amazon (Q'nqüra)
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Grove Mending', mana: 18, effect: 'Heals wounded Amazon warriors rapidly in the field.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Honeyed Harvest', mana: 22, effect: 'Accelerates nearby crops, orchards, and forest regrowth.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Gorgon Freeze', mana: 34, effect: 'Turns hostile vanguard warriors to stone mid-charge.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Sylvan Veil', mana: 24, effect: 'Shields Amazon archers from retaliatory volleys.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Forest Call', mana: 26, effect: 'Summons new hardwood trees and rich game reserves.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Hawk Vision', mana: 16, effect: 'Opens wide reconnaissance over enemy provinces.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Bramble Curse', mana: 36, effect: 'Debilitates enemy attackers crossing your border stones.' },
  { faction: 'amazon', deity: 'Q\'nqüra', name: 'Valkyrie Conversion', mana: 48, effect: 'Rallies enemy soldiers directly into Amazon ranks.' },
]

export const CODEX_TACTICS: readonly CodexTacticEntry[] = [
  {
    id: 'unit-counters',
    title: 'Swordsmen, Spearmen & Bowmen',
    summary: 'Swordsmen excel in melee duels and storming towers; Spearmen have extended reach to hold bridges and guard Bowmen; massed Level-3 Bowmen melt approaching infantry before melee begins.',
  },
  {
    id: 'promotions',
    title: 'Temple Promotions (Level 1 → Level 3)',
    summary: 'Offer sacred drinks at your Small Temple to accumulate mana, then promote Swordsmen, Bowmen, and Spearmen. A Level-3 soldier carries roughly double the fighting survivability of a Level-1 recruit.',
  },
  {
    id: 'home-advantage',
    title: 'Home Territory Bonus & Pioneers',
    summary: 'Soldiers fight significantly stronger inside your own border stones. Bring Pioneers behind your advancing army to push borders forward right before a major clash!',
  },
  {
    id: 'healers-thieves',
    title: 'Field Healers & Undercover Thieves',
    summary: 'Build a Healer\'s Hut behind the frontline and toggle Auto-Retreat Wounded so veteran soldiers heal instead of dying. Send disguised Thieves to scout enemy production and pilfer loose gold bars.',
  },
  {
    id: 'shortcuts',
    title: 'Commander Hotkeys',
    summary: 'Ctrl+K Quick-Build · V Workshop Status Overlay · E Economy · T Troop Orders · R Barracks Rally Flag · Alt+Click Map Flare · Ctrl+F1..F4 Save Camera Bookmark · F1..F4 Jump to Bookmark.',
  },
]

export function filterCodex(query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return { chains: CODEX_CHAINS, spells: CODEX_SPELLS, tactics: CODEX_TACTICS }
  return {
    chains: CODEX_CHAINS.filter(c => c.title.toLowerCase().includes(q) || c.tip.toLowerCase().includes(q) || c.steps.some(s => s.toLowerCase().includes(q))),
    spells: CODEX_SPELLS.filter(s => s.name.toLowerCase().includes(q) || s.deity.toLowerCase().includes(q) || s.faction.includes(q) || s.effect.toLowerCase().includes(q)),
    tactics: CODEX_TACTICS.filter(t => t.title.toLowerCase().includes(q) || t.summary.toLowerCase().includes(q)),
  }
}
