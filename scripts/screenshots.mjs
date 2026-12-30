#!/usr/bin/env node
// Refresh the project pages' screenshots from the ones each project publishes on GitHub Pages.
//
//   screenshots.mjs [project…]   update them (all projects unless named)
//
// Flags: --check  change nothing; exit 1 if any differ from what's published, 2 if that couldn't be
//                 told. CI runs this weekly (.github/workflows/screenshots.yml)
//        --force  accept a published screenshot whose size has changed
//
// Not part of the build: after an update look at the pictures, and check the alt text and figures
// quoted on the project's page still match them.
//
// All or nothing per project: everything is downloaded and cropped in memory first, so if anything
// fails its current images stay as they are. Crops are fixed positions, so a screenshot that has
// changed size stops it too: adjust it below, or pass --force if the crops still fit.
//
// Not covered: lima-desktop-menubar*.webp, copied from docs/img in the lima-desktop repo.

import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const outDir = path.join(root, 'public/images/2026')

// `sources`: each published file's size, which the crops were chosen for.
// `images`: what's made of them, by output name: `from` one source, optionally cropped to `height`
// from `top`; or from two, which go side by side.
const PROJECTS = {
  'claude-code-log': {
    base: 'https://daaain.github.io/claude-code-log/assets/themes',
    webp: { lossless: true },
    sources: {
      'main-light': [1280, 820],
      'main-dark': [1280, 820],
      'columns-light': [1600, 820],
      'columns-dark': [1600, 820],
    },
    images: {
      'main-light': { from: ['main-light'] },
      'main-dark': { from: ['main-dark'] },
      'columns-light': { from: ['columns-light'] },
      'columns-dark': { from: ['columns-dark'] },
    },
  },
  'lima-desktop': {
    base: 'https://daaain.github.io/lima-desktop',
    webp: { quality: 88 },
    sources: {
      vm: [1980, 3810],
      'vm-dark': [1980, 3810],
      overview: [1980, 2816],
      'overview-dark': [1980, 2816],
    },
    images: {
      vm: { from: ['vm'], height: 1184 },
      'vm-dark': { from: ['vm-dark'], height: 1184 },
      resize: { from: ['vm'], top: 2325, height: 745 },
      'resize-dark': { from: ['vm-dark'], top: 2325, height: 745 },
      'overview-side-by-side': { from: ['overview', 'overview-dark'], height: 2232 },
    },
  },
}

const GAP = 40

// Pictures are compared by what they show, not byte by byte: the same one can be encoded a little
// differently by another version of sharp or on another CPU. A pixel counts as changed when a
// channel moves by more than TOLERANCE (of 255), and a picture when more than MAX_CHANGED do: few
// enough that one digit changing is noticed.
const TOLERANCE = 48
const MAX_CHANGED = 10

const args = process.argv.slice(2)
const check = args.includes('--check')
const force = args.includes('--force')
const named = args.filter((a) => !a.startsWith('--'))
const unknown = [
  ...args.filter((a) => a.startsWith('--') && !['--check', '--force'].includes(a)),
  ...named.filter((n) => !Object.hasOwn(PROJECTS, n)),
]
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}. Projects: ${Object.keys(PROJECTS).join(', ')}`)
  process.exit(2)
}

async function download(url, [width, height]) {
  let res
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      if (res.ok) break
      throw new Error(`HTTP ${res.status}`)
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e.cause?.message ?? e.message}`)
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
    }
  }
  const data = Buffer.from(await res.arrayBuffer())
  const meta = await sharp(data).metadata()
  if (!force && (meta.width !== width || meta.height !== height)) {
    throw new Error(
      `${url} is ${meta.width}×${meta.height}, not ${width}×${height}: check the crops still fit`
    )
  }
  return { data, width: meta.width, height: meta.height }
}

async function render({ from, top = 0, height }, shots, webp) {
  const parts = from.map((name) => shots[name])
  const tall = height ?? Math.min(...parts.map((p) => p.height - top))
  const crops = parts.map((p) =>
    sharp(p.data).extract({ left: 0, top, width: p.width, height: tall })
  )
  if (crops.length === 1) return crops[0].webp(webp).toBuffer()

  let left = 0
  const placed = []
  for (const [i, c] of crops.entries()) {
    placed.push({ input: await c.png().toBuffer(), left, top: 0 })
    left += parts[i].width + GAP
  }
  const background = { r: 0, g: 0, b: 0, alpha: 0 }
  return sharp({ create: { width: left - GAP, height: tall, channels: 4, background } })
    .composite(placed)
    .webp(webp)
    .toBuffer()
}

async function samePicture(file, data) {
  if (!existsSync(file)) return false
  const [a, b] = await Promise.all(
    [file, data].map((x) => sharp(x).ensureAlpha().raw().toBuffer({ resolveWithObject: true }))
  )
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return false
  let changed = 0
  for (let i = 0; i < a.data.length; i += 4) {
    for (let c = i; c < i + 4; c++) {
      if (Math.abs(a.data[c] - b.data[c]) > TOLERANCE) {
        if (++changed > MAX_CHANGED) return false
        break
      }
    }
  }
  return true
}

/** The project's images that differ from what's published, as [file, new data]. */
async function outdated(project, { base, webp, sources, images }) {
  const shots = Object.fromEntries(
    await Promise.all(
      Object.entries(sources).map(async ([n, size]) => [
        n,
        await download(`${base}/${n}.png`, size),
      ])
    )
  )
  const found = []
  for (const [name, image] of Object.entries(images)) {
    const file = path.join(outDir, `${project}-${name}.webp`)
    const data = await render(image, shots, webp)
    if (!(await samePicture(file, data))) found.push([file, data])
  }
  return found
}

// Written beside the current ones, then renamed over them, so a full disk can't leave half a file
function replace(files) {
  const temp = (file) => `${file}.tmp`
  try {
    for (const [file, data] of files) writeFileSync(temp(file), data)
    for (const [file] of files) renameSync(temp(file), file)
  } finally {
    for (const [file] of files) rmSync(temp(file), { force: true })
  }
}

let failed = false
let differ = false
for (const project of named.length ? named : Object.keys(PROJECTS)) {
  try {
    const files = await outdated(project, PROJECTS[project])
    if (!files.length) {
      console.log(`${project}: up to date`)
      continue
    }
    differ = true
    if (!check) replace(files)
    for (const [file] of files) {
      console.log(`${project}: ${check ? 'out of date' : 'updated'} ${path.relative(root, file)}`)
    }
    console.log(
      check
        ? `  Run \`just screenshots ${project}\` to update.`
        : `  Check the pictures, and that data/projects/${project}.mdx still matches them.`
    )
  } catch (e) {
    failed = true
    console.error(`${project}: ${check ? "couldn't check" : 'kept the current ones'}: ${e.message}`)
  }
}
process.exitCode = failed ? 2 : check && differ ? 1 : 0
