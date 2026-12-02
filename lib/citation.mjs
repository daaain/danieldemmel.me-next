// Citation formatting shared by components/Citation.tsx (the visible block and <head> tags) and
// scripts/zenodo.mjs (the archived record), so the post and its Zenodo record never disagree.

/** "Daniel Demmel" → { family: "Demmel", given: "Daniel" } (last word is the family name). */
export const splitName = (name) => {
  const parts = name.trim().split(/\s+/)
  return { family: parts.pop(), given: parts.join(' ') }
}

const initials = (given) =>
  given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => `${p[0]}.`)
    .join(' ')

/** Default BibTeX key: family name + year + first two words of the slug, e.g. demmel2026ithought. */
export const defaultCitationKey = ({ authors, date, slug }) => {
  const family = splitName(authors[0])
    .family.toLowerCase()
    .replace(/[^a-z]/g, '')
  const words = slug.split('/').pop().split('-').slice(0, 2).join('')
  return `${family}${new Date(date).getUTCFullYear()}${words}`
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * @param {{ title: string, authors: string[], date: string, url: string, doi?: string,
 *   citationKey?: string, slug: string, siteName: string }} post
 */
export const formatCitation = (post) => {
  const { title, authors, url, doi, siteName } = post
  const date = new Date(post.date)
  const year = date.getUTCFullYear()
  const link = doi ? `https://doi.org/${doi}` : url

  // APA-ish: Demmel, D. (2026, November 1). Title. danieldemmel.me. https://doi.org/…
  const apaAuthors = authors
    .map((n) => {
      const { family, given } = splitName(n)
      return given ? `${family}, ${initials(given)}` : family
    })
    .join(', ')
  const longDate = date.toLocaleDateString('en-GB', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
  const [day, month] = longDate.split(' ')
  const text = `${apaAuthors} (${year}, ${month} ${day}). ${title}. ${siteName}. ${link}`

  const bibAuthors = authors
    .map((n) => {
      const { family, given } = splitName(n)
      return given ? `${family}, ${given}` : family
    })
    .join(' and ')
  const fields = [
    ['author', `{${bibAuthors}}`],
    // Double braces keep BibTeX styles from lowercasing "Linux" and friends
    ['title', `{{${title}}}`],
    ['year', `{${year}}`],
    ['month', MONTHS[date.getUTCMonth()]],
    ['howpublished', `{${siteName}}`],
    doi && ['publisher', '{Zenodo}'],
    doi && ['doi', `{${doi}}`],
    ['url', `{${url}}`],
    ['note', '{Blog post}'],
  ].filter(Boolean)
  const width = Math.max(...fields.map(([k]) => k.length))
  const bibtex = `@misc{${post.citationKey || defaultCitationKey(post)},\n${fields
    .map(([k, v]) => `  ${k.padEnd(width)} = ${v}`)
    .join(',\n')}\n}`

  return { text, bibtex, link }
}
