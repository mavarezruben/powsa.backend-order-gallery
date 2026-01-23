/**
 * Funciones helper para formatear jobs y batches para respuestas de API
 */

import type { JobStatus, BatchStatus } from './jobManager'
import { calculateProgress, calculateEstimatedRemaining, formatMinutes } from './helpers'

/**
 * Formatea información de un batch para la respuesta de la API
 */
export const formatBatchInfo = (batch: BatchStatus) => ({
  batchNumber: batch.batchNumber,
  status: batch.status,
  itemsCount: batch.itemsCount,
  processedItems: batch.processedItems,
  startTime: batch.startTime,
  startTimeFormatted: new Date(batch.startTime).toISOString(),
  endTime: batch.endTime,
  endTimeFormatted: batch.endTime ? new Date(batch.endTime).toISOString() : null,
  durationMs: batch.durationMs,
  durationMinutes: batch.durationMs ? formatMinutes(batch.durationMs) : null,
  error: batch.error,
})

/**
 * Formatea información de un job para la respuesta de la API
 */
export const formatJobInfo = (job: JobStatus) => {
  const progress = calculateProgress(job.processedItems, job.totalItems)
  const elapsed = Date.now() - job.startTime
  const estimatedRemaining = calculateEstimatedRemaining(
    job.status,
    job.startTime,
    job.endTime,
    job.processedItems,
    job.totalItems
  )

  return {
    jobId: job.jobId,
    status: job.status,
    progress,
    totalItems: job.totalItems,
    processedItems: job.processedItems,
    currentBatch: job.currentBatch,
    totalBatches: job.totalBatches,
    startTime: job.startTime,
    startTimeFormatted: new Date(job.startTime).toISOString(),
    endTime: job.endTime,
    endTimeFormatted: job.endTime ? new Date(job.endTime).toISOString() : null,
    elapsedMs: elapsed,
    elapsedMinutes: formatMinutes(elapsed),
    estimatedRemainingMs: estimatedRemaining,
    estimatedRemainingMinutes: estimatedRemaining > 0 ? formatMinutes(estimatedRemaining) : 0,
    metadata: job.metadata,
    batches: job.batches?.map(formatBatchInfo) || [],
    items: job.status === 'completed' ? job.items : undefined,
    error: job.error,
  }
}
