// The kinds of object an original map can place on a tile, by object id.
//
// Names are the labels in the comments of the pinned reference remake's
// EOriginalMapObjectType (paulwedeck/settlers-remake@6ad8c42, sha256
// 352866f990ad60ba03a6c701843f901a2797e5a14342c916ca9e5e0cb377c146), its
// author's reading of the original's object list, spelled as the reference
// spells them. They are reference-remake evidence, not original identifiers.
// The Amazons demo maps agree with them where they can: cacti lie only on
// desert, reed beds only on moor, wrecks only on beach sand and reefs only in
// the sea (tests/unit/s3-map.test.ts, docs/content/map-decode-receipt.json).
// Ids 77, 81 to 83 and 85 to 110 carry no name there.
const KINDS: readonly (readonly [from: number, to: number, name: string])[] = [
  [1, 8, 'BIG_STONE'], [9, 12, 'STONE'], [13, 20, 'BOUNDERY_STONE'], [21, 28, 'SMALL_STONE'], [29, 33, 'WRECK'], [34, 34, 'GRAVE'],
  [35, 37, 'PLANT_SMALL'], [38, 40, 'MUSHROOM'], [41, 42, 'TREE_STUMP'], [43, 44, 'TREE_DEAD'], [45, 48, 'CACTUS'], [49, 49, 'BONES'],
  [50, 52, 'FLOWER'], [53, 56, 'STRUB_SMALL'], [57, 61, 'STRUB'], [62, 67, 'REED_BEDS'], [68, 69, 'TREE_BIRCH'], [70, 71, 'TREE_ELM'],
  [72, 72, 'TREE_OAK'], [73, 76, 'TREE_UNKNOWN'], [78, 79, 'TREE_ARECACEAE'], [80, 80, 'TREE_UNKNOWN'], [84, 84, 'TREE_SMALL'],
  [111, 114, 'REEF'], [115, 127, 'RES_STONE'],
]

/** The reference's name for an original map object id, without its running number; null where it gives none. */
export function originalObjectKind(id: number): string | null {
  for (const [from, to, name] of KINDS) if (id >= from && id <= to) return name
  return null
}

/**
 * The original's own sprite for a piece of scenery, where decoded graphics
 * establish it. In the Amazons demo's landscape file (Gfx file 1) sequence 28
 * holds six frames, five wrecks and a grave, and sequence 27 holds 33: three
 * small plants, three mushrooms, two stumps, two dead trees, four cacti, bones,
 * three flowers, four small shrubs, five shrubs and six reed beds. That is the
 * count and order of object ids 29 to 34 and 35 to 67 under the names above, so
 * the frame is the id's place in its run. Decoded original graphics, read by
 * eye against the reference's names; not an observation of the original drawing
 * a map. Stones (1 to 28) and reefs (111 to 114) have no such one-to-one run.
 */
export function originalScenery(id: number): { sprite: 'scenery-wreck' | 'scenery-plant', frame: number } | null {
  if (id >= 29 && id <= 34) return { sprite: 'scenery-wreck', frame: id - 29 }
  if (id >= 35 && id <= 67) return { sprite: 'scenery-plant', frame: id - 35 }
  return null
}
