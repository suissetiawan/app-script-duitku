import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Inlines the brand mascot into the splash, so it is painted without waiting for JS or a request. */
function splashMascotPlugin(): Plugin {
  const file = path.resolve(import.meta.dirname, '../docs/brand/numi-mascot.svg')
  return {
    name: 'numi-splash-mascot',
    transformIndexHtml(html) {
      const svg = fs.readFileSync(file, 'utf8').replace(/<title>.*?<\/title>/, '').replace('<svg ', '<svg aria-hidden="true" ')
      return html.replace('<!-- numi-mascot -->', () => svg.trim())
    }
  }
}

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
    plugins: [react(), tailwindcss(), splashMascotPlugin(), appBrandingPlugin(isStaging)],
    // Release label from scripts/deploy-pages.sh ("v1.7.0 (99a2af8)" or "staging main@sha").
    define: { __APP_VERSION__: JSON.stringify(process.env.NUMI_APP_VERSION || 'dev') },
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') }
    },
    build: {
      outDir: 'dist-pages',
      emptyOutDir: true
    }
  }
})
