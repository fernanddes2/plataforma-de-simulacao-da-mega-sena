/** Combinatória, distribuições exatas e inferência estatística. */

export const N = 60;
export const K = 6;

const chooseMemo = new Map<number, number>();
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  const key = n * 1000 + kk;
  const hit = chooseMemo.get(key);
  if (hit !== undefined) return hit;
  let r = 1;
  for (let i = 1; i <= kk; i++) r = (r * (n - kk + i)) / i;
  r = Math.round(r);
  chooseMemo.set(key, r);
  return r;
}

export const TOTAL = choose(N, K); // 50.063.860

export const popcnt = (x: number): number => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

/** Máscara de 60 bits em dois inteiros de 30: lo = 1..30, hi = 31..60. */
export const maskLo = (nums: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < nums.length; i++) if (nums[i] <= 30) m |= 1 << (nums[i] - 1);
  return m;
};
export const maskHi = (nums: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < nums.length; i++) if (nums[i] > 30) m |= 1 << (nums[i] - 31);
  return m;
};

/** P(exatamente h acertos) para uma aposta com `size` dezenas marcadas. */
export const pHits = (h: number, size = K): number => (choose(size, h) * choose(N - size, K - h)) / TOTAL;

/** Prêmios que uma aposta de `size` dezenas recebe ao acertar h: [senas, quinas, quadras]. */
export function prizeMultiplicity(h: number, size: number): [number, number, number] {
  const at = (t: number): number => choose(h, t) * choose(size - h, K - t);
  return [at(6), at(5), at(4)];
}

/** Distribuição exata da soma das 6 dezenas (programação dinâmica). Índice = soma. */
export function exactSumDistribution(): Float64Array {
  const maxSum = 345;
  const dp = Array.from({ length: K + 1 }, () => new Float64Array(maxSum + 1));
  dp[0][0] = 1;
  for (let n = 1; n <= N; n++)
    for (let k = K; k >= 1; k--) for (let s = maxSum; s >= n; s--) dp[k][s] += dp[k - 1][s - n];
  return dp[K].map((c) => c / TOTAL);
}

export const sumMean = (size: number): number => (size * (N + 1)) / 2;
export const sumSd = (size: number): number => Math.sqrt((size * (N - size) * (N + 1)) / 12);

export const mean = (a: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};
export const sd = (a: ArrayLike<number>): number => {
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
  return a.length > 1 ? Math.sqrt(s / (a.length - 1)) : 0;
};
export function median(a: readonly number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function correlation(a: readonly number[], b: readonly number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/** Intervalo de Wilson para uma proporção. */
export function wilson(x: number, n: number, z = 1.959964): [number, number] {
  if (!n) return [0, 1];
  const p = x / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}

function logGamma(x: number): number {
  const c = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const y = x - 1;
  let a = 0.99999999999980993;
  for (let i = 0; i < c.length; i++) a += c[i] / (y + i + 1);
  const t = y + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Cauda superior da qui-quadrado: P(X >= x) com `df` graus de liberdade. */
export function chiSquareSf(x: number, df: number): number {
  if (x <= 0) return 1;
  const a = df / 2;
  const z = x / 2;
  const front = Math.exp(-z + a * Math.log(z) - logGamma(a));
  if (z < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 2000; n++) {
      term *= z / (a + n);
      sum += term;
      if (term < sum * 1e-14) break;
    }
    return Math.min(1, Math.max(0, 1 - front * sum));
  }
  let b = z + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / (an * d + b);
    c = b + an / c;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.min(1, Math.max(0, front * h));
}

/**
 * Teste de uniformidade das 60 dezenas. Como as 6 saem sem reposição, as
 * contagens têm correlação negativa; o fator 59/54 restaura a referência χ²(59).
 */
export function frequencyChiSquare(freq: ArrayLike<number>, draws: number): { stat: number; p: number } {
  const e = (draws * K) / N;
  let s = 0;
  for (let n = 1; n <= N; n++) s += (freq[n] - e) ** 2 / e;
  const stat = e ? (s * 59) / 54 : 0;
  return { stat, p: chiSquareSf(stat, 59) };
}

/** Resolve A·x = b (A simétrica definida positiva) por Cholesky. */
export function solveSpd(A: number[][], b: number[]): number[] {
  const n = b.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/** Enumera as combinações de k índices em [0, n) como máscaras de bits (n <= 30). */
export function combinationMasks(n: number, k: number): Int32Array {
  const out = new Int32Array(choose(n, k));
  const idx = Array.from({ length: k }, (_, i) => i);
  for (let c = 0; c < out.length; c++) {
    let m = 0;
    for (const i of idx) m |= 1 << i;
    out[c] = m;
    let p = k - 1;
    while (p >= 0 && idx[p] === n - k + p) p--;
    if (p < 0) break;
    idx[p]++;
    for (let q = p + 1; q < k; q++) idx[q] = idx[q - 1] + 1;
  }
  return out;
}
