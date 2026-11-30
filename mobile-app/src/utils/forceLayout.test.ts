import { describe, expect, it } from "vitest";
import { forceLayout } from "./forceLayout";

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function star(count: number) {
  const nodes = [{ id: "c", radius: 20, pinned: true }, ...Array.from({ length: count }, (_, i) => ({ id: `n${i}`, radius: 8 }))];
  const links = nodes.slice(1, Math.ceil(count / 2) + 1).map((node) => ({ source: "c", target: node.id }));
  return { nodes, links };
}

describe("forceLayout", () => {
  it("is deterministic", () => {
    const { nodes, links } = star(30);
    expect([...forceLayout(nodes, links).entries()]).toEqual([...forceLayout(nodes, links).entries()]);
  });

  it("keeps the pinned node in the middle and never overlaps circles", () => {
    const { nodes, links } = star(60);
    const points = forceLayout(nodes, links);
    expect(points.get("c")).toEqual({ x: 0, y: 0 });
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const gap = distance(points.get(nodes[i]!.id)!, points.get(nodes[j]!.id)!) - nodes[i]!.radius - nodes[j]!.radius;
        expect(gap).toBeGreaterThan(0);
      }
    }
  });

  it("pulls linked nodes closer than unlinked ones", () => {
    const { nodes, links } = star(30);
    const points = forceLayout(nodes, links);
    const linked = new Set(links.map((link) => link.target));
    const avg = (ids: string[]) => ids.reduce((sum, id) => sum + distance(points.get(id)!, { x: 0, y: 0 }), 0) / ids.length;
    const ids = nodes.slice(1).map((node) => node.id);
    expect(avg(ids.filter((id) => linked.has(id)))).toBeLessThan(avg(ids.filter((id) => !linked.has(id))));
  });

  it("handles an empty or single-node graph", () => {
    expect(forceLayout([], []).size).toBe(0);
    expect(forceLayout([{ id: "a", radius: 10, pinned: true }], []).get("a")).toEqual({ x: 0, y: 0 });
  });
});
