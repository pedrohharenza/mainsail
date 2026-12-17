import { parseLaserPath, type LaserLimits } from './laserPath'

self.onmessage = async ({ data }: MessageEvent<{ file: Blob; origin?: number[]; limits?: LaserLimits }>) => {
    try {
        const text = await data.file.text()
        self.postMessage(
            data.limits ? parseLaserPath(text, data.origin ?? [0, 0], data.limits) : parseLaserPath(text, data.origin)
        )
    } catch {
        self.postMessage({ error: 'ReadError' })
    }
}
