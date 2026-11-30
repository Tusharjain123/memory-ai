import Svg, { Circle, Path, Rect } from "react-native-svg";

/**
 * Desktop line icons, drawn for Reweave: 24px grid, 1.6 stroke, round caps,
 * with the same looping "thread" curves as the mark where it fits.
 */
export type DesktopIconName =
  | "today"
  | "people"
  | "memories"
  | "ask"
  | "review"
  | "settings"
  | "record"
  | "search"
  | "folder"
  | "plus"
  | "close"
  | "refresh"
  | "cloud"
  | "help"
  | "bug"
  | "idea"
  | "chat"
  | "keyboard"
  | "link";

type Props = { name: DesktopIconName; size?: number; color: string };

export function DesktopIcon({ name, size = 18, color }: Props) {
  const stroke = { stroke: color, strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {GLYPHS[name](stroke, color)}
    </Svg>
  );
}

type Stroke = { stroke: string; strokeWidth: number; strokeLinecap: "round"; strokeLinejoin: "round"; fill: string };

const GLYPHS: Record<DesktopIconName, (s: Stroke, color: string) => React.ReactNode> = {
  // A day page with the current hour marked.
  today: (s, color) => (
    <>
      <Rect x={3.5} y={5} width={17} height={15} rx={3} {...s} />
      <Path d="M3.5 10h17M8 3v3.5M16 3v3.5" {...s} />
      <Circle cx={12} cy={15} r={1.6} fill={color} />
    </>
  ),
  // Two heads, the second partly behind the first.
  people: (s) => (
    <>
      <Circle cx={9} cy={8.5} r={3.2} {...s} />
      <Path d="M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2" {...s} />
      <Path d="M15.2 5.6a3.2 3.2 0 0 1 0 6M17.4 14.6c1.6.7 2.7 2.4 3.1 4.9" {...s} />
    </>
  ),
  // Stacked conversation cards with a thread running through them.
  memories: (s) => (
    <>
      <Rect x={4} y={7} width={16} height={13} rx={2.6} {...s} />
      <Path d="M7 4h10M8 11h8M8 15h5" {...s} />
    </>
  ),
  // A speech bubble with a spark: ask what was said.
  ask: (s) => (
    <>
      <Path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5l1.3-4A7.5 7.5 0 1 1 20 11.5Z" {...s} />
      <Path d="M12.5 8.2v6M9.5 11.2h6" {...s} />
    </>
  ),
  // A tray with an item to check.
  review: (s) => (
    <>
      <Path d="M3.5 13.5 6 5.5h12l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-5Z" {...s} />
      <Path d="M3.5 13.5H8.5l1 2h5l1-2h5" {...s} />
    </>
  ),
  // Two sliders.
  settings: (s) => (
    <>
      <Path d="M4 8h9M17 8h3M4 16h3M11 16h9" {...s} />
      <Circle cx={15} cy={8} r={2} {...s} />
      <Circle cx={9} cy={16} r={2} {...s} />
    </>
  ),
  record: (s) => (
    <>
      <Rect x={9} y={3.5} width={6} height={11} rx={3} {...s} />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" {...s} />
    </>
  ),
  search: (s) => (
    <>
      <Circle cx={10.5} cy={10.5} r={6} {...s} />
      <Path d="m15 15 4.5 4.5" {...s} />
    </>
  ),
  folder: (s) => <Path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z" {...s} />,
  plus: (s) => <Path d="M12 5v14M5 12h14" {...s} />,
  close: (s) => <Path d="m6.5 6.5 11 11M17.5 6.5l-11 11" {...s} />,
  // Two arrows chasing each other round a loop.
  refresh: (s) => (
    <>
      <Path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3M4.5 12a7.5 7.5 0 0 1 12.8-5.3" {...s} />
      <Path d="M17.5 3.5v3.3h-3.3M6.5 20.5v-3.3h3.3" {...s} />
    </>
  ),
  help: (s, color) => (
    <>
      <Circle cx={12} cy={12} r={8.5} {...s} />
      <Path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.4" {...s} />
      <Circle cx={12} cy={16.6} r={0.9} fill={color} />
    </>
  ),
  bug: (s) => (
    <>
      <Rect x={8} y={8} width={8} height={11} rx={4} {...s} />
      <Path d="M12 8v11M9.5 8.5 8 6M14.5 8.5 16 6M4.5 12H8M16 12h3.5M5 17l3-1.5M19 17l-3-1.5" {...s} />
    </>
  ),
  idea: (s) => (
    <>
      <Path d="M9 17.5h6M10 20.5h4M8.6 14.5a5.5 5.5 0 1 1 6.8 0c-.6.5-.9 1.2-.9 2v1H9.5v-1c0-.8-.3-1.5-.9-2Z" {...s} />
    </>
  ),
  chat: (s) => <Path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V16h0a2 2 0 0 1-2-2V6.5Z" {...s} />,
  keyboard: (s) => (
    <>
      <Rect x={3} y={6.5} width={18} height={11} rx={2.5} {...s} />
      <Path d="M7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8 14h8" {...s} />
    </>
  ),
  // Two chain links.
  link: (s) => (
    <>
      <Path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2" {...s} />
      <Path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2" {...s} />
    </>
  ),
  cloud: (s) => <Path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.6 4.5 4.5 0 0 0 7 18.5Z" {...s} />,
};
