import { parseLaserPath } from './laserPath'

self.onmessage = async ({ data }: MessageEvent<{ file: Blob; origin?: number[] }>) => {
    try {
        self.postMessage(parseLaserPath(await data.file.text(), data.origin))
    } catch {
        self.postMessage({ error: 'ReadError' })
    }
}
