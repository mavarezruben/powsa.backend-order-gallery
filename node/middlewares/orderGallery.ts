import { json } from 'co-body'

type Mode = 'get' | 'update'

type ProductGetResponse = any

type UpdateError = {
  error: true
  message?: string
  status?: number
  data?: any
}

type ItemResultBase = {
  index: number
  productId?: string | number
  scoring?: number | string
  product?: ProductGetResponse
  error?: string
}

type ItemResultUpdate = ItemResultBase & {
  updateResult?: any | UpdateError
  updateResultPreview?: string
}

const safeStringifyPreview = (value: any, max = 4000) => {
  try {
    const str = JSON.stringify(value)
    return str.length > max ? `${str.slice(0, max)}...<truncated ${str.length - max} chars>` : str
  } catch {
    return String(value)
  }
}

const objectKeysSafe = (value: any) => {
  if (!value || typeof value !== 'object') return []
  try {
    return Object.keys(value)
  } catch {
    return []
  }
}

const getInput = (body: any) => body?.finalDoc ?? body

const getProductId = (item: any) => item?.productId ?? item?.ProductId ?? item?.id ?? item?.Id

const getScoring = (item: any) => item?.scoring ?? item?.Scoring

export async function orderGallery(ctx: Context) {
  const body = await json(ctx.req)

  try {
    const { appKey, appToken } = ctx.state.appSettings ?? ({} as any)

    if (!appKey || !appToken) {
      ctx.status = 500
      ctx.body = { error: 'App settings incompletos: falta appKey/appToken' }
      return
    }

    const input = getInput(body)
    const debug = Boolean(input?.debug)
    const requestedMode = input?.mode as Mode | undefined
    // Si no se envía `mode`, lo resolvemos por código luego de consultar los productos.
    let mode: Mode = requestedMode ?? 'get'

    const requestId = (ctx as any)?.vtex?.requestId
    const prefix = `[backend-order-gallery${requestId ? `:${requestId}` : ''}]`

    // Logs de request (sin secrets)
    console.log(`${prefix} request`, {
      requestedMode,
      mode,
      category: input?.category,
      dataEntityId: input?.dataEntityId,
      hasFinalDoc: Boolean(body?.finalDoc),
      bodyKeys: objectKeysSafe(body),
      inputKeys: objectKeysSafe(input),
      itemsCount: Array.isArray(input?.orderGallery) ? input.orderGallery.length : 0,
    })
    if (debug) console.log(`${prefix} request body`, body)

    const orderGalleryItems = input?.orderGallery

    if (!Array.isArray(orderGalleryItems) || orderGalleryItems.length === 0) {
      ctx.status = 400
      ctx.body = { error: 'Falta orderGallery (array) en el body' }
      return
    }

    // 1) CONSULTA (GET) por cada item (manejo de error por item)
    const itemsBase: ItemResultBase[] = await Promise.all(
      orderGalleryItems.map(async (item: any, index: number) => {
        const productId = getProductId(item)
        const scoring = getScoring(item)

        if (!productId) {
          console.log(`${prefix} item invalid`, { index, error: 'missing productId' })
          return { index, scoring, error: 'Falta productId en item' }
        }

        try {
          const productFull = await ctx.clients.catalog.getProduct(productId, appKey, appToken)
          console.log(
            `${prefix} product fetched`,
            debug
              ? safeStringifyPreview({ index, productId, scoring, product: productFull })
              : { index, productId, scoring, productKeys: objectKeysSafe(productFull) }
          )
          return { index, productId, scoring, product: productFull }
        } catch (e) {
          const err: any = e
          console.log(`${prefix} product fetch failed`, {
            index,
            productId,
            scoring,
            status: err?.response?.status,
            dataPreview: safeStringifyPreview(err?.response?.data),
          })
          return {
            index,
            productId,
            scoring,
            error: 'Error consultando producto',
          }
        }
      })
    )

    // Si no viene `mode`, y hay al menos 1 item consultado correctamente, hacemos update.
    if (!requestedMode) {
      const hasAtLeastOneValidProduct = itemsBase.some((i) => !i?.error && i?.productId)
      mode = hasAtLeastOneValidProduct ? 'update' : 'get'
      console.log(`${prefix} mode resolved`, { mode })
    }

    // 2) UPDATE (PUT) si corresponde (manejo de error por item)
    const items: (ItemResultBase | ItemResultUpdate)[] =
      mode === 'update'
        ? await Promise.all(
            itemsBase.map(async (base) => {
              if (base.error || !base.productId) return base

              
              try {
                const updateResult = await ctx.clients.catalog.updateProductBaseInfo(
                  base.productId,
                  {
                    ...(base?.product ?? {}),
                    // solo sobreescribimos Score con el scoring recibido
                    Score: base?.scoring ?? 0,
                  },
                  appKey,
                  appToken
                )

                const updateResultPreview = debug
                  ? safeStringifyPreview(updateResult)
                  : safeStringifyPreview({ keys: objectKeysSafe(updateResult) })

                console.log(`${prefix} product updated`, {
                  index: base.index,
                  productId: base.productId,
                  Score: base.scoring,
                  updateResultPreview,
                })

                return { ...base, updateResult, updateResultPreview } as ItemResultUpdate
              } catch (e) {
                const err: any = e
                const updateResult: UpdateError = {
                  error: true,
                  message: err?.message,
                  status: err?.response?.status,
                  data: err?.response?.data,
                }
                const updateResultPreview = safeStringifyPreview(updateResult)

                console.log(`${prefix} product update failed`, {
                  index: base.index,
                  productId: base.productId,
                  Score: base.scoring,
                  updateResultPreview,
                })

                return { ...base, updateResult, updateResultPreview } as ItemResultUpdate
              }
            })
          )
        : itemsBase

    // API (referencia): https://powsa.vtexcommercestable.com.br/api/catalog/pvt/product/{productId}
    const payload = {
      category: input?.category,
      dataEntityId: input?.dataEntityId,
      mode,
      items,
    }

    ctx.body = payload
    ctx.status = 200
  } catch (error) {
    console.error('Error al ordenar la galería:', error)
    ctx.status = 500
    ctx.body = { error: 'Error al ordenar la galería' }
  }
}
