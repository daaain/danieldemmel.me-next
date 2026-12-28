import { useEffect, useRef, useState } from 'react'

export interface TocHeading {
  value: string
  url: string
  depth: number
}

/** How far down the viewport (px) a heading can be and still count as the current section. */
const ACTIVE_OFFSET = 120

/** Sticky section navigation for the left column of posts and projects, highlighting the current section. */
const TableOfContents = ({ toc }: { toc: TocHeading[] }) => {
  const navRef = useRef<HTMLElement>(null)
  const [activeUrl, setActiveUrl] = useState<string | null>(null)
  // H4s are mostly numbered steps, too granular for navigation
  const headings = toc.filter(({ depth }) => depth === 2 || depth === 3)
  const hasToc = headings.length > 1

  useEffect(() => {
    if (!hasToc) return

    const updateActive = () => {
      let current: string | null = null
      for (const { url, depth } of toc) {
        if (depth !== 2 && depth !== 3) continue
        const heading = document.getElementById(url.slice(1))
        if (!heading) continue
        if (heading.getBoundingClientRect().top > ACTIVE_OFFSET) break
        current = url
      }
      setActiveUrl(current)
    }

    updateActive()
    window.addEventListener('scroll', updateActive, { passive: true })
    window.addEventListener('resize', updateActive)
    return () => {
      window.removeEventListener('scroll', updateActive)
      window.removeEventListener('resize', updateActive)
    }
  }, [toc, hasToc])

  // Keep the current item visible when the list is taller than the viewport. Not using
  // scrollIntoView, as that could also scroll the page itself
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const link = activeUrl && nav.querySelector('a[aria-current]')
    if (!link) {
      nav.scrollTop = 0
      return
    }
    const navRect = nav.getBoundingClientRect()
    const linkRect = link.getBoundingClientRect()
    const margin = 48
    if (linkRect.top < navRect.top + margin) {
      nav.scrollTop -= navRect.top + margin - linkRect.top
    } else if (linkRect.bottom > navRect.bottom - margin) {
      nav.scrollTop += linkRect.bottom - navRect.bottom + margin
    }
  }, [activeUrl])

  if (!hasToc) return null

  return (
    <nav
      ref={navRef}
      aria-labelledby="toc-title"
      className="sticky top-0 mt-8 hidden max-h-screen overflow-y-auto overscroll-contain py-8 text-sm leading-5 print:!hidden xl:block"
    >
      <h2
        id="toc-title"
        className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400"
      >
        Contents
      </h2>
      <ul className="mt-3 space-y-2">
        {headings.map(({ value, url, depth }) => (
          <li key={url} className={depth === 3 ? 'pl-4' : undefined}>
            <a
              href={url}
              aria-current={activeUrl === url ? 'location' : undefined}
              className={`break-words ${
                activeUrl === url
                  ? 'font-medium text-gray-900 dark:text-gray-100'
                  : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
              }`}
            >
              {value}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export default TableOfContents
