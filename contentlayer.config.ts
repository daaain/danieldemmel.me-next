import { readFileSync } from 'node:fs'
import path from 'node:path'
import { type ComputedFields, defineDocumentType, makeSource } from 'contentlayer2/source-files'
import {
  extractTocHeadings,
  remarkCodeTitles,
  remarkExtractFrontmatter,
  remarkImgToJsx,
} from 'pliny/mdx-plugins/index.js'
import probeImageSize from 'probe-image-size'
import readingTime from 'reading-time'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypeCitation from 'rehype-citation'
import rehypeKatex from 'rehype-katex'
import rehypePresetMinify from 'rehype-preset-minify'
import rehypePrismPlus from 'rehype-prism-plus'
// Rehype packages
import rehypeSlug from 'rehype-slug'
// Remark packages
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { remarkThemedImages } from './lib/remark-themed-images.mjs'
import { chartSidecar, darkVariant, ogVariant, thumbVariant } from './lib/themed-images.mjs'

const root = process.cwd()

/**
 * Intrinsic size of a local hero image (frontmatter `images[0]`, served from /public), so
 * layouts can render it at its native aspect ratio without layout shift. Null for remote or
 * unreadable images, which fall back to a fixed-ratio crop.
 *
 * Contentlayer hands list fields to computed fields as an iterable (an Effect Chunk), not an
 * array, so `images[0]` would be undefined – hence `Array.from`.
 */
const heroImageSize = (images?: Iterable<string>): { width: number; height: number } | null => {
  const [src] = images ? Array.from(images) : []
  if (!src?.startsWith('/')) return null
  try {
    const probed = probeImageSize.sync(readFileSync(path.join(root, 'public', src)))
    return probed ? { width: probed.width, height: probed.height } : null
  } catch {
    return null
  }
}

/** First frontmatter image (see the `Array.from` note on `heroImageSize`). */
const firstImage = (images?: Iterable<string>): string | undefined =>
  images ? Array.from(images)[0] : undefined

/** A `-thumb` variant of the hero for list views, falling back to the hero itself. */
const thumbImage = (images?: Iterable<string>): string | null => {
  const hero = firstImage(images)
  return (hero && thumbVariant(hero, root)) ?? hero ?? null
}

const computedFields: ComputedFields = {
  readingTime: { type: 'json', resolve: (doc) => readingTime(doc.body.raw) },
  slug: {
    type: 'string',
    resolve: (doc) => doc._raw.flattenedPath.replace(/^.+?(\/)/, ''),
  },
  path: {
    type: 'string',
    resolve: (doc) => doc._raw.flattenedPath,
  },
  filePath: {
    type: 'string',
    resolve: (doc) => doc._raw.sourceFilePath,
  },
  toc: { type: 'string', resolve: (doc) => extractTocHeadings(doc.body.raw) },
  heroImageSize: { type: 'json', resolve: (doc) => heroImageSize(doc.images) },
  heroDarkImage: {
    type: 'string',
    resolve: (doc) => darkVariant(firstImage(doc.images), root),
  },
  heroChart: {
    type: 'string',
    resolve: (doc) => chartSidecar(firstImage(doc.images), root),
  },
  thumbImage: { type: 'string', resolve: (doc) => thumbImage(doc.images) },
  thumbDarkImage: {
    type: 'string',
    resolve: (doc) => darkVariant(thumbImage(doc.images), root),
  },
  ogImage: { type: 'string', resolve: (doc) => ogVariant(firstImage(doc.images), root) },
}

export const Blog = defineDocumentType(() => ({
  name: 'Blog',
  filePathPattern: 'blog/**/*.mdx',
  contentType: 'mdx',
  fields: {
    title: { type: 'string', required: true },
    date: { type: 'date', required: true },
    tags: { type: 'list', of: { type: 'string' } },
    lastmod: { type: 'date' },
    draft: { type: 'boolean' },
    summary: { type: 'string' },
    images: { type: 'list', of: { type: 'string' } },
    authors: { type: 'list', of: { type: 'string' } },
    layout: { type: 'string' },
    bibliography: { type: 'string' },
    canonicalUrl: { type: 'string' },
    // Citation / Zenodo archiving – see scripts/zenodo.mjs and components/Citation.tsx
    doi: { type: 'string' },
    zenodoId: { type: 'string' },
    citationKey: { type: 'string' },
    zenodoRelated: { type: 'json' },
  },
  computedFields,
}))

export const Authors = defineDocumentType(() => ({
  name: 'Authors',
  filePathPattern: 'authors/**/*.mdx',
  contentType: 'mdx',
  fields: {
    name: { type: 'string', required: true },
    avatar: { type: 'string' },
    occupation: { type: 'string' },
    company: { type: 'string' },
    email: { type: 'string' },
    twitter: { type: 'string' },
    linkedin: { type: 'string' },
    github: { type: 'string' },
    orcid: { type: 'string' },
    layout: { type: 'string' },
  },
  computedFields,
}))

export const Project = defineDocumentType(() => ({
  name: 'Project',
  filePathPattern: 'projects/**/*.mdx',
  contentType: 'mdx',
  fields: {
    title: { type: 'string', required: true },
    date: { type: 'date', required: true },
    tags: { type: 'list', of: { type: 'string' } },
    lastmod: { type: 'date' },
    draft: { type: 'boolean' },
    summary: { type: 'string' },
    images: { type: 'list', of: { type: 'string' } },
    authors: { type: 'list', of: { type: 'string' } },
    layout: { type: 'string' },
    bibliography: { type: 'string' },
    canonicalUrl: { type: 'string' },
    projectLink: { type: 'string' },
  },
  computedFields,
}))

export default makeSource({
  contentDirPath: 'data',
  documentTypes: [Blog, Project, Authors],
  mdx: {
    cwd: process.cwd(),
    remarkPlugins: [
      remarkExtractFrontmatter,
      remarkGfm,
      remarkCodeTitles,
      remarkMath,
      remarkImgToJsx,
      remarkThemedImages,
    ],
    rehypePlugins: [
      rehypeSlug,
      rehypeAutolinkHeadings,
      rehypeKatex,
      [rehypeCitation, { path: path.join(root, 'data') }],
      [rehypePrismPlus, { ignoreMissing: true }],
      rehypePresetMinify,
    ],
  },
})
