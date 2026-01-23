import { json } from 'co-body'

import {
  MAX_ITEMS_PER_REQUEST,
  LARGE_BATCH_SIZE,
  BATCH_SIZE,
  DELAY_BETWEEN_LARGE_BATCHES_MS,
} from '../utils/constants'
import {
  safeStringifyPreview,
  objectKeysSafe,
  normalizeScoring,
  extractProductId,
  extractScoring,
  processInBatches,
  shouldLog,
  formatMinutes,
} from '../utils/helpers'
import { createJob, processJobInBackground } from '../utils/jobManager'

// ==================== TYPES ====================

type Mode = 'get' | 'update'

interface ProductResponse {
  Id?: number
  Name?: string
  Score?: number
  CategoryId?: number
  BrandId?: number
  [key: string]: any
}

interface UpdateError {
  error: true
  message?: string
  status?: number
  data?: any
}

interface ItemResultBase {
  index: number
  productId?: string | number
  scoring?: number | string
  product?: ProductResponse
  error?: string
}

interface ItemResultUpdate extends ItemResultBase {
  updateResult?: ProductResponse | UpdateError
  updateResultPreview?: string
}

interface RequestInput {
  category?: string
  dataEntityId?: string
  mode?: Mode
  debug?: boolean
  orderGallery?: Array<{
    productId?: string | number
    ProductId?: string | number
    id?: string | number
    Id?: string | number
    scoring?: number | string
    Scoring?: number | string
  }>
}

interface VTEXContextExtension {
  vtex?: {
    requestId?: string
  }
}

type ContextWithVTEX = Context & VTEXContextExtension

// ==================== HELPER FUNCTIONS ====================

const getInput = (body: any): RequestInput => body?.finalDoc ?? body

const getRequestId = (ctx: ContextWithVTEX): string | undefined => {
  return ctx?.vtex?.requestId
}

const getLogPrefix = (requestId?: string): string => {
  return `[backend-order-gallery${requestId ? `:${requestId}` : ''}]`
}

/**
 * Resuelve el mode basado en si hay productos válidos
 * Puede recibir itemsBase ya procesados o items sin procesar
 */
const resolveMode = (itemsBase: ItemResultBase[]): Mode => {
  const hasAtLeastOneValidProduct = itemsBase.some((i) => !i?.error && i?.productId)
  return hasAtLeastOneValidProduct ? 'update' : 'get'
}

// ==================== VALIDATION ====================

const validateAppSettings = (appSettings: any): { appKey: string; appToken: string } | null => {
  if (!appSettings?.appKey || !appSettings?.appToken) {
    return null
  }
  return { appKey: appSettings.appKey, appToken: appSettings.appToken }
}

const validateOrderGalleryItems = (items: any): items is RequestInput['orderGallery'] => {
  return Array.isArray(items) && items.length > 0
}

// ==================== PRODUCT FETCHING ====================

async function fetchProduct(
  ctx: Context,
  index: number,
  productId: string | number,
  scoring: number | string | undefined,
  appKey: string,
  appToken: string,
  prefix: string,
  debug: boolean
): Promise<ItemResultBase> {
  try {
    const productFull = await ctx.clients.catalog.getProduct(productId, appKey, appToken)

    if (shouldLog('debug')) {
      console.log(
        `${prefix} product fetched`,
        debug
          ? safeStringifyPreview({ index, productId, scoring, product: productFull })
          : { index, productId, scoring, productKeys: objectKeysSafe(productFull) }
      )
    }

    return { index, productId, scoring, product: productFull as ProductResponse }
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
}

async function fetchProductsBatch(
  ctx: Context,
  items: any[],
  appKey: string,
  appToken: string,
  prefix: string,
  debug: boolean
): Promise<ItemResultBase[]> {
  return processInBatches(
    items,
    async (item, index) => {
      const productId = extractProductId(item)
      const scoring = extractScoring(item)

      if (!productId) {
        if (shouldLog('info')) {
          console.log(`${prefix} item invalid`, { index, error: 'missing productId' })
        }
        return { index, scoring, error: 'Falta productId en item' }
      }

      return fetchProduct(ctx, index, productId, scoring, appKey, appToken, prefix, debug)
    },
    BATCH_SIZE
  )
}

// ==================== PRODUCT UPDATING ====================

async function updateProduct(
  ctx: Context,
  base: ItemResultBase,
  appKey: string,
  appToken: string,
  prefix: string,
  debug: boolean
): Promise<ItemResultUpdate> {
  if (base.error || !base.productId) {
    return base as ItemResultUpdate
  }

  try {
    const normalizedScore = normalizeScoring(base.scoring)

    // Enviar producto completo obtenido de getProduct, solo modificando el Score
    if (!base.product) {
      throw new Error('Product data is required for update')
    }

    const productToUpdate = {
      ...base.product,
      Score: normalizedScore,
    }

    const updateResult = await ctx.clients.catalog.updateProductBaseInfo(
      base.productId,
      productToUpdate,
      appKey,
      appToken
    )

    const updateResultPreview = debug
      ? safeStringifyPreview(updateResult)
      : safeStringifyPreview({ keys: objectKeysSafe(updateResult) })

    if (shouldLog('info')) {
      console.log(`${prefix} product updated`, {
        index: base.index,
        productId: base.productId,
        Score: normalizedScore,
        updateResultPreview,
      })
    }

    return {
      ...base,
      updateResult: (updateResult as unknown) as ProductResponse,
      updateResultPreview,
    }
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

    return { ...base, updateResult, updateResultPreview }
  }
}

async function updateProductsBatch(
  ctx: Context,
  itemsBase: ItemResultBase[],
  appKey: string,
  appToken: string,
  prefix: string,
  debug: boolean
): Promise<ItemResultUpdate[]> {
  const validItems = itemsBase.filter((item) => !item.error && item.productId)

  return processInBatches(
    validItems,
    async (base) => updateProduct(ctx, base, appKey, appToken, prefix, debug),
    BATCH_SIZE
  )
}

// ==================== MAIN PROCESSING LOGIC ====================

async function processOrderGalleryItems(
  ctx: Context,
  items: any[],
  appKey: string,
  appToken: string,
  mode: Mode,
  prefix: string,
  debug: boolean
): Promise<(ItemResultBase | ItemResultUpdate)[]> {
  // 1) FETCH productos
  const itemsBase = await fetchProductsBatch(ctx, items, appKey, appToken, prefix, debug)

  // 2) UPDATE si corresponde
  if (mode === 'update') {
    const updatedItems = await updateProductsBatch(ctx, itemsBase, appKey, appToken, prefix, debug)

    // Combinar items actualizados con los que tenían error
    const updatedMap = new Map(updatedItems.map((item) => [item.index, item]))
    return itemsBase.map((base) => updatedMap.get(base.index) ?? base)
  }

  return itemsBase
}

// ==================== MAIN MIDDLEWARE ====================

export async function orderGallery(ctx: Context) {
  const startTime = Date.now()
  const body = await json(ctx.req)

  try {
    // Validar app settings
    const appSettings = validateAppSettings(ctx.state.appSettings)
    if (!appSettings) {
      ctx.status = 500
      ctx.body = { error: 'App settings incompletos: falta appKey/appToken' }
      return
    }

    const { appKey, appToken } = appSettings
    const input = getInput(body)
    const debug = Boolean(input?.debug)
    const requestedMode = input?.mode as Mode | undefined
    let mode: Mode = requestedMode ?? 'get'

    const requestId = getRequestId(ctx as ContextWithVTEX)
    const prefix = getLogPrefix(requestId)

    // Logs de request
    if (shouldLog('info')) {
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
    }

    if (debug && shouldLog('debug')) {
      console.log(`${prefix} request body`, body)
    }

    // Validar orderGallery items
    const orderGalleryItems = input?.orderGallery
    if (!validateOrderGalleryItems(orderGalleryItems)) {
      ctx.status = 400
      ctx.body = { error: 'Falta orderGallery (array) en el body o está vacío' }
      return
    }

    // TypeScript: orderGalleryItems ya está validado, no puede ser undefined
    const validatedItems = orderGalleryItems!

    // Validar límite de items - Si es > 100, procesar asíncronamente
    if (validatedItems.length > MAX_ITEMS_PER_REQUEST) {
      console.log(
        `${prefix} Large batch detected: ${validatedItems.length} items. Creating async job`
      )

      // Crear job primero
      const job = createJob(validatedItems.length, {
        category: input?.category,
        dataEntityId: input?.dataEntityId,
        mode: mode,
      })

      // Si hay categoría, eliminar jobs anteriores de la misma categoría (excluyendo el nuevo job)
      if (input?.category) {
        try {
          const deletedCount = await ctx.clients.vbase.deleteJobsByCategory(input.category, job.jobId)
          if (deletedCount > 0) {
            console.log(`${prefix} Deleted ${deletedCount} previous job(s) for category ${input.category}`)
          }
        } catch (error) {
          console.warn(`${prefix} Failed to delete previous jobs for category ${input.category}:`, error)
          // Continuar con la creación del nuevo job aunque falle la eliminación
        }
      }

      console.log(`${prefix} Job created`, {
        jobId: job.jobId,
        totalItems: job.totalItems,
        totalBatches: job.totalBatches,
        batchSize: LARGE_BATCH_SIZE,
        estimatedDuration: `${Math.ceil(job.totalBatches * (DELAY_BETWEEN_LARGE_BATCHES_MS / (60 * 1000)))} minutes`,
      })

      // Guardar job inicial en VBase
      console.log(`${prefix} Saving initial job to VBase`)
      await ctx.clients.vbase.saveJob(job.jobId, job)
      console.log(`${prefix} Initial job saved to VBase`)

      // Procesar en background (no await - retornar inmediatamente)
      console.log(`${prefix} Starting background job processing`, {
        jobId: job.jobId,
        totalItems: validatedItems.length,
        totalBatches: job.totalBatches,
        batchSize: LARGE_BATCH_SIZE,
      })
      
      // Usar .then() y .catch() explícitamente para asegurar que se ejecute
      processJobInBackground(
        ctx,
        job,
        validatedItems,
        appKey,
        appToken,
        mode as Mode,
        async (
          ctx: Context,
          batch: any[],
          appKey: string,
          appToken: string,
          mode: 'get' | 'update',
          prefix: string,
          debug: boolean
        ) => {
          // Resolver mode si no fue especificado (solo en primer batch)
          let currentMode: Mode = mode
          if (!requestedMode) {
            const firstBatchBase = await fetchProductsBatch(
              ctx,
              batch,
              appKey,
              appToken,
              prefix,
              debug
            )
            currentMode = resolveMode(firstBatchBase)
            console.log(`${prefix} mode resolved`, { mode: currentMode })
          }

          return processOrderGalleryItems(ctx, batch, appKey, appToken, currentMode, prefix, debug)
        }
      )
        .then(() => {
          console.log(`${prefix} Background job processing completed successfully`, {
            jobId: job.jobId,
          })
        })
        .catch((error) => {
          console.error(`${prefix} Background job failed:`, {
            jobId: job.jobId,
            error: (error as any)?.message,
            stack: (error as any)?.stack,
          })
        })
      
      console.log(`${prefix} Background job processing started (continuing in background)`)

      // Retornar inmediatamente con jobId
      ctx.body = {
        jobId: job.jobId,
        status: 'pending',
        message: 'Job creado. Usa GET /_v/private/order-gallery-status/:jobId para consultar el estado',
        totalItems: validatedItems.length,
        estimatedDuration: formatMinutes(
          Math.ceil(validatedItems.length / LARGE_BATCH_SIZE) * DELAY_BETWEEN_LARGE_BATCHES_MS
        ),
        checkStatusUrl: `/_v/private/order-gallery-status/${job.jobId}`,
      }
      ctx.status = 202 // Accepted
      return
    }

    // Procesamiento normal (< 100 items)
    const itemsBase = await fetchProductsBatch(ctx, validatedItems, appKey, appToken, prefix, debug)

    // Resolver mode si no fue especificado
    if (!requestedMode) {
      mode = resolveMode(itemsBase)
      console.log(`${prefix} mode resolved`, { mode })
    }

    // UPDATE si corresponde
    const finalItems: (ItemResultBase | ItemResultUpdate)[] =
      mode === 'update'
        ? await updateProductsBatch(ctx, itemsBase, appKey, appToken, prefix, debug).then(
            (updatedItems) => {
              const updatedMap = new Map(updatedItems.map((item) => [item.index, item]))
              return itemsBase.map((base) => updatedMap.get(base.index) ?? base)
            }
          )
        : itemsBase

    const duration = Date.now() - startTime
    const payload = {
      category: input?.category,
      dataEntityId: input?.dataEntityId,
      mode,
      items: finalItems,
      metadata: {
        totalItems: validatedItems.length,
        processedInBatches: false,
        durationMs: duration,
      },
    }

    ctx.body = payload
    ctx.status = 200
  } catch (error) {
    const err = error as any
    const requestId = getRequestId(ctx as ContextWithVTEX)
    const prefix = getLogPrefix(requestId)
    const errorMessage = err?.message || 'Error desconocido'
    const errorStatus = err?.response?.status || 500

    console.error(`${prefix} Error al ordenar la galería:`, {
      message: errorMessage,
      status: errorStatus,
      stack: err?.stack,
      requestId,
    })

    ctx.status = errorStatus >= 400 && errorStatus < 500 ? errorStatus : 500
    ctx.body = {
      error: 'Error al ordenar la galería',
      message: process.env.NODE_ENV === 'development' ? errorMessage : undefined,
      requestId,
    }
  }
}
