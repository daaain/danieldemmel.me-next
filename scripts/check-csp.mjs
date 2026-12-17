import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import csp from '../lib/csp.js'

// Fails the build if a prerendered page contains an inline script that the CSP
// doesn't allow by hash, which would otherwise only show up as a console error
// (for the theme script, a flash of the wrong theme) in production
export default function checkCsp(dir = '.next/server/pages') {
  const allowed = new Set(csp.inlineScriptHashes.map((hash) => hash.replaceAll("'", '')))
  const blocked = new Map()

  const htmlFiles = readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.html'))
  for (const file of htmlFiles) {
    const html = readFileSync(join(dir, file), 'utf8')
    for (const [, attributes, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\ssrc=/.test(attributes)) continue
      // Data blocks such as JSON-LD and __NEXT_DATA__ are never executed
      const type = attributes.match(/\stype="([^"]*)"/)?.[1]
      if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue
      const hash = `sha256-${createHash('sha256').update(body).digest('base64')}`
      if (!allowed.has(hash)) blocked.set(hash, { file, start: body.slice(0, 100) })
    }
  }

  if (blocked.size > 0) {
    for (const [hash, { file, start }] of blocked) {
      console.error(`Inline script not allowed by the CSP: '${hash}'\n  in ${file}: ${start}…`)
    }
    throw new Error(
      'Add the hashes above to inlineScriptHashes in lib/csp.js if the scripts are expected'
    )
  }
  console.log(`CSP: no unexpected inline scripts in ${htmlFiles.length} pages`)
}
