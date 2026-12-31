import { closeSharedBrowsers, launch } from '@stacksjs/testing/browser'
import { resolve } from 'node:path'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'

const keys = ['egyptian', 'asian'].flatMap(civ => GOLD_ENGINEERING.buildings
  .filter(b => !b.id.endsWith('-hall') && (!b.civilizations || b.civilizations.includes(civ)))
  .map(b => civ + '/' + b.id))
const build = await Bun.build({ entrypoints: [Bun.resolveSync('@stacksjs/ts-game-engine/rendering/settlement-art', process.cwd())], target: 'browser', format: 'esm' })
if (!build.success) throw new AggregateError(build.logs, 'Cannot bundle building art')
const source = await build.outputs[0]!.text()
const { cdp, close } = await launch()
try {
  const result = await cdp.evaluate<{ sheet: string, distinct: number, icons: number, released: boolean }>(`(async () => {
    const { createSettlementArt } = await import('data:text/javascript;base64,${Buffer.from(source).toString('base64')}')
    const art = createSettlementArt(document), sheet = document.createElement('canvas')
    const keys = ${JSON.stringify(keys)}, distinct = new Set(), icons = new Set()
    sheet.width = 1100; sheet.height = Math.ceil(keys.length / 10) * 134
    const ctx = sheet.getContext('2d')
    ctx.fillStyle = '#596a32'; ctx.fillRect(0,0,sheet.width,sheet.height)
    ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffffcc'
    const first = art.surface('building:' + keys[0], '#ee1100').image
    for (const [i, key] of keys.entries()) {
      const { image, offsetX, offsetY } = art.surface('building:' + key, '#ee1100')
      if (art.surface('site:' + key, '#ee1100').image !== image) throw Error('Site mismatch ' + key)
      const { data } = image.getContext('2d').getImageData(0,0,image.width,image.height)
      let tint = 0, count = 0
      for (let j = 0; j < data.length; j += 4) {
        if (data[j] === 238 && data[j + 1] === 17 && !data[j + 2]) tint++
        if (data[j + 3] === 255) count++
      }
      if (!tint || count < 600 || offsetX <= -55 || offsetY <= -95 || image.width + offsetX >= 55 || image.height + offsetY >= 27) throw Error('Incomplete or clipped ' + [key, tint, count, offsetX, offsetY, image.width, image.height])
      distinct.add(image.toDataURL())
      icons.add(art.icon('building:' + key))
      const x = 55 + i % 10 * 110, y = Math.floor(i / 10) * 134 + 94
      ctx.drawImage(image, x + offsetX, y + offsetY)
      ctx.fillText(key.split('/')[1], x, y + 35)
    }
    for (const key of ['building:castle','building:amazon/castle','site:egyptian/ballista-hall','siege:asian/cannon','building:asian/unknown'])
      if (art.surface(key, '#ee1100')) throw Error('Wrong sprite ' + key)
    if (first.width) throw Error('Unbounded cache')
    const last = art.surface('building:asian/large-tower', '#ee1100').image
    art.dispose()
    return { sheet: sheet.toDataURL().split(',')[1], distinct: distinct.size, icons: icons.size, released: !last.width }
  })()`)
  const { sheet, ...proof } = result
  const shots = resolve('storage/framework/runtime/shots')
  await Bun.write(resolve(shots, 'settlement-art.png'), Buffer.from(sheet, 'base64'))
  await Bun.write(resolve(shots, 'settlement-art.json'), JSON.stringify({ ...proof, keys, errors: cdp.errors }, null, 2))
  if (!proof.released || proof.distinct !== keys.length || proof.icons !== keys.length || cdp.errors.length) throw new Error(JSON.stringify(proof))
  console.log('Verified ' + keys.length + ' distinct buildings, construction frames and menu icons.')
}
finally { await close(); await closeSharedBrowsers() }
