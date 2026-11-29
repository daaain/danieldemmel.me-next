import {
  Children,
  type KeyboardEvent,
  type ReactNode,
  isValidElement,
  useId,
  useRef,
  useState,
} from 'react'
import ReplayViewer from './ReplayViewer'

interface ExampleProps {
  /** Replay id, as for ReplayViewer: loads /data/kernel-evidence/<id>.json */
  id: string
  /** Short heading shown in the list, e.g. "A permissions check that writes to sudoers" */
  title: string
  /** One-line context under the title, e.g. "Privilege escalation · caught only with kernel evidence" */
  label?: string
  caption?: string
  /** The prose for this example: shown above its viewer when selected */
  children?: ReactNode
}

/**
 * One example inside a ReplaySwitcher. It renders nothing by itself: the switcher reads its props.
 * Used in MDX as <ReplayExample id="…" title="…" label="…">markdown</ReplayExample>.
 */
export const ReplayExample = (_props: ExampleProps) => null

const tabClass = (selected: boolean) =>
  [
    'w-full rounded-md border px-3 py-2 text-left transition-colors',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brandgreen)]',
    selected
      ? 'border-[var(--brandgreen)] bg-gray-50 dark:bg-gray-800'
      : 'border-gray-200 hover:border-gray-400 dark:border-gray-700 dark:hover:border-gray-500',
  ].join(' ')

/**
 * Shows a list of example replays and one selected replay at a time, with that example's prose
 * above its viewer, so a post with several transcripts stays a readable length.
 */
export default function ReplaySwitcher({ children }: { children: ReactNode }) {
  const examples = Children.toArray(children).flatMap((child) =>
    isValidElement<ExampleProps>(child) && typeof child.props.id === 'string' ? [child.props] : []
  )
  const [selected, setSelected] = useState(0)
  const baseId = useId()
  const tabs = useRef<Array<HTMLButtonElement | null>>([])

  if (examples.length === 0) return null
  const current = examples[Math.min(selected, examples.length - 1)]

  const select = (index: number) => {
    const next = (index + examples.length) % examples.length
    setSelected(next)
    tabs.current[next]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const moves: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: examples.length - 1,
    }
    if (event.key in moves) {
      event.preventDefault()
      select(moves[event.key])
    }
  }

  return (
    <div className="my-8">
      <div
        role="tablist"
        aria-label="Example runs"
        aria-orientation="vertical"
        className="not-prose grid gap-2 font-sans sm:grid-cols-2"
      >
        {examples.map((example, index) => {
          const isSelected = index === selected
          return (
            <button
              key={example.id}
              ref={(element) => {
                tabs.current[index] = element
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${index}`}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelected(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={tabClass(isSelected)}
            >
              <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                {index + 1}. {example.title}
              </span>
              {example.label && (
                <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">
                  {example.label}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${selected}`}
        className="mt-6"
      >
        <h3>{current.title}</h3>
        {current.children}
        <ReplayViewer key={current.id} id={current.id} caption={current.caption} />
      </div>
    </div>
  )
}
