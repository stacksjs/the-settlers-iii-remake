import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { S3Dat } from '../../scripts/lib/s3-dat'
import { datColorFromName, datIndexFromName, decodeSndBank, S3DatBrowser } from '../../resources/game/s3-dat-browser'

const demoDir = resolve(import.meta.dir, '../../storage/reference/demo')

test('detects DAT file indices and 565 vs 555 pixel formats from filenames', () => {
  expect(datIndexFromName('Gfx/Siedler3_23.f8007e01f.dat')).toBe(23)
  expect(datIndexFromName('siedler3_00.f7c003e01f.dat')).toBe(0)
  expect(datIndexFromName('siedler3_46.f8007e01f.dat')).toBe(46)
  expect(datIndexFromName('Siedler3_00.dat')).toBeNull()
  expect(datColorFromName('siedler3_23.f8007e01f.dat')).toBe('565')
  expect(datColorFromName('siedler3_23.f7c003e01f.dat')).toBe('555')
})

test('browser S3DatBrowser matches Node S3Dat pixel-for-pixel on real body, torso, and shadow frames', async () => {
  const datPath = resolve(demoDir, 'Gfx/Siedler3_42.f8007e01f.dat')
  if (!existsSync(datPath)) return
  const buf = await readFile(datPath)
  const nodeReader = new S3Dat(buf)
  const browserReader = new S3DatBrowser(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), '565')

  expect(browserReader.has(7, 0x106)).toBe(true)
  expect(browserReader.has(7, 0x3112)).toBe(true)
  expect(browserReader.has(1, 0x5982)).toBe(true)

  const nodeBody = nodeReader.decode(nodeReader.frames(7, 0x106)[0]!, '565')
  const browserBody = browserReader.decode(browserReader.frames(7, 0x106)[0]!, '565')
  expect(browserBody.width).toBe(nodeBody.width)
  expect(browserBody.height).toBe(nodeBody.height)
  expect(browserBody.offsetX).toBe(nodeBody.offsetX)
  expect(browserBody.offsetY).toBe(nodeBody.offsetY)
  expect(Buffer.from(browserBody.data).equals(nodeBody.data)).toBe(true)

  const nodeTorso = nodeReader.decode(nodeReader.frames(7, 0x3112)[0]!, 'torso')
  const browserTorso = browserReader.decode(browserReader.frames(7, 0x3112)[0]!, 'torso')
  expect(Buffer.from(browserTorso.data).equals(nodeTorso.data)).toBe(true)

  const nodeShadow = nodeReader.decode(nodeReader.frames(1, 0x5982)[0]!, 'shadow')
  const browserShadow = browserReader.decode(browserReader.frames(1, 0x5982)[0]!, 'shadow')
  expect(Buffer.from(browserShadow.data).equals(nodeShadow.data)).toBe(true)
})

test('decodeSndBank extracts valid PCM WAV buffers from Snd/Siedler3_00.dat', async () => {
  const sndPath = resolve(demoDir, 'Snd/Siedler3_00.dat')
  if (!existsSync(sndPath)) return
  const buf = await readFile(sndPath)
  const wavs = decodeSndBank(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  expect(Object.keys(wavs).length).toBeGreaterThanOrEqual(24)
  for (const key of ['wood', 'build', 'combat', 'click', 'desert', 'birds', 'river', 'mountain', 'raid', 'siege', 'donkey', 'shipLaunch', 'divine', 'victory']) {
    expect(wavs[key]).toBeDefined()
  }
  for (const wav of Object.values(wavs)) {
    const view = new DataView(wav)
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF')
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE')
    expect(view.getUint32(4, true)).toBe(wav.byteLength - 8)
  }
})
