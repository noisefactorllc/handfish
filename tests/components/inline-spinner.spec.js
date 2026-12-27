import { test, expect } from '@playwright/test'

test.describe('InlineSpinner', () => {
    test('renders all 24 styles without shifting status text and retains per-style seeds', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const galleryButtons = page.locator('#spinnerGallery .spinner-choice')
        await expect(galleryButtons).toHaveCount(24)

        // Reduced motion starts paused
        expect(await page.locator('#spinnerPreview').evaluate(el => el.paused)).toBe(true)

        // Edit status label and cycle all 24 styles: position and dimensions stay fixed
        const caption = page.locator('#spinnerCaption')
        await caption.fill('Generating preview tiles')
        const drift = await page.evaluate(() => {
            const cap = document.getElementById('spinnerCaption')
            const ind = document.getElementById('spinnerPreview')
            const buttons = [...document.querySelectorAll('#spinnerGallery .spinner-choice')]
            const firstCap = cap.getBoundingClientRect()
            const firstInd = ind.getBoundingClientRect()
            let drifted = 0
            let blank = 0
            for (const btn of buttons) {
                btn.click()
                const cr = cap.getBoundingClientRect()
                const ir = ind.getBoundingClientRect()
                if (cr.x !== firstCap.x || cr.y !== firstCap.y || cr.width !== firstCap.width || cr.height !== firstCap.height) drifted++
                if (ir.x !== firstInd.x || ir.y !== firstInd.y || ir.width !== firstInd.width || ir.height !== firstInd.height) drifted++
                const cv = ind.querySelector('canvas')
                const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
                let alpha = 0
                for (let i = 3; i < data.length; i += 4) alpha += data[i]
                if (alpha === 0) blank++
            }
            return { drifted, blank }
        })
        expect(drift).toEqual({ drifted: 0, blank: 0 })

        // Per-style seed retention with strict validation
        await page.locator('#spinnerGallery [data-variant="carousel"]').click()
        const seedDisplay = page.locator('#spinnerSeed .value-display')
        await seedDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('777')
        await page.keyboard.press('Enter')
        expect(await page.locator('#spinnerPreview').evaluate(el => el.seed)).toBe(777)

        // Strict rejection of fractional value preserves 777
        await seedDisplay.click()
        await page.keyboard.press('ControlOrMeta+A')
        await page.keyboard.type('12.5')
        await page.keyboard.press('Enter')
        expect(await page.locator('#spinnerPreview').evaluate(el => el.seed)).toBe(777)

        // Switch away and back: seed is retained per style
        await page.locator('#spinnerGallery [data-variant="four-dots"]').click()
        expect(await page.locator('#spinnerPreview').evaluate(el => el.seed)).toBe(0)
        await page.locator('#spinnerGallery [data-variant="carousel"]').click()
        expect(await page.locator('#spinnerPreview').evaluate(el => el.seed)).toBe(777)
    })

    test('renders all 24 styles with zero canvas edge clipping at baseline and extremes', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const hits = await page.evaluate(() => {
            const el = document.getElementById('spinnerPreview')
            const variants = [...document.querySelectorAll('#spinnerGallery .spinner-choice')].map(b => b.dataset.variant)
            const configs = [
                { angle: 0, perspective: 55 },
                { angle: 0, perspective: 100 },
                { angle: 80, perspective: 100 },
                { angle: -80, perspective: 100 },
            ]
            const clipped = []
            for (const cfg of configs) {
                el.angle = cfg.angle
                el.perspective = cfg.perspective
                for (const variant of variants) {
                    el.variant = variant
                    for (let step = 0; step < 16; step++) {
                        el.render(step / 16)
                        const cv = el.querySelector('canvas')
                        const { width: W, height: H } = cv
                        const data = cv.getContext('2d').getImageData(0, 0, W, H).data
                        let edgeMax = 0
                        for (let y = 0; y < H; y++) {
                            for (let x = 0; x < W; x++) {
                                if (x === 0 || x === W - 1 || y === 0 || y === H - 1) {
                                    const a = data[(y * W + x) * 4 + 3]
                                    if (a > edgeMax) edgeMax = a
                                }
                            }
                        }
                        if (edgeMax > 30) {
                            clipped.push({ variant, cfg, step, edgeMax })
                            break
                        }
                    }
                }
            }
            return clipped
        })
        expect(hits).toEqual([])
    })

    test('animates when playing and repaints on theme changes', async ({ page }) => {
        await page.goto('/examples/')
        await page.waitForLoadState('networkidle')

        const preview = page.locator('#spinnerPreview')
        await preview.scrollIntoViewIfNeeded()
        await preview.evaluate(el => {
            el.pause()
            el.render(0)
        })
        const frame0 = await preview.evaluate(el => el.querySelector('canvas').toDataURL())
        await preview.evaluate(el => el.render(0.25))
        const frameQuarter = await preview.evaluate(el => el.querySelector('canvas').toDataURL())
        expect(frameQuarter).not.toBe(frame0)

        // Switching theme changes the rendered ink color (even under reduced motion)
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await preview.evaluate(el => el.render(0))
        const darkBtnRgb = await page.evaluate(() => {
            const cv = document.querySelector('#spinnerGallery .spinner-choice:not(.hf-btn-primary) inline-spinner canvas')
            const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
            let best = [0, 0, 0, 0]
            for (let i = 0; i < d.length; i += 4) if (d[i + 3] > best[3]) best = [d[i], d[i + 1], d[i + 2], d[i + 3]]
            return best
        })
        expect(darkBtnRgb[2]).toBeGreaterThan(darkBtnRgb[1])

        await page.evaluate(() => { document.documentElement.dataset.theme = 'terminal' })
        await expect.poll(() => preview.evaluate(el => el.querySelector('canvas').toDataURL())).not.toBe(frame0)

        await expect.poll(async () => {
            const rgb = await page.evaluate(() => {
                const cv = document.querySelector('#spinnerGallery .spinner-choice:not(.hf-btn-primary) inline-spinner canvas')
                const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
                let best = [0, 0, 0, 0]
                for (let i = 0; i < d.length; i += 4) if (d[i + 3] > best[3]) best = [d[i], d[i + 1], d[i + 2], d[i + 3]]
                return best
            })
            return rgb[1] - rgb[2]
        }).toBeGreaterThan(40)
    })
})
