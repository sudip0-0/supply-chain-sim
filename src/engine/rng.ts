/** Seeded Mulberry32 PRNG for reproducible stochastic scenarios. */
export interface Rng {
  next(): number
  nextInt(min: number, max: number): number
  nextGaussian(): number
  state(): number
}

function mulberry32(initial: number): Rng {
  let s = initial >>> 0
  let spare: number | null = null

  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    nextInt(min: number, max: number): number {
      if (max < min) return min
      return min + Math.floor(next() * (max - min + 1))
    },
    nextGaussian(): number {
      if (spare !== null) {
        const value = spare
        spare = null
        return value
      }
      let u = 0
      let v = 0
      while (u === 0) u = next()
      while (v === 0) v = next()
      const mag = Math.sqrt(-2 * Math.log(u))
      spare = mag * Math.cos(2 * Math.PI * v)
      return mag * Math.sin(2 * Math.PI * v)
    },
    state(): number {
      return s >>> 0
    },
  }
}

export function createRng(seed: number): Rng {
  return mulberry32(seed === 0 ? 1 : seed)
}

/** Resume a PRNG from a previously saved state(). */
export function rngFromState(state: number): Rng {
  return mulberry32(state)
}

export function sampleLeadTime(
  base: number,
  jitter: number,
  rng: Rng,
): number {
  const j = Math.max(0, Math.floor(jitter))
  if (j === 0) return Math.max(0, Math.floor(base))
  const delta = rng.nextInt(-j, j)
  return Math.max(0, Math.floor(base) + delta)
}
