import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

export default function Today() {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: t.text }]}>Today</Text>
      <View style={[styles.card, { backgroundColor: t.card }]}>
        <Text style={[styles.big, { color: t.text }]}>3.2 km</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>Morning run · 24:18</Text>
      </View>
      <View style={[styles.card, { backgroundColor: t.card }]}>
        <Text style={[styles.big, { color: t.text }]}>8,412</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>steps so far · goal 10,000</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 24, gap: 16 },
  title: { fontSize: 34, fontWeight: '600' },
  card: { borderRadius: 16, padding: 20, gap: 4 },
  big: { fontSize: 40, fontWeight: '700' },
});
