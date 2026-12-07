import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

const RUNS = [
  { id: '1', day: 'Wed', where: 'Kimihurura loop', km: 5.1, time: '38:02' },
  { id: '2', day: 'Mon', where: 'Nyarutarama lake', km: 4.0, time: '29:47' },
  { id: '3', day: 'Sat', where: 'Mount Kigali trail', km: 8.3, time: '1:05:10' },
  { id: '4', day: 'Thu', where: 'Kigali Heights', km: 3.2, time: '24:18' },
];

export default function History() {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: t.text }]}>History</Text>
      <FlatList
        data={RUNS}
        keyExtractor={(r) => r.id}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: t.card }} />}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View>
              <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{item.where}</Text>
              <Text style={{ color: t.muted, fontSize: 14 }}>{item.day} · {item.time}</Text>
            </View>
            <Text style={{ color: t.text, fontSize: 17 }}>{item.km.toFixed(1)} km</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 24, gap: 12, flex: 1 },
  title: { fontSize: 34, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14 },
});
