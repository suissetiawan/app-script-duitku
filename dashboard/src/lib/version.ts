/** Release label baked in at build time (see scripts/deploy-pages.sh). */
export function versionLabel(raw: string): string {
  const label = raw.trim()
  if (!label || label === 'dev') return 'dev'
  // "v1.7.0 (99a2af8)" -> "v1.7.0"; staging labels ("staging main@sha") stay as they are.
  const tag = /^(v\d+\.\d+\.\d+)\b/.exec(label)
  return tag ? tag[1] : label
}

export const APP_VERSION = versionLabel(typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev')
