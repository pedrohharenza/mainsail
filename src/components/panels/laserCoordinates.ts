// Laser sessions start in machine coordinates. Selecting an origin never moves XY.
export class LaserCoordinates {
    private absolute = true
    private temporary = [0, 0]
    private offsetKnown = [true, true]
    private known = [false, false]
    selected = false

    constructor(readonly origin: number[] = [0, 0]) {}

    get positionKnown() {
        return this.known[0] && this.known[1]
    }

    apply(command: string, args: Record<string, number>, x: number, y: number) {
        switch (command) {
            case 'G90':
            case 'G91':
                this.absolute = command === 'G90'
                break
            case 'G54':
                this.selected = true
                break
            case 'G92':
                for (const [i, axis] of ['X', 'Y'].entries()) {
                    if (!(axis in args)) continue
                    this.temporary[i] = (i ? y : x) - (this.selected ? this.origin[i] : 0) - args[axis]
                    this.offsetKnown[i] = this.known[i]
                }
                break
            case 'G92.1':
                this.temporary = [0, 0]
                this.offsetKnown = [true, true]
                break
            default:
                return false
        }
        return true
    }

    target(i: number, current: number, value?: number) {
        if (value === undefined) return current
        if (!this.absolute) return current + value
        this.known[i] = this.offsetKnown[i]
        return (this.selected ? this.origin[i] : 0) + this.temporary[i] + value
    }
}
