import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Defs, G, Line, Pattern, Rect, Text as SvgText } from "react-native-svg";
import { getPersonGraph, type GraphNode, type GraphNodeType, type PersonGraph as Graph } from "../../db/personGraph";
import { isDesktop } from "../../platform/desktop";
import { useAppTheme, type AppColors } from "../../theme";
import { relativeDate } from "../../utils/format";
import { bounds, forceLayout, type Point } from "../../utils/forceLayout";
import { Text } from "../Text";

type Filter = Exclude<GraphNodeType, "person" | "note">;
const FILTERS: Array<{ type: Filter; label: string }> = [
  { type: "conversation", label: "Conversations" },
  { type: "topic", label: "Topics" },
  { type: "other", label: "People" },
  { type: "fact", label: "Facts & notes" },
  { type: "promise", label: "Promises" },
];
const TYPE_LABEL: Record<GraphNodeType, string> = {
  person: "Person", conversation: "Conversation", topic: "Topic", other: "Person", fact: "Fact", note: "Your note", promise: "Open promise",
};
const filterOf = (type: GraphNodeType): Filter | null => (type === "person" ? null : type === "note" ? "fact" : type);

function nodeColor(type: GraphNodeType, colors: AppColors, isDark: boolean): string {
  switch (type) {
    case "person": return colors.accent;
    case "conversation": return colors.ink;
    case "topic": return colors.sage;
    // Other people: a lighter rust than the person in the centre (Reweave has only rust and olive as colours).
    case "other": return isDark ? "#E5987C" : "#C4735A";
    case "promise": return colors.danger;
    default: return colors.faint;
  }
}

/**
 * Obsidian-style map around one person: their conversations (with summaries),
 * topics, the people they meet with, what you know about them and open
 * promises. Hover lights up a node's connections; click opens a card.
 * Desktop: drag to pan, scroll to zoom, drag nodes. Phone: fitted, tap to open.
 */
export function PersonGraph({ personId, personName }: { personId: string; personName: string }) {
  const router = useRouter();
  const { colors, isDark } = useAppTheme();
  const desktop = isDesktop();
  const [graph, setGraph] = useState<Graph | null | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: desktop ? 560 : 480 });
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [hidden, setHidden] = useState<Set<Filter>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [moved, setMoved] = useState<Map<string, Point>>(new Map());
  const box = useRef<View>(null);

  useEffect(() => {
    let active = true;
    setGraph(undefined);
    void getPersonGraph(personId).then((next) => { if (active) setGraph(next); }).catch(() => { if (active) setGraph(null); });
    return () => { active = false; };
  }, [personId]);

  const degree = useMemo(() => {
    const counts = new Map<string, number>();
    for (const link of graph?.links ?? []) {
      counts.set(link.source, (counts.get(link.source) ?? 0) + 1);
      counts.set(link.target, (counts.get(link.target) ?? 0) + 1);
    }
    return counts;
  }, [graph]);

  const radius = useMemo(() => (node: GraphNode) => {
    const d = degree.get(node.id) ?? 0;
    switch (node.type) {
      case "person": return 22;
      case "conversation": return 9 + Math.min(d, 8);
      case "topic": return 6 + Math.min(d * 1.5, 9);
      case "other": return 10 + Math.min(d, 6);
      case "promise": return 7;
      default: return 6;
    }
  }, [degree]);

  const layout = useMemo(() => {
    if (!graph) return new Map<string, Point>();
    return forceLayout(
      graph.nodes.map((node) => ({ id: node.id, radius: radius(node) + 6, pinned: node.type === "person" })),
      graph.links,
      { linkDistance: 70, charge: 1400 },
    );
  }, [graph, radius]);

  const position = (id: string): Point => moved.get(id) ?? layout.get(id) ?? { x: 0, y: 0 };
  const byId = useMemo(() => new Map((graph?.nodes ?? []).map((node) => [node.id, node])), [graph]);
  const visible = (node: GraphNode) => { const f = filterOf(node.type); return !f || !hidden.has(f); };

  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const link of graph?.links ?? []) {
      if (!map.has(link.source)) map.set(link.source, new Set());
      if (!map.has(link.target)) map.set(link.target, new Set());
      map.get(link.source)!.add(link.target);
      map.get(link.target)!.add(link.source);
    }
    return map;
  }, [graph]);

  // Fit the whole map in view (on load, resize and the Fit button).
  const fit = () => {
    if (!graph || !size.width) return;
    const b = bounds(layout, (id) => radius(byId.get(id)!) + 30);
    const scale = Math.min(size.width / (b.maxX - b.minX), size.height / (b.maxY - b.minY), 1.6);
    setView({ scale, x: size.width / 2 - ((b.minX + b.maxX) / 2) * scale, y: size.height / 2 - ((b.minY + b.maxY) / 2) * scale });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [graph, layout, size.width, size.height]);

  // Desktop: pan, zoom and node dragging with the mouse (hit-tested here, so it doesn't depend on SVG events).
  const viewRef = useRef(view);
  viewRef.current = view;
  const stateRef = useRef({ layout, moved, byId, hidden, radius });
  stateRef.current = { layout, moved, byId, hidden, radius };
  useEffect(() => {
    if (!desktop || !graph) return;
    const element = box.current as unknown as HTMLElement | null;
    if (!element?.addEventListener) return;
    const world = (event: MouseEvent) => {
      const rect = element.getBoundingClientRect();
      const v = viewRef.current;
      return { x: (event.clientX - rect.left - v.x) / v.scale, y: (event.clientY - rect.top - v.y) / v.scale };
    };
    const hit = (event: MouseEvent): string | null => {
      const p = world(event);
      const { layout: l, moved: m, byId: nodes, hidden: h, radius: r } = stateRef.current;
      let best: { id: string; d: number } | null = null;
      for (const node of nodes.values()) {
        const f = filterOf(node.type);
        if (f && h.has(f)) continue;
        const at = m.get(node.id) ?? l.get(node.id);
        if (!at) continue;
        const d = Math.hypot(at.x - p.x, at.y - p.y);
        if (d <= r(node) + 4 && (!best || d < best.d)) best = { id: node.id, d };
      }
      return best?.id ?? null;
    };
    let drag: { kind: "pan"; sx: number; sy: number; vx: number; vy: number; moved: boolean } | { kind: "node"; id: string; moved: boolean } | null = null;
    const down = (event: MouseEvent) => {
      if (event.button !== 0) return;
      // Only presses on the map itself: the card and zoom buttons handle their own clicks.
      if (!(event.target as Element | null)?.closest?.("svg")) return;
      const id = hit(event);
      const v = viewRef.current;
      drag = id ? { kind: "node", id, moved: false } : { kind: "pan", sx: event.clientX, sy: event.clientY, vx: v.x, vy: v.y, moved: false };
      element.style.cursor = "grabbing";
    };
    const move = (event: MouseEvent) => {
      if (!drag) {
        const id = hit(event);
        setHover(id);
        element.style.cursor = id ? "pointer" : "grab";
        return;
      }
      if (drag.kind === "pan") {
        const dx = event.clientX - drag.sx;
        const dy = event.clientY - drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        setView((v) => ({ ...v, x: drag && drag.kind === "pan" ? drag.vx + dx : v.x, y: drag && drag.kind === "pan" ? drag.vy + dy : v.y }));
      } else {
        drag.moved = true;
        const p = world(event);
        const id = drag.id;
        if (stateRef.current.byId.get(id)?.type === "person") return; // the centre stays put
        setMoved((current) => new Map(current).set(id, p));
      }
    };
    const up = (event: MouseEvent) => {
      if (!drag) return;
      const wasClick = !drag.moved;
      const id = drag.kind === "node" ? drag.id : null;
      drag = null;
      element.style.cursor = "grab";
      if (wasClick) setSelected(id);
      void event;
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      setView((v) => {
        const scale = Math.min(4, Math.max(0.25, v.scale * Math.exp(-event.deltaY * 0.0015)));
        return { scale, x: mx - ((mx - v.x) / v.scale) * scale, y: my - ((my - v.y) / v.scale) * scale };
      });
    };
    const leave = () => { if (!drag) setHover(null); };
    element.addEventListener("mousedown", down);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("mouseleave", leave);
    element.style.cursor = "grab";
    return () => {
      element.removeEventListener("mousedown", down);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("mouseleave", leave);
    };
  }, [desktop, graph]);

  const zoom = (factor: number) => setView((v) => {
    const scale = Math.min(4, Math.max(0.25, v.scale * factor));
    const cx = size.width / 2;
    const cy = size.height / 2;
    return { scale, x: cx - ((cx - v.x) / v.scale) * scale, y: cy - ((cy - v.y) / v.scale) * scale };
  });

  if (graph === undefined) return <View style={[styles.frame, { height: size.height, borderColor: colors.line }]} />;
  if (!graph || graph.nodes.length <= 1) {
    return (
      <View style={[styles.frame, styles.empty, { height: 260, borderColor: colors.line, backgroundColor: colors.surface }]}>
        <Text style={[styles.emptyTitle, { color: colors.ink }]}>No map yet</Text>
        <Text style={[styles.emptyBody, { color: colors.muted }]}>Talk with {personName} in a recording, or add to their knowledge base, to build their map.</Text>
      </View>
    );
  }

  const focus = hover ?? selected;
  const lit = focus ? new Set([focus, ...(neighbours.get(focus) ?? [])]) : null;
  const selectedNode = selected ? byId.get(selected) : undefined;
  // A phone is too narrow for labels (they pile up): it names only the person, and
  // tapping a dot opens a card that says what it is. Desktop labels by focus and zoom.
  const showLabel = (node: GraphNode) => node.type === "person"
    || (desktop && ((lit?.has(node.id) ?? false) || view.scale >= 1.1 || ((node.type === "conversation" || node.type === "other" || node.type === "topic") && view.scale >= 0.7)));

  const openNode = (node: GraphNode) => {
    if (node.type === "other" && node.ref) router.push(`/person/${node.ref}`);
    else if (node.ref && node.type !== "person") router.push(`/conversation/${node.ref}`);
  };
  const related = selectedNode ? [...(neighbours.get(selectedNode.id) ?? [])].map((id) => byId.get(id)!).filter((node) => node && node.type === "conversation") : [];

  return (
    <View style={styles.wrap}>
      <View style={styles.filters}>
        {FILTERS.map((filter) => {
          const on = !hidden.has(filter.type);
          return (
            <Pressable key={filter.type} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              onPress={() => setHidden((current) => { const next = new Set(current); if (on) next.add(filter.type); else next.delete(filter.type); return next; })}
              style={[styles.filter, { borderColor: on ? colors.line : colors.line, backgroundColor: on ? colors.surface : "transparent", opacity: on ? 1 : 0.5 }]}>
              <View style={[styles.dot, { backgroundColor: nodeColor(filter.type, colors, isDark) }]} />
              <Text style={[styles.filterText, { color: colors.ink }]}>{filter.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View
        ref={box}
        onLayout={(event: LayoutChangeEvent) => setSize({ width: event.nativeEvent.layout.width, height: size.height })}
        accessibilityLabel={`Map of ${personName}: ${graph.nodes.length - 1} connected items`}
        style={[styles.frame, { height: size.height, borderColor: colors.line, backgroundColor: colors.surface }]}
      >
        {size.width ? (
          <Svg width={size.width} height={size.height}>
            <Defs>
              <Pattern id="dots" x={0} y={0} width={22} height={22} patternUnits="userSpaceOnUse">
                <Circle cx={1.5} cy={1.5} r={1} fill={colors.line} />
              </Pattern>
            </Defs>
            <Rect x={0} y={0} width={size.width} height={size.height} fill="url(#dots)" />
            <G transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
              {graph.links.map((link) => {
                const a = byId.get(link.source);
                const b = byId.get(link.target);
                if (!a || !b || !visible(a) || !visible(b)) return null;
                const pa = position(a.id);
                const pb = position(b.id);
                const on = lit ? lit.has(a.id) && lit.has(b.id) && (a.id === focus || b.id === focus) : false;
                return (
                  <Line key={`${link.source}>${link.target}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y}
                    stroke={on ? colors.accent : colors.muted} strokeOpacity={lit ? (on ? 0.9 : 0.08) : 0.28} strokeWidth={(on ? 1.6 : 1) / Math.max(view.scale, 0.6)} />
                );
              })}
              {graph.nodes.map((node) => {
                if (!visible(node)) return null;
                const p = position(node.id);
                const r = radius(node);
                const dim = lit && !lit.has(node.id);
                const color = nodeColor(node.type, colors, isDark);
                return (
                  <G key={node.id} opacity={dim ? 0.18 : 1} {...(!desktop ? { onPress: () => setSelected(node.id) } : {})}>
                    {node.id === selected || node.id === hover ? <Circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke={colors.accent} strokeWidth={2 / view.scale} /> : null}
                    <Circle cx={p.x} cy={p.y} r={r} fill={node.type === "note" ? colors.surface : color}
                      stroke={node.type === "note" ? colors.faint : colors.surface} strokeWidth={(node.type === "note" ? 1.6 : 1.2) / view.scale} />
                  </G>
                );
              })}
              {/* Labels after every dot, so no dot covers a name. */}
              {graph.nodes.map((node) => {
                if (!visible(node) || !showLabel(node)) return null;
                const p = position(node.id);
                const r = radius(node);
                return (
                  <SvgText key={`label:${node.id}`} x={p.x} y={p.y + r + 12 / Math.max(view.scale, 0.8)} fontSize={(node.type === "person" ? 13 : 10.5) / Math.max(view.scale, 0.8)}
                    fontFamily={node.type === "person" ? "IBMPlexMono_600SemiBold" : "IBMPlexMono_400Regular"}
                    fill={colors.ink}
                    opacity={lit && !lit.has(node.id) ? 0.18 : 1} textAnchor="middle" pointerEvents="none">
                    {node.label.length > 28 && node.type !== "person" ? `${node.label.slice(0, 27)}…` : node.label}
                  </SvgText>
                );
              })}
            </G>
          </Svg>
        ) : null}

        {/* Zoom controls */}
        <View style={[styles.controls, { backgroundColor: colors.surfaceElevated, borderColor: colors.line }]}>
          {desktop ? (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => zoom(1.25)} style={styles.control}><Text style={[styles.controlText, { color: colors.ink }]}>+</Text></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => zoom(0.8)} style={styles.control}><Text style={[styles.controlText, { color: colors.ink }]}>−</Text></Pressable>
            </>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Fit map" onPress={() => { setMoved(new Map()); fit(); }} style={styles.control}><Text style={[styles.controlSmall, { color: colors.ink }]}>Fit</Text></Pressable>
        </View>

        <Text style={[styles.hint, { color: colors.faint }]}>{desktop ? "Drag to move · scroll to zoom · click a dot" : "Tap a dot to see what it is"}</Text>

        {/* Side card for the selected node */}
        {selectedNode && selectedNode.type !== "person" ? (
          <View style={[styles.card, { backgroundColor: colors.surfaceElevated, borderColor: colors.line }]}>
            <View style={styles.cardHead}>
              <View style={[styles.dot, { backgroundColor: nodeColor(selectedNode.type, colors, isDark) }]} />
              <Text style={[styles.cardType, { color: colors.faint }]}>{TYPE_LABEL[selectedNode.type]}{selectedNode.date ? ` · ${relativeDate(selectedNode.date)}` : ""}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setSelected(null)} hitSlop={8}><Text style={[styles.close, { color: colors.faint }]}>✕</Text></Pressable>
            </View>
            <Text style={[styles.cardTitle, { color: colors.ink }]}>{selectedNode.type === "conversation" || selectedNode.type === "other" || selectedNode.type === "topic" ? selectedNode.label : selectedNode.detail ?? selectedNode.label}</Text>
            <ScrollView style={styles.cardScroll}>
              {selectedNode.type === "conversation" && selectedNode.detail ? <Text style={[styles.cardBody, { color: colors.muted }]}>{selectedNode.detail}</Text> : null}
              {selectedNode.type === "other" || selectedNode.type === "topic" ? <Text style={[styles.cardBody, { color: colors.muted }]}>{selectedNode.detail}</Text> : null}
              {selectedNode.type === "topic" || selectedNode.type === "other" ? related.map((conversation) => (
                <Pressable key={conversation.id} accessibilityRole="button" onPress={() => setSelected(conversation.id)} style={[styles.relatedRow, { borderTopColor: colors.line }]}>
                  <Text numberOfLines={1} style={[styles.relatedText, { color: colors.ink }]}>{conversation.label}</Text>
                  <Text style={[styles.relatedDate, { color: colors.faint }]}>{conversation.date ? relativeDate(conversation.date) : ""}</Text>
                </Pressable>
              )) : null}
            </ScrollView>
            {selectedNode.ref && selectedNode.type !== "topic" ? (
              <Pressable accessibilityRole="button" onPress={() => openNode(selectedNode)} style={[styles.open, { backgroundColor: colors.ink }]}>
                <Text style={[styles.openText, { color: colors.background }]}>{selectedNode.type === "other" ? `Open ${selectedNode.label}` : "Open memory"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  filter: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  filterText: { fontSize: 11, fontWeight: "600" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  frame: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  empty: { alignItems: "center", justifyContent: "center", gap: 6, padding: 24 },
  emptyTitle: { fontSize: 14, fontWeight: "600" },
  emptyBody: { fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 360 },
  controls: { position: "absolute", right: 12, bottom: 12, borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  control: { width: 34, height: 30, alignItems: "center", justifyContent: "center" },
  controlText: { fontSize: 16, fontWeight: "600" },
  controlSmall: { fontSize: 10, fontWeight: "600" },
  hint: { position: "absolute", left: 12, bottom: 10, fontSize: 11 },
  card: { position: "absolute", top: 12, right: 12, width: 290, maxHeight: "86%", borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardType: { flex: 1, fontSize: 10 },
  close: { fontSize: 12 },
  cardTitle: { fontSize: 13, fontWeight: "600", lineHeight: 19 },
  cardScroll: { maxHeight: 260 },
  cardBody: { fontSize: 12, lineHeight: 18 },
  relatedRow: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7 },
  relatedText: { flex: 1, fontSize: 12 },
  relatedDate: { fontSize: 10 },
  open: { minHeight: 32, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 4 },
  openText: { fontSize: 12, fontWeight: "600" },
});
