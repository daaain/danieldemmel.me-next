// Content Security Policy, shared by next.config.js (which sends it) and
// scripts/check-csp.mjs (which fails the build if a page has an inline script it
// would block). https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP

// Inline scripts allowed by hash instead of 'unsafe-inline'. Currently only the
// next-themes anti-flash script, whose content depends on the next-themes version
// and the ThemeProvider props in pages/_app.tsx: if either changes, the build's CSP
// check prints the new hash to put here
const inlineScriptHashes = [
  "'sha256-eMuh8xiwcX72rRYNAGENurQBAcH7kLlAUQcoOri3BIo='", // next-themes
]

const toHeader = (directives) =>
  Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ')

const shared = {
  'default-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'", 'giscus.app'],
  'img-src': ['*', 'blob:', 'data:'],
  'media-src': ["'none'"],
  'connect-src': ['*'],
  'font-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'frame-src': [
    'giscus.app',
    '*.vimeo.com',
    '*.youtube-nocookie.com',
    'drive.google.com',
    'jsfiddle.net',
    'daaain.github.io',
  ],
}

// The Next.js site. 'unsafe-eval' is still needed because pliny's useMDXComponent
// turns each post's compiled MDX (a string of JS from contentlayer) back into a
// component with new Function() in the browser
const site = toHeader({
  ...shared,
  'script-src': ["'self'", "'unsafe-eval'", ...inlineScriptHashes, 'giscus.app', '*.vimeo.com'],
})

// The tokenizer in public/, which compiles WebAssembly but doesn't eval JavaScript
const tokenizer = toHeader({
  ...shared,
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
})

// The archived Flash sites in public/, run by the Ruffle emulator (WebAssembly), with
// their inline page scripts left alone. Ruffle takes over <object> embeds, which
// object-src 'none' would block before it gets the chance
const projectsStatic = toHeader({
  ...shared,
  'object-src': ["'self'"],
  'script-src': ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"],
})

module.exports = { inlineScriptHashes, site, tokenizer, projectsStatic }
