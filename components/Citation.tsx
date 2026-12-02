import { formatCitation, splitName } from '@/lib/citation.mjs'
import Head from 'next/head'
import { useState } from 'react'

interface CitationProps {
  title: string
  authors: string[]
  date: string
  url: string
  slug: string
  siteName: string
  doi?: string
  citationKey?: string
}

const CopyButton = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="rounded border border-gray-300 px-2 py-0.5 text-xs text-gray-600 hover:border-primary-500 hover:text-primary-600 dark:border-gray-600 dark:text-gray-300 dark:hover:text-primary-400 print:hidden"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          // Clipboard blocked (e.g. insecure context) – the text is still selectable
        }
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

/** `citation_*` tags (read by Google Scholar and reference managers) and an RFC 8574 cite-as link. */
export const CitationMeta = (props: CitationProps) => {
  const { title, authors, date, doi } = props
  const { link } = formatCitation(props)
  const d = new Date(date)
  const scholarDate = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`
  return (
    <Head>
      <meta name="citation_title" content={title} />
      {authors.map((a) => {
        const { family, given } = splitName(a)
        return <meta key={a} name="citation_author" content={`${family}, ${given}`} />
      })}
      <meta name="citation_publication_date" content={scholarDate} />
      {doi && <meta name="citation_doi" content={doi} />}
      {doi && <link rel="cite-as" href={link} />}
    </Head>
  )
}

/** "How to cite this post" block, rendered by the layout when the post has a `doi`. */
export default function Citation(props: CitationProps) {
  const { text, bibtex, link } = formatCitation(props)
  return (
    <section id="citation" className="mt-12">
      <h2>Citation</h2>
      <p>
        If you'd like to reference this post, it's archived on Zenodo
        {props.doi && (
          <>
            {' '}
            as <a href={link}>doi:{props.doi}</a>
          </>
        )}
        .
      </p>
      <div className="flex items-center justify-between">
        <h3 className="!my-2 text-base">Text</h3>
        <CopyButton text={text} />
      </div>
      <p className="break-words">{text}</p>
      <div className="flex items-center justify-between">
        <h3 className="!my-2 text-base">BibTeX</h3>
        <CopyButton text={bibtex} />
      </div>
      <pre className="!mt-0 overflow-x-auto text-sm">
        <code>{bibtex}</code>
      </pre>
    </section>
  )
}
