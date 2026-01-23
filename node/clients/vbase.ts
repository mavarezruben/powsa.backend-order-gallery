import type { InstanceOptions, IOContext } from '@vtex/api'
import { VBase } from '@vtex/api'
import type { JobStatus } from '../utils/jobManager'
import { calculateProgress } from '../utils/helpers'

export default class VBaseClient extends VBase {
  constructor(context: IOContext, options?: InstanceOptions) {
    super(context, options)
  }

  // Bucket para almacenar jobs
  private readonly BUCKET = 'order-gallery-jobs'
  // Archivo índice que contiene la lista de todos los jobIds
  private readonly INDEX_FILE = 'jobs-index'

  /**
   * Obtiene el índice de jobs
   */
  private async getJobsIndex(): Promise<string[]> {
    try {
      const index = (await this.getJSON(this.BUCKET, this.INDEX_FILE, true)) as string[] | null
      return index || []
    } catch (error) {
      // Si el archivo no existe, retornar array vacío
      return []
    }
  }

  /**
   * Actualiza el índice de jobs agregando un jobId si no existe
   */
  private async updateJobsIndex(jobId: string): Promise<void> {
    try {
      const index = await this.getJobsIndex()
      if (!index.includes(jobId)) {
        index.push(jobId)
        await this.saveJSON(this.BUCKET, this.INDEX_FILE, index)
        console.log(`[VBase] Index updated`, {
          jobId,
          totalJobsInIndex: index.length,
        })
      }
    } catch (error) {
      console.warn(`[VBase] Failed to update index`, {
        jobId,
        error: (error as any)?.message,
      })
      // No lanzar error, el job se guardó correctamente
    }
  }

  /**
   * Elimina un jobId del índice
   */
  private async removeFromIndex(jobId: string): Promise<void> {
    try {
      const index = await this.getJobsIndex()
      const filteredIndex = index.filter((id) => id !== jobId)
      if (filteredIndex.length !== index.length) {
        await this.saveJSON(this.BUCKET, this.INDEX_FILE, filteredIndex)
        console.log(`[VBase] Removed from index`, {
          jobId,
          remainingJobs: filteredIndex.length,
        })
      }
    } catch (error) {
      console.warn(`[VBase] Failed to remove from index`, {
        jobId,
        error: (error as any)?.message,
      })
    }
  }

  /**
   * Elimina todos los jobs de una categoría específica
   * Solo elimina jobs completados o fallidos, no los que están en proceso
   */
  public async deleteJobsByCategory(category: string, excludeJobId?: string): Promise<number> {
    const timestamp = new Date().toISOString()
    console.log(`[VBase] DELETE jobs by category`, {
      timestamp,
      category,
      excludeJobId,
      bucket: this.BUCKET,
    })

    try {
      // Obtener todos los jobs de la categoría (solo completados o fallidos)
      const jobs = await this.listJobs(category, 'completed')
      let deletedCount = 0

      // Eliminar cada job (excluyendo el jobId actual si se especifica)
      for (const job of jobs) {
        // No eliminar el job actual si se especifica
        if (excludeJobId && job.jobId === excludeJobId) {
          console.log(`[VBase] Skipping current job ${job.jobId}`)
          continue
        }

        // Solo eliminar jobs completados o fallidos, no los que están procesando
        if (job.status === 'completed' || job.status === 'failed') {
          try {
            await this.deleteJob(job.jobId)
            deletedCount++
            console.log(`[VBase] Deleted job for category ${category}`, {
              jobId: job.jobId,
              status: job.status,
              deletedCount,
            })
          } catch (error) {
            console.warn(`[VBase] Failed to delete job ${job.jobId}`, {
              error: (error as any)?.message,
            })
          }
        } else {
          console.log(`[VBase] Skipping job ${job.jobId} with status ${job.status}`)
        }
      }

      console.log(`[VBase] DELETE jobs by category completed`, {
        timestamp: new Date().toISOString(),
        category,
        deletedCount,
        totalFound: jobs.length,
      })

      return deletedCount
    } catch (error) {
      console.error(`[VBase] DELETE jobs by category error`, {
        timestamp: new Date().toISOString(),
        category,
        error: (error as any)?.message,
      })
      throw error
    }
  }

  /**
   * Guarda el estado de un job
   */
  public async saveJob(jobId: string, jobData: any): Promise<void> {
    const timestamp = new Date().toISOString()
    const progress = calculateProgress(jobData.processedItems, jobData.totalItems)

    console.log(`[VBase] SAVE job`, {
      timestamp,
      jobId,
      bucket: this.BUCKET,
      status: jobData.status,
      progress: `${progress}%`,
      processedItems: jobData.processedItems,
      totalItems: jobData.totalItems,
      currentBatch: jobData.currentBatch,
      totalBatches: jobData.totalBatches,
    })

    await this.saveJSON(this.BUCKET, jobId, jobData)

    // Actualizar índice (solo si es un job nuevo, no en cada actualización)
    // Podríamos optimizar esto verificando si el job ya existe, pero por simplicidad
    // lo hacemos siempre (es rápido y no afecta mucho el performance)
    await this.updateJobsIndex(jobId)

    console.log(`[VBase] SAVE job completed`, {
      timestamp: new Date().toISOString(),
      jobId,
    })
  }

  /**
   * Obtiene el estado de un job
   */
  public async getJob(jobId: string): Promise<JobStatus | null> {
    const timestamp = new Date().toISOString()
    console.log(`[VBase] GET job`, {
      timestamp,
      jobId,
      bucket: this.BUCKET,
    })

    try {
      const job = (await this.getJSON(this.BUCKET, jobId, true)) as JobStatus | null
      const readTimestamp = new Date().toISOString()

      if (job) {
        const progress = calculateProgress(job.processedItems, job.totalItems)

        console.log(`[VBase] GET job success`, {
          timestamp: readTimestamp,
          jobId,
          status: job.status,
          progress: `${progress}%`,
          processedItems: job.processedItems,
          totalItems: job.totalItems,
          currentBatch: job.currentBatch,
          totalBatches: job.totalBatches,
          elapsedMs: job.startTime ? Date.now() - job.startTime : 0,
        })
      } else {
        console.log(`[VBase] GET job not found`, {
          timestamp: readTimestamp,
          jobId,
        })
      }

      return job
    } catch (error) {
      console.error(`[VBase] GET job error`, {
        timestamp: new Date().toISOString(),
        jobId,
        error: (error as any)?.message,
      })
      return null
    }
  }

  /**
   * Elimina un job (cleanup)
   */
  public async deleteJob(jobId: string): Promise<void> {
    const timestamp = new Date().toISOString()
    console.log(`[VBase] DELETE job`, {
      timestamp,
      jobId,
      bucket: this.BUCKET,
    })

    try {
      await this.deleteFile(this.BUCKET, jobId)
      await this.removeFromIndex(jobId)
      console.log(`[VBase] DELETE job success`, {
        timestamp: new Date().toISOString(),
        jobId,
      })
    } catch (error) {
      console.error(`[VBase] DELETE job error`, {
        timestamp: new Date().toISOString(),
        jobId,
        error: (error as any)?.message,
      })
      // Re-lanzar el error para que se pueda manejar arriba
      throw error
    }
  }

  /**
   * Lista todos los jobs del bucket, opcionalmente filtrados por category y status
   */
  public async listJobs(category?: string, statusFilter?: 'active' | 'completed'): Promise<JobStatus[]> {
    const timestamp = new Date().toISOString()
    console.log(`[VBase] LIST jobs`, {
      timestamp,
      bucket: this.BUCKET,
      categoryFilter: category,
      statusFilter,
    })

    try {
      // Obtener índice de jobs
      const jobIds = await this.getJobsIndex()
      console.log(`[VBase] LIST index found`, {
        timestamp: new Date().toISOString(),
        totalJobsInIndex: jobIds.length,
      })

      // Cargar cada job
      const jobsPromises = jobIds.map(async (jobId: string) => {
        try {
          return await this.getJob(jobId)
        } catch (error) {
          console.warn(`[VBase] Failed to load job ${jobId}`, {
            error: (error as any)?.message,
          })
          return null
        }
      })

      const jobs = (await Promise.all(jobsPromises)).filter(
        (job: JobStatus | null): job is JobStatus => job !== null
      )

      // Filtrar por category si se especifica
      let filteredJobs: JobStatus[] = jobs
      if (category) {
        filteredJobs = filteredJobs.filter(
          (job: JobStatus) => job.metadata?.category === category
        )
        console.log(`[VBase] Filtered by category`, {
          category,
          beforeFilter: jobs.length,
          afterFilter: filteredJobs.length,
        })
      }

      // Filtrar por status si se especifica
      if (statusFilter === 'active') {
        filteredJobs = filteredJobs.filter(
          (job: JobStatus) => job.status === 'pending' || job.status === 'processing'
        )
      } else if (statusFilter === 'completed') {
        filteredJobs = filteredJobs.filter(
          (job: JobStatus) => job.status === 'completed' || job.status === 'failed'
        )
      }

      // Ordenar por fecha más reciente primero
      filteredJobs.sort((a: JobStatus, b: JobStatus) => b.startTime - a.startTime)

      console.log(`[VBase] LIST jobs success`, {
        timestamp: new Date().toISOString(),
        totalJobs: filteredJobs.length,
        categoryFilter: category,
        statusFilter,
      })

      return filteredJobs
    } catch (error) {
      console.error(`[VBase] LIST jobs error`, {
        timestamp: new Date().toISOString(),
        error: (error as any)?.message,
      })
      throw error
    }
  }
}
