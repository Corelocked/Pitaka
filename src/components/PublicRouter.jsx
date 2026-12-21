import { Suspense, lazy } from 'react'
import SectionFallback from './SectionFallback'
import { PUBLIC_AUTH_ROUTE_MODES, normalizePathname } from '../config/appRoutes'
import { PUBLIC_PAGES, PRIVATE_PATHS } from '../content/site.mjs'

const Auth = lazy(() => import('./Auth'))
const PublicPage = lazy(() => import('./PublicPage'))
const NotFound = lazy(() => import('./PublicPage').then((module) => ({ default: module.NotFound })))
const AccountDeletionPage = lazy(() => import('./AccountDeletionPage'))
const Landing = lazy(() => import('./Landing'))
const Blog = lazy(() => import('./Blog'))

export default function PublicRouter({ publicPath, isNativeMobileApp, onOpenPublicRoute }) {
  const normalizedPublicPath = normalizePathname(publicPath)
  if (normalizedPublicPath === '/delete-account') {
    return (
      <Suspense fallback={<SectionFallback />}>
        <AccountDeletionPage />
      </Suspense>
    )
  }

  const publicAuthMode = PUBLIC_AUTH_ROUTE_MODES[normalizedPublicPath] || null
  const showPublicBlog = !isNativeMobileApp && (
    normalizedPublicPath === '/blog'
    || normalizedPublicPath.startsWith('/blog/')
    || normalizedPublicPath === '/blogs'
    || normalizedPublicPath.startsWith('/blogs/')
  )

  return (
    <Suspense fallback={<SectionFallback label="Loading..." />}>
      {isNativeMobileApp
        ? <Auth />
        : publicAuthMode || PRIVATE_PATHS.includes(normalizedPublicPath) || ['/app', '/home'].includes(normalizedPublicPath)
          ? <Auth initialMode={publicAuthMode || 'login'} />
          : showPublicBlog
            ? <Blog />
            : normalizedPublicPath !== '/'
              ? PUBLIC_PAGES[normalizedPublicPath] ? <PublicPage path={normalizedPublicPath} /> : <NotFound />
              : (
                <Landing
                  onOpenAuthRoute={(mode = 'login') => {
                    onOpenPublicRoute(mode === 'signup' ? '/signup' : '/login')
                  }}
                />
              )}
    </Suspense>
  )
}
