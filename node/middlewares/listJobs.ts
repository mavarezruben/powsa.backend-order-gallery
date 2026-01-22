/**
 * Middleware para listar jobs con filtros opcionales
 */

import type { JobStatus, BatchStatus } from '../utils/jobManager'

export async function listJobs(ctx: Context) {
  try {
    // Obtener query params
    const category = ctx.query.category as string | undefined
    const statusFilter = ctx.query.status as 'active' | 'completed' | undefined
    const limit = ctx.query.limit ? parseInt(ctx.query.limit as string, 10) : undefined

    console.log(`[ListJobs] Requesting jobs list`, {
      category,
      statusFilter,
      limit,
      timestamp: new Date().toISOString(),
    })

    // Obtener jobs de VBase
    let jobs = await ctx.clients.vbase.listJobs(category, statusFilter)

    // Aplicar límite si se especifica
    if (limit && limit > 0) {
      jobs = jobs.slice(0, limit)
    }

    // Formatear respuesta
    const formattedJobs = jobs.map((job: JobStatus) => {
      const progress = job.totalItems > 0
        ? Math.round((job.processedItems / job.totalItems) * 100)
        : 0

      const elapsed = Date.now() - job.startTime
      const estimatedTotal =
        job.status === 'completed'
          ? (job.endTime || Date.now()) - job.startTime
          : elapsed > 0 && job.processedItems > 0
            ? (elapsed / job.processedItems) * job.totalItems
            : 0
      const estimatedRemaining = estimatedTotal - elapsed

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
        estimatedRemainingMs: estimatedRemaining > 0 ? estimatedRemaining : 0,
        metadata: job.metadata,
        batches: job.batches?.map((batch: BatchStatus) => ({
          batchNumber: batch.batchNumber,
          status: batch.status,
          itemsCount: batch.itemsCount,
          processedItems: batch.processedItems,
          startTime: batch.startTime,
          startTimeFormatted: new Date(batch.startTime).toISOString(),
          endTime: batch.endTime,
          endTimeFormatted: batch.endTime ? new Date(batch.endTime).toISOString() : null,
          durationMs: batch.durationMs,
          durationMinutes: batch.durationMs
            ? Math.round(batch.durationMs / (60 * 1000) * 10) / 10
            : null,
          error: batch.error,
        })) || [],
        error: job.error,
      }
    })

    ctx.body = {
      jobs: formattedJobs,
      total: formattedJobs.length,
      filters: {
        category: category || null,
        status: statusFilter || null,
        limit: limit || null,
      },
    }
    ctx.status = 200

    console.log(`[ListJobs] Jobs list returned`, {
      total: formattedJobs.length,
      category,
      statusFilter,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    const err = error as any
    console.error(`[ListJobs] Error listing jobs:`, err)

    ctx.status = 500
    ctx.body = {
      error: 'Error al listar jobs',
      message: err?.message || 'Unknown error',
    }
  }
}
