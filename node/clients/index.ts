import { IOClients } from '@vtex/api'
import Catalog from './catalog'
import VBaseClient from './vbase'

// Extend the default IOClients implementation with our own custom clients.
export class Clients extends IOClients {
  public get catalog() {
    return this.getOrSet('catalog', Catalog)
  }

  public get vbase() {
    return this.getOrSet('vbase', VBaseClient)
  }
}
