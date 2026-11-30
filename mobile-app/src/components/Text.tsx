/**
 * Drop-in Text/TextInput that apply the app's fonts (Plus Jakarta Sans
 * headings, Inter body; see utils/typography). Import these instead of the
 * react-native ones.
 */
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";
import { resolveFont } from "../utils/typography";

function withFont<T extends { style?: TextProps["style"] }>(props: T): T {
  const flat = (StyleSheet.flatten(props.style) ?? {}) as TextStyle;
  const font = resolveFont({
    fontFamily: flat.fontFamily,
    fontWeight: flat.fontWeight,
    fontStyle: flat.fontStyle,
    fontSize: flat.fontSize,
    fontVariant: flat.fontVariant,
  });
  return font ? { ...props, style: [props.style, font as TextStyle] } : props;
}

export function Text(props: TextProps & { ref?: React.Ref<RNText> }) {
  return <RNText {...withFont(props)} />;
}

export function TextInput(props: TextInputProps & { ref?: React.Ref<RNTextInput> }) {
  return <RNTextInput {...withFont(props)} />;
}
