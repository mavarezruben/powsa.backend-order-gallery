/**
 * Middleware para listar jobs con filtros opcionales
 */

import type { JobStatus } from '../utils/jobManager'
import { formatJobInfo } from '../utils/jobFormatters'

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
    const formattedJobs = jobs.map((job: JobStatus) => formatJobInfo(job))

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
