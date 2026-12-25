import { launch, navigate } from '@stacksjs/testing/browser'
import { signInCookie, type Who } from './session'
import { touchControls } from './touch-controls'

export function onlinePlayers(base: string, shots: string, suite: string, steps: string[]) {
  const browsers: Awaited<ReturnType<typeof launch>>[] = []
  async function open(who: Who) {
    const session = await signInCookie(base, who)
    const phone = who === 'fourth'
    const viewport = { width: phone ? 390 : 1280, height: phone ? 844 : 900, deviceScaleFactor: 1 }
    const browser = await launch({ viewport })
    browsers.push(browser)
    const { cdp } = browser
    await cdp.send('Network.setCookie', { ...session, url: base, httpOnly: true })
    if (phone) await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
    if (!await navigate(cdp, new URL('multiplayer', base).href)) throw new Error('No lobby')
    const controls = touchControls(cdp, shots, suite + '-' + who, steps)
    const { check } = controls
    async function fill(id: string, value: string) {
      await check('Can edit ' + id, `!!document.querySelector('#${id}:enabled')`, 12000)
      await cdp.evaluate(`(() => {
        const el = document.getElementById('${id}')
        el.value = ${JSON.stringify(value)}
        for (const event of ['input', 'change']) el.dispatchEvent(new Event(event, { bubbles: true }))
        return true
      })()`)
    }
    async function join(code: string, civilization: string) {
      await fill('match-code', code)
      await fill('join-civ', civilization)
      await controls.button('main', 'Join')
      await check(who + ' seated', "!!document.querySelector('#waiting-host')", 16000)
    }
    return { ...controls, cdp, join, fill, who }
  }
  return { browsers, open }
}
