import type { launch } from '@stacksjs/testing/browser'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Point } from '@stacksjs/ts-game-engine/simulation'

export function touchControls(cdp: Awaited<ReturnType<typeof launch>>['cdp'], shots: string, suite: string, steps: string[]) {
  async function check(label: string, expression: string, ms = 5000) {
    const deadline = performance.now() + ms
    while (!await cdp.evaluate<boolean>(expression)) {
      if (performance.now() > deadline) throw new Error(label)
      await Bun.sleep(60)
    }
    steps.push(label)
  }
  const message = (part: string) => check(part, `document.querySelector('.advisor p')?.textContent.includes(${JSON.stringify(part)})`, 12000)
  async function shot(name: string) {
    const { data } = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(resolve(shots, `${suite}-${name}.png`), Buffer.from(data, 'base64'))
  }
  async function touch(type: string, ...points: Point[]) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ ...p, id: i + 1 })) })
    await Bun.sleep(65)
  }
  async function tap(point: Point) {
    await touch('touchStart', point)
    await touch('touchEnd')
  }
  async function press(key: string, code = key) {
    const windowsVirtualKeyCode = ({ Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 } as Record<string, number>)[key] ?? key.toUpperCase().charCodeAt(0)
    const input = key === 'Enter' ? '\r' : key.length === 1 ? key : ''
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text: input, unmodifiedText: input })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode })
    await Bun.sleep(70)
  }
  async function control(selector: string, label?: string) {
    const point = await cdp.evaluate<Point | null>(`(() => {
      const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find(b => !b.disabled && (${label === undefined} || [b.textContent.trim(),b.getAttribute('aria-label')].includes(${JSON.stringify(label)})))
      if (!b) return null
      b.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
      const r = b.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
      return b.contains(document.elementFromPoint(x,y)) ? {x,y} : null
    })()`)
    if (!point) throw new Error(`Cannot tap ${label ?? selector} in ${selector}`)
    await tap(point)
    steps.push(label ?? selector)
  }
  function button(parent: string, label: string) {
    return control(parent + ' button', label)
  }
  return { check, message, shot, press, button, control }
}
