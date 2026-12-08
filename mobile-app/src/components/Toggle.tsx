import { Switch, type SwitchProps } from "react-native";
import { useAppTheme } from "../theme";

/* One switch look for the whole app (the one Notifications settings uses).
   The knob is always light so it stands out on both the light and dark
   tracks; a knob in the card colour disappeared into the card. */
const KNOB = "#FBF8F1";

type ToggleProps = Omit<SwitchProps, "trackColor" | "thumbColor" | "ios_backgroundColor">;

export function Toggle(props: ToggleProps) {
  const { colors } = useAppTheme();
  return (
    <Switch
      {...props}
      trackColor={{ false: colors.line, true: colors.sage }}
      thumbColor={KNOB}
      ios_backgroundColor={colors.line}
      // Web (desktop) has its own "on" knob colour; keep it on brand.
      {...({ activeThumbColor: KNOB } as object)}
    />
  );
}
