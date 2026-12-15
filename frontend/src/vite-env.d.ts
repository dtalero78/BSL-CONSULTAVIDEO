/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  readonly VITE_UTILIDADES_URL?: string
  readonly VITE_BSL_PLATAFORMA_URL?: string
  /** Asistente médico (ASISTENTE-MEDICO-BSL): de ahí se carga la pupilometría. Solo para probar local. */
  readonly VITE_ASISTENTE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
