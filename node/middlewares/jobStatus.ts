/**
 * Middleware para consultar el estado de un job
 */

import { formatJobInfo } from '../utils/jobFormatters'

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

    ctx.body = formatJobInfo(job)
    ctx.status = 200
  } catch (error) {
    const err = error as any
    console.error('Error consultando estado del job:', err)
    ctx.status = 500
    ctx.body = { error: 'Error consultando estado del job', message: err?.message }
  }
}
