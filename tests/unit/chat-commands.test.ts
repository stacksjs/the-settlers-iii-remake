import { describe, expect, it } from 'bun:test'
import { extractMapPin, formatSitrep, parseSmartChatInput, splitMessagePins } from '../../resources/game/chat-commands'

const SNAP = {
  settlers: 62,
  soldiers: 14,
  buildings: 18,
  planks: 24,
  stone: 11,
  gold: 6,
  iron: 9,
  food: 31,
  tileX: 48,
  tileY: 73,
}

describe('smart in-game chat commands', () => {
  it('routes /t and /all audience prefixes and composes with nested commands', () => {
    const teamMsg = parseSmartChatInput('/t Cover the stone bridge', SNAP)
    expect(teamMsg).toEqual({ kind: 'send', audience: 'team', text: 'Cover the stone bridge', pin: undefined })

    const teamPing = parseSmartChatInput('/team /ping Enemy catapult!', SNAP)
    expect(teamPing).toEqual({
      kind: 'send',
      audience: 'team',
      text: '[48, 73] Enemy catapult!',
      pin: { x: 48, y: 73, label: 'Enemy catapult!' },
    })

    const allGg = parseSmartChatInput('/all /gg', SNAP)
    expect(allGg).toEqual({ kind: 'send', audience: 'all', text: 'Well played, GG!', pin: undefined })
  })

  it('expands /ping, @ping inline tokens, and numbered tactical callouts with map pins', () => {
    const ping = parseSmartChatInput('/ping Gold mountain here', SNAP)
    expect(ping).toEqual({
      kind: 'send',
      text: '[48, 73] Gold mountain here',
      pin: { x: 48, y: 73, label: 'Gold mountain here' },
    })

    const inline = parseSmartChatInput('Build a tower at @ping soon', SNAP)
    expect(inline).toEqual({
      kind: 'send',
      text: 'Build a tower at [48, 73] soon',
      pin: { x: 48, y: 73, label: 'Build a tower at  soon' },
    })

    const needTroops = parseSmartChatInput('/5', SNAP)
    expect(needTroops.kind).toBe('send')
    if (needTroops.kind === 'send') {
      expect(needTroops.audience).toBe('team')
      expect(needTroops.text).toContain('[48, 73]')
      expect(needTroops.pin).toEqual({ x: 48, y: 73, label: 'Need soldiers to reinforce here!' })
    }
  })

  it('formats live settlement sitreps for /status, /res, and /army', () => {
    expect(formatSitrep(SNAP, 'full')).toContain('62 settlers (14 soldiers)')
    expect(formatSitrep(SNAP, 'res')).toContain('24 planks')
    expect(formatSitrep(SNAP, 'army')).toContain('14 soldiers')

    const resCmd = parseSmartChatInput('/res', SNAP)
    expect(resCmd.kind).toBe('send')
    if (resCmd.kind === 'send') expect(resCmd.text).toContain('6 gold')
  })

  it('returns local help lines for /help without transmitting', () => {
    const help = parseSmartChatInput('/help', SNAP)
    expect(help.kind).toBe('local')
    if (help.kind === 'local') {
      expect(help.lines.length).toBeGreaterThanOrEqual(2)
      expect(help.lines[0]).toContain('/ping')
    }
  })

  it('extracts and splits clickable [x, y] coordinate tokens cleanly', () => {
    expect(extractMapPin('Attack [12, 99] now!')).toEqual({ x: 12, y: 99, label: 'Attack  now!' })
    expect(extractMapPin('Plain text without coordinates')).toBeNull()

    const parts = splitMessagePins('Move [12, 99] then [30, 44]!')
    expect(parts).toEqual([
      { kind: 'text', text: 'Move ' },
      { kind: 'pin', text: '[12, 99]', x: 12, y: 99 },
      { kind: 'text', text: ' then ' },
      { kind: 'pin', text: '[30, 44]', x: 30, y: 44 },
      { kind: 'text', text: '!' },
    ])
  })
})
