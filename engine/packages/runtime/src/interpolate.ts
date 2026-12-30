import type { Binding, Keyform } from '@vtubify/format';

/** A binding pre-processed into a keyform grid for fast per-frame lookup. */
export interface CompiledBinding {
  binding: Binding;
  paramIndex: number[];
  /** Sorted distinct values per axis. */
  axes: number[][];
  /** grid[i0 + i1 * axes[0].length] → keyform */
  grid: Keyform[];
}

export function compileBinding(b: Binding, paramIndexOf: (id: string) => number): CompiledBinding {
  const n = b.parameterIds.length;
  const axes = Array.from({ length: n }, (_, k) =>
    [...new Set(b.keyforms.map((kf) => kf.values[k]))].sort((a, c) => a - c),
  );
  const grid: Keyform[] = new Array(axes.reduce((a, ax) => a * ax.length, 1));
  for (const kf of b.keyforms) {
    const i0 = axes[0].indexOf(kf.values[0]);
    const i1 = n === 2 ? axes[1].indexOf(kf.values[1]) : 0;
    grid[i0 + i1 * axes[0].length] = kf;
  }
  return { binding: b, paramIndex: b.parameterIds.map(paramIndexOf), axes, grid };
}

/** Segment index and fraction (clamped to the axis ends). */
export function locate(axis: number[], v: number): [number, number] {
  const last = axis.length - 1;
  if (last === 0 || v <= axis[0]) return [0, 0];
  if (v >= axis[last]) return [Math.max(0, last - 1), last === 0 ? 0 : 1];
  let i = 0;
  while (i < last - 1 && v > axis[i + 1]) i++;
  return [i, (v - axis[i]) / (axis[i + 1] - axis[i])];
}

/**
 * Returns up to 4 (keyform, weight) pairs for the current parameter values:
 * linear for one parameter, bilinear for two. Weights sum to 1.
 */
export function keyformWeights(cb: CompiledBinding, values: Float32Array | number[]): [Keyform, number][] {
  const n0 = cb.axes[0].length;
  const [i, t] = locate(cb.axes[0], values[cb.paramIndex[0]]);
  if (cb.axes.length === 1) {
    if (n0 === 1) return [[cb.grid[0], 1]];
    return [[cb.grid[i], 1 - t], [cb.grid[i + 1], t]];
  }
  const n1 = cb.axes[1].length;
  const [j, s] = locate(cb.axes[1], values[cb.paramIndex[1]]);
  const i1 = Math.min(i + 1, n0 - 1);
  const j1 = Math.min(j + 1, n1 - 1);
  const at = (a: number, b: number) => cb.grid[a + b * n0];
  return [
    [at(i, j), (1 - t) * (1 - s)],
    [at(i1, j), t * (1 - s)],
    [at(i, j1), (1 - t) * s],
    [at(i1, j1), t * s],
  ];
}
