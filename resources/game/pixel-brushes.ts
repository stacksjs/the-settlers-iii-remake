export type XY = [number, number]
export const ink = '#281c15', shade = '#54321e', wood = '#9c5524', oak = '#ce873c', straw = '#ffcf76', brass = '#e4a13e'

export function brushes(ctx: CanvasRenderingContext2D) {
  function dot(x: number, y: number, color: string, w = 1, h = 1) {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), w, h)
  }
  function line([x, y]: XY, [u, v]: XY, color: string, size = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(u - x), Math.abs(v - y))))
    for (let i = 0; i <= n; i++) dot(x + i * (u - x) / n - (size >> 1), y + i * (v - y) / n - (size >> 1), color, size, size)
  }
  function face(color: string, ...points: XY[]) {
    for (let y = Math.min(...points.map(p => p[1])); y <= Math.max(...points.map(p => p[1])); y++) {
      const hits: number[] = []
      points.forEach(([x, a], i) => {
        const [u, b] = points[(i + 1) % points.length]!
        if ((a <= y) !== (b <= y)) hits.push(Math.round(x + (y - a) * (u - x) / (b - a)))
      })
      hits.sort((a, b) => a - b)
      for (let j = 1; j < hits.length; j += 2) dot(hits[j - 1]!, y, color, hits[j]! - hits[j - 1]! + 1)
    }
    points.forEach((p, i) => line(p, points[(i + 1) % points.length]!, ink))
  }
  function oval(x: number, y: number, w: number, h: number, color: string) {
    for (let i = -h; i <= h; i++) {
      const r = Math.round(w * Math.sqrt(1 - (i / h) ** 2))
      dot(x - r, y + i, color, 2 * r + 1)
    }
  }
  function wheel(x: number, y: number, w: number, h: number) {
    oval(x, y, w, h, ink)
    oval(x, y, w - 1, h - 1, oak)
    oval(x, y, w - 2, h - 2, shade)
    line([x - w + 1, y], [x + w - 1, y], wood)
    line([x, y - h + 1], [x, y + h - 1], oak)
    dot(x - 1, y - h + 1, straw, 2)
    dot(x, y, '#d9ccae')
  }
  return { dot, line, face, oval, wheel }
}
