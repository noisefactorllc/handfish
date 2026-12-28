/**
 * Texture Surface Web Component
 *
 * Renders procedural animated 2D canvas backgrounds behind light-DOM content
 * for panels and full-bleed sections. Reads ink color from CSS (`--hf-texture-ink`
 * or computed `color`), masks a quiet zone behind content for legibility, and
 * pauses automatically off-screen or under `prefers-reduced-motion`.
 *
 * Published in its own optional bundle (`handfish-textures.esm.min.js`) so
 * consumers that do not use procedural textures avoid its payload.
 *
 * @module components/texture-surface/TextureSurface
 */

import { BLOOM_INITIAL_B64, FOLD_INITIAL_B64, FROST_INITIAL_B64 } from './seedData.js'

const TEXTURE_SURFACE_STYLES_ID = 'hf-texture-surface-styles'
if (typeof document !== 'undefined' && !document.getElementById(TEXTURE_SURFACE_STYLES_ID)) {
    const styleEl = document.createElement('style')
    styleEl.id = TEXTURE_SURFACE_STYLES_ID
    styleEl.textContent = `
        texture-surface {
            display: block;
            position: relative;
            overflow: hidden;
            transition-property: none;
        }

        texture-surface > .hf-texture-layer {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            display: block;
            pointer-events: none;
            z-index: 0;
        }

        texture-surface > :not(.hf-texture-layer) {
            position: relative;
            z-index: 1;
        }

        texture-surface[solo] > :not(.hf-texture-layer) {
            visibility: hidden;
        }
    `
    document.head.appendChild(styleEl)
}

const TEXTURE_LABELS = Object.freeze({
    current: 'Current',
    lattice: 'Lattice',
    bloom: 'Bloom',
    fold: 'Fold',
    cells: 'Cells',
    relay: 'Relay',
    frost: 'Frost',
    drift: 'Drift',
})

const TEXTURE_SUBTITLES = Object.freeze({
    current: 'Flowing particles',
    lattice: 'Rotating grid',
    bloom: 'Reaction–diffusion',
    fold: 'Differential growth',
    cells: 'Voronoi tessellation',
    relay: 'Linked nodes',
    frost: 'Diffusion-limited aggregation',
    drift: 'Floating meshes',
})

const TEXTURE_DEFAULT_SEEDS = Object.freeze({
    current: 2147483647,
    lattice: 848474102,
    bloom: 0,
    fold: 460767795,
    cells: 0,
    relay: 0,
    frost: 0,
    drift: 79675081,
})

const TEXTURE_EFFECTS = Object.freeze(Object.keys(TEXTURE_LABELS))
const TEXTURE_PLACEMENTS = Object.freeze(['panel', 'page'])

const MIN_SEED = -2147483648
const MAX_SEED = 2147483647

const { PI, sin, cos, abs, max, min, floor, hypot, sqrt, pow } = Math
const TAU = PI * 2

function clamp(x, lo = 0, hi = 1) {
    return max(lo, min(hi, x))
}

function smoothstep(a, b, v) {
    const d = clamp((v - a) / (b - a))
    return d * d * (3 - 2 * d)
}

function createPrng(n) {
    return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296)
}

function makeVariation(value) {
    const key = Math.imul(value, 2654435761) >>> 0
    const rand = createPrng(key)
    const pick = () => (value === 0 ? 0 : rand() * 2 - 1)
    return { value, key, turn: pick(), lean: pick(), offset: pick(), scale: pick() }
}

function normalizeEffect(value) {
    if (!value) return 'current'
    const slug = String(value).trim().toLowerCase()
    return TEXTURE_EFFECTS.includes(slug) ? slug : 'current'
}

function normalizePlacement(value) {
    const p = String(value || 'panel').trim().toLowerCase()
    return TEXTURE_PLACEMENTS.includes(p) ? p : 'panel'
}

function parseSeed(value, fallback = 0) {
    const n = Number(value)
    return Number.isInteger(n) && n >= MIN_SEED && n <= MAX_SEED ? n : fallback
}

function rotate3d(ax, ay, az) {
    const s = sin(ax), r = cos(ax)
    const u = sin(ay), v = cos(ay)
    const m = sin(az), n = cos(az)
    return (x, y, z) => {
        const X = x * v + z * u
        const Z = z * v - x * u
        const Y = y * r - Z * s
        return [X * n - Y * m, Y * n + X * m, y * s + Z * r]
    }
}

function unpack(bytes) {
    const raw = atob(bytes)
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
}

// Lazily decoded shared dust + seed-0 buffers
let sharedDust = null
function getDust() {
    if (!sharedDust) {
        const speck = createPrng(728)
        sharedDust = Array.from({ length: 800 }, () => [speck(), speck(), speck(), speck()])
    }
    return sharedDust
}

let bloomSeed0Bytes = null
let bloomTrig = null
let foldSeed0Shorts = null
let frostSeed0Order = null

function getBloomSeed0() {
    if (!bloomSeed0Bytes) bloomSeed0Bytes = unpack(BLOOM_INITIAL_B64)
    return bloomSeed0Bytes
}

function getBloomTrig(W, H) {
    if (!bloomTrig) {
        const cosX = new Float32Array(W)
        const sinX = new Float32Array(W)
        const cosY = new Float32Array(H)
        const sinY = new Float32Array(H)
        for (let x = 0; x < W; x++) {
            cosX[x] = cos(TAU * x / W)
            sinX[x] = sin(TAU * x / W)
        }
        for (let y = 0; y < H; y++) {
            cosY[y] = cos(TAU * y / H)
            sinY[y] = sin(TAU * y / H)
        }
        bloomTrig = { cosX, sinX, cosY, sinY }
    }
    return bloomTrig
}

function getFoldSeed0() {
    if (!foldSeed0Shorts) foldSeed0Shorts = new Int16Array(unpack(FOLD_INITIAL_B64).buffer)
    return foldSeed0Shorts
}

function getFrostSeed0() {
    if (!frostSeed0Order) frostSeed0Order = new Uint16Array(unpack(FROST_INITIAL_B64).buffer)
    return frostSeed0Order
}

function line(c, x, y, X, Y) {
    c.moveTo(x, y)
    c.lineTo(X, Y)
}

function point(c, x, y, r) {
    c.moveTo(x + r, y)
    c.arc(x, y, r, 0, TAU)
}

function stroke(c, a, l = 1) {
    c.lineWidth = l
    c.globalAlpha = clamp(a)
    c.stroke()
}

function fill(c, a) {
    c.globalAlpha = clamp(a)
    c.fill()
}

function prepareSurface(canvas, ctx, ink, mini = false, scale = 1) {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return null
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
    const d = mini ? min(3, max(2, dpr)) : min(2.25, max(1.5, dpr))
    const W = Math.round(w * d)
    const H = Math.round(h * d)
    if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
    }
    ctx.setTransform(W / w, 0, 0, H / h, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = ctx.strokeStyle = ink
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.globalAlpha = 1
    return { c: ctx, w, h, mini, scale }
}

// ============================================================================
// Procedural Texture Engines
// ============================================================================

function drawCurrent({ c, w, h, mini, scale = 1 }, t, v0) {
    const dust = getDust()
    const rand = createPrng(1793 + v0.key)
    const rows = mini ? 19 : 62
    const span = (1 / scale) + 0.38
    const pMin = 0.5 - span * 0.5
    const cols = mini ? 62 : Math.ceil(clamp((w / 4.9) * (span / 1.38), 72, 420))
    const rs = clamp(sqrt(scale), 0.7, 1.6)
    const R = (mini ? 0.46 : clamp(w / 735, 0.78, 1.38)) * rs
    const k = 0.65 + t * 0.175 + v0.turn * 2.5
    const groups = Array.from({ length: 10 }, () => [])

    for (let j = 0; j < rows; j++) {
        const v = (j + 0.5) / rows * 2 - 1
        const base = (j % 5 === 0 ? 0.25 : 0) + rand() * 0.78
        const rowPhase = rand() * TAU
        const curl = v * (2.8 + 0.63 * v0.scale) + 0.55 * sin(k * 0.72)
        const l = v * 0.093 + 0.05 * cos(curl + k * 0.4)
        const filament = j % 5 === 2
        const chain = []
        for (let i = 0; i < cols; i++) {
            const offset = rand(), dr = rand(), dx = rand() - 0.5, dy = rand() - 0.5
            const p = ((i + (0.23 + v * 0.035) * t * 4 + v * 5.5) % cols) / cols * span + pMin
            const a = p * (6.75 + 0.98 * v0.lean) + 0.12 * sin(k * 0.6) + v0.offset * 0.67
            const b = cos(3.5 * p + k * 0.57 + v * 0.8)
            const volume = 0.58 + 0.41 * smoothstep(0.13, 0.72, p)
            const x = p + volume * (0.036 * sin(a - 1.7 * v + k * 0.41) + 0.082 * sin(curl * 0.72 - 1.8 * p))
            let y = 0.703 - 0.155 * smoothstep(0.23, 0.88, p) + 0.078 * sin(a - 1 + k * 0.45 + v * 0.55)
            y += volume * (l + 0.21 * sin(a + curl * 0.6 + 0.34 * sin(0.5 * k)) + 0.081 * sin(11 * p - 1.8 * v + k * 0.75))
            const z = cos(a + curl * 0.78 + 0.3 * sin(0.5 * k))
            let dissolving = pow(abs(v), 8) * 0.06 + 0.005 * pow(0.5 + 0.5 * sin(8 * p + curl + k * 0.6 + rowPhase), 8) * dr
            if (offset < 0.05) dissolving += 0.265 * dr
            const sx = 0.5 + (x - 0.5) * scale
            const sy = 0.61 + (y - 0.61) * scale
            const X = (sx + dx * dissolving * 0.62 * scale) * w
            const Y = (sy + dy * dissolving * scale) * h
            if (filament) chain.push([sx * w, sy * h])
            if (X < 0 || X > w || Y < 0 || Y > h) continue
            const alpha = (0.68 + 0.27 * base + 0.24 * z) * (0.79 + 0.21 * b) * (0.94 + 0.06 * sin(k + rowPhase + p * 10)) * (1 - clamp(dissolving * 3)) * (0.6 + 0.4 * offset)
            const size = R * (1.13 + 0.12 * dr + 0.21 * z + 0.09 * base + (0.026 > offset ? 0.8 : 0))
            const bin = clamp(floor(alpha * 12), 0, 9)
            groups[bin].push(X, Y, size)
        }
        if (filament && !mini) {
            c.beginPath()
            for (let n = 0; n < chain.length; n++) {
                const [x, y] = chain[n]
                if (!n || x + 20 < chain[n - 1][0]) c.moveTo(x, y)
                else c.lineTo(x, y)
            }
            stroke(c, 0.21, 0.7)
        }
    }

    const dustSpan = clamp(scale, 0.5, 2)
    for (let i = 0; i < (mini ? 52 : 620); i++) {
        const [x, y, z, p] = dust[i]
        const u = (x + t * (0.002 + 0.002 * z)) % 1
        const a = (y - 0.5) * (0.45 + u * 0.8) * h * dustSpan + 0.62 * h + sin(7 * u / dustSpan + 0.5 + z + 0.24 * t) * h * 0.17 * dustSpan
        groups[floor(z * 6)].push(u * w, a, R * (0.4 + p * 0.7))
    }

    groups.forEach((set, i) => {
        c.beginPath()
        for (let j = 0; j < set.length; j += 3) point(c, set[j], set[j + 1], set[j + 2])
        fill(c, (i + 0.6) * 0.096)
    })
}

function drawLattice({ c, w, h, mini, scale = 1 }, t, v) {
    const dust = getDust()
    const R = (mini ? w * 0.38 : min(h * 0.365, w * 0.233)) * scale
    const rs = clamp(sqrt(scale), 0.7, 1.5)
    const rot = rotate3d(
        -0.47 + 0.13 * sin(0.12 * t) + v.lean * 0.35,
        0.66 + 0.068 * t + v.turn * PI,
        0.045 + 0.095 * sin(0.093 * t) + v.offset * 0.24
    )
    const cx = mini ? w * 0.54 : w * 0.732
    const cy = h * 0.527
    const n = mini ? 5 : 9
    const points = []
    const edges = [[], [], [], [], []]
    const labels = []

    const proj = (x, y, z) => {
        const [u, vv, d] = rot(x, y, z)
        return [cx + R * u / (1 - d * 0.109), cy + R * vv / (1 - d * 0.109), d]
    }

    for (let z = 0; z <= n; z++) {
        for (let y = 0; y <= n; y++) {
            for (let x = 0; x <= n; x++) {
                const coords = [x, y, z]
                const p = coords.map((i) => 2 * i / n - 1)
                const a = proj(...p)
                const boundary = coords.filter((i) => i === n || i === 0).length
                points.push([a, boundary, sin(0.85 * x + 0.83 * y + 0.46 * z - t * 0.68 + v.scale * PI)])
                for (let k = 0; k < 3; k++) {
                    if (coords[k] === n) continue
                    const b = p.slice()
                    b[k] += 2 / n
                    const end = proj(...b)
                    const border = boundary - (coords[k] === 0 ? 1 : 0)
                    let strength = border === 2 ? 4 : border ? ((a[2] + end[2]) > 0 ? 2 : 1) : 0
                    if (border === 0 && ((x + y * 7 + z * 3 + k + v.key) % 19 === 1)) strength = 3
                    edges[strength].push([a, end])
                }
            }
        }
    }

    const alphas = [0.052, 0.13, 0.25, 0.5, 0.85]
    for (let i = 0; i < edges.length; i++) {
        c.beginPath()
        for (const [a, b] of edges[i]) line(c, a[0], a[1], b[0], b[1])
        stroke(c, alphas[i], mini ? 0.56 : i >= 3 ? 1.05 : 0.7)
    }

    for (const [[x, y, z], edge, pulse] of points) {
        const hot = smoothstep(0.89, 1, pulse)
        c.beginPath()
        point(c, x, y, (mini ? 0.53 : 1.05) * rs * (0.83 + z * 0.24 + edge * 0.17 + hot * 0.85))
        fill(c, 0.36 + z * 0.116 + edge * 0.084 + 0.36 * hot)
        if (!mini && hot > 0.94 && edge) labels.push([x, y, hot])
    }

    if (!mini) {
        for (const [x, y, k] of labels) {
            c.beginPath()
            point(c, x, y, 4.8 * rs)
            stroke(c, (k - 0.94) * 6, 0.85)
        }
        for (let i = 0; i < 115; i++) {
            const [a, b, d, r] = dust[i]
            const [x, y] = proj((a - 0.5) * 5.9, (b - 0.5) * 4.6, (d - 0.5) * 4.5)
            c.beginPath()
            line(c, x - 2, y, x + 2, y)
            line(c, x, y - 2, x, y + 2)
            stroke(c, r * 0.36, 0.85)
        }
    }
}

function drawCells({ c, w, h, mini, scale = 1 }, t, variant) {
    const baseNx = mini ? 5 : 11
    const baseNy = mini ? 4 : Math.round(clamp(h / w * baseNx, 6, 11))
    const dx = (w / baseNx) * scale
    const dy = (h / baseNy) * scale
    const halfX = Math.ceil(w / (2 * dx)) + 2
    const halfY = Math.ceil(h / (2 * dy)) + 2
    const strideX = halfX * 2 + 1
    const strideY = halfY * 2 + 1
    const pts = new Array(strideX * strideY)
    const rs = clamp(sqrt(scale), 0.7, 1.5)

    for (let j = -halfY; j <= halfY; j++) {
        for (let i = -halfX; i <= halfX; i++) {
            const hash = (Math.imul(i + 4096, 374761393) ^ Math.imul(j + 4096, 668265263) ^ (53 + variant.key)) >>> 0
            const rand = createPrng(hash)
            const f = rand() * TAU
            const jx = rand() * 0.91 - 0.455
            const jy = rand() * 0.91 - 0.455
            const a = rand()
            pts[(j + halfY) * strideX + (i + halfX)] = [
                w * 0.5 + (i + jx + 0.36 * sin(f + t * 0.14)) * dx,
                h * 0.5 + (j + jy + 0.33 * cos(f * 4.6 + t * 0.12)) * dy,
                a,
                f,
            ]
        }
    }

    for (let gj = 0; gj < strideY; gj++) {
        for (let gi = 0; gi < strideX; gi++) {
            const [x, y, a, f] = pts[gj * strideX + gi]
            if (x < -dx * 1.5 || x > w + dx * 1.5 || y < -dy * 1.5 || y > h + dy * 1.5) continue
            let poly = [
                [x - 2 * dx, y - 2 * dy],
                [x + 2 * dx, y - 2 * dy],
                [x + 2 * dx, y + 2 * dy],
                [x - 2 * dx, y + 2 * dy],
            ]
            const jStart = max(0, gj - 3)
            const jEnd = min(strideY - 1, gj + 3)
            const iStart = max(0, gi - 3)
            const iEnd = min(strideX - 1, gi + 3)
            for (let nj = jStart; nj <= jEnd && poly.length; nj++) {
                for (let ni = iStart; ni <= iEnd && poly.length; ni++) {
                    if (ni === gi && nj === gj) continue
                    const [tx, ty] = pts[nj * strideX + ni]
                    const X = tx - x
                    const Y = ty - y
                    if ((!X && !Y) || abs(X) > dx * 3.4 || abs(Y) > dy * 3.4) continue
                    const cut = []
                    let last = poly[poly.length - 1]
                    const offset = (tx + x) * 0.5 * X + (ty + y) * 0.5 * Y
                    let d0 = last[0] * X + last[1] * Y - offset
                    for (const b of poly) {
                        const d1 = b[0] * X + b[1] * Y - offset
                        if ((d0 <= 0) !== (d1 <= 0)) {
                            const p = d0 / (d0 - d1)
                            cut.push([last[0] + (b[0] - last[0]) * p, last[1] + (b[1] - last[1]) * p])
                        }
                        if (d1 <= 0) cut.push(b)
                        last = b
                        d0 = d1
                    }
                    poly = cut
                }
            }
            if (!poly.length) continue
            const ripple = 0.5 + 0.5 * sin(f * 0.7 + t * 0.22)
            c.beginPath()
            for (const p of poly) c.lineTo(p[0], p[1])
            c.closePath()
            fill(c, 0.028 + pow(a, 3) * (0.22 + 0.34 * ripple))
            stroke(c, 0.29, (mini ? 0.52 : 0.87) * rs)
            if (a < 0.69) {
                c.beginPath()
                point(c, x, y, (mini ? 0.8 : 1.4) * rs)
                fill(c, 0.62)
                if (a < 0.134 && !mini) {
                    c.beginPath()
                    point(c, x, y, (3.5 + 1.5 * ripple) * rs)
                    stroke(c, 0.5, 1)
                }
            }
        }
    }
}

function drawRelay({ c, w, h, mini, scale = 1 }, t, variant) {
    const dust = getDust()
    const rot = rotate3d(
        0.24 + 0.12 * sin(t * 0.073) + variant.lean * 0.5,
        t * 0.071 - 0.5 + variant.turn * PI,
        -0.19 + variant.offset
    )
    const R = (mini ? w * 0.39 : min(w * 0.27, h * 0.436)) * scale
    const rs = clamp(sqrt(scale), 0.75, 1.5)
    const cx = mini ? w * 0.54 : w * 0.717
    const cy = h * 0.504
    const n = mini ? 35 : 206
    const rand = createPrng(691 + variant.key)
    const nodes = []

    for (let i = 0; i < n; i++) {
        const a = i * 2.39996 + 0.1 * sin(t * 0.15 + i * 2.73)
        const y = (i + 0.5) * 2 / n - 1
        const r = sqrt(1 - y * y)
        const radius = 0.94 + 0.18 * (rand() - 0.5) + 0.09 * sin(t * 0.21 + rand() * TAU)
        const [u, v, d] = rot(sin(a) * r * radius, y * radius, cos(a) * r * radius)
        const s = 1 / (1 - 0.168 * d)
        nodes.push([cx + R * u * s, cy + R * v * s, d, u, v, rand()])
    }

    const threshold = mini ? 0.93 : 0.397
    for (let i = 0; i < n; i++) {
        const a = nodes[i]
        for (let j = 0; j < i; j++) {
            const b = nodes[j]
            const dist = hypot(a[3] - b[3], a[4] - b[4], a[2] - b[2])
            const intensity = smoothstep(threshold, 0.154, dist)
            const rare = (i * 7 + j * 9 + variant.key) % 155 === 3
            if (!rare && intensity === 0) continue
            const strength = rare ? 0.38 : intensity * (0.43 + 0.31 * (a[2] + b[2]) * 0.5)
            const curve = rare ? 1.56 : 1.013
            const X = cx + ((a[0] + b[0]) * 0.5 - cx) * curve
            const Y = cy + ((a[1] + b[1]) * 0.5 - cy) * curve
            c.beginPath()
            c.moveTo(a[0], a[1])
            c.quadraticCurveTo(X, Y, b[0], b[1])
            stroke(c, strength, mini ? 0.5 : 0.88)
            if (!mini && (rare || (i * 3 + j * 7) % 15 === 0)) {
                const p = (t * (0.14 + 0.04 * a[5]) + a[5] + b[5]) % 1
                const q = 1 - p
                c.beginPath()
                point(c, a[0] * q * q + 2 * X * q * p + b[0] * p * p, a[1] * q * q + 2 * Y * q * p + b[1] * p * p, (rare ? 1.8 : 1.4) * rs)
                fill(c, strength * 2.5 * sin(PI * p))
            }
        }
    }

    for (const [x, y, d, , , k] of nodes) {
        const size = (mini ? 0.82 : 1.5 + 0.58 * d + pow(k, 5) * 1.6) * rs
        c.beginPath()
        point(c, x, y, size)
        fill(c, 0.69 + d * 0.35)
        if (k > 0.902 && !mini) {
            c.beginPath()
            point(c, x, y, size + 3.2 * rs)
            stroke(c, 0.53 + d * 0.32, 0.8)
        }
    }

    if (!mini) {
        for (let i = 0; i < 180; i++) {
            const [a, b, z, p] = dust[i]
            const ang = t * (0.008 + p * 0.018) + a * TAU
            const rad = R * (1.01 + b * 0.68)
            c.beginPath()
            point(c, cx + cos(ang) * rad, cy + sin(ang) * rad, (0.56 + 0.9 * z) * rs)
            fill(c, 0.1 + 0.38 * z)
        }
    }
}

function drawDrift({ c, w, h, mini, scale = 1 }, t, variant) {
    const objects = mini
        ? [[0.5, 0.52, 0.46, 0, 0.6]]
        : [
            [0.74, 0.485, 0.289, 0, 0.6],
            [0.486, 0.28, 0.124, 1, 0.33],
            [0.93, 0.146, 0.109, 2, 0.9],
            [0.91, 0.8, 0.131, 1, 1.4],
            [0.47, 0.796, 0.144, 2, 2],
            [0.24, 0.855, 0.08, 1, 3],
            [0.12, 0.28, 0.058, 0, 2.4],
            [0.597, 0.975, 0.061, 1, 1.18],
        ]
    const rand = createPrng(variant.key)
    const scatter = () => (variant.value === 0 ? 0 : rand() * 2 - 1)

    for (const [x0, y0, s0, kind, start] of objects) {
        const phase = start + scatter() * 1.45
        const sz = s0 * (1 + 0.1 * scatter())
        const px = x0 + scatter() * (kind === 0 ? 0.027 : 0.055)
        const py = y0 + scatter() * 0.057
        const type = kind === 0 || scatter() <= 0 ? kind : 3 - kind
        const R = sz * min(h, w * 0.7) * scale
        const cx = w * px + sin(0.13 * t + phase * 4) * 0.064 * R
        const cy = h * py + sin(t * 0.21 + phase * 2) * 0.09 * R
        const rot = rotate3d(
            -0.9 + phase * 0.36 + sin(0.24 * t + phase) * 0.4,
            0.125 * t + phase * 1.31,
            -0.153 * t - 0.45 * phase + variant.lean * 0.58
        )
        const strips = mini ? 23 : type === 0 ? 62 : 22
        const bands = mini ? 9 : type === 0 ? 20 : 12
        let last = []
        for (let i = 0; i <= strips; i++) {
            const u = TAU * i / strips
            const row = []
            for (let j = 0; j <= bands; j++) {
                let v = j / bands * TAU
                let pos
                if (type === 0) {
                    const r = 0.735 + 0.307 * cos(v) + 0.066 * cos(3 * u)
                    pos = rot(r * cos(u), r * sin(u), 0.34 * sin(v) + 0.32 * sin(3 * u + phase + t * 0.13))
                } else if (type === 1) {
                    v *= 0.5
                    const r = 0.86 + 0.14 * sin(3 * u + t * 0.3) * sin(v) * sin(v)
                    pos = rot(cos(u) * r * sin(v), sin(u) * r * sin(v), 1.11 * cos(v))
                } else {
                    const p = (v - PI) / PI
                    const r = 0.93 - 0.64 * abs(p)
                    pos = rot(r * cos(u), r * sin(u), p)
                }
                const [x, y, d] = pos
                const a = [cx + x * R / (1 - d * 0.16), cy + y * R / (1 - d * 0.16)]
                row.push(a)
                c.beginPath()
                if (j > 0 && i !== strips) line(c, row[j - 1][0], row[j - 1][1], a[0], a[1])
                if (i > 0 && (j !== bands || type === 2)) line(c, last[j][0], last[j][1], a[0], a[1])
                stroke(c, 0.13 + 0.73 * smoothstep(-0.84, 0.59, d), mini ? 0.59 : type === 0 ? 0.94 : 0.84)
            }
            last = row
        }
    }
}

function createBloomSim(variant) {
    const W = 214
    const H = 142
    const N = W * H
    let u = new Float32Array(N)
    let v = new Float32Array(N)
    let a = new Float32Array(N)
    let b = new Float32Array(N)

    function feed(x, y, r) {
        for (let j = -r; j <= r; j++) {
            for (let i = -r; i <= r; i++) {
                if (i * i + j * j > r * r) continue
                const ix = (x + i + W) % W + ((y + j + H) % H) * W
                v[ix] = 0.62
                u[ix] = 0.16
            }
        }
    }

    function softClear(cx, cy, r, strength) {
        const r2 = r * r
        const ix0 = Math.round(cx)
        const iy0 = Math.round(cy)
        for (let j = -r; j <= r; j++) {
            const yy = (((iy0 + j) % H) + H) % H
            for (let i = -r; i <= r; i++) {
                const d2 = i * i + j * j
                if (d2 >= r2) continue
                const w = 1 - d2 / r2
                const s = w * w * strength
                const ix = (((ix0 + i) % W) + W) % W + yy * W
                u[ix] += (1 - u[ix]) * s
                v[ix] *= (1 - s)
            }
        }
    }

    const prand = createPrng(9137 + variant.key)
    const off1x = prand() * W, off1y = prand() * H
    const off2x = prand() * W, off2y = prand() * H
    const off3x = prand() * W, off3y = prand() * H
    const ph1 = prand() * TAU
    const ph2 = prand() * TAU
    let runtimeStep = 0

    // Keep the Gray-Scott labyrinth evolving indefinitely without entering the
    // solid-fill regime: gentle meandering toroidal nutrient pockets open local
    // clearings that neighboring tendrils regrow into, while a mild kill-rate
    // shimmer prevents global lock-in.
    function perturb() {
        const ramp = min(1, runtimeStep / 120)
        const s = 0.055 * ramp
        const t = runtimeStep * 0.012
        softClear(off1x + runtimeStep * 0.37 + 16 * sin(t * 0.61 + ph1), off1y + runtimeStep * 0.23 + 12 * cos(t * 0.47 + ph2), 7, s)
        softClear(off2x - runtimeStep * 0.29 + 14 * cos(t * 0.53 + ph2), off2y + runtimeStep * 0.31 + 11 * sin(t * 0.71 + ph1), 7, s * 0.9)
        softClear(off3x + runtimeStep * 0.19 + 15 * sin(t * 0.43 + ph1 + 2), off3y - runtimeStep * 0.27 + 13 * cos(t * 0.59 + ph2 + 1), 6, s * 0.8)

        if (runtimeStep % 60 === 0) {
            let sum = 0
            for (let i = 0; i < N; i++) sum += v[i]
            if (sum / N < 0.08) {
                feed(floor(prand() * W), floor(prand() * H), 4)
            }
        }
    }

    function advance(steps, active = false) {
        const trig = active ? getBloomTrig(W, H) : null
        for (let rep = 0; rep < steps; rep++) {
            if (active) {
                runtimeStep++
                const ramp = min(1, runtimeStep / 120)
                const t1 = runtimeStep * 0.0031 + ph1
                const t2 = runtimeStep * 0.0023 + ph2
                const ct1 = cos(t1), st1 = sin(t1)
                const ct2 = cos(t2), st2 = sin(t2)
                const kAmp = 0.0014 * ramp
                const { cosX, sinX, cosY, sinY } = trig
                for (let y = 0, row = 0; y < H; y++, row += W) {
                    const top = row === 0 ? N - W : -W
                    const bottom = row === N - W ? W - N : W
                    const wy = cosY[y] * ct2 + sinY[y] * st2
                    for (let x = 0; x < W; x++) {
                        const i = row + x
                        const L = x === 0 ? i + W - 1 : i - 1
                        const R = x === W - 1 ? row : i + 1
                        const U = u[i]
                        const V = v[i]
                        const mix = U * V * V
                        const wx = cosX[x] * ct1 - sinX[x] * st1
                        const fk = 0.0945 + kAmp * wx * wy
                        a[i] = U + 0.16 * (u[L] + u[R] + u[i + top] + u[i + bottom] - 4 * U) - mix + 0.034 * (1 - U)
                        b[i] = V + 0.08 * (v[L] + v[R] + v[i + top] + v[i + bottom] - 4 * V) + mix - fk * V
                    }
                }
            } else {
                for (let row = 0; row < N; row += W) {
                    const top = row === 0 ? N - W : -W
                    const bottom = row === N - W ? W - N : W
                    for (let i = row; i < row + W; i++) {
                        const L = i === row ? i + W - 1 : i - 1
                        const R = i === row + W - 1 ? row : i + 1
                        const U = u[i]
                        const V = v[i]
                        const mix = U * V * V
                        a[i] = U + 0.16 * (u[L] + u[R] + u[i + top] + u[i + bottom] - 4 * U) - mix + 0.034 * (1 - U)
                        b[i] = V + 0.08 * (v[L] + v[R] + v[i + top] + v[i + bottom] - 4 * V) + mix - 0.094 * V
                    }
                }
            }
            let tmp = u; u = a; a = tmp
            tmp = v; v = b; b = tmp
            if (active) perturb()
        }
    }

    if (variant.value === 0) {
        const initial = getBloomSeed0()
        for (let i = 0; i < N; i++) {
            u[i] = initial[i] / 250
            v[i] = initial[N + i] / 512
        }
    } else {
        const rand = createPrng(4251 + variant.key)
        u.fill(1)
        v.fill(0)
        for (let count = 0; count < 172; count++) {
            feed(floor(rand() * W), floor(rand() * H), 1 + floor(rand() * 3))
        }
        advance(780)
    }

    let links = new Int32Array(N * 2)
    let xs = new Float32Array(N * 2)
    let ys = new Float32Array(N * 2)

    function ensureTraceBuffers(cellCount) {
        const need = cellCount * 2
        if (links.length < need) {
            links = new Int32Array(need)
            xs = new Float32Array(need)
            ys = new Float32Array(need)
        }
    }

    function traceWindow(c, limit, i0, j0, cols, rows) {
        const cellCount = cols * rows
        ensureTraceBuffers(cellCount)
        const used = cellCount * 2
        c.beginPath()
        links.fill(-1, 0, used)
        for (let cj = 0; cj < rows - 1; cj++) {
            const gj0 = (((j0 + cj) % H) + H) % H
            const gj1 = (gj0 + 1) % H
            const row0 = gj0 * W
            const row1 = gj1 * W
            const inTop = cj > 0
            const inBot = cj < rows - 2
            for (let ci = 0; ci < cols - 1; ci++) {
                const k = ci + cj * cols
                const K = 2 * k
                const gi0 = (((i0 + ci) % W) + W) % W
                const gi1 = (gi0 + 1) % W
                const inLeft = ci > 0
                const inRight = ci < cols - 2
                const tl = inLeft && inTop ? v[gi0 + row0] - limit : -1
                const tr = inRight && inTop ? v[gi1 + row0] - limit : -1
                const br = inRight && inBot ? v[gi1 + row1] - limit : -1
                const bl = inLeft && inBot ? v[gi0 + row1] - limit : -1
                const A = tl > 0, B = tr > 0, C = br > 0, D = bl > 0
                if (A === B && B === C && C === D) continue
                const gx = i0 + ci
                const gy = j0 + cj
                const T = K, R = K + 3, Bt = K + 2 * cols, L = K + 1
                if (A !== B) { xs[T] = gx + tl / (tl - tr); ys[T] = gy }
                if (B !== C) { xs[R] = gx + 1; ys[R] = gy + tr / (tr - br) }
                if (C !== D) { xs[Bt] = gx + bl / (bl - br); ys[Bt] = gy + 1 }
                if (D !== A) { xs[L] = gx; ys[L] = gy + tl / (tl - bl) }
                if (A && !B) links[T] = !D ? L : !C ? Bt : R
                if (B && !C) links[R] = !A ? T : !D ? L : Bt
                if (C && !D) links[Bt] = !B ? R : !A ? T : L
                if (D && !A) links[L] = !C ? Bt : !B ? R : T
            }
        }
        for (let i = 0; i < used; i++) {
            if (links[i] === -1) continue
            const start = links[i]
            let k = i
            let l = start
            c.moveTo((xs[k] + xs[l]) * 0.5, (ys[k] + ys[l]) * 0.5)
            while (l !== i) {
                links[k] = -1
                k = l
                l = links[k]
                if (l < 0) break
                c.quadraticCurveTo(xs[k], ys[k], (xs[k] + xs[l]) * 0.5, (ys[k] + ys[l]) * 0.5)
            }
            links[k] = -1
            c.quadraticCurveTo(xs[i], ys[i], (xs[i] + xs[start]) * 0.5, (ys[i] + ys[start]) * 0.5)
            c.closePath()
        }
    }

    let scale = 1
    let offsetX = 0
    let offsetY = 0
    let phase = 0
    let last = -1

    return {
        paint({ c, w, h, mini, scale: zoom = 1 }, _t, dt) {
            phase += dt * 51
            if (phase >= 1) {
                const n = floor(phase)
                advance(n, true)
                phase -= n
                last = -1
            }
            const baseS = mini ? w / 113 : max(w / (W - 6), h / (H - 6))
            const s = baseS * zoom
            const x = (w - W * s) * 0.5
            const y = (h - H * s) * 0.5
            if (!mini) {
                scale = s
                offsetX = x
                offsetY = y
            }
            const tiled = W * s < w + 4 * s || H * s < h + 4 * s
            const i0 = tiled ? floor(-x / s) - 2 : 0
            const j0 = tiled ? floor(-y / s) - 2 : 0
            const cols = tiled ? Math.ceil(w / s) + 5 : W
            const rows = tiled ? Math.ceil(h / s) + 5 : H
            c.save()
            c.translate(x, y)
            c.scale(s, s)
            traceWindow(c, 0.125, i0, j0, cols, rows)
            fill(c, 0.2)
            stroke(c, 0.61, (mini ? 0.5 : 1.1) / s)
            traceWindow(c, 0.238, i0, j0, cols, rows)
            fill(c, 0.21)
            if (!mini) {
                traceWindow(c, 0.327, i0, j0, cols, rows)
                stroke(c, 0.57, 0.8 / s)
            }
            c.restore()
        },
        seedAt(x, y) {
            const i = ((floor((x - offsetX) / scale) % W) + W) % W
            const j = ((floor((y - offsetY) / scale) % H) + H) % H
            if (i + W * j !== last) {
                feed(i, j, 4)
                last = i + W * j
            }
        },
    }
}

function createFoldSim(variant) {
    const rng = createPrng(19 + variant.key)
    const vertices = []
    const archive = []

    if (variant.value === 0) {
        const start = getFoldSeed0()
        for (let i = 0; i < start.length; i += 2) {
            vertices.push([start[i] / 140, start[i + 1] / 140])
        }
    } else {
        for (let i = 0; i < 192; i++) {
            const angle = TAU * i / 192
            const r = 90 + sin(angle * 5 + variant.turn * PI) * 11 + sin(angle * 8 + variant.lean * PI) * 8 + 4 * rng()
            vertices.push([r * cos(angle), r * sin(angle)])
        }
    }

    const bins = new Map()
    let frame = variant.value === 0 ? 47 : 0

    function evolve() {
        bins.clear()
        const len = vertices.length
        for (let i = 0; i < len; i++) {
            const p = vertices[i]
            const index = floor(p[0] / 13) + floor(p[1] / 13) * 256
            if (!bins.has(index)) bins.set(index, [])
            bins.get(index).push(p)
        }
        for (let i = 0; i < len; i++) {
            const p = vertices[i]
            const a = vertices[(i + len - 1) % len]
            const b = vertices[(i + 1) % len]
            const x = p[0]
            const y = p[1]
            let X = 0
            let Y = 0
            for (const other of [a, b]) {
                const vx = other[0] - x
                const vy = other[1] - y
                const s = 0.29 * (1 - 3.68 / (sqrt(vx * vx + vy * vy) + 0.0001)) + 0.095
                X += vx * s
                Y += vy * s
            }
            const bucket = floor(x / 13) + floor(y / 13) * 256
            for (let step = -256; step <= 256; step += 256) {
                for (let d = -1; d <= 1; d++) {
                    const samples = bins.get(bucket + step + d)
                    if (!samples) continue
                    for (const q of samples) {
                        if (q === p || q === a || q === b) continue
                        const dx = x - q[0]
                        const dy = y - q[1]
                        const dist = sqrt(dx * dx + dy * dy)
                        if (dist < 13) {
                            const push = 0.13 * (13 - dist) / (dist + 0.001)
                            X += push * dx
                            Y += push * dy
                        }
                    }
                }
            }
            const d = sqrt(x * x + y * y)
            const bias = sin(0.027 * frame + 0.046 * x) * cos(y * 0.03 - frame * 0.009)
            const strain = (0.066 * bias - max(0, d - 194) * 0.045) / max(d, 0.01)
            p[2] = x + X + x * strain
            p[3] = y + Y + y * strain
        }
        for (const p of vertices) {
            p[0] = p[2]
            p[1] = p[3]
        }
        for (let i = len - 1; i >= 0 && vertices.length < 1880; i--) {
            const p = vertices[i]
            const b = vertices[(i + 1) % vertices.length]
            const dx = b[0] - p[0]
            const dy = b[1] - p[1]
            if (dx * dx + dy * dy > 20.3 && rng() < (frame < 47 ? 0.23 : 0.0023)) {
                vertices.splice(i + 1, 0, [p[0] + dx * 0.5, p[1] + dy * 0.5])
            }
        }
        if (++frame % 9 === 0 && frame > 47) {
            archive.push(vertices.map((p) => [p[0], p[1]]))
            if (archive.length > 13) archive.shift()
        }
    }

    while (frame < 47) evolve()
    let frac = 0

    return {
        paint({ c, w, h, mini, scale = 1 }, t, dt) {
            frac += dt * 11
            while (frac >= 1) {
                evolve()
                frac--
            }
            c.save()
            c.translate(w * (mini ? 0.52 : 0.713), h * 0.495)
            const s = (mini ? w / 300 : min(h / 345, w / 553)) * scale
            c.rotate(t * 0.023 - 0.1)
            c.scale(s, s)
            const draw = (arr, alpha, width) => {
                c.beginPath()
                const a = arr[arr.length - 1]
                c.moveTo((a[0] + arr[0][0]) * 0.5, (a[1] + arr[0][1]) * 0.5)
                for (let i = 0; i < arr.length; i++) {
                    const p = arr[i]
                    const b = arr[(i + 1) % arr.length]
                    c.quadraticCurveTo(p[0], p[1], (p[0] + b[0]) * 0.5, (p[1] + b[1]) * 0.5)
                }
                c.closePath()
                stroke(c, alpha, width / s)
            }
            if (!mini) {
                for (let i = 0; i < archive.length; i += 2) draw(archive[i], 0.075 + 0.015 * i, 0.84)
            }
            draw(vertices, 0.91, mini ? 0.84 : 1.55)
            if (!mini) {
                c.beginPath()
                for (let i = 0; i < vertices.length; i += 4) {
                    point(c, vertices[i][0], vertices[i][1], (i % 24 === 0 ? 1.75 : 0.85) / s)
                }
                fill(c, 0.87)
            }
            c.restore()
        },
    }
}

function growFrostBranches(key) {
    const random = createPrng(key + 51)
    const width = 384
    const mid = width / 2
    const center = mid * width + mid
    const near = new Uint8Array(width * width).fill(12)
    const occupied = new Int32Array(width * width)
    const order = []

    function attach(at, index) {
        occupied[at] = index
        for (let j = -11; j <= 11; j++) {
            for (let i = -11; i <= 11; i++) {
                const p = at + i + j * width
                near[p] = min(near[p], max(abs(i), abs(j)))
            }
        }
    }

    attach(center, 1)
    let radius = 2
    const dirs = [1, -1, width, -width]
    while (radius < 140 && order.length < 12000) {
        const a = random() * TAU
        const launch = radius + 6
        const limit = (radius + 34) ** 2
        let x = Math.round(cos(a) * launch)
        let y = Math.round(sin(a) * launch)
        while (x * x + y * y < limit) {
            const at = center + x + y * width
            const step = near[at] - 1
            if (step > 1) {
                const theta = random() * TAU
                x += Math.round(cos(theta) * step)
                y += Math.round(sin(theta) * step)
                continue
            }
            let dir = 0
            while (dir < 4 && !occupied[at - dirs[dir]]) dir++
            if (dir < 4) {
                order.push((occupied[at - dirs[dir]] - 1) * 4 + dir)
                attach(at, order.length + 1)
                radius = max(radius, sqrt(x * x + y * y))
                break
            }
            const d = dirs[floor(random() * 4)]
            if (abs(d) === 1) x += d
            else y += d / width
        }
    }
    return order
}

function createFrostSim(variant) {
    const dust = getDust()
    const order = variant.value !== 0 ? growFrostBranches(variant.key) : getFrostSeed0()
    const next = [[0, 0, -1, 1]]
    const moves = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    for (const code of order) {
        const parent = code >> 2
        const [x, y] = next[parent]
        const [dx, dy] = moves[code & 3]
        next.push([x + dx, y + dy, parent, 1])
    }
    for (let i = next.length - 1; i > 0; i--) {
        const p = next[i]
        next[p[2]][3] += p[3]
    }

    return {
        paint({ c, w, h, mini, scale = 1 }, t) {
            const s = (mini ? w / 183 : min(h / 247, w / 386)) * scale
            const sw = 1 / clamp(sqrt(scale), 0.75, 1.5)
            const len = next.length
            const frac = 0.75 - 0.23 * cos(t * 0.069 + 0.99)
            const n = floor(frac * len)
            c.save()
            c.translate(w * (mini ? 0.5 : 0.708), h * 0.51)
            c.rotate(0.019 * t - 0.3)
            c.scale(s, s)
            const groups = [[], [], [], [], []]
            const tips = []
            for (let i = 1; i < n; i++) {
                const p = next[i]
                const idx = p[3] > 330 ? 4 : p[3] > 74 ? 3 : p[3] > 12 ? 2 : p[3] > 2 ? 1 : 0
                groups[idx].push(p)
                if (i > n - 245 && p[3] <= 2) tips.push(p)
            }
            groups.forEach((g, i) => {
                c.beginPath()
                for (const [x, y, parent] of g) {
                    const q = next[parent]
                    line(c, x, y, q[0], q[1])
                }
                stroke(c, 0.48 + i * 0.101, (0.64 + i * 0.28) * sw)
            })
            if (!mini) {
                c.beginPath()
                for (const p of tips) point(c, p[0], p[1], 1.12)
                fill(c, 0.85)
                for (let i = 0; i < 630; i++) {
                    const p = next[1 + floor(dust[i][0] * (n - 1))]
                    const v = dust[i][2]
                    const d = pow((dust[i][1] + t * 0.035) % 1, 2)
                    const x = p[0] + cos(v * TAU) * 85 * d
                    const y = p[1] + sin(v * TAU) * 85 * d
                    c.beginPath()
                    point(c, x, y, (0.46 + dust[i][3] * 1.07) / s)
                    fill(c, 0.55 * sin(d * 3.1))
                }
            }
            c.restore()
        },
    }
}

function createEffectRunner(effect, variation) {
    if (effect === 'current') return { paint: (s, t) => drawCurrent(s, t, variation) }
    if (effect === 'lattice') return { paint: (s, t) => drawLattice(s, t, variation) }
    if (effect === 'bloom') return createBloomSim(variation)
    if (effect === 'fold') return createFoldSim(variation)
    if (effect === 'cells') return { paint: (s, t) => drawCells(s, t, variation) }
    if (effect === 'relay') return { paint: (s, t) => drawRelay(s, t, variation) }
    if (effect === 'frost') return createFrostSim(variation)
    return { paint: (s, t) => drawDrift(s, t, variation) }
}

// Cache heavy thumbnail runners (Bloom/Fold/Frost) per seed so theme switches
// repaint thumbnails instantly without recomputing simulations.
const previewRunnerCache = new Map()
const MAX_PREVIEW_CACHE = 24

function getPreviewRunner(effect, seedValue) {
    const key = `${effect}:${seedValue}`
    if (previewRunnerCache.has(key)) return previewRunnerCache.get(key)
    const runner = createEffectRunner(effect, makeVariation(seedValue))
    if (effect === 'bloom' || effect === 'fold' || effect === 'frost') {
        if (previewRunnerCache.size >= MAX_PREVIEW_CACHE) {
            const oldest = previewRunnerCache.keys().next().value
            previewRunnerCache.delete(oldest)
        }
        previewRunnerCache.set(key, runner)
    }
    return runner
}

/**
 * Render a static thumbnail preview of any Handfish texture onto a canvas.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} effect
 * @param {{ seed?: number, scale?: number, ink?: string, time?: number }} [options]
 */
function renderTexturePreview(canvas, effect, options = {}) {
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const normalized = normalizeEffect(effect)
    const seedValue = parseSeed(options.seed ?? TEXTURE_DEFAULT_SEEDS[normalized] ?? 0, 0)
    const rawScale = Number(options.scale)
    const scaleValue = Number.isFinite(rawScale) ? clamp(rawScale, 0.25, 4) : 1
    const ink = options.ink || getComputedStyle(canvas).color || '#bdd5ff'
    const surface = prepareSurface(canvas, ctx, ink, true, scaleValue)
    if (!surface) return
    const runner = getPreviewRunner(normalized, seedValue)
    runner.paint(surface, options.time || 0, 0)
}

const INTERACTIVE_SELECTOR = 'input, button, select, textarea, a, label, slider-value, toggle-switch, select-dropdown, dropdown-menu, color-picker, color-wheel, [contenteditable="true"]'

/**
 * TextureSurface - Procedural animated 2D canvas background for panels and pages
 * @extends HTMLElement
 */
class TextureSurface extends HTMLElement {
    static get observedAttributes() {
        return ['effect', 'placement', 'strength', 'scale', 'speed', 'seed', 'paused', 'solo', 'interactive']
    }

    constructor() {
        super()
        this._effect = 'current'
        this._placement = 'panel'
        this._strength = 45
        this._scale = 1
        this._speed = 0.2
        this._seed = 0
        this._variation = makeVariation(0)
        this._elapsed = 0
        this._runner = null
        this._runnerKey = ''
        this._canvas = null
        this._ctx = null
        this._visible = true
        this._explicitPlay = false
        this._raf = 0
        this._prev = 0
        this._paintingBloom = false
        this._ro = null
        this._io = null
        this._themeMO = null
        this._reducedMQ = null
        this._colorMQ = null

        this._onTick = this._tick.bind(this)
        this._onVisibility = () => {
            if (!document.hidden) this._prev = 0
            this._schedule()
        }
        this._onReducedChange = () => {
            this.paint()
            this._schedule()
        }
        this._onThemeChange = () => this.paint()
        this._onColorTransition = (e) => {
            if (e.propertyName !== 'color') return
            const target = e.target
            if (target === this || target?.contains?.(this)) this.paint()
        }
        this._onPointerDown = (e) => {
            if (!this.interactive || this._effect !== 'bloom') return
            if (e.target.closest?.(INTERACTIVE_SELECTOR)) return
            this._paintingBloom = true
            this.seedAt(e.clientX, e.clientY)
        }
        this._onPointerMove = (e) => {
            if (!this._paintingBloom || e.buttons !== 1) return
            this.seedAt(e.clientX, e.clientY)
        }
        this._onPointerUp = () => {
            this._paintingBloom = false
        }
    }

    connectedCallback() {
        if (!this._canvas) {
            this._canvas = document.createElement('canvas')
            this._canvas.className = 'hf-texture-layer'
            this._canvas.setAttribute('aria-hidden', 'true')
            this.prepend(this._canvas)
            this._ctx = this._canvas.getContext('2d')
        }
        this._syncAttributes()

        this._reducedMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null
        this._colorMQ = window.matchMedia?.('(prefers-color-scheme: dark)') || null
        this._reducedMQ?.addEventListener?.('change', this._onReducedChange)
        this._colorMQ?.addEventListener?.('change', this._onThemeChange)
        document.addEventListener('visibilitychange', this._onVisibility)
        document.addEventListener('transitionend', this._onColorTransition)
        document.addEventListener('transitioncancel', this._onColorTransition)

        this.addEventListener('pointerdown', this._onPointerDown)
        this.addEventListener('pointermove', this._onPointerMove)
        window.addEventListener('pointerup', this._onPointerUp)
        window.addEventListener('pointercancel', this._onPointerUp)

        if (typeof ResizeObserver !== 'undefined') {
            this._ro?.disconnect()
            this._ro = new ResizeObserver(() => this.paint())
            this._ro.observe(this)
        }

        if (typeof IntersectionObserver !== 'undefined') {
            this._io?.disconnect()
            this._io = new IntersectionObserver((entries) => {
                this._visible = entries[0]?.isIntersecting ?? true
                if (this._visible) this.paint()
                this._schedule()
            })
            this._io.observe(this)
        }

        if (typeof MutationObserver !== 'undefined') {
            this._themeMO?.disconnect()
            this._themeMO = new MutationObserver(this._onThemeChange)
            this._themeMO.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme', 'style', 'class'],
            })
        }

        this._applyOpacity()
        this.paint()
        this._schedule()
    }

    disconnectedCallback() {
        if (this._raf) {
            cancelAnimationFrame(this._raf)
            this._raf = 0
        }
        this._prev = 0
        this._paintingBloom = false
        this._ro?.disconnect()
        this._io?.disconnect()
        this._themeMO?.disconnect()
        this._ro = this._io = this._themeMO = null
        this._reducedMQ?.removeEventListener?.('change', this._onReducedChange)
        this._colorMQ?.removeEventListener?.('change', this._onThemeChange)
        document.removeEventListener('visibilitychange', this._onVisibility)
        document.removeEventListener('transitionend', this._onColorTransition)
        document.removeEventListener('transitioncancel', this._onColorTransition)
        this.removeEventListener('pointerdown', this._onPointerDown)
        this.removeEventListener('pointermove', this._onPointerMove)
        window.removeEventListener('pointerup', this._onPointerUp)
        window.removeEventListener('pointercancel', this._onPointerUp)
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue === newValue) return
        switch (name) {
            case 'effect':
                this._effect = normalizeEffect(newValue)
                this._runner = null
                this._runnerKey = ''
                this._elapsed = 0
                break
            case 'placement':
                this._placement = normalizePlacement(newValue)
                this._applyOpacity()
                break
            case 'strength': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._strength = clamp(n, 0, 100)
                this._applyOpacity()
                break
            }
            case 'scale': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._scale = clamp(n, 0.25, 4)
                break
            }
            case 'speed': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._speed = clamp(n, 0.1, 2)
                break
            }
            case 'seed': {
                const nextSeed = parseSeed(newValue, this._seed)
                if (nextSeed !== this._seed) {
                    this._seed = nextSeed
                    this._variation = makeVariation(nextSeed)
                    this._runner = null
                    this._runnerKey = ''
                    this._elapsed = 0
                }
                break
            }
            case 'paused':
                if (newValue !== null) this._explicitPlay = false
                this._schedule()
                break
            case 'solo':
                this._applyOpacity()
                break
            case 'interactive':
                break
        }
        this.paint()
    }

    // ========================================================================
    // Public API
    // ========================================================================

    get effect() { return this._effect }
    set effect(val) { this.setAttribute('effect', normalizeEffect(val)) }

    get placement() { return this._placement }
    set placement(val) { this.setAttribute('placement', normalizePlacement(val)) }

    get strength() { return this._strength }
    set strength(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('strength', String(clamp(n, 0, 100)))
    }

    get scale() { return this._scale }
    set scale(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('scale', String(clamp(n, 0.25, 4)))
    }

    get speed() { return this._speed }
    set speed(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('speed', String(clamp(n, 0.1, 2)))
    }

    get seed() { return this._seed }
    set seed(val) {
        const nextSeed = parseSeed(val, NaN)
        if (!Number.isInteger(nextSeed)) return
        if (nextSeed !== this._seed) {
            this._seed = nextSeed
            this._variation = makeVariation(nextSeed)
            this._runner = null
            this._runnerKey = ''
            this._elapsed = 0
        }
        if (this.getAttribute('seed') !== String(nextSeed)) {
            this.setAttribute('seed', String(nextSeed))
        } else {
            this.paint()
        }
    }

    get paused() {
        if (this.hasAttribute('paused')) return true
        return Boolean(this._reducedMQ?.matches) && !this._explicitPlay
    }

    set paused(val) {
        if (val) this.pause()
        else this.play()
    }

    get solo() { return this.hasAttribute('solo') }
    set solo(val) {
        if (val) this.setAttribute('solo', '')
        else this.removeAttribute('solo')
    }

    get interactive() { return this.hasAttribute('interactive') }
    set interactive(val) {
        if (val) this.setAttribute('interactive', '')
        else this.removeAttribute('interactive')
    }

    play() {
        this._explicitPlay = true
        if (this.hasAttribute('paused')) this.removeAttribute('paused')
        this._schedule()
    }

    pause() {
        this._explicitPlay = false
        if (!this.hasAttribute('paused')) this.setAttribute('paused', '')
        this._schedule()
    }

    reset() {
        this._runner = null
        this._runnerKey = ''
        this._elapsed = 0
        this._prev = 0
        this.paint()
    }

    seedAt(clientX, clientY) {
        if (this._effect !== 'bloom' || !this._canvas) return
        const runner = this._ensureRunner()
        if (!runner?.seedAt) return
        const rect = this._canvas.getBoundingClientRect()
        runner.seedAt(clientX - rect.left, clientY - rect.top)
        if (this.paused) this.paint()
    }

    paint(dt = 0) {
        if (!this._canvas || !this._ctx || !this.isConnected) return
        const ink = this._resolveInk()
        const s = prepareSurface(this._canvas, this._ctx, ink, false, this._scale)
        if (!s) return

        const { c, w, h } = s
        const panel = this._placement === 'panel'
        const runner = this._ensureRunner()

        c.save()
        if (this.solo && ['lattice', 'fold', 'relay', 'frost'].includes(this._effect)) {
            c.translate(-w * 0.22, 0)
        }
        this._elapsed += dt
        runner.paint(s, this._elapsed, dt)
        c.restore()

        c.save()
        c.globalAlpha = 1
        c.globalCompositeOperation = 'destination-in'
        if (!this.solo) {
            const narrow = w < 500
            const shade = panel
                ? c.createLinearGradient(0, 0, w, 0)
                : c.createRadialGradient(w * 0.165, h * 0.5, 0, w * 0.165, h * 0.5, w * (narrow ? 0.62 : 0.455))
            const central = panel ? 0.1 : 0.12
            shade.addColorStop(0, `rgba(0,0,0,${central})`)
            let quietStop = 0.43
            if (panel) {
                const contentRight = this._measureContentRight()
                quietStop = clamp(max(0.48, (contentRight + 14) / w), 0.48, 0.74)
            }
            shade.addColorStop(quietStop, `rgba(0,0,0,${central})`)
            shade.addColorStop(panel ? min(0.96, max(0.86, quietStop + 0.22)) : 1, 'rgba(0,0,0,1)')
            c.fillStyle = shade
            c.fillRect(0, 0, w, h)
        }
        if (!panel) {
            const veil = c.createLinearGradient(0, 0, 0, h)
            for (const [stop, alpha] of [[0, 0.04], [0.12, 0.36], [0.28, 1], [0.8, 1], [0.95, 0.62], [1, 0]]) {
                veil.addColorStop(stop, `rgba(0,0,0,${alpha})`)
            }
            c.fillStyle = veil
            c.fillRect(0, 0, w, h)
        }
        c.restore()
    }

    // ========================================================================
    // Private Methods
    // ========================================================================

    _syncAttributes() {
        if (this.hasAttribute('effect')) this._effect = normalizeEffect(this.getAttribute('effect'))
        if (this.hasAttribute('placement')) this._placement = normalizePlacement(this.getAttribute('placement'))
        if (this.hasAttribute('strength')) {
            const n = parseFloat(this.getAttribute('strength'))
            if (Number.isFinite(n)) this._strength = clamp(n, 0, 100)
        }
        if (this.hasAttribute('scale')) {
            const n = parseFloat(this.getAttribute('scale'))
            if (Number.isFinite(n)) this._scale = clamp(n, 0.25, 4)
        }
        if (this.hasAttribute('speed')) {
            const n = parseFloat(this.getAttribute('speed'))
            if (Number.isFinite(n)) this._speed = clamp(n, 0.1, 2)
        }
        if (this.hasAttribute('seed')) {
            const s = parseSeed(this.getAttribute('seed'), 0)
            this._seed = s
            this._variation = makeVariation(s)
        }
    }

    _resolveInk() {
        const cs = getComputedStyle(this)
        const custom = cs.getPropertyValue('--hf-texture-ink').trim()
        return custom || cs.color || '#bdd5ff'
    }

    _applyOpacity() {
        if (!this._canvas) return
        const mult = this.solo ? 1.24 : this._placement === 'panel' ? 0.84 : 1.12
        this._canvas.style.opacity = String(clamp(this._strength * 0.01 * mult))
    }

    _measureContentRight() {
        const layerRect = this._canvas.getBoundingClientRect()
        let maxRight = 0
        for (const child of this.children) {
            if (child === this._canvas) continue
            const rect = child.getBoundingClientRect()
            if (rect.width > 0) maxRight = max(maxRight, rect.right - layerRect.left)
        }
        return maxRight
    }

    _ensureRunner() {
        const key = `${this._effect}:${this._seed}`
        if (!this._runner || this._runnerKey !== key) {
            this._runner = createEffectRunner(this._effect, this._variation)
            this._runnerKey = key
        }
        return this._runner
    }

    _tick(now) {
        this._raf = 0
        const delta = this._prev ? (now - this._prev) * 0.001 : 0
        if (!this._prev || delta >= 0.032) {
            const dt = min(delta, 0.09) * this._speed
            this._prev = now
            this.paint(dt)
        }
        this._schedule()
    }

    _schedule() {
        if (this.isConnected && this._visible && !this.paused && !document.hidden) {
            if (!this._raf) this._raf = requestAnimationFrame(this._onTick)
        } else if (this._raf) {
            cancelAnimationFrame(this._raf)
            this._raf = 0
            this._prev = 0
        }
    }
}

if (!customElements.get('texture-surface')) {
    customElements.define('texture-surface', TextureSurface)
}

export {
    TextureSurface,
    renderTexturePreview,
    TEXTURE_EFFECTS,
    TEXTURE_LABELS,
    TEXTURE_SUBTITLES,
    TEXTURE_DEFAULT_SEEDS,
}
