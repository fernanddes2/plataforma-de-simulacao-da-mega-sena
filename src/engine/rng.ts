/** Geradores pseudoaleatórios e amostragem sem viés. */

export type RngKind = 'pcg32' | 'mulberry32' | 'csprng';

export interface Rng {
  readonly kind: RngKind;
  /** Inteiro uniforme de 32 bits sem sinal. */
  next(): number;
}

/**
 * PCG32 (XSH-RR 64/32), O'Neill 2014. O estado de 64 bits é mantido em dois
 * limbs de 32 bits; a saída é idêntica à da implementação de referência em C.
 */
class Pcg32 implements Rng {
  readonly kind = 'pcg32' as const;
  private hi = 0;
  private lo = 0;
  private readonly incHi: number;
  private readonly incLo: number;

  constructor(seed: number, stream: number) {
    const s = splitSeed(seed);
    this.incHi = (Math.floor(stream / 0x80000000) >>> 0);
    this.incLo = ((stream << 1) | 1) >>> 0;
    this.step();
    const lo = this.lo + s.lo;
    this.lo = lo >>> 0;
    this.hi = (this.hi + s.hi + (lo > 0xffffffff ? 1 : 0)) >>> 0;
    this.step();
  }

  private step(): void {
    // estado = estado * 6364136223846793005 + inc (mod 2^64)
    const MH = 0x5851f42d;
    const ML = 0x4c957f2d;
    const a = this.lo;
    const a0 = a & 0xffff;
    const a1 = a >>> 16;
    const b0 = ML & 0xffff;
    const b1 = ML >>> 16;
    const p00 = a0 * b0;
    const p01 = a0 * b1;
    const p10 = a1 * b0;
    const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
    const lo = (((mid & 0xffff) << 16) | (p00 & 0xffff)) >>> 0;
    const carry = a1 * b1 + (p01 >>> 16) + (p10 >>> 16) + (mid >>> 16);
    const hi = (carry + Math.imul(this.hi, ML) + Math.imul(a, MH)) >>> 0;
    const sum = lo + this.incLo;
    this.lo = sum >>> 0;
    this.hi = (hi + this.incHi + (sum > 0xffffffff ? 1 : 0)) >>> 0;
  }

  next(): number {
    const { hi, lo } = this;
    this.step();
    // xorshifted = ((estado >> 18) ^ estado) >> 27 ; rot = estado >> 59
    const sHi = (hi >>> 18) ^ hi;
    const sLo = ((lo >>> 18) | (hi << 14)) ^ lo;
    const x = ((sLo >>> 27) | (sHi << 5)) >>> 0;
    const rot = hi >>> 27;
    return ((x >>> rot) | (x << (-rot & 31))) >>> 0;
  }
}

class Mulberry32 implements Rng {
  readonly kind = 'mulberry32' as const;
  private a: number;
  constructor(seed: number) {
    this.a = seed >>> 0;
  }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }
}

/** Entropia criptográfica do navegador, consumida em blocos de 64 KiB. */
class Csprng implements Rng {
  readonly kind = 'csprng' as const;
  private readonly buf = new Uint32Array(16384);
  private i = this.buf.length;
  next(): number {
    if (this.i === this.buf.length) {
      crypto.getRandomValues(this.buf);
      this.i = 0;
    }
    return this.buf[this.i++];
  }
}

function splitSeed(seed: number): { hi: number; lo: number } {
  const s = Math.abs(Math.floor(seed));
  return { hi: Math.floor(s / 0x100000000) >>> 0, lo: s >>> 0 };
}

export function createRng(kind: RngKind, seed: number, stream = 54): Rng {
  if (kind === 'csprng') return new Csprng();
  if (kind === 'mulberry32') return new Mulberry32((seed ^ Math.imul(stream - 54, 0x9e3779b9)) >>> 0);
  return new Pcg32(seed, stream);
}

/** Inteiro uniforme em [0, n), com rejeição para eliminar o viés do módulo. */
export function below(rng: Rng, n: number): number {
  const limit = 0x100000000 - (0x100000000 % n);
  let x = rng.next();
  while (x >= limit) x = rng.next();
  return x % n;
}

export function uniform(rng: Rng): number {
  return rng.next() / 0x100000000;
}

/**
 * Sorteador k-de-n por Fisher-Yates parcial. O vetor permanece uma permutação
 * entre chamadas, então cada extração é uniforme sem reinicialização.
 */
export function createSampler(rng: Rng, universe: readonly number[]): (k: number, out: number[]) => void {
  const a = universe.slice();
  const n = a.length;
  return (k, out) => {
    for (let i = 0; i < k; i++) {
      const j = i + below(rng, n - i);
      const t = a[j];
      a[j] = a[i];
      a[i] = t;
      out[i] = t;
    }
  };
}
