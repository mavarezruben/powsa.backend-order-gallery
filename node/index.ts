import type { ClientsConfig, ServiceContext, RecorderState } from '@vtex/api'
import { LRUCache, method, Service } from '@vtex/api'

import { Clients } from './clients'
import { orderGallery } from './middlewares/orderGallery'
import { getAppConfigs } from './middlewares/getAppSettings'

const TIMEOUT_MS = 800

const memoryCache = new LRUCache<string, any>({ max: 5000 })

metrics.trackCache('status', memoryCache)

const clients: ClientsConfig<Clients> = {
  implementation: Clients,
  options: {
    default: {
      retries: 2,
      timeout: TIMEOUT_MS,
    },
    status: {
      memoryCache,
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
  },
})
