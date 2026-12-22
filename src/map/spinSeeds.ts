const HALF = Math.PI / 2;

/** Starts that stay regular: long axis at the closest pass (rad) and spin rate (turns per orbit). */
export const REGULAR: readonly (readonly [th: number, p: number])[] = [
  // around once per orbit
  ...[0.602, 0.677, 0.762, 0.827].map((p) => [0, p] as const),
  // around twice per orbit
  ...[2.3, 2.36, 2.38].map((p) => [0, p] as const),
  // small islands at the top of the sea
  ...[1.93, 1.96].map((p) => [HALF, p] as const),
  // above the sea
  ...[2.72, 2.76, 3.16, 3.2, 3.3, 3.42, 3.5, 3.6, 3.68].map((p) => [0, p] as const),
  ...[2.62, 2.9, 3.05].map((p) => [HALF, p] as const),
];

/** One start in the chaotic sea; a single run from it fills the whole sea. */
export const SEA = [HALF, 1] as const;
