import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluateHeraldAlert, heraldForRace, heraldOutcomeLine } from '../../resources/game/herald-tutorial'

describe('Wave 11: Royal Herald v2, ?seed/?daily deep links, visual polish, Commander Compare & wake-lock', () => {
  test('surfaces reactive mid-game Herald alerts prioritized by urgency and faction epilogues', () => {
    const marcus = heraldForRace('roman')
    const imhotep = heraldForRace('egyptian')

    // Invaders take top urgent priority
    const invaderAlert = evaluateHeraldAlert(marcus, { invaders: 4, depletedMines: 2, fightingPowerPercent: 125 })
    expect(invaderAlert?.mood).toBe('urgent')
    expect(invaderAlert?.actionKind).toBe('invader')
    expect(invaderAlert?.line).toContain('4 hostile soldiers')

    // Depleted mines surface when border is safe
    const mineAlert = evaluateHeraldAlert(marcus, { invaders: 0, depletedMines: 2, fightingPowerPercent: 105 })
    expect(mineAlert?.mood).toBe('advising')
    expect(mineAlert?.actionKind).toBe('mines')

    // High Kampfkraft celebrates gold-boosted morale
    const moraleAlert = evaluateHeraldAlert(imhotep, { invaders: 0, depletedMines: 0, fightingPowerPercent: 128 })
    expect(moraleAlert?.mood).toBe('celebrating')
    expect(moraleAlert?.actionKind).toBe('share')
    expect(moraleAlert?.line).toContain('Horus')

    // Quiet baseline returns null
    expect(evaluateHeraldAlert(marcus, { invaders: 0, depletedMines: 0, fightingPowerPercent: 100 })).toBeNull()

    // Victory and defeat epilogues include persona name and deity
    expect(heraldOutcomeLine(marcus, 'won')).toContain('Jupiter')
    expect(heraldOutcomeLine(imhotep, 'lost')).toContain('Imhotep')
  })

  test('wires end-to-end ?seed/?daily boot, D duplicate hotkey, Herald v2 without extra AudioContext or role=status collision, and native wake-lock', () => {
    const herald = readFileSync(resolve('resources/game/herald-tutorial.ts'), 'utf8')
    expect(herald).not.toContain('new AudioContext')
    expect(herald).not.toContain('webkitAudioContext')

    const play = readFileSync(resolve('resources/views/play.stx'), 'utf8')
    const heraldUi = readFileSync(resolve('resources/components/game/RoyalHerald.stx'), 'utf8')
    const economyUi = readFileSync(resolve('resources/components/game/SidebarEconomy.stx'), 'utf8')
    const outcomeUi = readFileSync(resolve('resources/components/game/OutcomeChronicle.stx'), 'utf8')
    expect(play).toContain('useRoute().query.seed')
    expect(play).toContain('useRoute().query.daily')
    expect(play).toContain('useRoute().query.template')
    expect(play).toContain("@include('../components/game/RoyalHerald')")
    expect(play).toContain("@include('../components/game/SetupDialog')")
    expect(play).toContain("@include('../components/game/SidebarEconomy')")
    expect(play).toContain("@include('../components/game/SidebarMilitary')")
    expect(play).toContain("@include('../components/game/SidebarInspector')")
    expect(heraldUi).toContain('herald-celebrate-banner" aria-live="polite"')
    expect(heraldUi).not.toContain('herald-celebrate-banner" role="status"')
    expect(heraldUi).toContain('!view().training')
    expect(heraldUi).toContain('right:16px; left:auto;')
    expect(outcomeUi).not.toContain('milestone-toast" role="status"')
    expect(outcomeUi).not.toContain('chat-toast-stack" role="status"')
    expect(play).toContain('heraldCadenceDue(')
    expect(economyUi).toContain('data-herald-recommended')
    expect(play).toContain('syncWebWakeLock(')

    const renderer = readFileSync(resolve('resources/game/renderer.ts'), 'utf8')
    expect(renderer).toContain('frameColorblind')
    expect(renderer).toContain("outcome === 'won' ? 'spell-bless' : 'ember'")

    const players = readFileSync(resolve('resources/views/players.stx'), 'utf8')
    expect(players).toContain('Head-to-Head Commander Compare')
    expect(players).toContain('shareRivalry()')

    const highscores = readFileSync(resolve('resources/views/highscores.stx'), 'utf8')
    expect(highscores).toContain('shareRecord(')

    const apiRoutes = readFileSync(resolve('routes/api.ts'), 'utf8')
    const home = readFileSync(resolve('resources/views/index.stx'), 'utf8')
    expect(apiRoutes).toContain("route.get('/guilds', 'Actions/Social/ListGuildsAction')")
    expect(home).toContain("fetch('/api/guilds?limit=1'")
    expect(home).not.toContain('/api/social/guilds')

    const nativeGame = readFileSync(resolve('resources/native/Game.stx'), 'utf8')
    expect(nativeGame).toContain('setNativeWakeLock(')
    expect(nativeGame).toContain('keepAwake')
  })
})
