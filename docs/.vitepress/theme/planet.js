// Orthographic projection. Coordinates are measured in sphere radii.
const tau = 2 * Math.PI
function sphere(i, count) {
  const y = 2 * (i + .5) / count - 1
  const r = Math.sqrt(1 - y * y)
  const angle = i * 2.399963
  return [Math.sin(angle) * r, y, Math.cos(angle) * r]
}

function mesh(rows) {
  const vertices = []
  const edges = []
  const cols = rows * 2
  for (let row = 0; row <= rows; row++) {
    const lat = Math.PI * (row / rows - .5)
    for (let col = 0; col < cols; col++) {
      const lon = tau * (col + .5 * (row % 2)) / cols
      const index = vertices.length
      vertices.push([Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)])
      if (row && row < rows) edges.push([index, row * cols + (col + 1) % cols])
      if (row) {
        edges.push([index, index - cols])
        edges.push([index, (row - 1) * cols + (col + (row % 2 ? 1 : -1) + cols) % cols])
      }
    }
  }
  return { vertices, edges }
}

export function createPlanet(canvas, links) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const icons = links.map((_, i) => sphere(i, links.length))
  const points = Array.from({ length: 2400 }, (_, i) => sphere(i, 2400))
  const dust = Array.from({ length: 320 }, () => [Math.random(), Math.random(), Math.random()])
  const { vertices, edges } = mesh(12)
  let width, height, radius
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const scale = Math.min(devicePixelRatio, 2)
    canvas.width = width * scale
    canvas.height = height * scale
    radius = Math.min(width * .315, height * .378)
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  }

  function draw(yaw, pitch, time, dark) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const a = Math.cos(pitch), b = Math.sin(pitch)
    function rotate([x, y, z]) {
      const d = c * z - s * x
      return [(c * x + s * z) * radius, (a * y - b * d) * radius, b * y + a * d]
    }
    const blue = dark ? '#72daff' : '#2470cd'
    const ice = dark ? '#dcfaff' : '#3388db'
    const violet = dark ? '#b8a0ff' : '#8156dc'
    ctx.clearRect(-width / 2, -height / 2, width, height)
    ctx.fillStyle = ice
    for (const [x, y, t] of dust) {
      ctx.globalAlpha = .35 + .23 * Math.sin(time * 1.2 + t * tau)
      ctx.fillRect((x - .5) * width, (y - .5) * height, t + .45, t + .45)
    }
    ctx.globalAlpha = 1
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.32)
    halo.addColorStop(0, dark ? '#1b326d85' : '#ffffff90')
    halo.addColorStop(.61, dark ? '#1652ac66' : '#94d4ff70')
    halo.addColorStop(.75, dark ? '#398effa8' : '#62bdff90')
    halo.addColorStop(.762, dark ? '#75e6ffeb' : '#4caaf6cf')
    halo.addColorStop(.775, '#368bff44')
    halo.addColorStop(1, '#399aff00')
    ctx.fillStyle = halo
    ctx.fillRect(-radius * 1.35, -radius * 1.35, radius * 2.7, radius * 2.7)

    const projected = vertices.map(rotate)
    ctx.lineWidth = .75
    ctx.strokeStyle = blue
    for (const [i, j] of edges) {
      const [x, y, z] = projected[i]
      const [xx, yy, zz] = projected[j]
      ctx.globalAlpha = z + zz > 0 ? .33 : .08
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(xx, yy)
      ctx.stroke()
    }
    for (let i = 0; i < points.length; i++) {
      const [x, y, z] = rotate(points[i])
      const size = i % 13 ? 1.1 : 2
      ctx.globalAlpha = (z > 0 ? .64 : .19) * (.76 + .24 * Math.cos(time * 2 + i))
      ctx.fillStyle = i % 5 ? ice : violet
      ctx.fillRect(x, y, size, size)
    }

    // Inclined orbits, each with a bright head and a fading tail.
    const paths = [[1.51, .34, -.36, blue], [1.36, .42, .49, violet], [1.21, .64, -.96, ice]]
    paths.forEach(([rx, ry, tilt, color], i) => {
      ctx.save()
      ctx.rotate(tilt)
      ctx.scale(radius * rx, radius * ry)
      ctx.strokeStyle = color
      const angle = time * [.52, -.37, .65][i] + i * 2.3
      function arc(start, end, alpha, weight) {
        ctx.globalAlpha = alpha
        ctx.lineWidth = weight / radius
        ctx.beginPath()
        ctx.arc(0, 0, 1, start, end)
        ctx.stroke()
      }
      arc(0, Math.PI, .66, 1.1)
      arc(Math.PI, tau, .26, 1)
      for (let n = 0; n < 36; n++) {
        const t = angle + (i === 1 ? n : -n) * .017
        arc(t, t + .018, (36 - n) / 40, 2.7)
      }
      ctx.restore()
      ctx.save()
      ctx.rotate(tilt)
      ctx.globalAlpha = 1
      ctx.shadowBlur = 12
      ctx.shadowColor = color
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(Math.cos(angle) * radius * rx, Math.sin(angle) * radius * ry, 3.5, 0, tau)
      ctx.fill()
      ctx.restore()
    })
    ctx.globalAlpha = 1
    icons.forEach((p, i) => {
      const [x, y, z] = rotate(p)
      const el = links[i]
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + (.82 + .24 * z) + ')'
      el.style.zIndex = Math.round(100 + z * 90)
      el.style.opacity = Math.min(1, .78 + z * .54)
    })
  }
  return { resize, draw }
}
