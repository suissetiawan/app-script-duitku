/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_TRANSPORT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
