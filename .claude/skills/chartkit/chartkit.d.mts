export type Theme = 'auto' | 'light' | 'dark'
export type Layout = 'full' | 'thumb' | 'screen'

/** See SKILL.md for the full spec format. */
export interface ChartSpec {
  chartkit: 1
  type: 'line' | 'bar'
  title: string
  subtitle?: string
  alt?: string
  [key: string]: unknown
}

/** A series of a grouped bar chart. `slot` (1–8) is its colour; `short` names it in tooltips. */
export interface BarSeries {
  name: string
  short?: string
  slot: number
}

/** Bars: single (`rows: [[name, value], …]`) or grouped (`series` plus `rows: [[name, a, b, …], …]`). */
export interface BarSpec extends ChartSpec {
  type: 'bar'
  style?: 'track' | 'bar'
  max?: number
  vars?: Record<string, number | string>
  x?: { title?: string; ticks?: number[]; format?: string }
  series?: BarSeries[]
  rows: [string, ...number[]][]
  labels?: { value?: string }
  tooltip?: { value?: string; detail?: string; footer?: { text: string } }
}

/** One line of a tooltip, as `barTip` returns them. */
export interface TipLine {
  kind: 'head' | 'row' | 'foot'
  text?: string
  value?: string
  name?: string
  detail?: string
  /** Series index and colour slot (grouped bars) */
  i?: number
  slot?: number
  swatch?: boolean
}

export interface RenderOptions {
  theme?: Theme
  width?: number
  height?: number
  layout?: Layout
  /** Unique per page: prefixes every id inside the SVG. */
  idPrefix?: string
  hidden?: number[]
  interactive?: boolean
  animate?: boolean
}

export interface HydrateOptions {
  theme?: Theme
  idPrefix?: string
  layout?: Layout
  animate?: boolean
}

export const VERSION: number
export const THEMES: Record<'light' | 'dark', Record<string, string>>
export const FORMATS: Record<string, (v: number, digits?: number) => string>
export function renderSVG(spec: ChartSpec | object, opts?: RenderOptions): string
/** The tooltip lines for bar row (or group) `i`, leaving out `hidden` series. */
export function barTip(spec: BarSpec | object, i: number, hidden?: number[]): TipLine[]
export function hydrate(svg: SVGSVGElement, spec: ChartSpec | object, opts?: HydrateOptions): () => void
export function fmt(template: string, vars?: Record<string, number | string | undefined>): string
export function textWidth(s: string, size: number, weight?: number): number
export function wrapText(text: string, size: number, maxWidth: number, weight?: number): string[]
export function dodge(ys: number[], gap: number, lo?: number, hi?: number): number[]
export function esc(s: unknown): string
