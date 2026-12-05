import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function appBrandingPlugin(isStaging: boolean): Plugin {
  const outDir = path.resolve(import.meta.dirname, './dist-pages')
  const appName = isStaging ? 'Numi Staging' : 'Numi'

  return {
    name: 'numi-app-branding',
    transformIndexHtml(html) {
      if (!isStaging) return html
      return html
        .replace('<title>Numi</title>', `<title>${appName}</title>`)
        .replace(
          '<meta name="apple-mobile-web-app-title" content="Numi" />',
          `<meta name="apple-mobile-web-app-title" content="${appName}" />`
        )
    },
    closeBundle() {
      if (!isStaging) return
      const manifestPath = path.join(outDir, 'manifest.webmanifest')
      if (!fs.existsSync(manifestPath)) return
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
      manifest.name = appName
      manifest.short_name = appName
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    }
  }
}

export default defineConfig(({ mode }) => {
  const isStaging = process.env.NUMI_APP_ENV === 'staging' || mode === 'staging'
  return {
    plugins: [react(), tailwindcss(), appBrandingPlugin(isStaging)],
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') }
    },
    build: {
      outDir: 'dist-pages',
      emptyOutDir: true
    }
  }
})
