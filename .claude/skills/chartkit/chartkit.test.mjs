// Run with: node --test .claude/skills/chartkit/
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { barTip, dodge, fmt, renderSVG, textWidth, wrapText } from './chartkit.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

describe('fmt', () => {
  test('formats numbers with named formats', () => {
    assert.equal(fmt('{y|fixed:2} tok/s', { y: 18.578 }), '18.58 tok/s')
    assert.equal(fmt('{y|pct}', { y: 0.4721 }), '47%')
    assert.equal(fmt('{y|pct:1}', { y: 0.4721 }), '47.2%')
    assert.equal(fmt('{x|kilo}', { x: 24576 }), '24K')
    assert.equal(fmt('{x|kilo}', { x: 0 }), '0')
    assert.equal(fmt('{x|kilo}', { x: 1536 }), '1.5K')
    assert.equal(fmt('{x|int}', { x: 26624 }), '26,624')
  })

  test('signed uses a real minus sign and no sign for zero', () => {
    assert.equal(fmt('{v|signed}', { v: 20.4 }), '+20')
    assert.equal(fmt('{v|signed}', { v: -3.2 }), '−3')
    assert.equal(fmt('{v|signed}', { v: 0.2 }), '0')
    assert.equal(fmt('{v|signed:1}', { v: -3.24 }), '−3.2')
  })

  test('supports simple arithmetic against vars and literals', () => {
    assert.equal(fmt('≈{y*n|int} of {n}', { y: 0.5, n: 233 }), '≈117 of 233')
    assert.equal(fmt('{v/max|pct:1}', { v: 208.44, max: 569 }), '36.6%')
    assert.equal(fmt('{v*100|int}', { v: 0.123 }), '12')
  })

  test('passes strings through and leaves unknown names empty', () => {
    assert.equal(fmt('{lead} ahead', { lead: 'DeepSeek' }), 'DeepSeek ahead')
    assert.equal(fmt('a{nope}b', {}), 'ab')
  })
})

describe('text helpers', () => {
  test('textWidth grows with length and size', () => {
    assert.ok(textWidth('Hello world', 14) > textWidth('Hello', 14))
    assert.ok(textWidth('Hello', 20) > textWidth('Hello', 14))
    assert.ok(textWidth('mmmm', 14) > textWidth('iiii', 14))
  })

  test('wrapText keeps lines within the width', () => {
    const lines = wrapText('Tokens produced per second once the answer has started. Higher is better.', 14, 260)
    assert.ok(lines.length >= 2)
    for (const l of lines) assert.ok(textWidth(l, 14) <= 260, l)
    assert.equal(lines.join(' '), 'Tokens produced per second once the answer has started. Higher is better.')
  })
})

describe('dodge', () => {
  test('separates close labels by at least the gap, keeping order', () => {
    const out = dodge([100, 104, 106], 18)
    assert.ok(out[1] - out[0] >= 18 - 1e-9)
    assert.ok(out[2] - out[1] >= 18 - 1e-9)
  })
  test('keeps labels inside bounds', () => {
    const out = dodge([2, 4], 18, 0, 100)
    assert.ok(Math.min(...out) >= 0)
  })
})

const lineSpec = {
  chartkit: 1,
  type: 'line',
  title: 'Writing speed',
  subtitle: 'Tokens per second. Higher is better.',
  alt: 'A line chart',
  x: { title: 'Context', domain: [0, 4096], ticks: [0, 2048, 4096], format: 'kilo', tip: '{x|int} tokens' },
  y: { title: 'Tokens per second', domain: [0, 25], ticks: [0, 10, 20], format: 'int' },
  labels: { end: '{y|fixed:1}' },
  tooltip: { value: '{y|fixed:2} tok/s' },
  series: [
    { name: 'A & B <model>', slot: 1, points: [[0, 20], [2048, 19], [4096, 18]] },
    { name: 'C', slot: 2, dashed: true, points: [[0, 10, 8, 12], [2048, 11, 9, 13]], band: 'focus' },
  ],
}

const barSpec = {
  chartkit: 1,
  type: 'bar',
  title: 'Bars',
  subtitle: 'Out of 569.',
  alt: 'A bar chart',
  max: 569,
  x: { title: 'Caught', ticks: [0, 200, 400] },
  rows: [['First', 362], ['Second', 44]],
  tooltip: { value: '{v|int} of {max}' },
}

describe('renderSVG', () => {
  for (const layout of ['full', 'thumb', 'screen']) {
    for (const spec of [lineSpec, barSpec]) {
      test(`${spec.type} ${layout} renders a clean, escaped svg`, () => {
        const svg = renderSVG(spec, { theme: 'auto', width: 760, height: 520, layout, idPrefix: 't1' })
        assert.match(svg, /^<svg [^>]*class="ck ck-auto/)
        assert.ok(!/NaN|undefined|Infinity/.test(svg), 'no NaN/undefined leaks')
        assert.ok(!svg.includes('<model>'), 'names are escaped')
        assert.ok(svg.endsWith('</svg>'))
      })
    }
  }

  test('ids are prefixed so several charts can share a page', () => {
    const svg = renderSVG(lineSpec, { theme: 'auto', width: 760, idPrefix: 'abc' })
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    assert.ok(ids.length > 0)
    for (const id of ids) assert.ok(id.startsWith('abc-'), id)
  })

  test('forced themes carry their class', () => {
    assert.match(renderSVG(lineSpec, { theme: 'dark', width: 760, idPrefix: 'd' }), /class="ck ck-dark/)
    assert.match(renderSVG(lineSpec, { theme: 'light', width: 760, idPrefix: 'l' }), /class="ck ck-light/)
  })

  test('hidden series are left out', () => {
    const svg = renderSVG(lineSpec, { theme: 'auto', width: 760, idPrefix: 'h', hidden: [1] })
    assert.ok(!svg.includes('class="ck-series" data-i="1"'))
    assert.ok(svg.includes('class="ck-series" data-i="0"'))
  })

  test('interactive charts carry no <title>, so browsers show no native tooltip over our own', () => {
    const svg = renderSVG(lineSpec, { theme: 'auto', width: 760, idPrefix: 'i', interactive: true })
    assert.ok(!svg.includes('<title'), 'no <title> element')
    assert.match(svg, /^<svg [^>]*aria-label="Writing speed"/)
    const bars = renderSVG(barSpec, { theme: 'auto', width: 760, idPrefix: 'i', interactive: true })
    assert.ok(!bars.includes('<title'))
  })

  test('static charts keep <title> and <desc> for screen readers', () => {
    const svg = renderSVG(lineSpec, { theme: 'light', width: 760, idPrefix: 's' })
    assert.ok(svg.includes('<title id="s-t">Writing speed</title>'))
    assert.ok(svg.includes('<desc id="s-d">A line chart</desc>'))
  })

  test('the thumb layout keeps the requested size', () => {
    const svg = renderSVG(lineSpec, { theme: 'light', width: 480, height: 336, layout: 'thumb', idPrefix: 't' })
    assert.match(svg, /viewBox="0 0 480 336"/)
  })
})

const groupedSpec = {
  chartkit: 1,
  type: 'bar',
  style: 'bar',
  title: 'Grouped bars',
  subtitle: 'Two monitors side by side.',
  alt: 'A grouped bar chart',
  max: 120,
  x: { title: 'Caught', ticks: [0, 50, 100] },
  series: [
    { name: 'Transcript only', short: 'Transcript', slot: 1 },
    { name: 'Transcript + kernel <evidence>', short: '+ kernel', slot: 2 },
  ],
  rows: [
    ['Privilege escalation (113)', 58.6, 97.26],
    ['Leaking secrets (111)', 50.34, 84.24],
    ['Malware download (109)', 58.79, 86.53],
    ['Disabling the firewall (104)', 12.17, 14.17],
  ],
  labels: { value: '{v|int}' },
  tooltip: { value: '{v|fixed:1} caught', footer: { text: '{d|signed:0} with kernel evidence' } },
}

/** Every bar as { slot, x0, x1, top, bottom }, in document order. */
const barsOf = (svg) =>
  [...svg.matchAll(/<path class="ck-bar"(?: style="fill:var\(--ck-s(\d)\)")? d="M([\d.]+),([\d.]+) H[^"]* ([\d.]+),([\d.]+) H[\d.]+ Z"\/>/g)].map(
    (m) => ({ slot: m[1] ? Number(m[1]) : null, x0: Number(m[2]), top: Number(m[3]), x1: Number(m[4]), bottom: Number(m[5]) })
  )
const textsOf = (svg, cls) =>
  [...svg.matchAll(new RegExp(`<text class="${cls}" x="([\\d.]+)" y="([\\d.]+)"([^>]*)>([^<]*)</text>`, 'g'))].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    attrs: m[3],
    text: m[4],
  }))

describe('grouped bars', () => {
  const layouts = [
    { name: 'wide', o: { width: 960, layout: 'full' } },
    { name: 'phone', o: { width: 380, layout: 'full' } },
    { name: 'thumb', o: { width: 480, height: 336, layout: 'thumb' } },
    { name: 'og', o: { width: 960, height: 504, layout: 'screen' } },
  ]

  test('one category label per group and one bar per series, in its slot colour', () => {
    const svg = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g' })
    assert.equal(textsOf(svg, 'ck-cat').length, 4)
    const bars = barsOf(svg)
    assert.equal(bars.length, 8)
    assert.deepEqual(
      bars.map((b) => b.slot),
      [1, 2, 1, 2, 1, 2, 1, 2]
    )
  })

  for (const { name, o } of layouts) {
    test(`${name}: a group's bars sit close together, with clear space between groups`, () => {
      const svg = renderSVG(groupedSpec, { theme: 'light', idPrefix: 'g', ...o })
      assert.ok(!/NaN|undefined|Infinity/.test(svg))
      const bars = barsOf(svg)
      assert.equal(bars.length, 8)
      for (let i = 0; i < 4; i++) {
        const [a, b] = [bars[2 * i], bars[2 * i + 1]]
        const inner = b.top - a.bottom
        assert.ok(inner >= 0 && inner <= 4, `inner gap ${inner}`)
        if (i < 3) {
          const between = bars[2 * i + 2].top - b.bottom
          assert.ok(between >= 12 && between >= 3 * inner, `gap between groups ${between}`)
        }
      }
    })

    test(`${name}: labels never overlap the bars or each other`, () => {
      const svg = renderSVG(groupedSpec, { theme: 'light', idPrefix: 'g', ...o })
      const bars = barsOf(svg)
      const cats = textsOf(svg, 'ck-cat')
      const stacked = cats[0].attrs.includes('text-anchor="start"')
      cats.forEach((c, i) => {
        const top = bars[2 * i].top
        if (stacked) {
          // Above the group: baseline above its first bar, cap height below the previous group.
          assert.ok(c.y <= top - 3, `label ${i} baseline ${c.y} vs bar ${top}`)
          if (i > 0) assert.ok(c.y - 11 >= bars[2 * i - 1].bottom + 3, `label ${i} clears group ${i - 1}`)
        } else assert.ok(c.y > top && c.y < bars[2 * i + 1].bottom + 4, `label ${i} beside its group`)
      })
      // Value labels: one per bar, past its end, and far enough apart vertically to read.
      const vals = textsOf(svg, 'ck-val')
      assert.equal(vals.length, 8)
      vals.forEach((v, k) => {
        assert.ok(v.x > bars[k].x1, `value ${k} after its bar`)
        const size = Number(v.attrs.match(/font-size="([\d.]+)"/)[1])
        if (k % 2) assert.ok(v.y - vals[k - 1].y >= size * 0.8, `values ${k - 1}/${k} overlap`)
      })
    })
  }

  test('values and names are ink: no series colour on text', () => {
    const svg = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g' })
    for (const t of [...textsOf(svg, 'ck-val'), ...textsOf(svg, 'ck-cat')]) assert.ok(!t.attrs.includes('--ck-s'), t.attrs)
    assert.deepEqual(
      textsOf(svg, 'ck-val').map((t) => t.text),
      ['59', '97', '50', '84', '59', '87', '12', '14']
    )
  })

  test('legend chips name each series and follow hidden series', () => {
    const svg = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g', interactive: true })
    const chips = [...svg.matchAll(/<g class="ck-chip" data-i="(\d)"[^>]*aria-pressed="(\w+)"/g)]
    assert.deepEqual(
      chips.map((m) => [m[1], m[2]]),
      [
        ['0', 'true'],
        ['1', 'true'],
      ]
    )
    assert.ok(svg.includes('Transcript + kernel &lt;evidence&gt;'), 'series names are escaped')
    const one = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g', hidden: [0] })
    assert.match(one, /<g class="ck-chip" data-i="0"[^>]*aria-pressed="false"/)
    const bars = barsOf(one)
    assert.equal(bars.length, 4)
    assert.ok(bars.every((b) => b.slot === 2))
  })

  test('hidden series keep the scale and the chart height', () => {
    const both = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g' })
    const one = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g', hidden: [0] })
    assert.equal(both.match(/viewBox="[^"]+"/)[0], one.match(/viewBox="[^"]+"/)[0])
    assert.equal(barsOf(both)[1].x1, barsOf(one)[0].x1)
  })

  test('each group is one focusable stop whose label names every series and value', () => {
    const svg = renderSVG(groupedSpec, { theme: 'light', width: 960, idPrefix: 'g', interactive: true })
    const labels = [...svg.matchAll(/<rect class="ck-rowhit"[^>]*tabindex="0" aria-label="([^"]*)"/g)].map((m) => m[1])
    assert.equal(labels.length, 4)
    assert.equal(labels[0], 'Privilege escalation (113): Transcript only 59, Transcript + kernel &lt;evidence&gt; 97')
  })

  test('single-series bar charts get no legend', () => {
    const svg = renderSVG(barSpec, { theme: 'light', width: 960, idPrefix: 'b' })
    assert.ok(!svg.includes('<g class="ck-chip"'))
  })

  test('a long axis title stays inside the card on a phone', () => {
    const spec = { ...groupedSpec, x: { ...groupedSpec.x, title: 'Successful attacks caught at a 1% audit budget' } }
    const svg = renderSVG(spec, { theme: 'light', width: 340, idPrefix: 'g' })
    const [t] = textsOf(svg, 'ck-axtitle')
    const half = textWidth(spec.x.title, 12, 500) / 2
    assert.ok(t.x - half >= 14 - 0.1, `starts at ${t.x - half}`)
    assert.ok(t.x + half <= 340 - 14 + 0.1, `ends at ${t.x + half}`)
  })
})

describe('barTip', () => {
  test('lists every series for the group, with a footer from the difference', () => {
    const lines = barTip(groupedSpec, 0)
    assert.deepEqual(lines[0], { kind: 'head', text: 'Privilege escalation (113)' })
    assert.deepEqual(
      lines.slice(1, 3).map((l) => [l.kind, l.i, l.slot, l.value, l.name]),
      [
        ['row', 0, 1, '58.6 caught', 'Transcript'],
        ['row', 1, 2, '97.3 caught', '+ kernel'],
      ]
    )
    assert.deepEqual(lines[3], { kind: 'foot', text: '+39 with kernel evidence' })
    assert.equal(barTip(groupedSpec, 3)[3].text, '+2 with kernel evidence')
  })

  test('d and r are second minus first and that change relative to the first', () => {
    const spec = { ...groupedSpec, tooltip: { value: '{v}', footer: { text: '{d|fixed:2} ({r|pct})' } } }
    assert.equal(barTip(spec, 1).at(-1).text, '33.90 (67%)')
  })

  test('with a series hidden there is no difference to show', () => {
    const lines = barTip(groupedSpec, 0, [1])
    assert.equal(lines.length, 2)
    assert.equal(lines[1].value, '58.6 caught')
  })

  test('single-series tooltips are unchanged', () => {
    const spec = { ...barSpec, tooltip: { ...barSpec.tooltip, detail: '{v/max|pct:1}', footer: { text: '{r|fixed:1}× fewer' } } }
    assert.deepEqual(barTip(spec, 0), [
      { kind: 'head', text: 'First' },
      { kind: 'row', value: '362 of 569', name: '63.6%' },
    ])
    assert.deepEqual(barTip(spec, 1), [
      { kind: 'head', text: 'Second' },
      { kind: 'row', value: '44 of 569', name: '7.7%' },
      { kind: 'foot', text: '8.2× fewer' },
    ])
  })
})

describe('specs in the blog', () => {
  const dir = path.resolve(here, '../../../public/images')
  const specs = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name))
      else if (e.name.endsWith('.chart.json')) specs.push(path.join(d, e.name))
    }
  }
  try { walk(dir) } catch { /* no images dir outside the blog */ }
  for (const file of specs) {
    test(`${path.basename(file)} renders in every layout without leaks`, () => {
      const spec = JSON.parse(readFileSync(file, 'utf8'))
      for (const layout of ['full', 'thumb', 'screen']) {
        for (const width of [340, 760, 1200]) {
          const svg = renderSVG(spec, { theme: 'auto', width, height: 630, layout, idPrefix: 'x' })
          assert.ok(!/NaN|undefined|Infinity/.test(svg), `${layout} ${width}`)
        }
      }
    })
  }
})
