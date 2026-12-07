import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import type { Line } from '../data';

export default function LineDetail({ line, onBack }: { line: Line; onBack: () => void }) {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <Pressable accessibilityRole="button" onPress={onBack}>
        <Text style={{ color: t.accent, fontSize: 17 }}>‹ Lines</Text>
      </Pressable>
      <Text style={[styles.title, { color: t.text }]}>{line.name}</Text>
      <Text style={{ color: t.muted, fontSize: 15 }}>{line.from} → {line.to}</Text>
      <View style={{ gap: 8, marginTop: 8 }}>
        {line.next.map((m, i) => (
          <View key={i} style={[styles.arrival, { backgroundColor: t.card }]}>
            <Text style={{ color: t.text, fontSize: 17 }}>{i === 0 ? 'Next bus' : 'Then'}</Text>
            <Text style={{ color: i === 0 ? t.accent : t.text, fontSize: 24, fontWeight: '700' }}>{m} min</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 24, gap: 8 },
  title: { fontSize: 34, fontWeight: '600' },
  arrival: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 12, padding: 16 },
});
