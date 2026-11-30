import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../../src/components/Text";
import { listPendingReviewConversations } from "../../src/db/commitments";
import { useAppTheme } from "../../src/theme";

/** Review entry: opens the next memory with items waiting, one at a time. */
export default function ReviewInbox() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const [empty, setEmpty] = useState(false);
  useFocusEffect(useCallback(() => {
    void listPendingReviewConversations().then((inbox) => {
      const next = inbox[0];
      if (next) router.replace(`/review/${next.conversationId}` as never);
      else setEmpty(true);
    });
  }, [router]));
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      {empty ? <Text style={[styles.text, { color: colors.muted }]}>Nothing to review. New items appear here after each recording.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 20 },
  text: { fontSize: 16, lineHeight: 24 },
});
