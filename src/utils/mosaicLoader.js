/**
 * Mosaic loader: opens a canvas as a few large blocks, then sharpens it to
 * full resolution.
 *
 * The page shows a tiny preview picture, one pixel per block, over the area of
 * the canvas with `object-fit: cover; image-rendering: pixelated`. The loader
 * redraws the same blocks from the running canvas, so its layers take the
 * preview's class.
 *
 * @module utils/mosaicLoader
 */

// Blocks of about this many CSS pixels already read as the finished picture.
const SMALLEST_BLOCK = 4

/**
 * @param {HTMLImageElement} preview - The preview picture. The loader removes it.
 * @param {{ duration?: number }} [options] - Milliseconds from the first blocks to full resolution.
 * @returns {(source: HTMLCanvasElement) => void} Call it with the canvas after
 *   each frame, while the canvas can still be read. One call is enough to finish.
 */
export function createMosaicLoader(preview, { duration = 400 } = {}) {
    const { className } = preview
    // layers[n] holds the picture with the preview's blocks halved n times.
    const layers = []
    let columns, rows, steps, finest, shown, last
    let progress = 0
    let done = false

    function layer(level) {
        if (!layers[level]) {
            const canvas = document.createElement('canvas')
            canvas.width = columns << level
            canvas.height = rows << level
            canvas.className = className
            canvas.setAttribute('aria-hidden', 'true')
            layers[level] = canvas.getContext('2d', { alpha: false, colorSpace: 'display-p3' })
        }
        return layers[level]
    }

    function capture(source) {
        // The hero shows the middle of the blocks, as `object-fit: cover` crops them.
        const fit = level => Math.min((columns << level) / source.width, (rows << level) / source.height)
        finest = steps
        // Halving at most once per layer averages every pixel instead of skipping some.
        while (fit(finest) < 0.5) finest++
        const context = layer(finest)
        const { width, height } = context.canvas
        const w = source.width * fit(finest)
        const h = source.height * fit(finest)
        // Blocks that the crop cuts through take the color of the nearest edge.
        context.drawImage(source, 0, 0, width, height)
        context.drawImage(source, (width - w) / 2, (height - h) / 2, w, h)
    }

    function show(level) {
        for (let n = finest - 1; n >= level; n--) {
            const { width, height } = layer(n).canvas
            layer(n).drawImage(layers[n + 1].canvas, 0, 0, width, height)
        }
        const next = layer(level).canvas
        if (shown !== next) shown?.replaceWith(next)
        shown = next
    }

    function tick(now) {
        // A stalled page moves on by one size at most, so none is skipped.
        progress += Math.min((now - (last ?? now)) / duration * steps, 1)
        last = now
        const level = Math.ceil(progress)
        if (level > steps) {
            done = true
            shown.remove()
            layers.length = 0
            return
        }
        show(level)
        requestAnimationFrame(tick)
    }

    return function frame(source) {
        if (done) return
        if (!shown) {
            columns = preview.naturalWidth
            rows = preview.naturalHeight
            if (!columns) {
                done = true
                preview.remove()
                return
            }
            const block = Math.max(source.clientWidth / columns, source.clientHeight / rows)
            steps = Math.max(1, Math.round(Math.log2(block / SMALLEST_BLOCK)))
        }
        capture(source)
        if (shown) return
        show(0)
        source.after(shown)
        preview.remove()
        requestAnimationFrame(tick)
    }
}
