export type AtmosphereMode = 'daylight' | 'dusk' | 'mist' | 'rain' | 'cycle'

/** Resolves the dynamic 8-minute weather/time-of-day cycle deterministically from world elapsed time. */
export function resolveCycleAtmosphere(timeSec: number): 'daylight' | 'dusk' | 'mist' {
  const phase = ((timeSec % 480) + 480) % 480
  if (phase < 300) return 'daylight'
  if (phase < 405) return 'dusk'
  return 'mist'
}

export interface AtmosphereRenderInput {
  ctx: CanvasRenderingContext2D
  rawMode: AtmosphereMode
  width: number
  height: number
  frameTime: number
  reduceMotion: boolean
  camera: { x: number, y: number, zoom: number }
  getCloudShadowSprite: () => HTMLCanvasElement | null
}

/** Draws daylight drifting cloud shadows, dusk gradient, mist banks, or rain streaks cleanly. */
export function drawAtmosphereLayer(input: AtmosphereRenderInput): void {
  const { ctx, rawMode, width, height, frameTime, reduceMotion, camera, getCloudShadowSprite } = input
  const mode = rawMode === 'cycle' ? resolveCycleAtmosphere(frameTime) : rawMode
  ctx.save()
  if (mode === 'dusk') {
    const grad = ctx.createLinearGradient(0, 0, 0, height)
    grad.addColorStop(0, 'rgba(224, 128, 48, 0.14)')
    grad.addColorStop(0.55, 'rgba(186, 98, 42, 0.08)')
    grad.addColorStop(1, 'rgba(38, 22, 54, 0.2)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
  }
  else if (mode === 'mist') {
    const grad = ctx.createLinearGradient(0, 0, 0, height)
    grad.addColorStop(0, 'rgba(208, 224, 232, 0.14)')
    grad.addColorStop(1, 'rgba(180, 204, 214, 0.06)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    if (!reduceMotion) {
      const t = frameTime * 0.00018
      ctx.fillStyle = 'rgba(226, 238, 244, 0.09)'
      for (let i = 0; i < 4; i++) {
        const cx = (((t * (90 + i * 24) + i * 240) % (width + 360)) - 180)
        const cy = height * (0.18 + i * 0.22)
        ctx.beginPath()
        ctx.ellipse(cx, cy, 170 + i * 28, 42 + i * 10, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  else if (mode === 'rain') {
    ctx.fillStyle = 'rgba(18, 32, 48, 0.14)'
    ctx.fillRect(0, 0, width, height)
    if (!reduceMotion) {
      const t = frameTime * 0.42
      ctx.strokeStyle = 'rgba(196, 226, 248, 0.28)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let i = 0; i < 64; i++) {
        const rx = ((i * 97 + t * 0.35) % (width + 80)) - 40
        const ry = ((i * 53 + t * 1.15) % (height + 60)) - 30
        ctx.moveTo(rx, ry)
        ctx.lineTo(rx - 5, ry + 14)
      }
      ctx.stroke()
    }
  }
  if (mode === 'daylight' && !reduceMotion) {
    // Soft drifting cloud shadows anchored in world space and blitted from a cached sprite
    // so viewport clipping during canvas resize never perturbs Bezier anti-aliasing.
    const sprite = getCloudShadowSprite()
    if (sprite) {
      ctx.imageSmoothingEnabled = true
      const z = camera.zoom
      const t = frameTime * 0.00009
      const span = 1600
      for (let i = 0; i < 3; i++) {
        const wx = (((t * (75 + i * 22) + i * 520) % span) + span) % span - 240
        const wy = 160 + i * 290
        const rw = Math.round((190 + i * 35) * z)
        const rh = Math.round((62 + i * 16) * z)
        const cx = Math.round(camera.x + wx * z)
        const cy = Math.round(camera.y + wy * z)
        ctx.drawImage(sprite, cx - rw, cy - rh, rw * 2, rh * 2)
      }
    }
  }
  ctx.restore()
}
