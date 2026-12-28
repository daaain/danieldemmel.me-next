import Chart from '@/components/Chart'
import Citation, { CitationMeta } from '@/components/Citation'
import HeroImage, { HERO_WRAPPER_STYLE } from '@/components/HeroImage'
import Image from '@/components/Image'
import Link from '@/components/Link'
import PageTitle from '@/components/PageTitle'
import { BlogSEO } from '@/components/SEO'
import ScrollTopAndComment from '@/components/ScrollTopAndComment'
import SectionContainer from '@/components/SectionContainer'
import TableOfContents, { type TocHeading } from '@/components/TableOfContents'
import Tag from '@/components/Tag'
import siteMetadata from '@/data/siteMetadata'
import type { Authors, Blog } from 'contentlayer2/generated'
import { Comments } from 'pliny/comments'
import type { CoreContent } from 'pliny/utils/contentlayer'
import { type ReactNode, useState } from 'react'

const editUrl = (path) => `${siteMetadata.siteRepo}/blob/main/data/${path}`
// const discussUrl = (path) =>
//   `https://mobile.twitter.com/search?q=${encodeURIComponent(`${siteMetadata.siteUrl}/${path}`)}`

const postDateTemplate: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
}

interface LayoutProps {
  content: CoreContent<Blog>
  toc?: TocHeading[]
  authorDetails: CoreContent<Authors>[]
  next?: { path: string; title: string }
  prev?: { path: string; title: string }
  children: ReactNode
}

export default function PostLayout({
  content,
  toc = [],
  authorDetails,
  next,
  prev,
  children,
}: LayoutProps) {
  const {
    filePath,
    path,
    slug,
    date,
    lastmod,
    title,
    tags,
    images,
    heroImageSize,
    heroDarkImage,
    heroChart,
    readingTime,
  } = content
  const basePath = path.split('/')[0]
  const showUpdated = lastmod && new Date(lastmod).toDateString() !== new Date(date).toDateString()
  const [loadComments, setLoadComments] = useState(true)
  const citation = content.doi
    ? {
        title,
        authors: authorDetails.map((a) => a.name),
        date,
        url: `${siteMetadata.siteUrl}/${path}`,
        slug,
        siteName: new URL(siteMetadata.siteUrl).hostname.replace(/^www\./, ''),
        doi: content.doi,
        citationKey: content.citationKey,
      }
    : null

  return (
    <SectionContainer>
      <BlogSEO url={`${siteMetadata.siteUrl}/${path}`} authorDetails={authorDetails} {...content} />
      {citation && <CitationMeta {...citation} />}
      <ScrollTopAndComment />
      <article className="h-entry">
        <div className="xl:divide-y xl:divide-gray-200 xl:dark:divide-gray-700">
          <header className="pt-6 xl:pb-6">
            <div className="space-y-1 text-center">
              <dl className="space-y-10">
                <div>
                  <dt className="sr-only">Published on</dt>
                  <dd className="text-base font-medium leading-6 text-gray-500 dark:text-gray-400">
                    <time className="dt-published" dateTime={date}>
                      {new Date(date).toLocaleDateString(siteMetadata.locale, postDateTemplate)}
                    </time>
                  </dd>
                  {showUpdated && (
                    <>
                      <dt className="sr-only">Last updated on</dt>
                      <dd className="text-sm font-medium leading-6 text-gray-500 dark:text-gray-400">
                        Last updated on{' '}
                        <time className="dt-updated" dateTime={lastmod}>
                          {new Date(lastmod).toLocaleDateString(
                            siteMetadata.locale,
                            postDateTemplate
                          )}
                        </time>
                      </dd>
                    </>
                  )}
                </div>
              </dl>
              <div className="p-name">
                <PageTitle>{title}</PageTitle>
              </div>
              {images?.[0] &&
                (heroChart ? (
                  <div style={HERO_WRAPPER_STYLE}>
                    <Chart spec={heroChart} src={images[0]} darkSrc={heroDarkImage} />
                  </div>
                ) : (
                  <HeroImage src={images[0]} size={heroImageSize} darkSrc={heroDarkImage} />
                ))}
            </div>
          </header>
          <div className="grid-rows-[auto_1fr] divide-y divide-gray-200 pb-8 dark:divide-gray-700 xl:grid xl:grid-cols-4 xl:gap-x-6 xl:divide-y-0">
            <dl className="pt-6 pb-10 xl:border-b xl:border-gray-200 xl:pt-11 xl:dark:border-gray-700">
              <dt className="sr-only">Authors</dt>
              <dd>
                <ul className="flex justify-center space-x-8 sm:space-x-12 xl:block xl:space-x-0 xl:space-y-8">
                  {authorDetails.map((author) => (
                    <li className="p-author h-card flex items-center space-x-2" key={author.name}>
                      {author.avatar && (
                        <Image
                          src={author.avatar}
                          width={38}
                          height={38}
                          alt="avatar"
                          className="u-photo h-10 w-10 rounded-full"
                          noBlur={true}
                          shouldOpenWhenClicked={false}
                        />
                      )}
                      <dl className="whitespace-nowrap text-sm font-medium leading-5">
                        <dt className="sr-only">Name</dt>
                        <dd className="p-name text-gray-900 dark:text-gray-100">{author.name}</dd>
                        <dt className="sr-only">Occupation</dt>
                        <dd className="p-job-title text-gray-500 dark:text-gray-300">
                          {author.occupation} with
                          <br />
                          {new Date().getFullYear() - 2005} years of professional
                          <br />
                          experience
                        </dd>
                      </dl>
                    </li>
                  ))}
                </ul>
              </dd>
            </dl>
            <div className="divide-y divide-gray-200 dark:divide-gray-700 xl:col-span-3 xl:row-span-2 xl:pb-0">
              <div className="e-content prose max-w-none pt-10 pb-8 dark:prose-dark">
                {children}
                {citation && <Citation {...citation} />}
              </div>
              <div className="pt-6 pb-6 text-sm text-gray-700 dark:text-gray-300">
                {/* <Link href={discussUrl(path)} rel="nofollow">
                  Discuss on Twitter
                </Link>
                {' • '} */}
                <Link href={editUrl(filePath)}>View on GitHub</Link>
              </div>
              {siteMetadata.comments && (
                <div
                  className="pt-6 pb-6 text-center text-gray-700 dark:text-gray-300 print:hidden"
                  id="comment"
                >
                  {!loadComments && (
                    <button type="button" onClick={() => setLoadComments(true)}>
                      Load Comments
                    </button>
                  )}
                  {loadComments && <Comments commentsConfig={siteMetadata.comments} slug={slug} />}
                </div>
              )}
            </div>
            <footer className="print:hidden">
              <div className="divide-gray-200 text-sm font-medium leading-5 dark:divide-gray-700 xl:col-start-1 xl:row-start-2 xl:divide-y">
                <div className="py-4 xl:py-8">
                  {readingTime.words} words – {readingTime.text}
                </div>
                {tags && (
                  <div className="py-4 xl:py-8">
                    <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Tags
                    </h2>
                    <div className="p-category flex flex-wrap">
                      {tags.map((tag) => (
                        <Tag key={tag} text={tag} />
                      ))}
                    </div>
                  </div>
                )}
                {(next || prev) && (
                  <div className="flex justify-between py-4 xl:block xl:space-y-8 xl:py-8">
                    {prev && (
                      <div>
                        <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          Previous Article
                        </h2>
                        <div className="text-primary-500 hover:text-primary-600 dark:hover:text-primary-400">
                          <Link href={`/${prev.path}`}>{prev.title}</Link>
                        </div>
                      </div>
                    )}
                    {next && (
                      <div>
                        <h2 className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          Next Article
                        </h2>
                        <div className="text-primary-500 hover:text-primary-600 dark:hover:text-primary-400">
                          <Link href={`/${next.path}`}>{next.title}</Link>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="pt-4 xl:pt-8">
                <Link
                  href={`/${basePath}`}
                  className="text-primary-500 hover:text-primary-600 dark:hover:text-primary-400"
                  aria-label="Back to the blog"
                >
                  &larr; Back to the blog
                </Link>
              </div>
              <TableOfContents toc={toc} />
            </footer>
          </div>
        </div>
      </article>
    </SectionContainer>
  )
}
