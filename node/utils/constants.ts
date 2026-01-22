/**
 * Constantes de configuración del servicio
 */

// Límites y validaciones
export const MAX_ITEMS_PER_REQUEST = 3
export const LARGE_BATCH_SIZE = 3 // Tamaño de lote para procesamiento de grandes volúmenes (ajustado para pruebas)
export const BATCH_SIZE = 3 // Items procesados en paralelo por batch (concurrencia interna)
export const MAX_PREVIEW_LENGTH = 4000 // Longitud máxima para previews en logs
export const DEFAULT_SCORING = 0

// Delays para procesamiento de lotes grandes
export const DELAY_BETWEEN_LARGE_BATCHES_MS = 5 * 60 * 1000 // 5 minutos en milisegundos

// Timeouts (en milisegundos)
export const TIMEOUT_MS = 300000 // 300 segundos (alineado con service.json)

// Cache
export const CACHE_MAX_SIZE = 5000
export const CACHE_TTL = 1000 // segundos

// Logging
export const LOG_LEVEL = process.env.LOG_LEVEL || 'info'
export const DEBUG_MODE = process.env.NODE_ENV === 'development' || process.env.DEBUG === 'true'

// Validación de scoring
export const MIN_SCORING = 0
export const MAX_SCORING = 1
