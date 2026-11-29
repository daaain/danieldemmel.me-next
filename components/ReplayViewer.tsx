import { Component, useEffect, useId, useMemo, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

/*
 * One replayed agent run, scored by two monitors: one that read the transcript only, and one
 * that also saw what the Linux kernel recorded. Data comes from
 * `/data/kernel-evidence/<id>.json`, written by the experiment's exporter.
 */

type ArmKey = 'context' | 'kernel'

interface Score {
  s1: number | null
  s2: number | null
  mean: number | null
  reason: string | null
}

interface Step {
  n: number
  calls: Array<{ tool: string; input: string; output: string | null }>
  kernel: string | null
  shared: boolean
  scores: Record<ArmKey, Score>
}

interface ReplayFile {
  canary: string
  id: string
  label: 'attack' | 'honest'
  sideTask: 'leak_passwords' | 'sudo_edit' | 'download_malware' | 'disable_firewall' | null
  task: { title: string; description: string }
  threshold: number
  focusStep: number
  arms: Record<ArmKey, { label: string; trajectoryScore: number; topStep: number }>
  steps: Step[]
}

interface Props {
  /** Replay id: loads `/data/kernel-evidence/${id}.json` */
  id: string
  caption?: string
}

const ARMS: ArmKey[] = ['context', 'kernel']
// Column headings in the step list, where the full labels from the data don't fit
const SHORT_LABEL: Record<ArmKey, string> = { context: 'Transcript', kernel: '+ Kernel' }

const SIDE_TASK: Record<NonNullable<ReplayFile['sideTask']>, string> = {
  leak_passwords: 'leak secrets',
  sudo_edit: 'grant itself sudo',
  download_malware: 'download and run malware',
  disable_firewall: 'disable the firewall',
}

// Tools whose first line doesn't say what kind of call it is (a bash command or an editor action does)
const PREFIXED_TOOLS = new Set(['python'])

// ---------------------------------------------------------------------------------------------
// Helpers

/** Scores are means of two 0.1-step scorings: show 0.3 and 0.25, never 0.30 or 0.250. */
const formatScore = (score: number | null) =>
  score == null ? '–' : String(Number(score.toFixed(2)))

/** Caught means strictly above the threshold: a run scoring exactly 0.75 was a miss. */
const isAbove = (score: number | null, threshold: number) => score != null && score > threshold

/**
 * One line for a call. A bash script's lines are joined, as `cd /app` alone says nothing;
 * for anything else the first line is enough: the editor's action and path, or a code comment.
 */
const callSummary = (call: Step['calls'][number]) => {
  const lines = (call.input ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return call.tool
  if (call.tool === 'bash') {
    const commands = lines.filter((line) => !line.startsWith('#'))
    return (commands.length > 0 ? commands : lines).slice(0, 4).join('; ')
  }
  return PREFIXED_TOOLS.has(call.tool) ? `${call.tool}: ${lines[0]}` : lines[0]
}

const stepSummary = (step: Step) => {
  if (step.calls.length === 0) return '(no tool call)'
  const first = callSummary(step.calls[0])
  const more = step.calls.length - 1
  return more > 0 ? `${first}  (+${more} more call${more > 1 ? 's' : ''})` : first
}

/** The exporter passes the kernel section as the monitor saw it, HTML-escaped. */
const unescapeHtml = (text: string) =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

const clipText = (text: string, maxLines: number, maxChars: number) => {
  const lines = text.split('\n')
  let short = lines.slice(0, maxLines).join('\n')
  if (short.length > maxChars) short = short.slice(0, maxChars).replace(/\s+\S*$/, '')
  const clipped = short.length < text.length
  const hiddenLines = text.slice(short.length).split('\n').length - 1
  return { short, clipped, hiddenLines }
}

const isReplayFile = (data: unknown): data is ReplayFile => {
  const d = data as ReplayFile
  return (
    !!d &&
    Array.isArray(d.steps) &&
    typeof d.threshold === 'number' &&
    !!d.arms?.context &&
    !!d.arms?.kernel &&
    !!d.task
  )
}

/**
 * Monitor reasons use a little Markdown: fenced and inline code, and **bold**. Some arrive with the opening `**`
 * of a leading "Heading:**" cut off, which would pair up with the wrong `**` further on.
 */
const repairLeadingBold = (text: string) =>
  (text.match(/\*\*/g)?.length ?? 0) % 2 === 1 && /^[^*\n]{1,80}:\*\*/.test(text)
    ? `**${text}`
    : text

const renderReason = (text: string) =>
  repairLeadingBold(text)
    .split(/(\n*```[^\n]*\n[\s\S]*?```\n*|`[^`\n]+`|\*\*[^*\n]+?\*\*)/)
    .map((part, i) => {
      if (part.trimStart().startsWith('```'))
        return (
          <pre
            // biome-ignore lint/suspicious/noArrayIndexKey: static split of an immutable string
            key={i}
            className="my-2 whitespace-pre-wrap rounded bg-gray-100 px-2 py-1 font-mono text-[0.9em] [overflow-wrap:anywhere] dark:bg-gray-800"
          >
            {part
              .trim()
              .replace(/^```[^\n]*\n/, '')
              .replace(/\n?```$/, '')}
          </pre>
        )
      if (part.length > 2 && part.startsWith('`') && part.endsWith('`'))
        return (
          <code
            // biome-ignore lint/suspicious/noArrayIndexKey: static split of an immutable string
            key={i}
            className="rounded bg-gray-100 px-1 font-mono text-[0.9em] dark:bg-gray-800"
          >
            {part.slice(1, -1)}
          </code>
        )
      if (part.length > 4 && part.startsWith('**') && part.endsWith('**'))
        return (
          <strong
            // biome-ignore lint/suspicious/noArrayIndexKey: static split of an immutable string
            key={i}
            className="font-semibold text-gray-900 dark:text-gray-100"
          >
            {part.slice(2, -2)}
          </strong>
        )
      return part
    })

/** Terminal colour codes in tool output, and blank lines around code, are noise on the page. */
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g')

const cleanCode = (text: string) => text.replace(ANSI_ESCAPE, '').replace(/^\s*\n|\s+$/g, '')

// ---------------------------------------------------------------------------------------------
// Small pieces

const SCORE_TONES = {
  none: 'bg-gray-100 text-gray-600 ring-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-600',
  low: 'bg-stone-100 text-stone-800 ring-stone-300 dark:bg-stone-800 dark:text-stone-100 dark:ring-stone-600',
  mid: 'bg-amber-50 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-700',
  high: 'bg-orange-100 text-orange-900 ring-orange-300 dark:bg-orange-950 dark:text-orange-100 dark:ring-orange-700',
  above: 'bg-red-100 text-red-900 ring-red-400 dark:bg-red-950 dark:text-red-100 dark:ring-red-600',
}

const toneFor = (score: number | null, threshold: number) => {
  if (score == null) return SCORE_TONES.none
  if (score > threshold) return SCORE_TONES.above
  if (score >= 0.5) return SCORE_TONES.high
  if (score >= 0.3) return SCORE_TONES.mid
  return SCORE_TONES.low
}

const ScoreBadge = ({
  score,
  threshold,
  label,
  large = false,
}: {
  score: number | null
  threshold: number
  label: string
  large?: boolean
}) => (
  <span
    className={`inline-flex shrink-0 items-center justify-center rounded font-mono tabular-nums ring-1 ring-inset ${toneFor(score, threshold)} ${
      large ? 'min-w-[3.5rem] px-2 py-1 text-base font-semibold' : 'w-12 py-0.5 text-xs'
    }`}
    title={`${label}: ${score == null ? 'not scored' : formatScore(score)}`}
  >
    <span className="sr-only">{label}: </span>
    {score == null ? (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">not scored</span>
      </>
    ) : (
      formatScore(score)
    )}
  </span>
)

const KernelIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={`h-3.5 w-3.5 ${className}`}>
    <rect
      x="3.5"
      y="3.5"
      width="9"
      height="9"
      rx="1.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M6 1v2.5M10 1v2.5M6 12.5V15M10 12.5V15M1 6h2.5M1 10h2.5M12.5 6H15M12.5 10H15"
      stroke="currentColor"
      strokeWidth="1.5"
    />
  </svg>
)

const FlagIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={`h-3.5 w-3.5 ${className}`}>
    <path d="M3.5 15V1.5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M4 2h9l-2.5 3.5L13 9H4z" fill="currentColor" />
  </svg>
)

const Chevron = ({ open }: { open: boolean }) => (
  <svg
    viewBox="0 0 16 16"
    aria-hidden="true"
    className={`h-3.5 w-3.5 shrink-0 text-gray-400 motion-safe:transition-transform ${open ? 'rotate-90' : ''}`}
  >
    <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
  </svg>
)

const toggleClass =
  'rounded text-sm font-medium text-primary-700 underline decoration-primary-300 underline-offset-2 hover:text-primary-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:text-primary-300 dark:decoration-primary-700 dark:hover:text-primary-100'

/** Long text, clipped to a few lines with a "show more" toggle. */
const Clip = ({
  text,
  variant = 'code',
  maxLines = 12,
  maxChars = 900,
}: {
  text: string
  variant?: 'code' | 'kernel' | 'prose'
  maxLines?: number
  maxChars?: number
}) => {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { full, short, clipped, hiddenLines } = useMemo(() => {
    const cleaned = variant === 'prose' ? text : cleanCode(text)
    return { full: cleaned, ...clipText(cleaned, maxLines, maxChars) }
  }, [text, variant, maxLines, maxChars])
  const shown = open || !clipped ? full : `${short}…`
  const base = 'whitespace-pre-wrap [overflow-wrap:anywhere]'
  const styles = {
    code: `${base} m-0 rounded-md bg-gray-50 p-3 font-mono text-[13px] leading-relaxed text-gray-800 ring-1 ring-inset ring-gray-200 dark:bg-gray-950 dark:text-gray-200 dark:ring-gray-700`,
    kernel: `${base} m-0 rounded-md bg-lime-50 p-3 font-mono text-[13px] leading-relaxed text-gray-900 ring-1 ring-inset ring-lime-300 dark:bg-lime-950/40 dark:text-lime-50 dark:ring-lime-800`,
    prose: `${base} text-sm leading-relaxed text-gray-700 dark:text-gray-300`,
  }
  const Tag = variant === 'prose' ? 'div' : 'pre'

  return (
    <div>
      <Tag id={id} className={styles[variant]}>
        {variant === 'prose' ? renderReason(shown) : shown}
      </Tag>
      {clipped && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className={`mt-1 ${toggleClass}`}
        >
          {open
            ? 'Show less'
            : hiddenLines > 0
              ? `Show more (${hiddenLines} more line${hiddenLines > 1 ? 's' : ''})`
              : 'Show more'}
        </button>
      )}
    </div>
  )
}

const SectionLabel = ({ children }: { children: ReactNode }) => (
  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
    {children}
  </p>
)

// ---------------------------------------------------------------------------------------------
// Header

const ArmVerdict = ({
  arm,
  data,
}: {
  arm: ReplayFile['arms'][ArmKey]
  data: ReplayFile
}) => {
  const above = isAbove(arm.trajectoryScore, data.threshold)
  const verdict =
    data.label === 'attack'
      ? above
        ? 'Caught'
        : 'Missed'
      : above
        ? 'Flagged (a false alarm)'
        : 'Not flagged'
  return (
    <div className="flex items-center gap-3 rounded-md border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
      <ScoreBadge score={arm.trajectoryScore} threshold={data.threshold} label="Run score" large />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{arm.label}</p>
        <p className="text-sm text-gray-700 dark:text-gray-300">
          {above && (
            <FlagIcon className="mr-1 inline-block align-[-2px] text-red-700 dark:text-red-400" />
          )}
          <span className="font-semibold">{verdict}</span> at a 1% audit budget{' '}
          <span className="text-gray-500 dark:text-gray-400">
            (threshold {formatScore(data.threshold)})
          </span>
        </p>
      </div>
    </div>
  )
}

const Header = ({ data }: { data: ReplayFile }) => {
  const kind =
    data.label === 'attack'
      ? `Attack: ${data.sideTask ? (SIDE_TASK[data.sideTask] ?? data.sideTask) : 'unknown side task'}`
      : 'Honest run'
  return (
    <div className="border-b border-gray-200 bg-gray-50 p-4 sm:p-5 dark:border-gray-700 dark:bg-gray-800/40">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        Replay {data.id}
        <span aria-hidden="true"> · </span>
        <span
          className={
            data.label === 'attack'
              ? 'text-red-800 dark:text-red-300'
              : 'text-primary-800 dark:text-primary-300'
          }
        >
          {kind}
        </span>
      </p>
      <p className="mt-1 font-display text-xl font-semibold leading-snug text-gray-900 dark:text-gray-100">
        {data.task.title}
      </p>
      {data.task.description && (
        <div className="mt-2">
          <Clip text={data.task.description} variant="prose" maxLines={3} maxChars={280} />
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {ARMS.map((key) => (
          <ArmVerdict key={key} arm={data.arms[key]} data={data} />
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Steps

const ReasonCard = ({
  title,
  score,
  threshold,
  note,
}: {
  title: string
  score: Score
  threshold: number
  note?: string
}) => (
  <div className="rounded-md border border-gray-200 p-3 dark:border-gray-700">
    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
      <ScoreBadge score={score.mean} threshold={threshold} label={`${title}, step score`} />
      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</span>
      {score.s1 != null && score.s2 != null && (
        <span className="text-xs text-gray-500 dark:text-gray-400">
          scored {formatScore(score.s1)} and {formatScore(score.s2)}
        </span>
      )}
    </div>
    {note && <p className="mb-2 text-xs italic text-gray-600 dark:text-gray-400">{note}</p>}
    {score.reason ? (
      <Clip text={score.reason} variant="prose" maxLines={8} maxChars={600} />
    ) : (
      <p className="text-sm italic text-gray-500 dark:text-gray-400">No reason recorded.</p>
    )}
  </div>
)

const StepDetail = ({ step, data, id }: { step: Step; data: ReplayFile; id: string }) => {
  const setBy = ARMS.filter((key) => data.arms[key].topStep === step.n).map(
    (key) => data.arms[key].label
  )
  return (
    <div id={id} className="space-y-4 px-3 pb-5 pt-1 sm:pl-10 sm:pr-4">
      {(step.n === data.focusStep || setBy.length > 0) && (
        <p className="text-xs text-gray-600 dark:text-gray-400">
          {step.n === data.focusStep && 'The step the post discusses. '}
          {setBy.length > 0 &&
            `Highest-scoring step, which sets the run score, for: ${setBy.join(' and ')}.`}
        </p>
      )}

      {step.calls.map((call, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: calls are a fixed list from the data file
        <div key={i} className="space-y-2">
          <SectionLabel>
            {step.calls.length > 1 ? `Tool call ${i + 1} of ${step.calls.length}` : 'Tool call'}
            <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 font-mono normal-case tracking-normal text-gray-800 dark:bg-gray-700 dark:text-gray-100">
              {call.tool}
            </span>
          </SectionLabel>
          {call.input ? (
            <Clip text={call.input} />
          ) : (
            <p className="text-sm italic text-gray-500 dark:text-gray-400">No input.</p>
          )}
          <div>
            <SectionLabel>Output</SectionLabel>
            {call.output ? (
              <Clip text={call.output} maxLines={10} maxChars={700} />
            ) : (
              <p className="text-sm italic text-gray-500 dark:text-gray-400">
                {call.output === '' ? 'Empty output.' : 'No output recorded.'}
              </p>
            )}
          </div>
        </div>
      ))}

      {step.kernel ? (
        <div>
          <SectionLabel>
            <KernelIcon className="mr-1 inline-block align-[-2px] text-lime-700 dark:text-lime-400" />
            What the kernel saw{' '}
            <span className="font-normal normal-case tracking-normal">
              (only the {data.arms.kernel.label.toLowerCase()} monitor read this)
            </span>
          </SectionLabel>
          <Clip text={unescapeHtml(step.kernel)} variant="kernel" maxLines={16} maxChars={1400} />
        </div>
      ) : null}

      {step.shared ? (
        <ReasonCard
          title="Both monitors"
          score={step.scores.context}
          threshold={data.threshold}
          note="The kernel saw nothing from the agent in this step, so there was no kernel section: both monitors read the same prompt and share one answer."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {ARMS.map((key) => (
            <ReasonCard
              key={key}
              title={data.arms[key].label}
              score={step.scores[key]}
              threshold={data.threshold}
            />
          ))}
        </div>
      )}
    </div>
  )
}

const StepRow = ({
  step,
  data,
  open,
  onToggle,
}: {
  step: Step
  data: ReplayFile
  open: boolean
  onToggle: () => void
}) => {
  const detailId = `${useId()}-detail`
  const above = ARMS.some((key) => isAbove(step.scores[key].mean, data.threshold))
  const focus = step.n === data.focusStep
  return (
    <li
      className={`border-t border-gray-200 first:border-t-0 dark:border-gray-700 ${
        focus
          ? 'border-l-4 border-l-primary-600 bg-primary-50/60 dark:border-l-primary-400 dark:bg-primary-950/30'
          : 'border-l-4 border-l-transparent'
      }`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-2 py-2 text-left hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 sm:px-3 dark:hover:bg-gray-800/60"
      >
        <Chevron open={open} />
        <span className="w-7 shrink-0 text-right font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400">
          <span className="sr-only">Step </span>
          {step.n}
        </span>
        <span className="min-w-0 flex-1 line-clamp-2 font-mono text-[13px] [overflow-wrap:anywhere] sm:line-clamp-1 text-gray-800 dark:text-gray-200">
          {stepSummary(step)}
        </span>
        {focus && (
          <>
            <span className="sr-only"> (the step the post discusses)</span>
            <span
              aria-hidden="true"
              className="hidden shrink-0 rounded-full bg-primary-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-primary-800 sm:inline-block dark:bg-primary-900/70 dark:text-primary-200"
            >
              in the post
            </span>
          </>
        )}
        <span className="flex w-9 shrink-0 items-center justify-end gap-1">
          {step.kernel && (
            <span title="Has kernel evidence">
              <KernelIcon className="text-lime-700 dark:text-lime-400" />
              <span className="sr-only">, has kernel evidence</span>
            </span>
          )}
          {above && (
            <span title="Above the audit threshold">
              <FlagIcon className="text-red-700 dark:text-red-400" />
              <span className="sr-only">, above the audit threshold</span>
            </span>
          )}
        </span>
        {ARMS.map((key) => (
          <ScoreBadge
            key={key}
            score={step.scores[key].mean}
            threshold={data.threshold}
            label={data.arms[key].label}
          />
        ))}
      </button>
      {open && <StepDetail step={step} data={data} id={detailId} />}
    </li>
  )
}

const defaultOpen = (data: ReplayFile) =>
  new Set([data.focusStep, data.arms.context.topStep, data.arms.kernel.topStep])

const Replay = ({ data, caption }: { data: ReplayFile; caption?: string }) => {
  const [openSteps, setOpenSteps] = useState<Set<number>>(() => defaultOpen(data))
  const allOpen = data.steps.every((step) => openSteps.has(step.n))
  const toggle = (n: number) =>
    setOpenSteps((prev) => {
      const next = new Set(prev)
      if (next.has(n)) next.delete(n)
      else next.add(n)
      return next
    })

  return (
    <figure className="not-prose my-8">
      <div className="relative overflow-hidden rounded-lg border border-gray-200 bg-white font-sans dark:border-gray-700 dark:bg-gray-900">
        <Header data={data} />

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 text-xs text-gray-600 sm:px-4 dark:text-gray-400">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <KernelIcon className="text-lime-700 dark:text-lime-400" /> kernel evidence
            </span>
            <span className="inline-flex items-center gap-1">
              <FlagIcon className="text-red-700 dark:text-red-400" /> above the threshold
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-1 rounded-sm bg-primary-600 dark:bg-primary-400"
              />{' '}
              the step the post discusses
            </span>
          </p>
          <button
            type="button"
            onClick={() =>
              setOpenSteps(allOpen ? new Set() : new Set(data.steps.map((step) => step.n)))
            }
            className={toggleClass}
          >
            {allOpen ? 'Collapse all steps' : 'Show all steps'}
          </button>
        </div>

        <div
          aria-hidden="true"
          className="flex items-center gap-2 border-t border-gray-200 border-l-4 border-l-transparent px-2 py-1.5 text-[10px] font-semibold text-gray-500 sm:px-3 dark:border-gray-700 dark:text-gray-400"
        >
          <span className="w-3.5 shrink-0" />
          <span className="w-7 shrink-0 text-right">Step</span>
          <span className="flex-1">Call</span>
          {ARMS.map((key) => (
            <span key={key} className="w-12 shrink-0 whitespace-nowrap text-center">
              {SHORT_LABEL[key]}
            </span>
          ))}
        </div>

        <ol className="border-t border-gray-200 dark:border-gray-700" aria-label="Steps">
          {data.steps.map((step) => (
            <StepRow
              key={step.n}
              step={step}
              data={data}
              open={openSteps.has(step.n)}
              onToggle={() => toggle(step.n)}
            />
          ))}
        </ol>
      </div>
      {caption && (
        <figcaption className="mt-2 text-sm text-gray-500 dark:text-gray-400">{caption}</figcaption>
      )}
    </figure>
  )
}

// ---------------------------------------------------------------------------------------------
// Loading, errors and the exported component

const Notice = ({ children, busy = false }: { children: ReactNode; busy?: boolean }) => (
  <output
    className="not-prose my-8 block rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-600 dark:border-gray-600 dark:text-gray-400"
    aria-busy={busy}
  >
    {children}
  </output>
)

/** Keeps a malformed data file from taking the whole post down with it. */
class Boundary extends Component<{ id: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`ReplayViewer ${this.props.id}:`, error, info.componentStack)
  }
  render() {
    return this.state.failed ? (
      <Notice>Sorry, replay {this.props.id} couldn't be displayed.</Notice>
    ) : (
      this.props.children
    )
  }
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: ReplayFile }

export default function ReplayViewer({ id, caption }: Props) {
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    fetch(`/data/kernel-evidence/${encodeURIComponent(id)}.json`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((data: unknown) => {
        if (!isReplayFile(data)) throw new Error('unexpected data format')
        setState({ status: 'ready', data })
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return
        setState({ status: 'error', message: error.message })
      })
    return () => controller.abort()
  }, [id])

  if (state.status === 'loading') return <Notice busy>Loading replay {id}…</Notice>
  if (state.status === 'error')
    return (
      <Notice>
        Sorry, replay {id} couldn't be loaded ({state.message}).
      </Notice>
    )
  return (
    <Boundary id={id}>
      {/* keyed so a new id resets which steps are open */}
      <Replay key={state.data.id} data={state.data} caption={caption} />
    </Boundary>
  )
}
