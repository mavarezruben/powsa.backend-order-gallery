/**
 * Funciones helper reutilizables
 */

import { MAX_PREVIEW_LENGTH, DEFAULT_SCORING, LOG_LEVEL } from './constants'

/**
 * Convierte un valor a string de forma segura, truncando si es muy largo
 */
export const safeStringifyPreview = (value: any, max: number = MAX_PREVIEW_LENGTH): string => {
  try {
    const str = JSON.stringify(value)
    return str.length > max 
      ? `${str.slice(0, max)}...<truncated ${str.length - max} chars>` 
      : str
  } catch {
    return String(value)
  }
}

/**
 * Obtiene las keys de un objeto de forma segura
 */
export const objectKeysSafe = (value: any): string[] => {
  if (!value || typeof value !== 'object') return []
  try {
    return Object.keys(value)
  } catch {
    return []
  }
}

/**
 * Convierte el scoring a un número válido (sin límites de rango)
 */
export const normalizeScoring = (scoring: number | string | undefined): number => {
  if (scoring === undefined || scoring === null) return DEFAULT_SCORING
  
  const num = typeof scoring === 'string' ? parseFloat(scoring) : scoring
  
  if (isNaN(num)) return DEFAULT_SCORING
  
  // Retornar el valor tal cual, sin normalizar a rango
  return num
}

/**
 * Valida que un productId sea válido
 */
export const validateProductId = (id: any): id is string | number => {
  if (typeof id === 'number') return id > 0
  if (typeof id === 'string') {
    const trimmed = id.trim()
    return trimmed.length > 0 && /^\d+$/.test(trimmed)
  }
  return false
}

/**
 * Extrae el productId de un item con múltiples formatos posibles
 */
export const extractProductId = (item: any): string | number | null => {
  const id = item?.productId ?? item?.ProductId ?? item?.id ?? item?.Id
  return validateProductId(id) ? id : null
}

/**
 * Extrae el scoring de un item
 */
export const extractScoring = (item: any): number | string | undefined => {
  return item?.scoring ?? item?.Scoring
}

/**
 * Procesa items en batches para controlar concurrencia
 */
export async function processInBatches<T, R>(
  items: T[],
  processor: (item: T, index: number) => Promise<R>,
  batchSize: number
): Promise<R[]> {
  const results: R[] = []
  
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    const batchResults = await Promise.all(
      batch.map((item, batchIndex) => processor(item, i + batchIndex))
    )
    results.push(...batchResults)
  }
  
  return results
}

/**
 * Determina si se debe loguear según el nivel
 */
export const shouldLog = (level: 'debug' | 'info' | 'error'): boolean => {
  const levels = { debug: 0, info: 1, error: 2 }
  const currentLevel = levels[LOG_LEVEL as keyof typeof levels] ?? 1
  return levels[level] >= currentLevel
}

/**
 * Delay helper (sleep)
 */
export const delay = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Procesa items en lotes grandes con delays entre lotes
 * Útil para procesar grandes volúmenes sin saturar la API
 */
export async function processInLargeBatchesWithDelay<T, R>(
  items: T[],
  processor: (batch: T[], batchIndex: number, totalBatches: number) => Promise<R[]>,
  batchSize: number,
  delayMs: number
): Promise<R[]> {
  const results: R[] = []
  const totalBatches = Math.ceil(items.length / batchSize)
  const functionStartTime = Date.now()
  
  console.log(`[Batch Processing] INICIO - processInLargeBatchesWithDelay`, {
    totalItems: items.length,
    batchSize,
    totalBatches,
    delayMs,
    delayMinutes: delayMs / (60 * 1000),
    startTime: new Date().toISOString(),
  })
  
  for (let i = 0; i < items.length; i += batchSize) {
    const batchIndex = Math.floor(i / batchSize) + 1
    const batch = items.slice(i, i + batchSize)
    const loopStartTime = Date.now()
    
    console.log(`[Batch Processing] === INICIO ITERACIÓN ${batchIndex}/${totalBatches} ===`, {
      batchIndex,
      totalBatches,
      batchLength: batch.length,
      itemsProcessed: results.length,
      loopStartTime: new Date().toISOString(),
      timeSinceFunctionStart: Date.now() - functionStartTime,
    })
    
    // Delay ANTES de procesar (excepto antes del primer batch)
    if (batchIndex > 1) {
      const delayMinutes = delayMs / (60 * 1000)
      const delayStartTime = Date.now()
      const expectedEndTime = delayStartTime + delayMs
      
      console.log(`[Batch Processing] ⏳ INICIANDO DELAY antes del lote ${batchIndex}`, {
        delayMs,
        delayMinutes: Math.round(delayMinutes * 100) / 100,
        delayStartTime: new Date(delayStartTime).toISOString(),
        expectedEndTime: new Date(expectedEndTime).toISOString(),
        timeSinceFunctionStart: delayStartTime - functionStartTime,
      })
      
      // Verificar que delay() realmente espere
      const beforeDelay = Date.now()
      await delay(delayMs)
      const afterDelay = Date.now()
      const actualDelay = afterDelay - beforeDelay
      
      console.log(`[Batch Processing] ✅ DELAY COMPLETADO para lote ${batchIndex}`, {
        expectedDelayMs: delayMs,
        actualDelayMs: actualDelay,
        differenceMs: actualDelay - delayMs,
        delayStartTime: new Date(beforeDelay).toISOString(),
        delayEndTime: new Date(afterDelay).toISOString(),
        readyToProcess: new Date().toISOString(),
        timeSinceFunctionStart: afterDelay - functionStartTime,
      })
      
      if (Math.abs(actualDelay - delayMs) > 1000) {
        console.warn(`[Batch Processing] ⚠️ WARNING: Delay no se respetó correctamente`, {
          expected: delayMs,
          actual: actualDelay,
          difference: actualDelay - delayMs,
        })
      }
    } else {
      console.log(`[Batch Processing] ⏭️  Saltando delay para primer lote (${batchIndex})`)
    }
    
    console.log(`[Batch Processing] 🚀 INICIANDO PROCESAMIENTO del lote ${batchIndex}/${totalBatches}`, {
      batchIndex,
      totalBatches,
      batchLength: batch.length,
      processStartTime: new Date().toISOString(),
      timeSinceFunctionStart: Date.now() - functionStartTime,
    })
    
    // Procesar el lote
    const processStartTime = Date.now()
    const batchResults = await processor(batch, batchIndex, totalBatches)
    const processEndTime = Date.now()
    const processDuration = processEndTime - processStartTime
    
    results.push(...batchResults)
    
    console.log(`[Batch Processing] ✅ LOTE ${batchIndex} COMPLETADO`, {
      batchIndex,
      totalBatches,
      batchLength: batch.length,
      resultsCount: batchResults.length,
      processDurationMs: processDuration,
      processDurationMinutes: Math.round(processDuration / (60 * 1000) * 10) / 10,
      processStartTime: new Date(processStartTime).toISOString(),
      processEndTime: new Date(processEndTime).toISOString(),
      totalResultsSoFar: results.length,
      timeSinceFunctionStart: processEndTime - functionStartTime,
    })
    
    console.log(`[Batch Processing] === FIN ITERACIÓN ${batchIndex}/${totalBatches} ===`, {
      batchIndex,
      totalBatches,
      loopDuration: Date.now() - loopStartTime,
      timeSinceFunctionStart: Date.now() - functionStartTime,
    })
  }
  
  const totalDuration = Date.now() - functionStartTime
  console.log(`[Batch Processing] 🎉 FINALIZADO - processInLargeBatchesWithDelay`, {
    totalItems: items.length,
    totalBatches,
    totalResults: results.length,
    totalDurationMs: totalDuration,
    totalDurationMinutes: Math.round(totalDuration / (60 * 1000) * 10) / 10,
    startTime: new Date(functionStartTime).toISOString(),
    endTime: new Date().toISOString(),
  })
  
  return results
}

/**
 * Calcula el progreso de un job (0-100)
 */
export const calculateProgress = (processedItems: number, totalItems: number): number => {
  return totalItems > 0 ? Math.round((processedItems / totalItems) * 100) : 0
}

/**
 * Calcula el tiempo estimado restante para un job
 */
export const calculateEstimatedRemaining = (
  status: string,
  startTime: number,
  _endTime: number | undefined, // Prefijo _ indica que no se usa pero se mantiene para compatibilidad
  processedItems: number,
  totalItems: number
): number => {
  const elapsed = Date.now() - startTime
  
  if (status === 'completed') {
    return 0
  }
  
  if (elapsed > 0 && processedItems > 0) {
    const estimatedTotal = (elapsed / processedItems) * totalItems
    const estimatedRemaining = estimatedTotal - elapsed
    return estimatedRemaining > 0 ? estimatedRemaining : 0
  }
  
  return 0
}

/**
 * Formatea un timestamp a minutos redondeados
 */
export const formatMinutes = (ms: number): number => {
  return Math.round(ms / (60 * 1000) * 10) / 10
}
