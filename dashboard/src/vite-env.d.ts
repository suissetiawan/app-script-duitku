/// <reference types="vite/client" />

declare const __APP_VERSION__: string

interface ImportMetaEnv {
  readonly VITE_API_TRANSPORT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
