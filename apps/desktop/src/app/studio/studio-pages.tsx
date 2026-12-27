import { ROUTES_AREA } from '@/app/routes'
import { registry } from '@/contrib/registry'
import { lazyView } from '@/lib/lazy-view'

import { IMAGES_ROUTE, PROFILE_ROUTE, USAGE_ROUTE } from './studio-routes'

const ImagesView = lazyView(async () => (await import('../image-studio')).ImagesView)
const ProfilePage = lazyView(async () => (await import('../profile-page')).ProfilePage)
const UsagePage = lazyView(async () => (await import('../usage-page')).UsagePage)

/** This app's own pages, mounted the way a plugin's are, so the router's list stays upstream's. */
registry.registerMany([
  {
    area: ROUTES_AREA,
    data: { path: IMAGES_ROUTE },
    id: 'studio.images',
    render: () => <ImagesView />,
    title: 'Images'
  },
  {
    area: ROUTES_AREA,
    data: { path: PROFILE_ROUTE },
    id: 'studio.profile',
    render: () => <ProfilePage />,
    title: 'Profile'
  },
  {
    area: ROUTES_AREA,
    data: { path: USAGE_ROUTE },
    id: 'studio.usage',
    render: () => <UsagePage />,
    title: 'Usage'
  }
])
