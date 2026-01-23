/**
 * Job Manager - Sistema de procesamiento asíncrono
 */

import {
  LARGE_BATCH_SIZE,
  DELAY_BETWEEN_LARGE_BATCHES_MS,
} from './constants'
import { processInLargeBatchesWithDelay, calculateProgress, formatMinutes } from './helpers'

// Tipos para el sistema de jobs
export interface BatchStatus {
  batchNumber: number
  startTime: number
  endTime?: number
  itemsCount: number
  processedItems: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  error?: string
  durationMs?: number
}

export interface JobStatus {
  jobId: string
  status: 'pending' | 'processing' | 'completed' | 'failed'
  totalItems: number
  processedItems: number
  currentBatch: number
  totalBatches: number
  startTime: number
  endTime?: number
  items?: any[]
  error?: string
  batches?: BatchStatus[] // Información detallada de cada lote
  metadata?: {
    category?: string
    dataEntityId?: string
    mode?: string
  }
}

/**
 * Genera un ID único para el job basado en category y timestamp
 * Formato: {category}-{timestamp}
 * Si no hay category, usa formato: job-{timestamp}
 */
export function generateJobId(category?: string): string {
  const timestamp = Date.now()
  if (category) {
    return `${category}-${timestamp}`
  }
  return `job-${timestamp}`
}

/**
 * Crea un job inicial
 */
export function createJob(
  totalItems: number,
  metadata?: { category?: string; dataEntityId?: string; mode?: string }
): JobStatus {
  const totalBatches = Math.ceil(totalItems / LARGE_BATCH_SIZE)
  const jobId = generateJobId(metadata?.category)
  return {
    jobId,
    status: 'pending',
    totalItems,
    processedItems: 0,
    currentBatch: 0,
    totalBatches,
    startTime: Date.now(),
    batches: [], // Inicializar array de batches para tracking
    metadata,
  }
}

/**
 * Procesa un job en background
 */
export async function processJobInBackground(
  ctx: Context,
  job: JobStatus,
  items: any[],
  appKey: string,
  appToken: string,
  mode: 'get' | 'update',
  processItemBatch: (
    ctx: Context,
    batch: any[],
    appKey: string,
    appToken: string,
    mode: 'get' | 'update',
    prefix: string,
    debug: boolean
  ) => Promise<any[]>
): Promise<void> {
  const prefix = `[job:${job.jobId}]`
  const debug = false

  console.log(`${prefix} ========== PROCESS JOB IN BACKGROUND STARTED ==========`, {
    jobId: job.jobId,
    totalItems: items.length,
    totalBatches: job.totalBatches,
    batchSize: LARGE_BATCH_SIZE,
    delayBetweenBatches: `${DELAY_BETWEEN_LARGE_BATCHES_MS / (60 * 1000)} minutes`,
    timestamp: new Date().toISOString(),
  })

  try {
    // Actualizar estado a processing
    const startTime = Date.now()
    job.status = 'processing'
    console.log(`${prefix} Updating job status to 'processing'`, {
      totalItems: job.totalItems,
      totalBatches: job.totalBatches,
      batchSize: LARGE_BATCH_SIZE,
      delayBetweenBatches: `${DELAY_BETWEEN_LARGE_BATCHES_MS / (60 * 1000)} minutes`,
    })
    await ctx.clients.vbase.saveJob(job.jobId, job)
    console.log(`${prefix} Job status updated to 'processing' in VBase`)

    // Inicializar array de batches para tracking detallado
    if (!job.batches) {
      job.batches = []
    }

    // Procesar en lotes grandes con delays
    const allItems = await processInLargeBatchesWithDelay(
      items,
      async (batch, batchIndex, totalBatches) => {
        const batchStartTime = Date.now()
        let batchResults: any[] = []
        
        try {
          // Asegurar que batches esté inicializado
          if (!job.batches) {
            job.batches = []
          }
          
          // Crear o actualizar estatus del lote
          const batchStatus: BatchStatus = job.batches[batchIndex - 1] || {
            batchNumber: batchIndex,
            startTime: batchStartTime,
            itemsCount: batch.length,
            processedItems: 0,
            status: 'processing',
          }

          batchStatus.startTime = batchStartTime
          batchStatus.status = 'processing'
          batchStatus.itemsCount = batch.length

          // Actualizar job
          job.currentBatch = batchIndex
          job.processedItems = Math.min(
            batchIndex * LARGE_BATCH_SIZE,
            job.totalItems
          )
          batchStatus.processedItems = job.processedItems

          // Actualizar array de batches
          job.batches[batchIndex - 1] = batchStatus

          const progress = calculateProgress(job.processedItems, job.totalItems)
          const elapsed = Date.now() - startTime

          console.log(
            `${prefix} Processing batch ${batchIndex}/${totalBatches} (${batch.length} items)`,
            {
              progress: `${progress}%`,
              processedItems: job.processedItems,
              totalItems: job.totalItems,
              elapsedMs: elapsed,
              elapsedMinutes: formatMinutes(elapsed),
              batchStartTime: new Date(batchStartTime).toISOString(),
            }
          )

          // Guardar progreso en VBase
          await ctx.clients.vbase.saveJob(job.jobId, job)

          // Procesar el batch
          try {
            batchResults = await processItemBatch(ctx, batch, appKey, appToken, mode, prefix, debug)
            batchStatus.status = 'completed'
            batchStatus.processedItems = batchResults.length
          } catch (error) {
            const err = error as any
            batchStatus.status = 'failed'
            const batchError = err?.message || 'Unknown error'
            batchStatus.error = batchError
            console.error(`${prefix} Batch ${batchIndex} failed:`, batchError)
          }

          const batchEndTime = Date.now()
          batchStatus.endTime = batchEndTime
          batchStatus.durationMs = batchEndTime - batchStartTime

          // Actualizar batch en job (asegurar que batches esté inicializado)
          if (!job.batches) {
            job.batches = []
          }
          job.batches[batchIndex - 1] = batchStatus

          const batchProcessTime = Date.now() - batchStartTime
          console.log(`${prefix} Batch ${batchIndex} ${batchStatus.status}`, {
            batchProcessTimeMs: batchProcessTime,
            batchDurationMinutes: formatMinutes(batchProcessTime),
            batchStartTime: new Date(batchStartTime).toISOString(),
            batchEndTime: new Date(batchEndTime).toISOString(),
            nextBatchDelay: batchIndex < totalBatches ? `${DELAY_BETWEEN_LARGE_BATCHES_MS / (60 * 1000)} minutes` : 'N/A',
          })

          // Guardar estado del batch en VBase
          await ctx.clients.vbase.saveJob(job.jobId, job)

          // Si no es el último batch, mostrar cuando empezará el siguiente
          if (batchIndex < totalBatches) {
            const nextBatchStart = Date.now() + DELAY_BETWEEN_LARGE_BATCHES_MS
            console.log(`${prefix} Waiting before next batch`, {
              delayMs: DELAY_BETWEEN_LARGE_BATCHES_MS,
              delayMinutes: DELAY_BETWEEN_LARGE_BATCHES_MS / (60 * 1000),
              nextBatchStart: new Date(nextBatchStart).toISOString(),
              nextBatchNumber: batchIndex + 1,
            })
          }
        } catch (error) {
          // Capturar cualquier error que pueda ocurrir fuera del try-catch interno
          const err = error as any
          console.error(`${prefix} Critical error in batch ${batchIndex} processing:`, {
            error: err?.message || 'Unknown error',
            stack: err?.stack,
            batchIndex,
            totalBatches,
          })
          
          // Asegurar que el batch se marque como failed
          if (!job.batches) {
            job.batches = []
          }
          const batchStatus: BatchStatus = job.batches[batchIndex - 1] || {
            batchNumber: batchIndex,
            startTime: batchStartTime,
            itemsCount: batch.length,
            processedItems: 0,
            status: 'failed',
            error: err?.message || 'Critical error',
          }
          batchStatus.status = 'failed'
          batchStatus.error = err?.message || 'Critical error'
          batchStatus.endTime = Date.now()
          batchStatus.durationMs = batchStatus.endTime - batchStartTime
          job.batches[batchIndex - 1] = batchStatus
          
          // Intentar guardar el estado de error
          try {
            await ctx.clients.vbase.saveJob(job.jobId, job)
          } catch (saveError) {
            console.error(`${prefix} Failed to save error state for batch ${batchIndex}:`, saveError)
          }
        }

        // Siempre retornar batchResults, incluso si está vacío por error
        return batchResults
      },
      LARGE_BATCH_SIZE,
      DELAY_BETWEEN_LARGE_BATCHES_MS
    )

    // Ordenar items por índice original
    allItems.sort((a, b) => a.index - b.index)

    // Completar job
    const totalTime = Date.now() - startTime
    job.status = 'completed'
    job.processedItems = job.totalItems
    job.currentBatch = job.totalBatches
    job.endTime = Date.now()
    job.items = allItems

    console.log(`${prefix} Job processing completed`, {
      totalTimeMs: totalTime,
      totalTimeMinutes: formatMinutes(totalTime),
      totalItems: job.totalItems,
      totalBatches: job.totalBatches,
    })

    // Guardar estado final (mantener en VBase para consulta en admin)
    await ctx.clients.vbase.saveJob(job.jobId, job)
    console.log(`${prefix} Job saved to VBase as completed (mantenido para consulta)`)
  } catch (error) {
    const err = error as any
    job.status = 'failed'
    job.endTime = Date.now()
    job.error = err?.message || 'Unknown error'

    await ctx.clients.vbase.saveJob(job.jobId, job)

    console.error(`${prefix} Job failed:`, job.error)
    throw error
  }
}
