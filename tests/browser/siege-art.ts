import { closeSharedBrowsers, launch } from '@stacksjs/testing/browser'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const build = await Bun.build({ entrypoints: [Bun.resolveSync('@stacksjs/ts-game-engine/rendering/siege-art', process.cwd())], target: 'browser', format: 'esm' })
if (!build.success || build.outputs.length !== 1) throw new AggregateError(build.logs, 'Cannot bundle siege art')
const source = await build.outputs[0]!.text()
const { cdp, close } = await launch()
try {
  const result = await cdp.evaluate<{ png: string, counts: number[], distinct: number, icons: number, released: boolean }>(`(async () => {
    const { createSiegeArt } = await import('data:text/javascript;base64,${Buffer.from(source).toString('base64')}')
    const art = createSiegeArt(document), sheet = document.createElement('canvas')
    sheet.width = 1128; sheet.height = 720
    const ctx = sheet.getContext('2d'), hashes = new Set(), counts = []
    ctx.fillStyle = '#596a32'; ctx.fillRect(0,0,sheet.width,sheet.height)
    ctx.imageSmoothingEnabled = false
    const color = '#ee1100'
    const first = art.surface('building:catapult-hall', 0, color).image
    const rows = ['catapult', 'ballista', 'cannon', 'war-gong']
    for (const [i, id] of rows.entries()) {
      const hall = id.replace('war-', '') + '-hall'
      for (let d = -1; d < 6; d++) {
        const key = d < 0 ? 'building:' + hall : 'siege:' + id
        const { image } = art.surface(key, Math.max(0, d), color)
        if (d < 0 && image !== art.surface('site:' + hall, 0, color).image) throw Error('Construction mismatch')
        const { data } = image.getContext('2d').getImageData(0,0,image.width,image.height)
        let count = 0, tint = 0
        for (let p = 0; p < data.length; p += 4) {
          if (data[p + 3] === 255) count++
          if (data[p] === 238 && data[p + 1] === 17 && data[p + 2] === 0) tint++
        }
        if (!tint || count < (d < 0 ? 1000 : 120)) throw Error('Incomplete art ' + key)
        counts.push(count); hashes.add(image.toDataURL())
        ctx.drawImage(image, d < 0 ? 6 : 216 + d * 152, i * 180 + (d < 0 ? 6 : 36), 3 * image.width, 3 * image.height)
      }
    }
    const icons = new Set(Object.values(art.icons())).size
    for (let i = 0; i < 96; i++) art.surface('siege:cannon', i % 6, 'rgb(0,' + i + ',22)')
    const last = art.surface('siege:cannon', 0, color).image
    if (first.width || !last.width) throw Error('Unbounded cache')
    art.dispose()
    return { png: sheet.toDataURL().split(',')[1], counts, distinct: hashes.size, icons, released: !last.width }
  })()`)
  const { png, ...proof } = result
  const shots = resolve('storage/framework/runtime/shots')
  await mkdir(shots, { recursive: true })
  await Bun.write(resolve(shots, 'siege-art.png'), Buffer.from(png, 'base64'))
  await Bun.write(resolve(shots, 'siege-art.json'), JSON.stringify({ ...proof, errors: cdp.errors }, null, 2))
  if (proof.distinct !== 28 || proof.icons !== 4 || !proof.released || cdp.errors.length) throw new Error('Incomplete sprite coverage')
  console.log('Verified four workshop icons and 28 distinct map sprites.')
}
finally { await close(); await closeSharedBrowsers() }
