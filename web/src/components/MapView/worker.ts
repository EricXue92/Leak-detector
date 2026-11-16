import { setWorkerUrl } from 'maplibre-gl'
// MapLibre 6 loads its worker as a separate ES module. Let Vite bundle it and hand
// MapLibre the resulting URL, so it works the same in dev and in production builds.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

setWorkerUrl(workerUrl)
