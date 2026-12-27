#!/usr/bin/env node
/**
 * Build single-file Handfish bundles with esbuild.
 * Produces ESM and minified ESM outputs, plus copies tokens CSS.
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { build } from 'esbuild'
import { execSync } from 'child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const entryPoint = path.join(repoRoot, 'src', 'index.js')
const mosaicLoaderPath = path.join(repoRoot, 'src', 'utils', 'mosaicLoader.js')
const texturesEntryPath = path.join(repoRoot, 'src', 'components', 'texture-surface', 'TextureSurface.js')
const distDir = path.join(repoRoot, 'dist')
const tokensCssPath = path.join(repoRoot, 'src', 'styles', 'tokens.css')

/**
 * Get git hash (first 8 chars) with dirty indicator
 */
function getGitBuildInfo() {
    try {
        const hash = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim().slice(0, 8)
        const dirty = execSync('git status --porcelain', { cwd: repoRoot, encoding: 'utf8' }).trim() !== ''
        return hash + (dirty ? ' (dirty)' : '')
    } catch {
        return 'unknown'
    }
}

if (!fs.existsSync(entryPoint)) {
    console.error(`Bundle entry point not found: ${entryPoint}`)
    process.exit(1)
}

fs.mkdirSync(distDir, { recursive: true })

const banner = `/**
 * Handfish Design System
 * Copyright (c) 2025-${new Date().getFullYear()} Noise Factor LLC. https://noisefactor.io/
 * SPDX-License-Identifier: MIT
 * Build: ${getGitBuildInfo()}
 * Date: ${new Date().toISOString()}
 */`

const sharedOptions = {
    entryPoints: [entryPoint],
    bundle: true,
    platform: 'browser',
    target: ['es2020'],
    legalComments: 'none',
    logLevel: 'warning',
}

async function buildBundle() {
    console.log('Bundling Handfish with esbuild...')

    await build({
        ...sharedOptions,
        format: 'esm',
        outfile: path.join(distDir, 'handfish.esm.js'),
        minify: false,
        banner: { js: banner },
    })

    await build({
        ...sharedOptions,
        format: 'esm',
        outfile: path.join(distDir, 'handfish.esm.min.js'),
        minify: true,
        banner: { js: banner },
    })

    // The mosaic loader runs before a page's first frame, so it is also
    // published without the components.
    await build({
        ...sharedOptions,
        entryPoints: [mosaicLoaderPath],
        format: 'esm',
        outfile: path.join(distDir, 'handfish-mosaic-loader.esm.min.js'),
        minify: true,
        banner: { js: banner },
    })

    // Procedural texture surfaces carry precomputed seed snapshots, so they
    // publish in their own optional bundle separate from the core library.
    await build({
        ...sharedOptions,
        entryPoints: [texturesEntryPath],
        format: 'esm',
        outfile: path.join(distDir, 'handfish-textures.esm.js'),
        minify: false,
        banner: { js: banner },
    })

    await build({
        ...sharedOptions,
        entryPoints: [texturesEntryPath],
        format: 'esm',
        outfile: path.join(distDir, 'handfish-textures.esm.min.js'),
        minify: true,
        banner: { js: banner },
    })

    // Copy tokens CSS
    if (fs.existsSync(tokensCssPath)) {
        fs.copyFileSync(tokensCssPath, path.join(distDir, 'handfish-tokens.css'))
        console.log('  - handfish-tokens.css (copied)')
    } else {
        console.warn('Warning: tokens.css not found at', tokensCssPath)
    }

    // Copy all styles (preserving directory structure)
    const stylesDir = path.join(repoRoot, 'src', 'styles')
    const distStylesDir = path.join(distDir, 'styles')

    function copyDirSync(src, dest) {
        fs.mkdirSync(dest, { recursive: true })
        for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
            const srcPath = path.join(src, entry.name)
            const destPath = path.join(dest, entry.name)
            if (entry.isDirectory()) {
                copyDirSync(srcPath, destPath)
            } else {
                fs.copyFileSync(srcPath, destPath)
                console.log(`  - styles/${path.relative(distStylesDir, destPath)}`)
            }
        }
    }

    copyDirSync(stylesDir, distStylesDir)

    // Copy site files
    const siteDir = path.join(distDir, 'site')
    fs.mkdirSync(siteDir, { recursive: true })

    // Resolve version for CDN path rewriting
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    const version = pkg.version.replace(/-SNAPSHOT$/, '')

    // Root index.html → site root (rewrite dist/ paths to versioned CDN paths)
    const rootIndex = path.join(repoRoot, 'index.html')
    if (fs.existsSync(rootIndex)) {
        let html = fs.readFileSync(rootIndex, 'utf8')
        html = html.replaceAll('href="dist/', `href="/${version}/`)
        html = html.replaceAll("from 'dist/", `from '/${version}/`)
        html = html.replaceAll('from "dist/', `from "/${version}/`)
        fs.writeFileSync(path.join(siteDir, 'index.html'), html)
        console.log(`  - site/index.html (dist/ paths rewritten to /${version}/)`)
    }

    fs.copyFileSync(path.join(repoRoot, 'favicon.png'), path.join(siteDir, 'favicon.png'))

    // Examples page → site/examples/
    const examplesDir = path.join(repoRoot, 'examples')
    const siteExamplesDir = path.join(siteDir, 'examples')
    fs.mkdirSync(siteExamplesDir, { recursive: true })
    const exampleIndex = path.join(examplesDir, 'index.html')
    if (fs.existsSync(exampleIndex)) {
        let html = fs.readFileSync(exampleIndex, 'utf8')
        html = html.replaceAll('href="../dist/', `href="/${version}/`)
        html = html.replaceAll("from '../dist/", `from '/${version}/`)
        html = html.replaceAll('from "../dist/', `from "/${version}/`)
        fs.writeFileSync(path.join(siteExamplesDir, 'index.html'), html)
        console.log(`  - site/examples/index.html (dist/ paths rewritten to /${version}/)`)
    }
    const exampleFavicon = path.join(examplesDir, 'favicon.svg')
    if (fs.existsSync(exampleFavicon)) {
        fs.copyFileSync(exampleFavicon, path.join(siteExamplesDir, 'favicon.svg'))
        console.log('  - site/examples/favicon.svg')
    }

    console.log('Bundles written to dist/')
    console.log('  - handfish.esm.js')
    console.log('  - handfish.esm.min.js')
    console.log('  - handfish-mosaic-loader.esm.min.js')
    console.log('  - handfish-textures.esm.js')
    console.log('  - handfish-textures.esm.min.js')
}

buildBundle().catch((err) => {
    console.error(err)
    process.exit(1)
})
