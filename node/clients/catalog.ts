import type { InstanceOptions, IOContext } from '@vtex/api'
import { ExternalClient } from '@vtex/api'

export default class Catalog extends ExternalClient {
  constructor(context: IOContext, options?: InstanceOptions) {
    super(`https://${context.account}.vtexcommercestable.com.br`, context, {
      ...(options ?? {}),
      headers: {
        ...(options?.headers ?? {}),
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    })
  }

  public async getProduct(productId: string | number, appKey: string, appToken: string) {
    return this.http.get(`/api/catalog/pvt/product/${productId}`, {
      headers: {
        'X-VTEX-API-AppKey': appKey,
        'X-VTEX-API-AppToken': appToken,
      },
    })
  }

  public async getProductBaseInfo(
    productId: string | number,
    appKey: string,
    appToken: string
  ): Promise<{ Name?: string; CategoryId?: number; BrandId?: number }> {
    const product: any = await this.getProduct(productId, appKey, appToken)
    return {
      Name: product?.Name,
      CategoryId: product?.CategoryId,
      BrandId: product?.BrandId,
    }
  }

  // Base para el POST/PUT de actualización (ajustamos método/endpoint cuando confirmes la API exacta)
  public async updateProductBaseInfo(
    productId: string | number,
    body: any,
    appKey: string,
    appToken: string
  ) {
    return this.http.put(`/api/catalog/pvt/product/${productId}`, body, {
      headers: {
        'X-VTEX-API-AppKey': appKey,
        'X-VTEX-API-AppToken': appToken,
      },
    })
  }
}

