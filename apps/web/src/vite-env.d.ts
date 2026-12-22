/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URLs `/exec` de los 3 Web Apps (variables del repositorio en GitHub Actions o `.env.local`, nunca en el código). */
  readonly VITE_API_CORE_URL?: string;
  readonly VITE_API_LIBRO_URL?: string;
  readonly VITE_API_MATERIAL_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
