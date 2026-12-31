// Complete 4-civilization Settlers III Gold / History Edition sprite selector catalog.
// Derived from JSettlers' MIT-licensed XML building definitions and movables tables
// (revision 6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0). See third-party/settlers-remake-LICENSE.txt.
//
// Used client-side when a player loads their own local Settlers III Gold, History Edition,
// or Amazons Demo folder (Gfx/, Snd/, Map/) directly in the browser or native app.
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'

/** [datFile, goldSequence, frameIndex] */
export type DatFrameRef = readonly [number, number, number]

export interface BuildingSpriteRefs {
  readonly final: readonly DatFrameRef[]
  readonly site: readonly DatFrameRef[]
}

export interface MovableSpriteRef {
  readonly key: string
  readonly file: number
  readonly sequence: number
  readonly frames: 'all' | readonly number[]
  readonly playerColored?: boolean
}

export const ORIGINAL_BUILDINGS: Record<Race, Record<string, BuildingSpriteRefs>> = {
  "roman": {
    "bakery": {
      "final": [
        [
          13,
          23,
          0
        ]
      ],
      "site": [
        [
          13,
          23,
          1
        ]
      ]
    },
    "barracks": {
      "final": [
        [
          13,
          34,
          0
        ]
      ],
      "site": [
        [
          13,
          34,
          1
        ]
      ]
    },
    "castle": {
      "final": [
        [
          13,
          16,
          0
        ],
        [
          13,
          16,
          2
        ]
      ],
      "site": [
        [
          13,
          16,
          1
        ]
      ]
    },
    "charcoal-maker": {
      "final": [
        [
          13,
          30,
          0
        ]
      ],
      "site": [
        [
          13,
          30,
          1
        ]
      ]
    },
    "coal-mine": {
      "final": [
        [
          13,
          6,
          0
        ]
      ],
      "site": [
        [
          13,
          6,
          1
        ]
      ]
    },
    "donkey-farm": {
      "final": [
        [
          13,
          35,
          0
        ]
      ],
      "site": [
        [
          13,
          35,
          1
        ]
      ]
    },
    "fisher": {
      "final": [
        [
          13,
          22,
          0
        ]
      ],
      "site": [
        [
          13,
          22,
          1
        ]
      ]
    },
    "forester": {
      "final": [
        [
          13,
          7,
          0
        ]
      ],
      "site": [
        [
          13,
          7,
          1
        ]
      ]
    },
    "gold-mine": {
      "final": [
        [
          13,
          5,
          0
        ]
      ],
      "site": [
        [
          13,
          5,
          1
        ]
      ]
    },
    "gold-smelter": {
      "final": [
        [
          13,
          8,
          0
        ]
      ],
      "site": [
        [
          13,
          8,
          1
        ]
      ]
    },
    "grain-farm": {
      "final": [
        [
          13,
          21,
          0
        ]
      ],
      "site": [
        [
          13,
          21,
          1
        ]
      ]
    },
    "harbor": {
      "final": [
        [
          13,
          45,
          0
        ]
      ],
      "site": [
        [
          13,
          45,
          1
        ]
      ]
    },
    "healers-hut": {
      "final": [
        [
          13,
          29,
          0
        ]
      ],
      "site": [
        [
          13,
          29,
          1
        ]
      ]
    },
    "iron-mine": {
      "final": [
        [
          13,
          4,
          0
        ]
      ],
      "site": [
        [
          13,
          4,
          1
        ]
      ]
    },
    "iron-smelter": {
      "final": [
        [
          13,
          9,
          0
        ]
      ],
      "site": [
        [
          13,
          9,
          1
        ]
      ]
    },
    "large-residence": {
      "final": [
        [
          13,
          26,
          0
        ]
      ],
      "site": [
        [
          13,
          26,
          1
        ]
      ]
    },
    "large-temple": {
      "final": [
        [
          13,
          32,
          0
        ]
      ],
      "site": [
        [
          13,
          32,
          1
        ]
      ]
    },
    "large-tower": {
      "final": [
        [
          13,
          18,
          0
        ],
        [
          13,
          18,
          2
        ]
      ],
      "site": [
        [
          13,
          18,
          1
        ]
      ]
    },
    "lookout-tower": {
      "final": [
        [
          13,
          2,
          0
        ]
      ],
      "site": [
        [
          13,
          2,
          1
        ]
      ]
    },
    "marketplace": {
      "final": [
        [
          13,
          28,
          0
        ],
        [
          13,
          28,
          1
        ]
      ],
      "site": [
        [
          13,
          28,
          2
        ],
        [
          13,
          28,
          3
        ]
      ]
    },
    "medium-residence": {
      "final": [
        [
          13,
          25,
          0
        ]
      ],
      "site": [
        [
          13,
          25,
          1
        ]
      ]
    },
    "mill": {
      "final": [
        [
          13,
          14,
          0
        ]
      ],
      "site": [
        [
          13,
          14,
          1
        ]
      ]
    },
    "pig-farm": {
      "final": [
        [
          13,
          20,
          0
        ]
      ],
      "site": [
        [
          13,
          20,
          1
        ]
      ]
    },
    "sawmill": {
      "final": [
        [
          13,
          1,
          0
        ]
      ],
      "site": [
        [
          13,
          1,
          1
        ]
      ]
    },
    "shipyard": {
      "final": [
        [
          13,
          44,
          0
        ]
      ],
      "site": [
        [
          13,
          44,
          1
        ]
      ]
    },
    "slaughterhouse": {
      "final": [
        [
          13,
          13,
          0
        ]
      ],
      "site": [
        [
          13,
          13,
          1
        ]
      ]
    },
    "small-residence": {
      "final": [
        [
          13,
          24,
          0
        ]
      ],
      "site": [
        [
          13,
          24,
          1
        ]
      ]
    },
    "small-temple": {
      "final": [
        [
          13,
          31,
          0
        ],
        [
          13,
          31,
          2
        ]
      ],
      "site": [
        [
          13,
          31,
          1
        ]
      ]
    },
    "small-tower": {
      "final": [
        [
          13,
          17,
          0
        ],
        [
          13,
          17,
          2
        ]
      ],
      "site": [
        [
          13,
          17,
          1
        ]
      ]
    },
    "stonecutter": {
      "final": [
        [
          13,
          3,
          0
        ]
      ],
      "site": [
        [
          13,
          3,
          1
        ]
      ]
    },
    "storage": {
      "final": [
        [
          13,
          12,
          0
        ],
        [
          13,
          12,
          1
        ],
        [
          13,
          12,
          2
        ],
        [
          13,
          12,
          3
        ],
        [
          13,
          12,
          4
        ],
        [
          13,
          12,
          5
        ]
      ],
      "site": []
    },
    "toolsmith": {
      "final": [
        [
          13,
          10,
          0
        ]
      ],
      "site": [
        [
          13,
          10,
          1
        ]
      ]
    },
    "waterworks": {
      "final": [
        [
          13,
          19,
          0
        ]
      ],
      "site": [
        [
          13,
          19,
          1
        ]
      ]
    },
    "weaponsmith": {
      "final": [
        [
          13,
          11,
          0
        ]
      ],
      "site": [
        [
          13,
          11,
          1
        ]
      ]
    },
    "winery": {
      "final": [
        [
          13,
          33,
          0
        ]
      ],
      "site": [
        [
          13,
          33,
          1
        ]
      ]
    },
    "woodcutter": {
      "final": [
        [
          13,
          0,
          0
        ]
      ],
      "site": [
        [
          13,
          0,
          1
        ]
      ]
    }
  },
  "egyptian": {
    "bakery": {
      "final": [
        [
          23,
          24,
          0
        ]
      ],
      "site": [
        [
          23,
          24,
          1
        ]
      ]
    },
    "barracks": {
      "final": [
        [
          23,
          33,
          0
        ]
      ],
      "site": [
        [
          23,
          33,
          1
        ]
      ]
    },
    "brewery": {
      "final": [
        [
          23,
          34,
          0
        ]
      ],
      "site": [
        [
          23,
          34,
          1
        ]
      ]
    },
    "castle": {
      "final": [
        [
          23,
          15,
          0
        ],
        [
          23,
          15,
          2
        ]
      ],
      "site": [
        [
          23,
          15,
          1
        ]
      ]
    },
    "coal-mine": {
      "final": [
        [
          23,
          6,
          0
        ]
      ],
      "site": [
        [
          23,
          6,
          1
        ]
      ]
    },
    "donkey-farm": {
      "final": [
        [
          23,
          35,
          0
        ]
      ],
      "site": [
        [
          23,
          35,
          1
        ]
      ]
    },
    "fisher": {
      "final": [
        [
          23,
          20,
          0
        ]
      ],
      "site": [
        [
          23,
          20,
          1
        ]
      ]
    },
    "forester": {
      "final": [
        [
          23,
          7,
          0
        ]
      ],
      "site": [
        [
          23,
          7,
          1
        ]
      ]
    },
    "gem-mine": {
      "final": [
        [
          23,
          30,
          0
        ]
      ],
      "site": [
        [
          23,
          30,
          1
        ]
      ]
    },
    "gold-mine": {
      "final": [
        [
          23,
          5,
          0
        ]
      ],
      "site": [
        [
          23,
          5,
          1
        ]
      ]
    },
    "gold-smelter": {
      "final": [
        [
          23,
          8,
          0
        ]
      ],
      "site": [
        [
          23,
          8,
          1
        ]
      ]
    },
    "grain-farm": {
      "final": [
        [
          23,
          17,
          0
        ]
      ],
      "site": [
        [
          23,
          17,
          1
        ]
      ]
    },
    "harbor": {
      "final": [
        [
          23,
          46,
          0
        ]
      ],
      "site": [
        [
          23,
          46,
          1
        ]
      ]
    },
    "healers-hut": {
      "final": [
        [
          23,
          29,
          0
        ]
      ],
      "site": [
        [
          23,
          29,
          1
        ]
      ]
    },
    "iron-mine": {
      "final": [
        [
          23,
          4,
          0
        ]
      ],
      "site": [
        [
          23,
          4,
          1
        ]
      ]
    },
    "iron-smelter": {
      "final": [
        [
          23,
          9,
          0
        ]
      ],
      "site": [
        [
          23,
          9,
          1
        ]
      ]
    },
    "large-residence": {
      "final": [
        [
          23,
          27,
          0
        ]
      ],
      "site": [
        [
          23,
          27,
          1
        ]
      ]
    },
    "large-temple": {
      "final": [
        [
          23,
          16,
          0
        ]
      ],
      "site": [
        [
          23,
          16,
          1
        ]
      ]
    },
    "large-tower": {
      "final": [
        [
          23,
          13,
          0
        ],
        [
          23,
          13,
          2
        ]
      ],
      "site": [
        [
          23,
          13,
          1
        ]
      ]
    },
    "lookout-tower": {
      "final": [
        [
          23,
          2,
          0
        ]
      ],
      "site": [
        [
          23,
          2,
          1
        ]
      ]
    },
    "marketplace": {
      "final": [
        [
          23,
          28,
          0
        ],
        [
          23,
          28,
          1
        ]
      ],
      "site": [
        [
          23,
          28,
          2
        ],
        [
          23,
          28,
          3
        ]
      ]
    },
    "medium-residence": {
      "final": [
        [
          23,
          26,
          0
        ]
      ],
      "site": [
        [
          23,
          26,
          1
        ]
      ]
    },
    "mill": {
      "final": [
        [
          23,
          21,
          0
        ]
      ],
      "site": [
        [
          23,
          21,
          1
        ]
      ]
    },
    "pig-farm": {
      "final": [
        [
          23,
          18,
          0
        ]
      ],
      "site": [
        [
          23,
          18,
          1
        ]
      ]
    },
    "sawmill": {
      "final": [
        [
          23,
          1,
          0
        ]
      ],
      "site": [
        [
          23,
          1,
          1
        ]
      ]
    },
    "shipyard": {
      "final": [
        [
          23,
          45,
          0
        ]
      ],
      "site": [
        [
          23,
          45,
          1
        ]
      ]
    },
    "slaughterhouse": {
      "final": [
        [
          23,
          23,
          0
        ]
      ],
      "site": [
        [
          23,
          23,
          1
        ]
      ]
    },
    "small-residence": {
      "final": [
        [
          23,
          25,
          0
        ]
      ],
      "site": [
        [
          23,
          25,
          1
        ]
      ]
    },
    "small-temple": {
      "final": [
        [
          23,
          32,
          0
        ]
      ],
      "site": [
        [
          23,
          32,
          1
        ]
      ]
    },
    "small-tower": {
      "final": [
        [
          23,
          14,
          0
        ],
        [
          23,
          14,
          2
        ]
      ],
      "site": [
        [
          23,
          14,
          1
        ]
      ]
    },
    "stonecutter": {
      "final": [
        [
          23,
          3,
          0
        ]
      ],
      "site": [
        [
          23,
          3,
          1
        ]
      ]
    },
    "storage": {
      "final": [
        [
          23,
          12,
          0
        ],
        [
          23,
          12,
          1
        ],
        [
          23,
          12,
          2
        ],
        [
          23,
          12,
          3
        ],
        [
          23,
          12,
          4
        ],
        [
          23,
          12,
          5
        ]
      ],
      "site": []
    },
    "toolsmith": {
      "final": [
        [
          23,
          10,
          0
        ]
      ],
      "site": [
        [
          23,
          10,
          1
        ]
      ]
    },
    "waterworks": {
      "final": [
        [
          23,
          19,
          0
        ]
      ],
      "site": [
        [
          23,
          19,
          1
        ]
      ]
    },
    "weaponsmith": {
      "final": [
        [
          23,
          11,
          0
        ]
      ],
      "site": [
        [
          23,
          11,
          1
        ]
      ]
    },
    "woodcutter": {
      "final": [
        [
          23,
          0,
          0
        ]
      ],
      "site": [
        [
          23,
          0,
          1
        ]
      ]
    }
  },
  "asian": {
    "bakery": {
      "final": [
        [
          33,
          24,
          0
        ]
      ],
      "site": [
        [
          33,
          24,
          1
        ]
      ]
    },
    "barracks": {
      "final": [
        [
          33,
          27,
          0
        ]
      ],
      "site": [
        [
          33,
          27,
          1
        ]
      ]
    },
    "castle": {
      "final": [
        [
          33,
          13,
          0
        ],
        [
          33,
          13,
          2
        ]
      ],
      "site": [
        [
          33,
          13,
          1
        ]
      ]
    },
    "coal-mine": {
      "final": [
        [
          33,
          5,
          0
        ]
      ],
      "site": [
        [
          33,
          5,
          1
        ]
      ]
    },
    "distillery": {
      "final": [
        [
          33,
          22,
          0
        ]
      ],
      "site": [
        [
          33,
          22,
          1
        ]
      ]
    },
    "donkey-farm": {
      "final": [
        [
          33,
          35,
          0
        ]
      ],
      "site": [
        [
          33,
          35,
          1
        ]
      ]
    },
    "fisher": {
      "final": [
        [
          33,
          25,
          0
        ]
      ],
      "site": [
        [
          33,
          25,
          1
        ]
      ]
    },
    "forester": {
      "final": [
        [
          33,
          36,
          0
        ]
      ],
      "site": [
        [
          33,
          36,
          1
        ]
      ]
    },
    "gold-mine": {
      "final": [
        [
          33,
          4,
          0
        ]
      ],
      "site": [
        [
          33,
          4,
          1
        ]
      ]
    },
    "gold-smelter": {
      "final": [
        [
          33,
          6,
          0
        ]
      ],
      "site": [
        [
          33,
          6,
          1
        ]
      ]
    },
    "grain-farm": {
      "final": [
        [
          33,
          19,
          0
        ]
      ],
      "site": [
        [
          33,
          19,
          1
        ]
      ]
    },
    "harbor": {
      "final": [
        [
          33,
          48,
          0
        ]
      ],
      "site": [
        [
          33,
          48,
          1
        ]
      ]
    },
    "healers-hut": {
      "final": [
        [
          33,
          30,
          0
        ]
      ],
      "site": [
        [
          33,
          30,
          1
        ]
      ]
    },
    "iron-mine": {
      "final": [
        [
          33,
          3,
          0
        ]
      ],
      "site": [
        [
          33,
          3,
          1
        ]
      ]
    },
    "iron-smelter": {
      "final": [
        [
          33,
          7,
          0
        ]
      ],
      "site": [
        [
          33,
          7,
          1
        ]
      ]
    },
    "large-residence": {
      "final": [
        [
          33,
          17,
          0
        ]
      ],
      "site": [
        [
          33,
          17,
          1
        ]
      ]
    },
    "large-temple": {
      "final": [
        [
          33,
          33,
          0
        ]
      ],
      "site": [
        [
          33,
          33,
          1
        ]
      ]
    },
    "large-tower": {
      "final": [
        [
          33,
          12,
          0
        ],
        [
          33,
          12,
          2
        ]
      ],
      "site": [
        [
          33,
          12,
          1
        ]
      ]
    },
    "lookout-tower": {
      "final": [
        [
          33,
          1,
          0
        ]
      ],
      "site": [
        [
          33,
          1,
          1
        ]
      ]
    },
    "marketplace": {
      "final": [
        [
          33,
          31,
          0
        ],
        [
          33,
          31,
          1
        ]
      ],
      "site": [
        [
          33,
          31,
          2
        ],
        [
          33,
          31,
          3
        ]
      ]
    },
    "medium-residence": {
      "final": [
        [
          33,
          16,
          0
        ]
      ],
      "site": [
        [
          33,
          16,
          1
        ]
      ]
    },
    "mill": {
      "final": [
        [
          33,
          20,
          0
        ]
      ],
      "site": [
        [
          33,
          20,
          1
        ]
      ]
    },
    "pig-farm": {
      "final": [
        [
          33,
          18,
          0
        ]
      ],
      "site": [
        [
          33,
          18,
          1
        ]
      ]
    },
    "rice-farm": {
      "final": [
        [
          33,
          29,
          0
        ]
      ],
      "site": [
        [
          33,
          29,
          1
        ]
      ]
    },
    "sawmill": {
      "final": [
        [
          33,
          0,
          0
        ]
      ],
      "site": [
        [
          33,
          0,
          1
        ]
      ]
    },
    "shipyard": {
      "final": [
        [
          33,
          47,
          0
        ]
      ],
      "site": [
        [
          33,
          47,
          1
        ]
      ]
    },
    "slaughterhouse": {
      "final": [
        [
          33,
          14,
          0
        ]
      ],
      "site": [
        [
          33,
          14,
          1
        ]
      ]
    },
    "small-residence": {
      "final": [
        [
          33,
          15,
          0
        ]
      ],
      "site": [
        [
          33,
          15,
          1
        ]
      ]
    },
    "small-temple": {
      "final": [
        [
          33,
          32,
          0
        ]
      ],
      "site": [
        [
          33,
          32,
          1
        ]
      ]
    },
    "small-tower": {
      "final": [
        [
          33,
          11,
          0
        ],
        [
          33,
          11,
          2
        ]
      ],
      "site": [
        [
          33,
          11,
          1
        ]
      ]
    },
    "stonecutter": {
      "final": [
        [
          33,
          2,
          0
        ]
      ],
      "site": [
        [
          33,
          2,
          1
        ]
      ]
    },
    "storage": {
      "final": [
        [
          33,
          10,
          0
        ],
        [
          33,
          10,
          1
        ],
        [
          33,
          10,
          2
        ],
        [
          33,
          10,
          3
        ],
        [
          33,
          10,
          4
        ],
        [
          33,
          10,
          5
        ]
      ],
      "site": []
    },
    "sulfur-mine": {
      "final": [
        [
          33,
          23,
          0
        ]
      ],
      "site": [
        [
          33,
          23,
          1
        ]
      ]
    },
    "toolsmith": {
      "final": [
        [
          33,
          8,
          0
        ]
      ],
      "site": [
        [
          33,
          8,
          1
        ]
      ]
    },
    "waterworks": {
      "final": [
        [
          33,
          26,
          0
        ]
      ],
      "site": [
        [
          33,
          26,
          1
        ]
      ]
    },
    "weaponsmith": {
      "final": [
        [
          33,
          9,
          0
        ]
      ],
      "site": [
        [
          33,
          9,
          1
        ]
      ]
    },
    "woodcutter": {
      "final": [
        [
          33,
          37,
          0
        ]
      ],
      "site": [
        [
          33,
          37,
          1
        ]
      ]
    }
  },
  "amazon": {
    "alchemist": {
      "final": [
        [
          43,
          0,
          0
        ]
      ],
      "site": [
        [
          43,
          0,
          1
        ]
      ]
    },
    "bakery": {
      "final": [
        [
          43,
          28,
          0
        ]
      ],
      "site": [
        [
          43,
          28,
          1
        ]
      ]
    },
    "barracks": {
      "final": [
        [
          43,
          37,
          0
        ]
      ],
      "site": [
        [
          43,
          37,
          1
        ]
      ]
    },
    "beekeeper": {
      "final": [
        [
          43,
          3,
          0
        ]
      ],
      "site": [
        [
          43,
          3,
          1
        ]
      ]
    },
    "castle": {
      "final": [
        [
          43,
          21,
          0
        ],
        [
          43,
          21,
          2
        ]
      ],
      "site": [
        [
          43,
          21,
          1
        ]
      ]
    },
    "coal-mine": {
      "final": [
        [
          43,
          11,
          0
        ]
      ],
      "site": [
        [
          43,
          11,
          1
        ]
      ]
    },
    "donkey-farm": {
      "final": [
        [
          43,
          38,
          0
        ]
      ],
      "site": [
        [
          43,
          38,
          1
        ]
      ]
    },
    "fisher": {
      "final": [
        [
          43,
          27,
          0
        ]
      ],
      "site": [
        [
          43,
          27,
          1
        ]
      ]
    },
    "forester": {
      "final": [
        [
          43,
          12,
          0
        ]
      ],
      "site": [
        [
          43,
          12,
          1
        ]
      ]
    },
    "gem-mine": {
      "final": [
        [
          43,
          1,
          0
        ]
      ],
      "site": [
        [
          43,
          1,
          1
        ]
      ]
    },
    "gold-mine": {
      "final": [
        [
          43,
          10,
          0
        ]
      ],
      "site": [
        [
          43,
          10,
          1
        ]
      ]
    },
    "gold-smelter": {
      "final": [
        [
          43,
          13,
          0
        ]
      ],
      "site": [
        [
          43,
          13,
          1
        ]
      ]
    },
    "grain-farm": {
      "final": [
        [
          43,
          26,
          0
        ]
      ],
      "site": [
        [
          43,
          26,
          1
        ]
      ]
    },
    "harbor": {
      "final": [
        [
          43,
          48,
          0
        ]
      ],
      "site": [
        [
          43,
          48,
          1
        ]
      ]
    },
    "healers-hut": {
      "final": [
        [
          43,
          34,
          0
        ]
      ],
      "site": [
        [
          43,
          34,
          1
        ]
      ]
    },
    "iron-mine": {
      "final": [
        [
          43,
          9,
          0
        ]
      ],
      "site": [
        [
          43,
          9,
          1
        ]
      ]
    },
    "iron-smelter": {
      "final": [
        [
          43,
          14,
          0
        ]
      ],
      "site": [
        [
          43,
          14,
          1
        ]
      ]
    },
    "large-residence": {
      "final": [
        [
          43,
          31,
          0
        ]
      ],
      "site": [
        [
          43,
          31,
          1
        ]
      ]
    },
    "large-temple": {
      "final": [
        [
          43,
          36,
          0
        ]
      ],
      "site": [
        [
          43,
          36,
          1
        ]
      ]
    },
    "large-tower": {
      "final": [
        [
          43,
          23,
          0
        ],
        [
          43,
          23,
          2
        ]
      ],
      "site": [
        [
          43,
          23,
          1
        ]
      ]
    },
    "lookout-tower": {
      "final": [
        [
          43,
          7,
          0
        ]
      ],
      "site": [
        [
          43,
          7,
          1
        ]
      ]
    },
    "marketplace": {
      "final": [
        [
          43,
          33,
          0
        ],
        [
          43,
          33,
          1
        ]
      ],
      "site": [
        [
          43,
          33,
          2
        ],
        [
          43,
          33,
          3
        ]
      ]
    },
    "mead-brewery": {
      "final": [
        [
          43,
          4,
          0
        ]
      ],
      "site": [
        [
          43,
          4,
          1
        ]
      ]
    },
    "medium-residence": {
      "final": [
        [
          43,
          30,
          0
        ]
      ],
      "site": [
        [
          43,
          30,
          1
        ]
      ]
    },
    "mill": {
      "final": [
        [
          43,
          19,
          0
        ]
      ],
      "site": [
        [
          43,
          19,
          1
        ]
      ]
    },
    "pig-farm": {
      "final": [
        [
          43,
          25,
          0
        ]
      ],
      "site": [
        [
          43,
          25,
          1
        ]
      ]
    },
    "sawmill": {
      "final": [
        [
          43,
          6,
          0
        ]
      ],
      "site": [
        [
          43,
          6,
          1
        ]
      ]
    },
    "shipyard": {
      "final": [
        [
          43,
          47,
          0
        ]
      ],
      "site": [
        [
          43,
          47,
          1
        ]
      ]
    },
    "slaughterhouse": {
      "final": [
        [
          43,
          18,
          0
        ]
      ],
      "site": [
        [
          43,
          18,
          1
        ]
      ]
    },
    "small-residence": {
      "final": [
        [
          43,
          29,
          0
        ]
      ],
      "site": [
        [
          43,
          29,
          1
        ]
      ]
    },
    "small-temple": {
      "final": [
        [
          43,
          35,
          0
        ],
        [
          43,
          35,
          2
        ]
      ],
      "site": [
        [
          43,
          35,
          1
        ]
      ]
    },
    "small-tower": {
      "final": [
        [
          43,
          22,
          0
        ],
        [
          43,
          22,
          2
        ]
      ],
      "site": [
        [
          43,
          22,
          1
        ]
      ]
    },
    "stonecutter": {
      "final": [
        [
          43,
          8,
          0
        ]
      ],
      "site": [
        [
          43,
          8,
          1
        ]
      ]
    },
    "storage": {
      "final": [
        [
          43,
          17,
          0
        ],
        [
          43,
          17,
          1
        ],
        [
          43,
          17,
          2
        ],
        [
          43,
          17,
          3
        ],
        [
          43,
          17,
          4
        ],
        [
          43,
          17,
          5
        ]
      ],
      "site": []
    },
    "sulfur-mine": {
      "final": [
        [
          43,
          2,
          0
        ]
      ],
      "site": [
        [
          43,
          2,
          1
        ]
      ]
    },
    "toolsmith": {
      "final": [
        [
          43,
          15,
          0
        ]
      ],
      "site": [
        [
          43,
          15,
          1
        ]
      ]
    },
    "waterworks": {
      "final": [
        [
          43,
          24,
          0
        ]
      ],
      "site": [
        [
          43,
          24,
          1
        ]
      ]
    },
    "weaponsmith": {
      "final": [
        [
          43,
          16,
          0
        ]
      ],
      "site": [
        [
          43,
          16,
          1
        ]
      ]
    },
    "woodcutter": {
      "final": [
        [
          43,
          5,
          0
        ]
      ],
      "site": [
        [
          43,
          5,
          1
        ]
      ]
    }
  }
}

export const ORIGINAL_FACTION_MOVABLES: Record<Race, readonly MovableSpriteRef[]> = {
  roman: [
    { key: 'ship:ferry', file: 36, sequence: 7, frames: 'all' },
    { key: 'ship:cargo', file: 36, sequence: 3, frames: 'all' },
    { key: 'siege:catapult', file: 12, sequence: 0, frames: [0, 1, 2, 3, 4, 5] },
  ],
  egyptian: [
    { key: 'egyptian/worker', file: 20, sequence: 0, frames: 'all', playerColored: true },
    { key: 'egyptian/carry:plank', file: 20, sequence: 1, frames: 'all', playerColored: true },
    { key: 'egyptian/carry:stone', file: 20, sequence: 2, frames: 'all', playerColored: true },
    { key: 'egyptian/carry:log', file: 20, sequence: 4, frames: 'all', playerColored: true },
    { key: 'egyptian/carry:gold', file: 20, sequence: 14, frames: 'all', playerColored: true },
    { key: 'egyptian/carry:keg', file: 20, sequence: 55, frames: 'all', playerColored: true },
    { key: 'egyptian/priest', file: 21, sequence: 183, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:swordsman-1', file: 22, sequence: 14, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:swordsman-2', file: 22, sequence: 16, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:swordsman-3', file: 22, sequence: 15, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:swordsman-1', file: 22, sequence: 22, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:swordsman-2', file: 22, sequence: 23, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:swordsman-3', file: 22, sequence: 24, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:pikeman-1', file: 22, sequence: 17, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:pikeman-2', file: 22, sequence: 19, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:pikeman-3', file: 22, sequence: 18, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:pikeman-1', file: 22, sequence: 25, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:pikeman-2', file: 22, sequence: 26, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:pikeman-3', file: 22, sequence: 27, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:bowman-1', file: 22, sequence: 20, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:bowman-2', file: 22, sequence: 28, frames: 'all', playerColored: true },
    { key: 'egyptian/soldier:bowman-3', file: 22, sequence: 21, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:bowman-1', file: 22, sequence: 29, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:bowman-2', file: 22, sequence: 30, frames: 'all', playerColored: true },
    { key: 'egyptian/strike:bowman-3', file: 22, sequence: 31, frames: 'all', playerColored: true },
    { key: 'ship:egyptian/ferry', file: 36, sequence: 15, frames: 'all' },
    { key: 'ship:egyptian/cargo', file: 36, sequence: 11, frames: 'all' },
  ],
  asian: [
    { key: 'asian/worker', file: 30, sequence: 0, frames: 'all', playerColored: true },
    { key: 'asian/carry:plank', file: 30, sequence: 1, frames: 'all', playerColored: true },
    { key: 'asian/carry:stone', file: 30, sequence: 2, frames: 'all', playerColored: true },
    { key: 'asian/carry:log', file: 30, sequence: 4, frames: 'all', playerColored: true },
    { key: 'asian/carry:gold', file: 30, sequence: 14, frames: 'all', playerColored: true },
    { key: 'asian/carry:rice', file: 30, sequence: 58, frames: 'all', playerColored: true },
    { key: 'asian/carry:liquor', file: 30, sequence: 55, frames: 'all', playerColored: true },
    { key: 'asian/priest', file: 31, sequence: 201, frames: 'all', playerColored: true },
    { key: 'asian/soldier:swordsman-1', file: 32, sequence: 9, frames: 'all', playerColored: true },
    { key: 'asian/soldier:swordsman-2', file: 32, sequence: 11, frames: 'all', playerColored: true },
    { key: 'asian/soldier:swordsman-3', file: 32, sequence: 10, frames: 'all', playerColored: true },
    { key: 'asian/strike:swordsman-1', file: 32, sequence: 12, frames: 'all', playerColored: true },
    { key: 'asian/strike:swordsman-2', file: 32, sequence: 13, frames: 'all', playerColored: true },
    { key: 'asian/strike:swordsman-3', file: 32, sequence: 14, frames: 'all', playerColored: true },
    { key: 'asian/soldier:pikeman-1', file: 32, sequence: 15, frames: 'all', playerColored: true },
    { key: 'asian/soldier:pikeman-2', file: 32, sequence: 17, frames: 'all', playerColored: true },
    { key: 'asian/soldier:pikeman-3', file: 32, sequence: 16, frames: 'all', playerColored: true },
    { key: 'asian/strike:pikeman-1', file: 32, sequence: 18, frames: 'all', playerColored: true },
    { key: 'asian/strike:pikeman-2', file: 32, sequence: 19, frames: 'all', playerColored: true },
    { key: 'asian/strike:pikeman-3', file: 32, sequence: 20, frames: 'all', playerColored: true },
    { key: 'asian/soldier:bowman-1', file: 32, sequence: 21, frames: 'all', playerColored: true },
    { key: 'asian/soldier:bowman-2', file: 32, sequence: 23, frames: 'all', playerColored: true },
    { key: 'asian/soldier:bowman-3', file: 32, sequence: 22, frames: 'all', playerColored: true },
    { key: 'asian/strike:bowman-1', file: 32, sequence: 24, frames: 'all', playerColored: true },
    { key: 'asian/strike:bowman-2', file: 32, sequence: 25, frames: 'all', playerColored: true },
    { key: 'asian/strike:bowman-3', file: 32, sequence: 26, frames: 'all', playerColored: true },
    { key: 'ship:asian/ferry', file: 36, sequence: 19, frames: 'all' },
    { key: 'ship:asian/cargo', file: 36, sequence: 23, frames: 'all' },
  ],
  amazon: [
    { key: 'amazon/soldier:swordsman-2', file: 42, sequence: 9, frames: 'all', playerColored: true },
    { key: 'amazon/soldier:swordsman-3', file: 42, sequence: 8, frames: 'all', playerColored: true },
    { key: 'amazon/strike:swordsman-1', file: 42, sequence: 10, frames: 'all', playerColored: true },
    { key: 'amazon/strike:swordsman-2', file: 42, sequence: 11, frames: 'all', playerColored: true },
    { key: 'amazon/strike:swordsman-3', file: 42, sequence: 12, frames: 'all', playerColored: true },
    { key: 'amazon/soldier:pikeman-2', file: 42, sequence: 15, frames: 'all', playerColored: true },
    { key: 'amazon/soldier:pikeman-3', file: 42, sequence: 14, frames: 'all', playerColored: true },
    { key: 'amazon/strike:pikeman-1', file: 42, sequence: 16, frames: 'all', playerColored: true },
    { key: 'amazon/strike:pikeman-2', file: 42, sequence: 17, frames: 'all', playerColored: true },
    { key: 'amazon/strike:pikeman-3', file: 42, sequence: 18, frames: 'all', playerColored: true },
    { key: 'amazon/soldier:bowman-2', file: 42, sequence: 21, frames: 'all', playerColored: true },
    { key: 'amazon/soldier:bowman-3', file: 42, sequence: 20, frames: 'all', playerColored: true },
    { key: 'amazon/strike:bowman-1', file: 42, sequence: 22, frames: 'all', playerColored: true },
    { key: 'amazon/strike:bowman-2', file: 42, sequence: 23, frames: 'all', playerColored: true },
    { key: 'amazon/strike:bowman-3', file: 42, sequence: 24, frames: 'all', playerColored: true },
    { key: 'ship:amazon/ferry', file: 46, sequence: 7, frames: 'all' },
    { key: 'ship:amazon/cargo', file: 46, sequence: 3, frames: 'all' },
  ],
}

/** Non-identity sequence remappings for Amazons Demo DAT files (full Gold/History Edition uses identity). */
export const AMAZON_DEMO_DAT_REMAPPINGS: Record<number, readonly number[]> = {}
