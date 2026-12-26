import { useState, useEffect } from 'react'
import './Blog.css'
import { BLOG_POSTS } from '../content/blogPosts.mjs'
import { blogMetadata, pageSchema } from '../content/site.mjs'
import { NotFound } from './PublicPage'
import { PublicHeader, PublicFooter } from './PublicNavigation'
import {
  applySeo,
  removeStructuredData,
  setArticleMetadata,
  setStructuredData
} from '../utils/seo'

const BLOG_POSTS_BY_SLUG = BLOG_POSTS.reduce((accumulator, post) => {
  accumulator[post.slug] = post
  return accumulator
}, {})

const getPostFromSlug = (slug) => BLOG_POSTS_BY_SLUG[slug] || null

const getCurrentPath = () => {
  if (typeof window === 'undefined') return '/'
  return (window.location.pathname || '/').replace(/\/+$/, '') || '/'
}

const BLOG_ROUTE_BASES = ['/blog', '/blogs']

const getBlogPathBase = (path = getCurrentPath()) => {
  const match = BLOG_ROUTE_BASES.find((base) => path === base || path.startsWith(`${base}/`))
  return match || '/blogs'
}

const getSlugFromPath = () => {
  const currentPath = getCurrentPath()
  const pathBase = getBlogPathBase(currentPath)
  if (!currentPath.startsWith(`${pathBase}/`)) return null
  const rawSlug = currentPath.slice(`${pathBase}/`.length)
  try { return decodeURIComponent(rawSlug) } catch { return rawSlug }
}

const isBlogsPathRoute = () => {
  const currentPath = getCurrentPath()
  return BLOG_ROUTE_BASES.some((base) => currentPath === base || currentPath.startsWith(`${base}/`))
}

const getInitialBlogSlug = () => {
  if (typeof window === 'undefined') return null

  const pathSlug = getSlugFromPath()
  if (pathSlug) {
    return pathSlug
  }

  const params = new URLSearchParams(window.location.search)
  const querySlug = params.get('post') || params.get('slug')
  if (querySlug && getPostFromSlug(querySlug)) {
    return querySlug
  }

  const hash = window.location.hash.replace(/^#/, '')
  if (hash.startsWith('blog/')) {
    const hashSlug = hash.slice('blog/'.length)
    if (getPostFromSlug(hashSlug)) {
      return hashSlug
    }
  }

  return null
}

const normalizeBlogText = (value) => String(value || '').trim()

const stripMarkdownBold = (value) => String(value || '').replace(/\*\*/g, '')

const splitTableRow = (line) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())

function BlogTable({ rows, label }) {
  const [header, ...body] = rows
  return (
    <div className="public-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead><tr>{header.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
        <tbody>
          {body.map((row) => (
            <tr key={row.join('|')}>
              {row.map((cell, index) => (index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const renderBlogContent = (content) => {
  const lines = String(content || '')
    .split('\n')
    .map((line) => normalizeBlogText(line))

  const elements = []
  let listItems = []
  let listType = null
  let tableRows = []
  let lastHeading = ''

  const flushTable = (keyPrefix) => {
    if (tableRows.length === 0) return
    elements.push(<BlogTable key={`${keyPrefix}-table`} rows={tableRows} label={lastHeading || 'Table'} />)
    tableRows = []
  }

  const flushList = (keyPrefix) => {
    if (listItems.length === 0) return

    const rendered = listItems.map((item, idx) => <li key={`${keyPrefix}-${idx}`}>{item}</li>)
    elements.push(listType === 'ordered'
      ? <ol key={`${keyPrefix}-ol`}>{rendered}</ol>
      : <ul key={`${keyPrefix}-ul`}>{rendered}</ul>)

    listItems = []
    listType = null
  }

  lines.forEach((line, index) => {
    if (line.startsWith('|')) {
      flushList(index)
      // Skip the | --- | separator row.
      if (!/^[|\s-]+$/.test(line)) tableRows.push(splitTableRow(line))
      return
    }
    flushTable(index)

    if (!line) {
      flushList(index)
      return
    }

    if (/^\*\*[^*]+\*\*$/.test(line)) {
      flushList(index)
      lastHeading = stripMarkdownBold(line)
      elements.push(<h2 key={`h-${index}`}>{lastHeading}</h2>)
      return
    }

    if (/^\d+\.\s+/.test(line)) {
      const item = stripMarkdownBold(line.replace(/^\d+\.\s+/, ''))
      if (listType !== 'ordered') {
        flushList(index)
        listType = 'ordered'
      }
      listItems.push(item)
      return
    }

    if (/^-\s+/.test(line)) {
      const item = stripMarkdownBold(line.replace(/^-\s+/, ''))
      if (listType !== 'unordered') {
        flushList(index)
        listType = 'unordered'
      }
      listItems.push(item)
      return
    }

    flushList(index)
    elements.push(<p key={`p-${index}`}>{stripMarkdownBold(line)}</p>)
  })

  flushTable('final')
  flushList('final')
  return elements
}

export default function Blog({ initialSlug }) {
  const [selectedSlug, setSelectedSlug] = useState(() => initialSlug ?? getInitialBlogSlug())

  const featuredPost = BLOG_POSTS.find(p => p.featured)
  const otherPosts = BLOG_POSTS.filter(p => !p.featured)
  const selectedPost = selectedSlug ? getPostFromSlug(selectedSlug) : null

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const usesBlogsPathRoute = isBlogsPathRoute()
    const pathBase = getBlogPathBase()

    if (!selectedSlug) {
      if (usesBlogsPathRoute) {
        window.history.replaceState(null, '', pathBase)
      } else {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
      }
      return undefined
    }

    const nextUrl = usesBlogsPathRoute
      ? `${pathBase}/${selectedSlug}`
      : `${window.location.pathname}${window.location.search}#blog/${selectedSlug}`
    window.history.replaceState(null, '', nextUrl)
  }, [selectedSlug])

  useEffect(() => {
    const previousTheme = document.body.dataset.theme
    const appearance = window.matchMedia('(prefers-color-scheme: dark)')
    const applySystemAppearance = () => {
      const theme = appearance.matches ? 'dark' : 'light'
      document.body.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
    }

    applySystemAppearance()
    appearance.addEventListener('change', applySystemAppearance)

    return () => {
      appearance.removeEventListener('change', applySystemAppearance)
      if (previousTheme) {
        document.body.dataset.theme = previousTheme
        document.documentElement.style.colorScheme = previousTheme
      }
    }
  }, [])

  useEffect(() => {
    const metadata = selectedSlug && !selectedPost
      ? { title: 'Page Not Found | Pitaka', description: 'This Pitaka article could not be found.', path: '/404', robots: 'noindex, follow' }
      : blogMetadata(selectedPost)
    applySeo(metadata)
    if (selectedSlug && !selectedPost) removeStructuredData('pitaka-page-schema')
    else setStructuredData('pitaka-page-schema', pageSchema(metadata, { posts: BLOG_POSTS, post: selectedPost }))
    setArticleMetadata(metadata.article || {})
    return () => { removeStructuredData('pitaka-page-schema'); setArticleMetadata({}) }
  }, [selectedPost, selectedSlug])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const handlePopState = () => {
      setSelectedSlug(getInitialBlogSlug())
    }

    window.addEventListener('popstate', handlePopState)
    window.addEventListener('hashchange', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      window.removeEventListener('hashchange', handlePopState)
    }
  }, [])

  if (selectedSlug && !selectedPost) return <NotFound />

  if (selectedPost) {
    return <BlogPost post={selectedPost} />
  }

  return (
    <div className="blog-page">
      <PublicHeader path="/blogs" />
      <div className="blog-hero">
        <div className="blog-container">
          <h1>Pitaka Blog</h1>
          <p>Budgeting guides with worked peso examples: paydays, 13th month pay, savings, and everyday spending</p>
        </div>
      </div>

      <div className="blog-container">
        {/* Featured Post */}
        {featuredPost && (
          <article className="blog-featured">
            <div className="blog-featured-content">
              <div className="blog-featured-badge">Featured</div>
              <h2><a href={`/blogs/${featuredPost.slug}`}>{featuredPost.title}</a></h2>
              <p>{featuredPost.excerpt}</p>
              <div className="blog-featured-meta">
                <span className="blog-category">{featuredPost.category}</span>
                <span className="blog-separator">•</span>
                <time dateTime={featuredPost.date}>{new Date(featuredPost.date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })}</time>
                <span className="blog-separator">•</span>
                <span>{featuredPost.readTime}</span>
              </div>
              <a href={`/blogs/${featuredPost.slug}`} className="blog-featured-button">
                Read guide
              </a>
            </div>
          </article>
        )}

        {/* Other Posts Grid */}
        <div className="blog-grid">
          {otherPosts.map((post) => (
            <article key={post.id} className="blog-card">
              <div className="blog-card-meta">
                <span className="blog-category">{post.category}</span>
                <span className="blog-read-time">{post.readTime}</span>
              </div>
              <h2 className="blog-card-title"><a href={`/blogs/${post.slug}`}>{post.title}</a></h2>
              <p className="blog-card-excerpt">{post.excerpt}</p>
              <div className="blog-card-footer">
                <time className="blog-date" dateTime={post.date}>{new Date(post.date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })}</time>
                <a href={`/blogs/${post.slug}`} className="blog-read-more">
                  Read guide
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
      <PublicFooter />
    </div>
  )
}

function BlogPost({ post }) {
  return (
    <div className="blog-post-page">
      <PublicHeader path={`/blogs/${post.slug}`} />
      <div className="blog-post-header">
        <div className="blog-container">
          <a href="/blogs" className="blog-back-btn">
            All guides
          </a>
          <h1>{post.title}</h1>
          <div className="blog-post-meta">
            <span className="blog-category">{post.category}</span>
            <span className="blog-separator">•</span>
            <time dateTime={post.date}>{new Date(post.date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })}</time>
            <span className="blog-separator">•</span>
            <span>{post.readTime}</span>
          </div>
        </div>
      </div>

      <div className="blog-container">
        <article className="blog-post-content">
          <p className="blog-byline">By Pitaka · General financial education</p>
          {post.updated && <p>Updated <time dateTime={post.updated}>{new Date(post.updated).toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' })}</time></p>}
          <section className="blog-answer" aria-label="Short answer"><p>{post.answer}</p></section>
          {renderBlogContent(post.content)}
          <section aria-label="Common questions"><h2>Common questions</h2>{post.questions.map(item => <div key={item.question}><h3>{item.question}</h3><p>{item.answer}</p></div>)}</section>
          {post.sources?.length > 0 && <section aria-label="Sources"><h2>Sources and further reading</h2><ul>{post.sources.map(source => <li key={source.url}><a href={source.url} rel="noreferrer">{source.title}</a></li>)}</ul></section>}
          <p>Pitaka records and organizes information you enter. It does not connect to banks, move money, or recommend investments. <a href="/features">Explore the tracker’s features</a>.</p>
          <section aria-label="Related guides"><h2>Related guides</h2><ul>{post.related.map(getPostFromSlug).filter(Boolean).map(item => <li key={item.slug}><a href={`/blogs/${item.slug}`}>{item.title}</a></li>)}</ul></section>
        </article>

      </div>
      <PublicFooter />
    </div>
  )
}
