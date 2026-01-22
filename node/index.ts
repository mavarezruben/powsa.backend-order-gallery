import type { ClientsConfig, ServiceContext, RecorderState } from '@vtex/api'
import { LRUCache, method, Service } from '@vtex/api'

import { Clients } from './clients'
import { orderGallery } from './middlewares/orderGallery'
import { getAppConfigs } from './middlewares/getAppSettings'
import { getJobStatus } from './middlewares/jobStatus'
import { listJobs } from './middlewares/listJobs'
import { TIMEOUT_MS, CACHE_MAX_SIZE } from './utils/constants'

const memoryCache = new LRUCache<string, any>({ max: CACHE_MAX_SIZE })

metrics.trackCache('catalog', memoryCache)

const clients: ClientsConfig<Clients> = {
  implementation: Clients,
  options: {
    default: {
      retries: 2,
      timeout: TIMEOUT_MS,
    },
    catalog: {
      memoryCache,
      timeout: TIMEOUT_MS,
      retries: 2,
    },
  },
}

declare global {
  type Context = ServiceContext<Clients, State>

  interface State extends RecorderState {
    code: number
    appSettings: {
      appKey: string
      appToken: string
      initialValidationPrefixes?: string[]
    }
  }
}

export default new Service({
  clients,
  routes: {
    orderGallery: method({
      POST: [getAppConfigs, orderGallery],
    }),
    orderGalleryStatus: method({
      GET: [getJobStatus],
    }),
    orderGalleryJobs: method({
      GET: [listJobs],
    }),
  },
})
