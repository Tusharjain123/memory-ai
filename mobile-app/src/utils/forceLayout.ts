/**
 * A small force-directed layout (Obsidian-style): nodes push apart, links pull
 * together, everything drifts to the centre and circles never overlap. Seeded
 * and run a fixed number of ticks, so the same graph always lays out the same
 * way. Fast enough for the person map (≈100 nodes) without a dependency.
 */
export type LayoutInput = { id: string; radius: number; pinned?: boolean };
export type Point = { x: number; y: number };

export type LayoutOptions = {
  iterations?: number;
  linkDistance?: number;
  charge?: number;
  padding?: number;
  seed?: number;
};

/** Deterministic pseudo-random numbers (mulberry32). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function forceLayout(
  nodes: LayoutInput[],
  links: Array<{ source: string; target: string }>,
  options: LayoutOptions = {},
): Map<string, Point> {
  const { iterations = 300, linkDistance = 90, charge = 1800, padding = 6, seed = 7 } = options;
  const rand = random(seed);
  const index = new Map(nodes.map((node, i) => [node.id, i] as const));
  const x = new Float64Array(nodes.length);
  const y = new Float64Array(nodes.length);
  const vx = new Float64Array(nodes.length);
  const vy = new Float64Array(nodes.length);

  // Start on a phyllotaxis spiral (even spread), nudged a little at random.
  nodes.forEach((node, i) => {
    if (node.pinned) return;
    const r = 18 * Math.sqrt(i + 0.5);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    x[i] = r * Math.cos(angle) + (rand() - 0.5);
    y[i] = r * Math.sin(angle) + (rand() - 0.5);
  });

  const edges = links
    .map((link) => [index.get(link.source), index.get(link.target)] as const)
    .filter((pair): pair is readonly [number, number] => pair[0] !== undefined && pair[1] !== undefined);
  const degree = new Float64Array(nodes.length);
  for (const [a, b] of edges) { degree[a]! += 1; degree[b]! += 1; }

  for (let tick = 0; tick < iterations; tick += 1) {
    const alpha = 1 - tick / iterations;

    // Repulsion between every pair.
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        let dx = x[j]! - x[i]!;
        let dy = y[j]! - y[i]!;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = rand() - 0.5; dy = rand() - 0.5; d2 = 1; }
        const force = (charge * alpha) / d2;
        const d = Math.sqrt(d2);
        const fx = (dx / d) * force;
        const fy = (dy / d) * force;
        vx[i]! -= fx; vy[i]! -= fy;
        vx[j]! += fx; vy[j]! += fy;
      }
    }

    // Springs along links (a busy node's springs are softer, as in d3).
    for (const [a, b] of edges) {
      const dx = x[b]! - x[a]!;
      const dy = y[b]! - y[a]!;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const strength = (0.08 * alpha) / Math.min(degree[a]!, degree[b]!);
      const shift = (d - linkDistance) * strength;
      const fx = (dx / d) * shift;
      const fy = (dy / d) * shift;
      vx[a]! += fx; vy[a]! += fy;
      vx[b]! -= fx; vy[b]! -= fy;
    }

    // Gentle pull to the centre, then move.
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i]!.pinned) { x[i] = 0; y[i] = 0; vx[i] = 0; vy[i] = 0; continue; }
      vx[i]! -= x[i]! * 0.012 * alpha;
      vy[i]! -= y[i]! * 0.012 * alpha;
      vx[i]! *= 0.6;
      vy[i]! *= 0.6;
      x[i]! += vx[i]!;
      y[i]! += vy[i]!;
    }

    // Collisions: circles (plus padding) never overlap.
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const min = nodes[i]!.radius + nodes[j]!.radius + padding;
        const dx = x[j]! - x[i]!;
        const dy = y[j]! - y[i]!;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        if (d >= min) continue;
        const push = (min - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        const pi = nodes[i]!.pinned;
        const pj = nodes[j]!.pinned;
        if (!pi) { x[i]! -= ux * (pj ? push * 2 : push); y[i]! -= uy * (pj ? push * 2 : push); }
        if (!pj) { x[j]! += ux * (pi ? push * 2 : push); y[j]! += uy * (pi ? push * 2 : push); }
      }
    }
  }

  return new Map(nodes.map((node, i) => [node.id, { x: x[i]!, y: y[i]! }]));
}

/** Smallest box holding every circle, for "fit to view". */
export function bounds(points: Map<string, Point>, radius: (id: string) => number): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [id, point] of points) {
    const r = radius(id);
    minX = Math.min(minX, point.x - r); minY = Math.min(minY, point.y - r);
    maxX = Math.max(maxX, point.x + r); maxY = Math.max(maxY, point.y + r);
  }
  if (!Number.isFinite(minX)) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  return { minX, minY, maxX, maxY };
}
