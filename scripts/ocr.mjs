// Copia el lector de tickets a public/ocr para que funcione desde el propio sitio, sin servicios de terceros.
import { copyFileSync, mkdirSync } from 'node:fs'
const m = new URL('../node_modules/', import.meta.url), d = new URL('../public/ocr/', import.meta.url)
mkdirSync(d, { recursive: true })
for (const v of ['', '-simd', '-relaxedsimd']) for (const x of ['.js', '.wasm', '.wasm.js']) copyFileSync(new URL(`tesseract.js-core/tesseract-core${v}-lstm${x}`, m), new URL(`tesseract-core${v}-lstm${x}`, d))
copyFileSync(new URL('tesseract.js/dist/worker.min.js', m), new URL('worker.min.js', d))
copyFileSync(new URL('@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz', m), new URL('spa.traineddata.gz', d))
