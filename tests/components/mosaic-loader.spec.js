import { test, expect } from '@playwright/test'

// Lay a preview of columns x rows pixels under a canvas, as a page would, and
// expose the loader for it.
async function mount(page, { columns = 8, rows = 4, width = 800, height = 400 } = {}) {
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await page.setContent(`<!doctype html><style>
        body { margin: 0 }
        #hero { position: relative; width: ${width}px; height: ${height}px }
        #hero > * { position: absolute; inset: 0; width: 100%; height: 100% }
        .blocks { object-fit: cover; image-rendering: pixelated }
    </style><div id="hero"><img class="blocks" alt=""><canvas id="source" width="${width}" height="${height}"></canvas></div>`)
    await page.evaluate(async ({ columns, rows }) => {
        const { createMosaicLoader } = await import('/src/index.js')
        const small = document.createElement('canvas')
        small.width = columns
        small.height = rows
        small.getContext('2d').fillRect(0, 0, columns, rows)
        const preview = document.querySelector('img')
        preview.src = small.toDataURL()
        await preview.decode()
        window.source = document.querySelector('#source')
        window.fill = (color, ...rect) => {
            const context = window.source.getContext('2d')
            context.fillStyle = color
            context.fillRect(...rect)
        }
        window.overlay = () => document.querySelector('canvas.blocks')
        window.pixel = (x, y) => [...window.overlay().getContext('2d').getImageData(x, y, 1, 1, { colorSpace: 'srgb' }).data]
        window.create = options => createMosaicLoader(preview, options)
    }, { columns, rows })
}

test('the first frame replaces the preview with the same blocks, averaged from the canvas', async ({ page }) => {
    await mount(page)
    const result = await page.evaluate(() => {
        fill('#000', 0, 0, 800, 400)
        for (let x = 0; x < 800; x += 2) fill('#fff', x, 0, 1, 400)
        create()(source)
        return {
            size: [overlay().width, overlay().height],
            above: source.nextElementSibling === overlay(),
            preview: document.querySelectorAll('img').length,
            colors: [pixel(0, 0), pixel(3, 2), pixel(7, 3)],
        }
    })
    expect(result.size).toEqual([8, 4])
    expect(result.above).toBe(true)
    expect(result.preview).toBe(0)
    for (const [r, g, b, a] of result.colors) {
        for (const channel of [r, g, b]) expect(Math.abs(channel - 127.5)).toBeLessThan(4)
        expect(a).toBe(255)
    }
})

test('blocks are cropped like the preview when the canvas has another shape', async ({ page }) => {
    await mount(page, { columns: 10, rows: 5, width: 400, height: 400 })
    const colors = await page.evaluate(() => {
        fill('#f00', 0, 0, 200, 400)
        fill('#00f', 200, 0, 200, 400)
        create()(source)
        // Five of the ten columns are visible: 2.5 to 7.5.
        return [2, 4, 5, 7].map(x => pixel(x, 2))
    })
    for (const [r, , b] of colors.slice(0, 2)) { expect(r).toBeGreaterThan(250); expect(b).toBeLessThan(5) }
    for (const [r, , b] of colors.slice(2)) { expect(b).toBeGreaterThan(250); expect(r).toBeLessThan(5) }
})

test('one frame is enough: blocks are held, halve step by step, then uncover the canvas', async ({ page }) => {
    await mount(page)
    const { sizes, elapsed } = await page.evaluate(async () => {
        fill('#0f0', 0, 0, 800, 400)
        const sizes = []
        create({ duration: 300 })(source)
        const start = performance.now()
        while (overlay()) {
            sizes.push(overlay().width)
            await new Promise(requestAnimationFrame)
        }
        return { sizes, elapsed: performance.now() - start }
    })
    expect(sizes[0]).toBe(8)
    // 100 px blocks halve until they are about 4 px.
    expect([...new Set(sizes)]).toEqual([8, 16, 32, 64, 128, 256])
    expect(elapsed).toBeGreaterThan(250)
    expect(elapsed).toBeLessThan(900)
})

test('a stalled page still shows every size', async ({ page }) => {
    await mount(page)
    const sizes = await page.evaluate(async () => {
        const sizes = []
        create({ duration: 300 })(source)
        await new Promise(requestAnimationFrame)
        const start = performance.now()
        while (performance.now() - start < 250);
        while (overlay()) {
            sizes.push(overlay().width)
            await new Promise(requestAnimationFrame)
        }
        return sizes
    })
    expect([...new Set(sizes)]).toEqual([8, 16, 32, 64, 128, 256])
})

test('the blocks follow the running canvas', async ({ page }) => {
    await mount(page)
    const color = await page.evaluate(async () => {
        const frame = create({ duration: 2000 })
        fill('#f00', 0, 0, 800, 400)
        frame(source)
        await new Promise(requestAnimationFrame)
        fill('#00f', 0, 0, 800, 400)
        frame(source)
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        return pixel(1, 1)
    })
    expect(color[2]).toBeGreaterThan(250)
    expect(color[0]).toBeLessThan(5)
})

test('frames after the end leave the canvas alone', async ({ page }) => {
    await mount(page)
    const count = await page.evaluate(async () => {
        const frame = create({ duration: 50 })
        frame(source)
        while (overlay()) await new Promise(requestAnimationFrame)
        frame(source)
        await new Promise(requestAnimationFrame)
        return document.querySelectorAll('canvas').length
    })
    expect(count).toBe(1)
})

test('a preview that did not load never stops the renderer', async ({ page }) => {
    await mount(page)
    const result = await page.evaluate(async () => {
        const preview = document.querySelector('img')
        preview.src = 'data:image/png;base64,AAAA'
        await preview.decode().catch(() => {})
        create()(source)
        return { previews: document.querySelectorAll('img').length, overlay: Boolean(overlay()) }
    })
    expect(result).toEqual({ previews: 0, overlay: false })
})

test('the separate loader file carries only the loader', async ({ page }) => {
    await mount(page)
    const result = await page.evaluate(async () => {
        const loader = await import('/dist/handfish-mosaic-loader.esm.min.js')
        const [entry] = performance.getEntriesByName(new URL('/dist/handfish-mosaic-loader.esm.min.js', location).href)
        fill('#0f0', 0, 0, 800, 400)
        loader.createMosaicLoader(document.querySelector('img'))(source)
        return { exports: Object.keys(loader), size: [overlay().width, overlay().height], bytes: entry.decodedBodySize }
    })
    expect(result.exports).toEqual(['createMosaicLoader'])
    expect(result.size).toEqual([8, 4])
    expect(result.bytes).toBeLessThan(4096)
})
