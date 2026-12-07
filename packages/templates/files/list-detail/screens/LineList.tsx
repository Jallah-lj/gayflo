import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import type { Line } from '../data';

export default function LineList({ lines, onSelect }: { lines: Line[]; onSelect: (l: Line) => void }) {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: t.text }]}>Nearby lines</Text>
      <FlatList
        data={lines}
        keyExtractor={(l) => l.id}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" onPress={() => onSelect(item)} style={[styles.row, { backgroundColor: t.card }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{item.name}</Text>
              <Text style={{ color: t.muted, fontSize: 14 }}>{item.from} → {item.to}</Text>
            </View>
            <Text style={{ color: t.accent, fontSize: 20, fontWeight: '700' }}>{item.next[0]} min</Text>
          </Pressable>
        )}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, gap: 16 },
  title: { fontSize: 34, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 16 },
});
