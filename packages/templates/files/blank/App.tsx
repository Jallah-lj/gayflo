import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from './theme';

export default function App() {
  const t = useTheme();
  const [runs, setRuns] = useState(12);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]}>
      <StatusBar style="auto" />
      <Text style={[styles.kicker, { color: t.muted }]}>THURSDAY, 6:40 AM</Text>
      <Text style={[styles.title, { color: t.text }]}>Morning run</Text>

      <View style={[styles.card, { backgroundColor: t.card }]}>
        <Text style={[styles.big, { color: t.text }]}>3.2 km</Text>
        <Text style={[styles.meta, { color: t.muted }]}>24:18 · 7:36 per km</Text>
      </View>

      <Text style={[styles.meta, { color: t.muted }]}>{runs}-day streak</Text>

      <Pressable
        accessibilityRole="button"
        onPress={() => setRuns(runs + 1)}
        style={({ pressed }) => [styles.button, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}
      >
        <Text style={[styles.buttonText, { color: t.onAccent }]}>Log today's run</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
  kicker: { fontSize: 12, letterSpacing: 1 },
  title: { fontSize: 34, fontWeight: '600' },
  card: { borderRadius: 16, padding: 24, gap: 4 },
  big: { fontSize: 48, fontWeight: '700' },
  meta: { fontSize: 15 },
  button: { borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  buttonText: { fontSize: 17, fontWeight: '600' },
});
