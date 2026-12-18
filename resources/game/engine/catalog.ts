import type { RulesProfile } from './rules'
import roman020 from './profiles/roman-engineering-0.2.0.json'
import roman030 from './profiles/roman-engineering-0.3.0.json'
import roman040 from './profiles/roman-engineering-0.4.0.json'
import roman050 from './profiles/roman-engineering-0.5.0.json'
import roman060 from './profiles/roman-engineering-0.6.0.json'
import roman070 from './profiles/roman-engineering-0.7.0.json'
import roman080 from './profiles/roman-engineering-0.8.0.json'
import roman090 from './profiles/roman-engineering-0.9.0.json'
import roman0100 from './profiles/roman-engineering-0.10.0.json'
import roman0110 from './profiles/roman-engineering-0.11.0.json'
import roman0120 from './profiles/roman-engineering-0.12.0.json'
import roman0130 from './profiles/roman-engineering-0.13.0.json'
import roman0140 from './profiles/roman-engineering-0.14.0.json'
import roman0150 from './profiles/roman-engineering-0.15.0.json'
import roman0160 from './profiles/roman-engineering-0.16.0.json'
import roman0170 from './profiles/roman-engineering-0.17.0.json'
import roman0180 from './profiles/roman-engineering-0.18.0.json'
import roman0190 from './profiles/roman-engineering-0.19.0.json'
import roman0200 from './profiles/roman-engineering-0.20.0.json'
import roman0210 from './profiles/roman-engineering-0.21.0.json'
import roman0220 from './profiles/roman-engineering-0.22.0.json'
import roman0230 from './profiles/roman-engineering-0.23.0.json'
import roman0240 from './profiles/roman-engineering-0.24.0.json'
import roman0250 from './profiles/roman-engineering-0.25.0.json'
import amazon010 from './profiles/amazon-engineering-0.1.0.json'
import amazon020 from './profiles/amazon-engineering-0.2.0.json'
import amazon030 from './profiles/amazon-engineering-0.3.0.json'
import amazon040 from './profiles/amazon-engineering-0.4.0.json'
import amazon050 from './profiles/amazon-engineering-0.5.0.json'
import amazon060 from './profiles/amazon-engineering-0.6.0.json'
import amazon070 from './profiles/amazon-engineering-0.7.0.json'
import amazon080 from './profiles/amazon-engineering-0.8.0.json'
import amazon090 from './profiles/amazon-engineering-0.9.0.json'
import asian010 from './profiles/asian-engineering-0.1.0.json'
import asian020 from './profiles/asian-engineering-0.2.0.json'
import asian030 from './profiles/asian-engineering-0.3.0.json'
import asian040 from './profiles/asian-engineering-0.4.0.json'
import asian050 from './profiles/asian-engineering-0.5.0.json'
import asian060 from './profiles/asian-engineering-0.6.0.json'
import asian070 from './profiles/asian-engineering-0.7.0.json'
import asian080 from './profiles/asian-engineering-0.8.0.json'
import asian090 from './profiles/asian-engineering-0.9.0.json'
import egyptian010 from './profiles/egyptian-engineering-0.1.0.json'
import egyptian020 from './profiles/egyptian-engineering-0.2.0.json'
import egyptian030 from './profiles/egyptian-engineering-0.3.0.json'
import egyptian040 from './profiles/egyptian-engineering-0.4.0.json'
import egyptian050 from './profiles/egyptian-engineering-0.5.0.json'
import egyptian060 from './profiles/egyptian-engineering-0.6.0.json'
import egyptian070 from './profiles/egyptian-engineering-0.7.0.json'
import egyptian080 from './profiles/egyptian-engineering-0.8.0.json'
import egyptian090 from './profiles/egyptian-engineering-0.9.0.json'
import { buildGoldProfile } from './gold-profile'
import { ROMAN_ENGINEERING, rulesIdentity, validateRules } from './rules'

/**
 * Every rules profile this build can play. Saves and replays name the profile
 * they were made with; earlier published profiles stay here, frozen as data, so
 * those games keep their rules instead of being refused or reinterpreted.
 */
const BASE_PUBLISHED: readonly RulesProfile[] = [validateRules(roman020 as unknown as RulesProfile), validateRules(roman030 as unknown as RulesProfile), validateRules(roman040 as unknown as RulesProfile), validateRules(roman050 as unknown as RulesProfile), validateRules(roman060 as unknown as RulesProfile), validateRules(roman070 as unknown as RulesProfile), validateRules(roman080 as unknown as RulesProfile), validateRules(roman090 as unknown as RulesProfile), validateRules(roman0100 as unknown as RulesProfile), validateRules(roman0110 as unknown as RulesProfile), validateRules(roman0120 as unknown as RulesProfile), validateRules(roman0130 as unknown as RulesProfile), validateRules(roman0140 as unknown as RulesProfile), validateRules(roman0150 as unknown as RulesProfile), validateRules(roman0160 as unknown as RulesProfile), validateRules(roman0170 as unknown as RulesProfile), validateRules(roman0180 as unknown as RulesProfile), validateRules(roman0190 as unknown as RulesProfile), validateRules(roman0200 as unknown as RulesProfile), validateRules(roman0210 as unknown as RulesProfile), validateRules(roman0220 as unknown as RulesProfile), validateRules(roman0230 as unknown as RulesProfile), validateRules(roman0240 as unknown as RulesProfile), validateRules(roman0250 as unknown as RulesProfile), ROMAN_ENGINEERING, validateRules(egyptian010 as unknown as RulesProfile), validateRules(egyptian020 as unknown as RulesProfile), validateRules(egyptian030 as unknown as RulesProfile), validateRules(egyptian040 as unknown as RulesProfile), validateRules(egyptian050 as unknown as RulesProfile), validateRules(egyptian060 as unknown as RulesProfile), validateRules(egyptian070 as unknown as RulesProfile), validateRules(egyptian080 as unknown as RulesProfile), validateRules(egyptian090 as unknown as RulesProfile), validateRules(asian010 as unknown as RulesProfile), validateRules(asian020 as unknown as RulesProfile), validateRules(asian030 as unknown as RulesProfile), validateRules(asian040 as unknown as RulesProfile), validateRules(asian050 as unknown as RulesProfile), validateRules(asian060 as unknown as RulesProfile), validateRules(asian070 as unknown as RulesProfile), validateRules(asian080 as unknown as RulesProfile), validateRules(asian090 as unknown as RulesProfile), validateRules(amazon010 as unknown as RulesProfile), validateRules(amazon020 as unknown as RulesProfile), validateRules(amazon030 as unknown as RulesProfile), validateRules(amazon040 as unknown as RulesProfile), validateRules(amazon050 as unknown as RulesProfile), validateRules(amazon060 as unknown as RulesProfile), validateRules(amazon070 as unknown as RulesProfile), validateRules(amazon080 as unknown as RulesProfile), validateRules(amazon090 as unknown as RulesProfile)]

/** The Egyptian engineering profile: manual costs, reference geometry, brewery/gem mine, Ballista Hall, naval/trade buildings, and Horus's eight interventions. */
const published = (id: string): RulesProfile => BASE_PUBLISHED.find(rules => rules.id === id && rules.version === '0.9.0')!
export const EGYPTIAN_ENGINEERING: RulesProfile = published('egyptian-engineering')
/** The Asian engineering profile: rice and liquor, a sulfur mine, the small and large pagoda. */
export const ASIAN_ENGINEERING: RulesProfile = published('asian-engineering')
/** The Amazon engineering profile: honey and mead, an alchemist's den, gem and sulfur mines. */
export const AMAZON_ENGINEERING: RulesProfile = published('amazon-engineering')
const frozen = (id: string, version: string): RulesProfile => BASE_PUBLISHED.find(rules => rules.id === id && rules.version === version)!
/**
 * The combined profile is composed from the faction profiles, so each of its versions names the faction versions
 * it was composed from. 0.1.0 stays as it was published, from Roman 0.23.0 and the 0.6.0 faction profiles.
 */
const GOLD_010: RulesProfile = buildGoldProfile({
  roman: frozen('roman-engineering', '0.23.0'),
  egyptian: frozen('egyptian-engineering', '0.6.0'),
  asian: frozen('asian-engineering', '0.6.0'),
  amazon: frozen('amazon-engineering', '0.6.0'),
})
/** 0.2.0 as it was published, from Roman 0.24.0 and the 0.7.0 faction profiles. */
const GOLD_020: RulesProfile = buildGoldProfile({
  roman: frozen('roman-engineering', '0.24.0'),
  egyptian: frozen('egyptian-engineering', '0.7.0'),
  asian: frozen('asian-engineering', '0.7.0'),
  amazon: frozen('amazon-engineering', '0.7.0'),
}, '0.2.0')
/** 0.3.0 as it was published, from Roman 0.25.0 and the 0.8.0 faction profiles. */
const GOLD_030: RulesProfile = buildGoldProfile({
  roman: frozen('roman-engineering', '0.25.0'),
  egyptian: frozen('egyptian-engineering', '0.8.0'),
  asian: frozen('asian-engineering', '0.8.0'),
  amazon: frozen('amazon-engineering', '0.8.0'),
}, '0.3.0')
/** Unified Settlers III Gold multi-civilization profile supporting all four factions simultaneously on one map. */
export const GOLD_ENGINEERING: RulesProfile = buildGoldProfile({
  roman: ROMAN_ENGINEERING,
  egyptian: EGYPTIAN_ENGINEERING,
  asian: ASIAN_ENGINEERING,
  amazon: AMAZON_ENGINEERING,
}, '0.4.0')

export const PUBLISHED_RULES: readonly RulesProfile[] = [...BASE_PUBLISHED, GOLD_010, GOLD_020, GOLD_030, GOLD_ENGINEERING]

export function rulesFor(identity: { id: string, version: string, digest: string }): RulesProfile | null {
  return PUBLISHED_RULES.find(rules => { const own = rulesIdentity(rules); return own.id === identity.id && own.version === identity.version && own.digest === identity.digest }) ?? null
}
