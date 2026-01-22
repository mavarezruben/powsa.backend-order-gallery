/**
 * Middleware para consultar el estado de un job
 */

export async function getJobStatus(ctx: Context) {
  try {
    const { jobId } = ctx.vtex.route.params

    if (!jobId || typeof jobId !== 'string') {
      ctx.status = 400
      ctx.body = { error: 'jobId es requerido' }
      return
    }

    // Obtener job de VBase
    console.log(`[JobStatus] Requesting job status`, {
      jobId,
      timestamp: new Date().toISOString(),
    })
    const job = await ctx.clients.vbase.getJob(jobId)

    if (!job) {
      ctx.status = 404
      ctx.body = { error: 'Job no encontrado', jobId }
      return
    }

    // Calcular progreso
    const progress = job.totalItems > 0 
      ? Math.round((job.processedItems / job.totalItems) * 100) 
      : 0

    // Calcular tiempo estimado restante
    const elapsed = Date.now() - job.startTime
    const estimatedTotal = job.status === 'completed' 
      ? (job.endTime || Date.now()) - job.startTime
      : elapsed > 0 && job.processedItems > 0
        ? (elapsed / job.processedItems) * job.totalItems 
        : 0
    const estimatedRemaining = estimatedTotal - elapsed

    // Formatear información de batches para el admin
    const batchesInfo = job.batches?.map((batch) => ({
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
    })) || []

    ctx.body = {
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
      elapsedMs: Date.now() - job.startTime,
      elapsedMinutes: Math.round((Date.now() - job.startTime) / (60 * 1000) * 10) / 10,
      estimatedRemainingMs: estimatedRemaining > 0 ? estimatedRemaining : 0,
      estimatedRemainingMinutes: estimatedRemaining > 0 
        ? Math.round(estimatedRemaining / (60 * 1000) * 10) / 10 
        : 0,
      metadata: job.metadata,
      batches: batchesInfo, // Información detallada de cada lote
      items: job.status === 'completed' ? job.items : undefined,
      error: job.error,
    }

    ctx.status = 200
  } catch (error) {
    const err = error as any
    console.error('Error consultando estado del job:', err)
    ctx.status = 500
    ctx.body = { error: 'Error consultando estado del job', message: err?.message }
  }
}
