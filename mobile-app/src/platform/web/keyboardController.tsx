/** Web build of react-native-keyboard-controller: a desktop keyboard never covers the screen. */
import type { ReactNode } from "react";
import { KeyboardAvoidingView as RNKeyboardAvoidingView, ScrollView, View, type ScrollViewProps, type ViewProps } from "react-native";

export function KeyboardProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
export const KeyboardAvoidingView = RNKeyboardAvoidingView;
export function KeyboardAwareScrollView(props: ScrollViewProps & { bottomOffset?: number }) {
  const { bottomOffset: _ignored, ...rest } = props;
  return <ScrollView {...rest} />;
}
export function KeyboardStickyView(props: ViewProps & { offset?: unknown }) {
  const { offset: _ignored, ...rest } = props;
  return <View {...rest} />;
}
