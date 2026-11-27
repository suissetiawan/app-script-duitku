// Copies the single-file build into the Apps Script project as Dashboard.html.
import { copyFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(root, '../dist/index.html')
const dest = path.resolve(root, '../../apps-script/src/Dashboard.html')
copyFileSync(src, dest)
console.log(`Dashboard.html → apps-script/src (${Math.round(statSync(dest).size / 1024)} KB)`)
