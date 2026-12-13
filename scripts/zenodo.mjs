#!/usr/bin/env node
// Archive a blog post on Zenodo and give it a DOI. Run on the host (needs a Zenodo token, network
// access to zenodo.org and the live site, and Chrome for the PDF) – via the justfile recipes.
//
//   reserve <slug>   create a draft record, reserve its DOI, write `doi` + `zenodoId` to frontmatter
//   publish <slug>   print the LIVE post to PDF, upload it with the MDX source, publish the record
//   metadata <slug>  push frontmatter/author changes (e.g. ORCID) to the published record in place,
//                    without a new version; related links added in the web UI are kept
//   version <slug>   open a new version of a published record (after a substantive edit); then
//                    deploy and run `publish` again. The DOI in the post doesn't change.
//
// Flags: --sandbox  use sandbox.zenodo.org (ZENODO_SANDBOX_TOKEN); state goes to .zenodo-sandbox.json
//                   instead of frontmatter, and the live-page DOI check is skipped
//        --pdf FILE  use this PDF instead of printing the live page with Chrome
//        --yes       skip the confirmation before publishing (which can't be undone)
//
// Env: ZENODO_TOKEN / ZENODO_SANDBOX_TOKEN (scopes deposit:write + deposit:actions),
//      CHROME_BIN (defaults to the usual macOS Chrome path), ZENODO_LICENSE (default cc-by-4.0)

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import matter from 'gray-matter'
import { formatCitation } from '../lib/citation.mjs'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? undefined : args[i + 1]
}
const [command, slugArg] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--pdf')

const sandbox = flag('sandbox')
const api = sandbox ? 'https://sandbox.zenodo.org/api' : 'https://zenodo.org/api'
const doiPrefix = sandbox ? '10.5072' : '10.5281'
const token = sandbox ? process.env.ZENODO_SANDBOX_TOKEN : process.env.ZENODO_TOKEN
const statePath = path.join(root, '.zenodo-sandbox.json')

// Set once a published record has been unlocked for editing, so a failure says how to recover
let pendingEdit = null

const die = (msg) => {
  console.error(`✗ ${msg}`)
  if (pendingEdit)
    console.error(
      `  the record is left unlocked for editing – discard or publish it at ${pendingEdit}`
    )
  process.exit(1)
}

if (!['reserve', 'publish', 'metadata', 'version'].includes(command) || !slugArg) {
  die(
    'usage: zenodo.mjs <reserve|publish|metadata|version> <slug> [--sandbox] [--pdf FILE] [--yes]'
  )
}
if (!token) die(`${sandbox ? 'ZENODO_SANDBOX_TOKEN' : 'ZENODO_TOKEN'} is not set`)

// --- the post ------------------------------------------------------------------------------

const slug = slugArg.replace(/^blog\//, '').replace(/\.mdx$/, '')
const mdxPath = path.join(root, 'data/blog', `${slug}.mdx`)
if (!existsSync(mdxPath)) die(`no post at ${mdxPath}`)
const { default: siteMetadata } = await import(path.join(root, 'data/siteMetadata.js'))
const url = `${siteMetadata.siteUrl}/blog/${slug}`

const readPost = () => matter(readFileSync(mdxPath, 'utf8')).data
const authorsFor = (fm) =>
  (fm.authors || ['default']).map(
    (a) => matter(readFileSync(path.join(root, 'data/authors', `${a}.mdx`), 'utf8')).data
  )

/** Persist state: frontmatter for real records, a gitignored JSON file for the sandbox. */
const loadState = (fm) =>
  sandbox
    ? (existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {})[slug] || {}
    : { doi: fm.doi, zenodoId: fm.zenodoId && String(fm.zenodoId) }

const saveState = (state) => {
  if (sandbox) {
    const all = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {}
    all[slug] = { ...all[slug], ...state }
    writeFileSync(statePath, `${JSON.stringify(all, null, 2)}\n`)
    return
  }
  // Line-level edit so the rest of the frontmatter keeps its hand-written formatting
  let src = readFileSync(mdxPath, 'utf8')
  const end = src.indexOf('\n---', 3)
  let head = src.slice(0, end)
  for (const [key, value] of Object.entries(state)) {
    const line = `${key}: '${value}'`
    const re = new RegExp(`^${key}:.*$`, 'm')
    head = re.test(head) ? head.replace(re, line) : `${head}\n${line}`
  }
  src = head + src.slice(end)
  writeFileSync(mdxPath, src)
}

// --- Zenodo API ------------------------------------------------------------------------------

const zenodo = async (method, endpoint, body, contentType = 'application/json') => {
  const res = await fetch(endpoint.startsWith('http') ? endpoint : `${api}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      // Zenodo's firewall blocks unidentified clients (Node's default User-Agent is just "node")
      'User-Agent': `danieldemmel.me-zenodo-archiver/1.0 (+${siteMetadata.siteUrl}; ${siteMetadata.email})`,
      Accept: 'application/json',
      ...(body && { 'Content-Type': contentType }),
    },
    body: body && contentType === 'application/json' ? JSON.stringify(body) : body,
  })
  if (!res.ok) die(`${method} ${endpoint} → ${res.status}\n${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

const buildMetadata = (fm) => {
  const authors = authorsFor(fm)
  const { text } = formatCitation({
    title: fm.title,
    authors: authors.map((a) => a.name),
    date: fm.date,
    url,
    slug,
    siteName: new URL(siteMetadata.siteUrl).hostname.replace(/^www\./, ''),
  })
  const date = (d) => new Date(d).toISOString().slice(0, 10)
  return {
    upload_type: 'publication',
    publication_type: 'other',
    title: fm.title,
    creators: authors.map((a) => {
      const parts = a.name.trim().split(/\s+/)
      const family = parts.pop()
      return { name: `${family}, ${parts.join(' ')}`, ...(a.orcid && { orcid: a.orcid }) }
    }),
    description: `<p>${fm.summary || ''}</p><p>Originally published at <a href="${url}">${url}</a>.</p>`,
    publication_date: date(fm.date),
    version: date(fm.lastmod || fm.date),
    language: 'eng',
    access_right: 'open',
    license: process.env.ZENODO_LICENSE || 'cc-by-4.0',
    keywords: fm.tags || [],
    notes: `Suggested citation: ${text}`,
    related_identifiers: [
      { identifier: url, relation: 'isIdenticalTo', resource_type: 'publication-other' },
      ...(fm.zenodoRelated || []),
    ],
  }
}

// --- PDF --------------------------------------------------------------------------------------

const printPdf = (expectDoi) => {
  const given = option('pdf')
  if (given) return given
  const chrome =
    process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (!existsSync(chrome)) die(`Chrome not found at ${chrome} – set CHROME_BIN or pass --pdf FILE`)
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'zenodo-')), `${slug}.pdf`)
  console.log(`→ printing ${url} to PDF`)
  execFileSync(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-pdf-header-footer',
    '--virtual-time-budget=15000',
    `--print-to-pdf=${out}`,
    url,
  ])
  if (expectDoi) {
    const html = execFileSync(chrome, ['--headless=new', '--dump-dom', url], {
      maxBuffer: 64 * 1024 * 1024,
    }).toString()
    if (!html.includes(expectDoi)) {
      die(`the live post doesn't show ${expectDoi} yet – deploy the frontmatter change first`)
    }
  }
  console.log(`  ${out}`)
  return out
}

const confirm = async (question) => {
  if (flag('yes')) return
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(`${question} [y/N] `)
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) die('aborted')
}

// --- commands ---------------------------------------------------------------------------------

const fm = readPost()
const state = loadState(fm)

if (command === 'reserve') {
  if (state.zenodoId)
    die(`already has a Zenodo record (${state.zenodoId}) – use publish or version`)
  const dep = await zenodo('POST', '/deposit/depositions', {
    metadata: { ...buildMetadata(fm), prereserve_doi: true },
  })
  const versionDoi = dep.metadata.prereserve_doi.doi
  // The concept DOI always resolves to the latest version, so the post can cite it forever
  const doi = dep.conceptrecid ? `${doiPrefix}/zenodo.${dep.conceptrecid}` : versionDoi
  if (!dep.conceptrecid) console.warn('! no concept record id returned – using the version DOI')
  saveState({ doi, zenodoId: String(dep.id) })
  console.log(`✓ draft ${dep.id} created (${dep.links.html})`)
  console.log(`  DOI for the post: ${doi}  (this version: ${versionDoi})`)
  console.log(
    sandbox
      ? `  next: just zenodo-publish ${slug} --sandbox`
      : `  next: commit + deploy, then: just zenodo-publish ${slug}`
  )
}

if (command === 'publish') {
  if (!state.zenodoId) die('no draft yet – run reserve first')
  const dep = await zenodo('GET', `/deposit/depositions/${state.zenodoId}`)
  if (dep.submitted && dep.state === 'done') {
    die(`record ${dep.id} is already published – run version first to archive an update`)
  }
  const pdf = printPdf(sandbox ? null : state.doi)

  // Replace whatever files the draft has (a new version inherits the previous version's files)
  for (const f of await zenodo('GET', `/deposit/depositions/${dep.id}/files`)) {
    await zenodo('DELETE', `/deposit/depositions/${dep.id}/files/${f.id}`)
  }
  for (const [file, name] of [
    [pdf, `${slug}.pdf`],
    [mdxPath, `${slug}.mdx`],
  ]) {
    console.log(`→ uploading ${name}`)
    await zenodo(
      'PUT',
      `${dep.links.bucket}/${name}`,
      readFileSync(file),
      'application/octet-stream'
    )
  }
  await zenodo('PUT', `/deposit/depositions/${dep.id}`, {
    metadata: { ...buildMetadata(fm), prereserve_doi: dep.metadata.prereserve_doi },
  })

  console.log(`\nReady to publish ${dep.links.html}`)
  console.log('Check the draft there first if you like. Publishing registers the DOI permanently.')
  await confirm(`Publish "${fm.title}"${sandbox ? ' to the SANDBOX' : ''}?`)
  const done = await zenodo('POST', `/deposit/depositions/${dep.id}/actions/publish`)
  console.log(`✓ published: https://doi.org/${done.doi}  (cite as ${state.doi})`)
}

if (command === 'metadata') {
  if (!state.zenodoId) die('no record yet – run reserve first')
  const dep = await zenodo('GET', `/deposit/depositions/${state.zenodoId}`)
  if (!(dep.submitted && dep.state === 'done')) {
    die(`record ${dep.id} isn't published yet – publish sends the metadata anyway`)
  }
  const next = buildMetadata(fm)
  // Keep related links added in the web UI that the frontmatter doesn't know about
  const known = new Set(next.related_identifiers.map((r) => `${r.relation} ${r.identifier}`))
  for (const r of dep.metadata.related_identifiers || []) {
    if (!known.has(`${r.relation} ${r.identifier}`)) {
      console.log(`  keeping related link from Zenodo: ${r.relation} ${r.identifier}`)
      next.related_identifiers.push(r)
    }
  }
  // Zenodo fills in `scheme` and null fields itself – ignore them when diffing
  const comparable = (v) =>
    JSON.stringify(v, (key, val) => (key === 'scheme' || val === null ? undefined : val))
  const changed = Object.keys(next).filter(
    (k) => comparable(next[k]) !== comparable(dep.metadata[k])
  )
  if (changed.length === 0) {
    console.log('✓ nothing to update')
    process.exit(0)
  }
  for (const k of changed) {
    console.log(`\n${k}:\n  - ${JSON.stringify(dep.metadata[k])}\n  + ${JSON.stringify(next[k])}`)
  }
  console.log('\nThis edits the published record in place (no new version, same DOIs).')
  await confirm(`Update the metadata of "${fm.title}"${sandbox ? ' in the SANDBOX' : ''}?`)
  await zenodo('POST', `/deposit/depositions/${dep.id}/actions/edit`)
  pendingEdit = dep.links.html
  await zenodo('PUT', `/deposit/depositions/${dep.id}`, { metadata: next })
  await zenodo('POST', `/deposit/depositions/${dep.id}/actions/publish`)
  console.log(`✓ metadata updated: ${dep.links.html}`)
}

if (command === 'version') {
  if (!state.zenodoId) die('no record yet – run reserve first')
  const res = await zenodo('POST', `/deposit/depositions/${state.zenodoId}/actions/newversion`)
  const draft = await zenodo('GET', res.links.latest_draft)
  saveState({ zenodoId: String(draft.id) })
  console.log(`✓ new version draft ${draft.id} (${draft.links.html})`)
  console.log(
    `  next: deploy your edits, then: just zenodo-publish ${slug}${sandbox ? ' --sandbox' : ''}`
  )
}
