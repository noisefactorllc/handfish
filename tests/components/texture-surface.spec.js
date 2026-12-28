import { test, expect } from '@playwright/test'

test.describe('TextureSurface', () => {
    test('ships in its own separate bundle without bloating the core bundle', async ({ page }) => {
        await page.goto('/', { waitUntil: 'domcontentloaded' })
        await page.setContent('<!doctype html><div></div>')
        const result = await page.evaluate(async () => {
            const core = await import('/dist/handfish.esm.min.js')
            const hasCoreTexture = 'TextureSurface' in core || Boolean(customElements.get('texture-surface'))
            const textures = await import('/dist/handfish-textures.esm.min.js')
            return {
                hasCoreTexture,
                hasInlineSpinnerInCore: 'InlineSpinner' in core && Boolean(customElements.get('inline-spinner')),
                textureExports: Object.keys(textures).sort(),
                registered: Boolean(customElements.get('texture-surface')),
            }
        })
        expect(result.hasCoreTexture).toBe(false)
        expect(result.hasInlineSpinnerInCore).toBe(true)
        expect(result.registered).toBe(true)
        expect(result.textureExports).toEqual([
            'TEXTURE_DEFAULT_SEEDS',
            'TEXTURE_EFFECTS',
            'TEXTURE_LABELS',
            'TEXTURE_SUBTITLES',
            'TextureSurface',
            'renderTexturePreview',
        ])
    })

    test('renders all 8 textures, preserves per-effect seeds, and validates seed input strictly', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const swatches = page.locator('#textureSwatches .texture-swatch')
        await expect(swatches).toHaveCount(8)
        expect(await page.locator('#textureStage').evaluate(el => el.paused)).toBe(true)

        // Every swatch canvas and every selected stage effect draws non-empty pixels
        const nonEmpty = await page.evaluate(() => {
            const stage = document.getElementById('textureStage')
            const buttons = [...document.querySelectorAll('#textureSwatches .texture-swatch')]
            let blankSwatches = 0
            let blankEffects = 0
            const hasInk = (cv) => {
                const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
                for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true
                return false
            }
            for (const btn of buttons) {
                if (!hasInk(btn.querySelector('canvas'))) blankSwatches++
                btn.click()
                if (!hasInk(stage.querySelector('.hf-texture-layer'))) blankEffects++
            }
            return { blankSwatches, blankEffects }
        })
        expect(nonEmpty).toEqual({ blankSwatches: 0, blankEffects: 0 })

        // Strict seed entry on Lattice and per-effect retention
        await page.locator('#textureSwatches [data-effect="lattice"]').click()
        const seedDisplay = page.locator('#textureSeed .value-display')
        expect(await page.locator('#textureStage').evaluate(el => el.seed)).toBe(848474102)

        await seedDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('12.5')
        await page.keyboard.press('Enter')
        expect(await page.locator('#textureStage').evaluate(el => el.seed)).toBe(848474102)

        await seedDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('-12345')
        await page.keyboard.press('Enter')
        expect(await page.locator('#textureStage').evaluate(el => el.seed)).toBe(-12345)

        await page.locator('#textureSwatches [data-effect="bloom"]').click()
        expect(await page.locator('#textureStage').evaluate(el => el.seed)).toBe(0)
        await page.locator('#textureSwatches [data-effect="lattice"]').click()
        expect(await page.locator('#textureStage').evaluate(el => el.seed)).toBe(-12345)
    })

    test('Bloom interactive drag seeds the canvas while slider drags do not disturb it', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const stage = page.locator('#textureStage')
        await stage.scrollIntoViewIfNeeded()
        await page.locator('#textureSwatches [data-effect="bloom"]').click()

        const before = await stage.evaluate(el => el.querySelector('.hf-texture-layer').toDataURL())

        // Dragging the Speed slider inside the panel must not seed Bloom
        const speedBox = await page.locator('#textureSpeed .slider').boundingBox()
        await page.mouse.move(speedBox.x + speedBox.width * 0.2, speedBox.y + speedBox.height / 2)
        await page.mouse.down()
        await page.mouse.move(speedBox.x + speedBox.width * 0.8, speedBox.y + speedBox.height + 24, { steps: 6 })
        await page.mouse.up()
        const afterSlider = await stage.evaluate(el => el.querySelector('.hf-texture-layer').toDataURL())
        expect(afterSlider).toBe(before)

        // Dragging directly on the background surface seeds Bloom
        const stageBox = await stage.boundingBox()
        await page.mouse.move(stageBox.x + stageBox.width * 0.8, stageBox.y + stageBox.height * 0.5)
        await page.mouse.down()
        await page.mouse.move(stageBox.x + stageBox.width * 0.88, stageBox.y + stageBox.height * 0.6, { steps: 4 })
        await page.mouse.up()
        const afterDrag = await stage.evaluate(el => el.querySelector('.hf-texture-layer').toDataURL())
        expect(afterDrag).not.toBe(before)
    })

    test('repaints stage and swatch canvases with the new theme accent under reduced motion', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const peakRgb = () => page.evaluate(() => {
            const probe = (cv) => {
                const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
                let best = [0, 0, 0, 0]
                for (let i = 0; i < d.length; i += 4) if (d[i + 3] > best[3]) best = [d[i], d[i + 1], d[i + 2], d[i + 3]]
                return best
            }
            return {
                stage: probe(document.querySelector('#textureStage .hf-texture-layer')),
                swatch: probe(document.querySelector('#textureSwatches .texture-swatch canvas')),
            }
        })

        // Dark theme accent is blue-dominant
        const dark = await peakRgb()
        expect(dark.stage[2]).toBeGreaterThan(dark.stage[1])
        expect(dark.swatch[2]).toBeGreaterThan(dark.swatch[1])

        // Terminal theme accent is phosphor green-dominant
        await page.evaluate(() => { document.documentElement.dataset.theme = 'terminal' })
        await expect.poll(async () => {
            const terminal = await peakRgb()
            return Math.min(terminal.stage[1] - terminal.stage[2], terminal.swatch[1] - terminal.swatch[2])
        }).toBeGreaterThan(40)
    })

    test('scale updates rendering across all 8 textures, tiles Bloom seamlessly, and keeps Bloom drag aligned', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const stage = page.locator('#textureStage')
        await stage.scrollIntoViewIfNeeded()

        // Scale slider updates the component scale property and attribute
        const scaleDisplay = page.locator('#textureScale .value-display')
        await scaleDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('1.75')
        await page.keyboard.press('Enter')
        expect(await stage.evaluate(el => el.scale)).toBeCloseTo(1.75, 2)

        // Out-of-range value rejected in strict mode
        await scaleDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('9')
        await page.keyboard.press('Enter')
        expect(await stage.evaluate(el => el.scale)).toBeCloseTo(1.75, 2)

        // Every texture renders distinct, non-blank pixels at 0.5, 1, and 2.25
        const checks = await page.evaluate(() => {
            const el = document.getElementById('textureStage')
            const cv = el.querySelector('.hf-texture-layer')
            const effects = [...document.querySelectorAll('#textureSwatches .texture-swatch')].map(b => b.dataset.effect)
            const hasInk = () => {
                const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
                for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true
                return false
            }
            const failures = []
            for (const effect of effects) {
                el.effect = effect
                el.scale = 0.5
                const sSmall = cv.toDataURL()
                const inkSmall = hasInk()
                el.scale = 1
                const sMid = cv.toDataURL()
                const inkMid = hasInk()
                el.scale = 2.25
                const sLarge = cv.toDataURL()
                const inkLarge = hasInk()
                if (!inkSmall || !inkMid || !inkLarge || sSmall === sMid || sMid === sLarge) {
                    failures.push({ effect, inkSmall, inkMid, inkLarge, sameSmall: sSmall === sMid, sameLarge: sMid === sLarge })
                }
            }
            // Bloom at 0.5 fills the right edge continuously (tiled with no blank right margin)
            el.effect = 'bloom'
            el.scale = 0.5
            const d = cv.getContext('2d').getImageData(cv.width - 24, 0, 24, cv.height).data
            let rightEdgeInk = 0
            for (let i = 3; i < d.length; i += 4) if (d[i] > 0) rightEdgeInk++
            return { failures, rightEdgeInk }
        })
        expect(checks.failures).toEqual([])
        expect(checks.rightEdgeInk).toBeGreaterThan(0)

        // Bloom drag-seeding still mutates the canvas cleanly at scale 0.5 and 2.0
        for (const scaleVal of [0.5, 2.0]) {
            await stage.evaluate((el, s) => {
                el.effect = 'bloom'
                el.seed = 0
                el.reset()
                el.scale = s
            }, scaleVal)
            expect(await stage.evaluate(el => el.scale)).toBe(scaleVal)
            const before = await stage.evaluate(el => el.querySelector('.hf-texture-layer').toDataURL())
            const box = await stage.boundingBox()
            await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5)
            await page.mouse.down()
            await page.mouse.move(box.x + box.width * 0.86, box.y + box.height * 0.58, { steps: 3 })
            await page.mouse.up()
            const after = await stage.evaluate(el => el.querySelector('.hf-texture-layer').toDataURL())
            expect(after).not.toBe(before)
        }
    })

    test('Bloom perturbation keeps the reaction-diffusion pattern evolving past equilibrium', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const result = await page.evaluate(() => {
            const el = document.getElementById('textureStage')
            el.effect = 'bloom'
            el.seed = 0
            el.scale = 1
            el.solo = true
            el.reset()

            // Advance ~2,550 simulation steps (well past unperturbed lock-in)
            for (let i = 0; i < 10; i++) el.paint(5)

            const cv = el.querySelector('.hf-texture-layer')
            const ctx = cv.getContext('2d')
            const snapA = new Uint8ClampedArray(ctx.getImageData(0, 0, cv.width, cv.height).data)

            // Advance another ~255 simulation steps and measure ongoing motion & pattern balance
            el.paint(5)
            const snapB = ctx.getImageData(0, 0, cv.width, cv.height).data

            let changed = 0
            let inked = 0
            const pixels = snapB.length / 4
            for (let i = 3; i < snapB.length; i += 4) {
                if (snapB[i] > 20) inked++
                if (Math.abs(snapB[i] - snapA[i]) > 12) changed++
            }
            return {
                inkPct: (100 * inked) / pixels,
                movedPct: (100 * changed) / pixels,
            }
        })

        // Pattern stays balanced (neither extinct nor flooded) and keeps moving meaningfully
        expect(result.inkPct).toBeGreaterThan(35)
        expect(result.inkPct).toBeLessThan(75)
        expect(result.movedPct).toBeGreaterThan(2)
    })
})
