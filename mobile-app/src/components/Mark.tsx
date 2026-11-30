import { ReweaveMark } from "./brand/ReweaveMark";

/** The brand mark: the Reweave logo, the same artwork as tryreweave.app. */
export function Mark({ size = 48 }: { size?: number }) {
  return <ReweaveMark size={size} />;
}
