/**
 * Inline Spinner Web Component
 *
 * A compact canvas-rendered 3D inline loading indicator designed to sit beside
 * stationary status text without shifting text baseline or horizontal position.
 * Inherits its foreground ink from computed `color` and adapts automatically
 * across Handfish themes and `prefers-reduced-motion`.
 *
 * @module components/inline-spinner/InlineSpinner
 */

const INLINE_SPINNER_STYLES_ID = 'hf-inline-spinner-styles'
if (typeof document !== 'undefined' && !document.getElementById(INLINE_SPINNER_STYLES_ID)) {
    const styleEl = document.createElement('style')
    styleEl.id = INLINE_SPINNER_STYLES_ID
    styleEl.textContent = `
        inline-spinner {
            display: inline-block;
            width: 1em;
            height: 1em;
            vertical-align: -0.125em;
            flex-shrink: 0;
            transition-property: none;
        }

        inline-spinner canvas {
            display: block;
            width: 100%;
            height: 100%;
            pointer-events: none;
        }
    `
    document.head.appendChild(styleEl)
}

const SPINNER_LABELS = Object.freeze({
    'four-dots': 'Four dots',
    carousel: 'Carousel',
    helix: 'Helix',
    sphere: 'Sphere',
    cube: 'Cube',
    diamond: 'Diamond',
    prism: 'Prism',
    pyramid: 'Pyramid',
    gyroscope: 'Gyroscope',
    atom: 'Atom',
    coin: 'Coin',
    coil: 'Coil',
    pinwheel: 'Pinwheel',
    shutters: 'Shutters',
    hourglass: 'Hourglass',
    ribbon: 'Ribbon',
    vortex: 'Vortex',
    tunnel: 'Tunnel',
    wave: 'Wave',
    knot: 'Knot',
    cascade: 'Cascade',
    fountain: 'Fountain',
    columns: 'Columns',
    shower: 'Shower',
})

const SPINNER_VARIANTS = Object.freeze(Object.keys(SPINNER_LABELS))
const SPINNER_DIRECTIONS = Object.freeze(['forward', 'reverse', 'alternate'])
const SPINNER_TIMINGS = Object.freeze(['steady', 'sine', 'bounce', 'interval'])

const MIN_SEED = -2147483648
const MAX_SEED = 2147483647

const { PI, sin, cos, max, min, floor, sqrt } = Math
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
    return { value, key, turn: pick(), lean: pick() }
}

function normalizeVariant(value) {
    if (!value) return 'four-dots'
    const slug = String(value).trim().toLowerCase().replace(/\s+/g, '-')
    return SPINNER_VARIANTS.includes(slug) ? slug : 'four-dots'
}

function normalizeDirection(value) {
    const dir = String(value || 'forward').trim().toLowerCase()
    return SPINNER_DIRECTIONS.includes(dir) ? dir : 'forward'
}

function normalizeTiming(value) {
    const timing = String(value || 'steady').trim().toLowerCase()
    return SPINNER_TIMINGS.includes(timing) ? timing : 'steady'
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

function paintSpinnerFrame(canvas, ctx, opts) {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return

    const dpr = min(3, max(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))
    const W = Math.round(w * dpr)
    const H = Math.round(h * dpr)
    if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
    }

    ctx.setTransform(W / w, 0, 0, H / h, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate(w * 0.5, h * 0.5)
    ctx.scale(w * 0.5, h * 0.5)
    ctx.strokeStyle = ctx.fillStyle = opts.ink
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.globalAlpha = 1

    const u = ((opts.elapsed % 1) + 1) % 1
    let cycle = opts.timing === 'sine'
        ? u - 0.82 * sin(TAU * u) / TAU
        : opts.timing === 'bounce'
            ? u + 0.125 * sin(TAU * 2 * u)
            : u
    if (opts.timing === 'interval') cycle = smoothstep(0, 0.7, u)
    if (opts.direction === 'reverse') cycle = -cycle
    if (opts.direction === 'alternate') cycle = 0.5 - 0.5 * cos(TAU * cycle)
    cycle += opts.variation.turn

    const t = cycle * TAU
    const pitch = opts.angle * PI / 180 + opts.variation.lean * 0.15
    const pNorm = opts.perspective * 0.01
    const high = max(0, pNorm - 0.55) / 0.45
    const perspective = 0.37 * pNorm
    const cs = cos(pitch)
    const ss = sin(pitch)

    const project = (p) => {
        const [x, y, z] = p
        const Y = y * cs - z * ss
        const Z = y * ss + z * cs
        const m = (0.94 - 0.038 * pNorm * pNorm - 0.19 * high) / (1 - perspective * Z)
        return [x * m, Y * m, Z, m]
    }

    const ringPoint = (a, r = 0.78, z = 0) => [r * cos(a), r * sin(a), z]
    const circle = (n, fn) => Array.from({ length: n }, (_, i) => fn(TAU * i / n, i))

    const line = (x, y, X, Y) => { ctx.moveTo(x, y); ctx.lineTo(X, Y) }
    const point = (x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU) }
    const stroke = (a, l = 1) => { ctx.lineWidth = l; ctx.globalAlpha = clamp(a); ctx.stroke() }
    const fill = (a) => { ctx.globalAlpha = clamp(a); ctx.fill() }

    const balls = (dots) => {
        const sorted = dots.map(([p, r, o = 1]) => [project(p), r, o]).sort((a, b) => a[0][2] - b[0][2])
        for (const [[x, y, z, m], radius, o] of sorted) {
            ctx.beginPath()
            point(x, y, radius * m * (1 + 0.165 * z))
            fill(o * clamp(0.775 + 0.42 * z, 0.3, 1))
        }
    }

    const stroke3 = (points, width = 0.16, opacity = 1, closed = false) => {
        const xy = points.map(project)
        let a = xy[0]
        for (let j = 1; j < xy.length + (closed ? 1 : 0); j++) {
            const b = xy[j % xy.length]
            const z = (a[2] + b[2]) * 0.5
            ctx.beginPath()
            line(a[0], a[1], b[0], b[1])
            stroke(opacity * clamp(0.65 + 0.59 * z, 0.19, 1), width * (1 + 0.18 * z))
            a = b
        }
    }

    const face = (points, alpha) => {
        ctx.beginPath()
        for (const pos of points) {
            const p = project(pos)
            ctx.lineTo(p[0], p[1])
        }
        ctx.closePath()
        fill(alpha)
    }

    const name = opts.variant
    const dots = []

    if (name === 'four-dots') {
        const pose = rotate3d(-0.36 * cos(t), 0.36 * sin(t), 0)
        const bloom = 0.5 - 0.5 * cos(4 * t)
        for (let i = 0; i < 4; i++) {
            const a = t + i * PI / 2 + PI / 4
            const pulse = 0.5 + 0.5 * cos(t - i * PI / 2)
            const rad = 0.55 + 0.12 * bloom + 0.04 * pulse
            const z = 0.18 * sin(2 * t + i * PI)
            dots.push([pose(rad * cos(a), rad * sin(a), z), 0.205 + 0.04 * pulse, 0.52 + 0.48 * pulse])
        }
    } else if (name === 'carousel') {
        const pose = rotate3d(-0.91 + 0.21 * sin(2 * t), 0, -0.28)
        for (let i = 0; i < 6; i++) {
            dots.push([pose(...ringPoint(i * TAU / 6 + t, 0.76)), 0.183, 0.69 + 0.31 * i / 5])
        }
    } else if (name === 'helix') {
        for (let j = 0; j < 4; j++) {
            const a = t + j * 1.05
            const y = (j - 1.5) * 0.422
            for (const s of [-1, 1]) dots.push([[s * 0.5 * cos(a), y, s * 0.5 * sin(a)], 0.172])
        }
    } else if (name === 'sphere') {
        const pose = rotate3d(0.33, t, 0.44)
        for (let i = 0; i < 10; i++) {
            const y = (i - 4.5) / 5
            const r = sqrt(1 - y * y) * 0.78
            dots.push([pose(cos(i * 2.4) * r, 0.78 * y, sin(i * 2.4) * r), 0.148])
        }
    } else if (name === 'cube' || name === 'diamond' || name === 'prism' || name === 'pyramid') {
        const pose = rotate3d(-0.42 + 0.19 * sin(t), 0.58 + t, 0.14 + 0.23 * sin(t))
        const sides = name === 'prism' || name === 'pyramid' ? 3 : 4
        const solid = name === 'cube' || name === 'prism'
        const radius = solid ? 0.67 : 0.79
        const rim = (y) => circle(sides, (a) => pose(cos(a) * radius, y, sin(a) * radius))
        const lower = rim(solid ? 0.51 : name === 'diamond' ? 0 : 0.43)
        stroke3(lower, 0.16, 1, true)
        if (solid) {
            const upper = rim(-0.51)
            face(upper, 0.32)
            stroke3(upper, 0.16, 1, true)
            for (let i = 0; i < sides; i++) stroke3([upper[i], lower[i]], 0.16)
        } else {
            const tip = pose(0, -0.91, 0)
            face([tip, lower[0], lower[1]], 0.43)
            for (const p of lower) {
                stroke3([p, tip], 0.16)
                if (name === 'diamond') stroke3([p, pose(0, 0.91, 0)], 0.16)
            }
        }
    } else if (name === 'gyroscope' || name === 'atom') {
        const atom = name === 'atom'
        for (let i = 0; i < (atom ? 3 : 2); i++) {
            const pose = atom
                ? rotate3d(1.17, 0, t + PI * i / 3)
                : rotate3d(i ? -0.52 : 0.43, t * (i ? -1 : 1) + 1.57 * i, i ? -0.65 : 0.44)
            const r = atom ? 0.896 : 0.88 - i * 0.33
            stroke3(circle(26, (a) => pose(...ringPoint(a, r))), atom ? 0.119 : 0.164, 1, true)
        }
        dots.push([[0, 0, 0], atom ? 0.187 : 0.155])
    } else if (name === 'coin') {
        const pose = rotate3d(0.28, t + 0.13, -0.27)
        const rim = (z) => circle(28, (a) => pose(...ringPoint(a, 0.795, z)))
        const a = rim(0.1)
        const b = rim(-0.1)
        const facing = smoothstep(-0.15, 0.35, pose(0, 0, 1)[2])
        face(a, 0.17)
        stroke3(b, 0.125, 0.6, true)
        stroke3(a, 0.19, 1, true)
        if (facing > 0.01) dots.push([pose(0.26, -0.08, 0.08), 0.205, facing])
    } else if (name === 'coil') {
        const pose = rotate3d(0.22, 0, 0.48)
        const pts = Array.from({ length: 51 }, (_, i) => pose(
            0.41 * sin(t + i * TAU / 20),
            i * 0.025 - 0.625,
            0.41 * cos(t + i * TAU / 20)
        ))
        stroke3(pts, 0.16)
        dots.push([pts[0], 0.148], [pts[50], 0.148])
    } else if (name === 'pinwheel') {
        const pose = rotate3d(0.42 + 0.25 * sin(t), -0.33, 0.18)
        for (let i = 0; i < 4; i++) {
            const a = t + i * PI / 2
            const blade = [
                ringPoint(a, 0.035),
                ringPoint(a + 0.3, 0.88, 0.12),
                ringPoint(a + 1.23, 0.8, -0.05),
                ringPoint(a + 0.88, 0.41, -0.15),
            ].map((p) => pose(...p))
            face(blade, 0.43 + 0.18 * i)
        }
    } else if (name === 'shutters') {
        for (let i = -1; i <= 1; i++) {
            const y = i * 0.56
            const a = t + i * PI / 3
            const panel = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(
                ([x, s]) => [x * 0.725, y + s * 0.212 * cos(a), s * 0.39 * sin(a)]
            )
            face(panel, 0.46 + 0.4 * (0.5 + 0.5 * cos(a)))
            stroke3([panel[0], panel[1]], 0.085, 0.85)
        }
    } else if (name === 'hourglass') {
        const pose = rotate3d(0.18, 0, t)
        for (const s of [-1, 1]) {
            const top = pose(-0.52, 0.69 * s, 0.03)
            const bottom = pose(0.52, 0.69 * s, 0.03)
            face([top, bottom, [0, 0, 0]], s > 0 ? 0.27 : 0.72)
            stroke3([top, bottom, [0, 0, 0]], 0.157, 1, true)
        }
        dots.push([pose(0, 0.53 * sin(2 * t), 0.24 * cos(t)), 0.135])
    } else if (name === 'ribbon') {
        const pose = rotate3d(0.25 * sin(t), 0.6 * sin(t), -0.35)
        const path = circle(44, (a) => pose(0.8 * sin(a), 0.396 * sin(2 * a + t), 0.57 * cos(a)))
        stroke3(path, 0.234, 1, true)
    } else if (name === 'vortex') {
        for (let i = 0; i < 9; i++) {
            dots.push([ringPoint(t + i * 1.02, 0.08 + i * 0.079, i * 0.114 - 0.49), 0.083 + 0.01 * i])
        }
    } else if (name === 'tunnel') {
        for (let i = 0; i < 3; i++) {
            const s = cycle + i / 3 - floor(cycle + i / 3)
            const pose = rotate3d(0.22, 0.18, t + s * 0.91)
            const square = circle(4, (a) => pose(...ringPoint(a, 0.09 + 0.763 * s, 0.73 * (s - 0.5))))
            stroke3(square, 0.14 + 0.05 * s, sin(s * PI), true)
        }
    } else if (name === 'wave') {
        for (let i = -2; i <= 2; i++) {
            const a = t - 1.22 * i
            const y = 0.23 * sin(a)
            const dy = 0.36 + 0.24 * cos(a)
            const z = 0.47 * sin(a)
            stroke3([[i * 0.34, y - dy, z], [i * 0.34, y + dy, z]], 0.218)
        }
    } else if (name === 'knot') {
        const pose = rotate3d(0.36, 0.34, t)
        stroke3(circle(48, (a) => pose(...ringPoint(2 * a, 0.59 + 0.267 * cos(3 * a), 0.56 * sin(3 * a)))), 0.183, 1, true)
    } else {
        const pose = rotate3d(-0.13, 0.15, 0.015)
        const wrap = (x) => x - floor(x)
        const arc = (x) => 4 * x * (1 - x)
        if (name === 'cascade') {
            for (let i = 0; i < 3; i++) {
                const phase = wrap(cycle + i / 3) * 2
                const f = phase % 1
                const s = phase < 1 ? 1 : -1
                const flight = min(1, f / 0.85)
                const x = f < 0.85 ? -0.29 + 0.92 * flight : 0.63 - 0.34 * smoothstep(0.85, 1, f)
                dots.push([pose(s * x, 0.53 - 1.16 * arc(flight) + 0.08 * arc(clamp((f - 0.85) / 0.15)), 0.34 * s * sin(PI * flight)), 0.216])
            }
        } else if (name === 'fountain') {
            for (const s of [-1, 1]) {
                for (let i = 0; i < 2; i++) {
                    const phase = wrap(cycle + i * 0.5 + (s > 0 ? 0.23 : 0))
                    dots.push([pose(s * (0.49 + 0.182 * sin(phase * TAU)), 0.61 - 1.19 * arc(phase), 0.39 * cos(phase * TAU)), 0.196])
                }
            }
        } else if (name === 'columns') {
            for (let i = -1; i <= 1; i++) {
                const phase = wrap(cycle + (i === 0 ? 0.5 : 0))
                dots.push([pose(i * 0.585, 0.63 - 1.25 * arc(phase), 0.35 * sin(phase * TAU)), 0.216])
            }
        } else if (name === 'shower') {
            for (let i = 0; i < 4; i++) {
                const phase = wrap(cycle + i / 4)
                const f = phase / 0.74
                const x = f < 1 ? 0.64 * (2 * f - 1) : 0.64 * (1 - 2 * (phase - 0.74) / 0.26)
                const y = f < 1 ? 0.57 - 1.24 * arc(f) : 0.57 + 0.078 * sin(PI * (phase - 0.74) / 0.26)
                dots.push([pose(x, y, 0.28 * sin(phase * TAU)), 0.19])
            }
        }
    }

    if (dots.length) balls(dots)
    ctx.restore()
}

// Shared animation scheduler and observers so galleries of many spinners use
// a single rAF loop and tear down cleanly when no instances are connected.
const connectedSpinners = new Set()
let sharedRaf = 0
let sharedPrev = 0
let sharedIO = null
let sharedThemeMO = null
let sharedReducedMQ = null
let sharedColorMQ = null
let listenersAttached = false

function reducedMotionActive() {
    return Boolean(sharedReducedMQ?.matches)
}

function repaintAllSpinners() {
    for (const el of connectedSpinners) el._paint()
}

function tickSpinners(now) {
    sharedRaf = 0
    const delta = sharedPrev ? (now - sharedPrev) * 0.001 : 0
    const dt = min(delta, 0.09)
    sharedPrev = now

    let anyRunning = false
    if (!document.hidden) {
        for (const el of connectedSpinners) {
            if (!el._isAnimating()) continue
            anyRunning = true
            el._advance(dt)
        }
    }

    if (anyRunning) {
        sharedRaf = requestAnimationFrame(tickSpinners)
    } else {
        sharedPrev = 0
    }
}

function scheduleSpinners() {
    if (typeof document === 'undefined' || document.hidden) {
        if (sharedRaf) {
            cancelAnimationFrame(sharedRaf)
            sharedRaf = 0
        }
        sharedPrev = 0
        return
    }
    let anyRunning = false
    for (const el of connectedSpinners) {
        if (el._isAnimating()) {
            anyRunning = true
            break
        }
    }
    if (anyRunning) {
        if (!sharedRaf) sharedRaf = requestAnimationFrame(tickSpinners)
    } else if (sharedRaf) {
        cancelAnimationFrame(sharedRaf)
        sharedRaf = 0
        sharedPrev = 0
    }
}

function handleVisibilityChange() {
    if (!document.hidden) sharedPrev = 0
    scheduleSpinners()
}

function handleReducedChange() {
    for (const el of connectedSpinners) el._paint()
    scheduleSpinners()
}

function handleColorTransition(e) {
    if (e.propertyName !== 'color') return
    const target = e.target
    if (!target || typeof target.contains !== 'function') return
    for (const el of connectedSpinners) {
        if (target === el || target.contains(el)) el._paint()
    }
}

function attachSharedObservers() {
    if (listenersAttached || typeof window === 'undefined') return
    listenersAttached = true

    sharedReducedMQ = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null
    sharedColorMQ = window.matchMedia?.('(prefers-color-scheme: dark)') || null
    sharedReducedMQ?.addEventListener?.('change', handleReducedChange)
    sharedColorMQ?.addEventListener?.('change', repaintAllSpinners)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    document.addEventListener('transitionend', handleColorTransition)
    document.addEventListener('transitioncancel', handleColorTransition)

    if (typeof IntersectionObserver !== 'undefined') {
        sharedIO = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const el = entry.target
                if (el instanceof InlineSpinner) {
                    el._visible = entry.isIntersecting
                    if (el._visible) el._paint()
                }
            }
            scheduleSpinners()
        })
    }

    if (typeof MutationObserver !== 'undefined') {
        sharedThemeMO = new MutationObserver(() => repaintAllSpinners())
        sharedThemeMO.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme', 'style', 'class'],
        })
    }
}

function detachSharedObserversIfIdle() {
    if (connectedSpinners.size > 0 || !listenersAttached) return
    listenersAttached = false
    if (sharedRaf) {
        cancelAnimationFrame(sharedRaf)
        sharedRaf = 0
    }
    sharedPrev = 0
    sharedReducedMQ?.removeEventListener?.('change', handleReducedChange)
    sharedColorMQ?.removeEventListener?.('change', repaintAllSpinners)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    document.removeEventListener('transitionend', handleColorTransition)
    document.removeEventListener('transitioncancel', handleColorTransition)
    sharedIO?.disconnect()
    sharedThemeMO?.disconnect()
    sharedIO = null
    sharedThemeMO = null
}

/**
 * InlineSpinner - Compact canvas-rendered 3D inline loading indicator
 * @extends HTMLElement
 */
class InlineSpinner extends HTMLElement {
    static get observedAttributes() {
        return ['variant', 'period', 'angle', 'perspective', 'direction', 'timing', 'seed', 'paused', 'aria-label', 'aria-labelledby']
    }

    constructor() {
        super()
        this._variant = 'four-dots'
        this._period = 2.4
        this._angle = 0
        this._perspective = 55
        this._direction = 'forward'
        this._timing = 'steady'
        this._seed = 0
        this._variation = makeVariation(0)
        this._elapsed = 0
        this._visible = true
        this._explicitPlay = false
        this._canvas = null
        this._ctx = null
        this._ro = null
    }

    connectedCallback() {
        if (!this._canvas) {
            this._canvas = document.createElement('canvas')
            this._canvas.setAttribute('aria-hidden', 'true')
            this.appendChild(this._canvas)
            this._ctx = this._canvas.getContext('2d')
        }
        this._syncAttributes()
        this._syncAccessibility()

        attachSharedObservers()
        connectedSpinners.add(this)
        sharedIO?.observe(this)

        if (typeof ResizeObserver !== 'undefined') {
            this._ro?.disconnect()
            this._ro = new ResizeObserver(() => this._paint())
            this._ro.observe(this)
        }

        this._paint()
        scheduleSpinners()
    }

    disconnectedCallback() {
        this._ro?.disconnect()
        this._ro = null
        sharedIO?.unobserve(this)
        connectedSpinners.delete(this)
        detachSharedObserversIfIdle()
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue === newValue) return
        switch (name) {
            case 'variant':
                this._variant = normalizeVariant(newValue)
                break
            case 'period': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._period = clamp(n, 0.2, 30)
                break
            }
            case 'angle': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._angle = clamp(n, -80, 80)
                break
            }
            case 'perspective': {
                const n = parseFloat(newValue)
                if (Number.isFinite(n)) this._perspective = clamp(n, 0, 100)
                break
            }
            case 'direction':
                this._direction = normalizeDirection(newValue)
                break
            case 'timing':
                this._timing = normalizeTiming(newValue)
                break
            case 'seed': {
                const nextSeed = parseSeed(newValue, this._seed)
                if (nextSeed !== this._seed) {
                    this._seed = nextSeed
                    this._variation = makeVariation(nextSeed)
                    this._elapsed = 0
                }
                break
            }
            case 'paused':
                if (newValue !== null) this._explicitPlay = false
                scheduleSpinners()
                break
            case 'aria-label':
            case 'aria-labelledby':
                this._syncAccessibility()
                return
        }
        this._paint()
    }

    // ========================================================================
    // Public API
    // ========================================================================

    get variant() { return this._variant }
    set variant(val) { this.setAttribute('variant', normalizeVariant(val)) }

    get period() { return this._period }
    set period(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('period', String(clamp(n, 0.2, 30)))
    }

    get angle() { return this._angle }
    set angle(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('angle', String(clamp(n, -80, 80)))
    }

    get perspective() { return this._perspective }
    set perspective(val) {
        const n = parseFloat(val)
        if (Number.isFinite(n)) this.setAttribute('perspective', String(clamp(n, 0, 100)))
    }

    get direction() { return this._direction }
    set direction(val) { this.setAttribute('direction', normalizeDirection(val)) }

    get timing() { return this._timing }
    set timing(val) { this.setAttribute('timing', normalizeTiming(val)) }

    get seed() { return this._seed }
    set seed(val) {
        const nextSeed = parseSeed(val, NaN)
        if (!Number.isInteger(nextSeed)) return
        if (nextSeed !== this._seed) {
            this._seed = nextSeed
            this._variation = makeVariation(nextSeed)
            this._elapsed = 0
        }
        if (this.getAttribute('seed') !== String(nextSeed)) {
            this.setAttribute('seed', String(nextSeed))
        } else {
            this._paint()
        }
    }

    get paused() {
        if (this.hasAttribute('paused')) return true
        return reducedMotionActive() && !this._explicitPlay
    }

    set paused(val) {
        if (val) this.pause()
        else this.play()
    }

    play() {
        this._explicitPlay = true
        if (this.hasAttribute('paused')) this.removeAttribute('paused')
        scheduleSpinners()
    }

    pause() {
        this._explicitPlay = false
        if (!this.hasAttribute('paused')) this.setAttribute('paused', '')
        scheduleSpinners()
    }

    reset() {
        this._elapsed = 0
        this._paint()
    }

    render(phase) {
        if (Number.isFinite(phase)) this._elapsed = ((phase % 1) + 1) % 1
        this._paint()
    }

    // ========================================================================
    // Private Methods
    // ========================================================================

    _syncAttributes() {
        if (this.hasAttribute('variant')) this._variant = normalizeVariant(this.getAttribute('variant'))
        if (this.hasAttribute('period')) {
            const n = parseFloat(this.getAttribute('period'))
            if (Number.isFinite(n)) this._period = clamp(n, 0.2, 30)
        }
        if (this.hasAttribute('angle')) {
            const n = parseFloat(this.getAttribute('angle'))
            if (Number.isFinite(n)) this._angle = clamp(n, -80, 80)
        }
        if (this.hasAttribute('perspective')) {
            const n = parseFloat(this.getAttribute('perspective'))
            if (Number.isFinite(n)) this._perspective = clamp(n, 0, 100)
        }
        if (this.hasAttribute('direction')) this._direction = normalizeDirection(this.getAttribute('direction'))
        if (this.hasAttribute('timing')) this._timing = normalizeTiming(this.getAttribute('timing'))
        if (this.hasAttribute('seed')) {
            const s = parseSeed(this.getAttribute('seed'), 0)
            this._seed = s
            this._variation = makeVariation(s)
        }
    }

    _syncAccessibility() {
        const labelled = this.hasAttribute('aria-label') || this.hasAttribute('aria-labelledby')
        if (labelled) {
            if (!this.hasAttribute('role')) this.setAttribute('role', 'img')
            this.removeAttribute('aria-hidden')
        } else {
            if (this.getAttribute('role') === 'img') this.removeAttribute('role')
        }
    }

    _isAnimating() {
        return this.isConnected && this._visible && !this.paused
    }

    _advance(dt) {
        this._elapsed = (this._elapsed + dt / this._period) % 1
        this._paint()
    }

    _paint() {
        if (!this._canvas || !this._ctx || !this.isConnected) return
        const ink = getComputedStyle(this).color || '#f4f4f5'
        paintSpinnerFrame(this._canvas, this._ctx, {
            variant: this._variant,
            angle: this._angle,
            perspective: this._perspective,
            direction: this._direction,
            timing: this._timing,
            variation: this._variation,
            elapsed: this._elapsed,
            ink,
        })
    }
}

if (!customElements.get('inline-spinner')) {
    customElements.define('inline-spinner', InlineSpinner)
}

export {
    InlineSpinner,
    SPINNER_VARIANTS,
    SPINNER_LABELS,
    SPINNER_DIRECTIONS,
    SPINNER_TIMINGS,
}
