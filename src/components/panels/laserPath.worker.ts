import { parseLaserPath } from './laserPath'

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
    try {
        self.postMessage(parseLaserPath(await data.text()))
    } catch {
        self.postMessage({ error: 'ReadError' })
    }
}
