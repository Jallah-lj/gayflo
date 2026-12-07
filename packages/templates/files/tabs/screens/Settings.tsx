import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme } from '../theme';

export default function Settings() {
  const t = useTheme();
  const [km, setKm] = useState(true);
  const [reminders, setReminders] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: t.text }]}>Settings</Text>
      <View style={styles.row}>
        <Text style={{ color: t.text, fontSize: 17 }}>Use kilometres</Text>
        <Switch value={km} onValueChange={setKm} />
      </View>
      <View style={styles.row}>
        <Text style={{ color: t.text, fontSize: 17 }}>Daily reminder at 6:30</Text>
        <Switch value={reminders} onValueChange={setReminders} />
      </View>
      <Text style={{ color: t.muted, fontSize: 14 }}>Appearance follows your phone's light or dark setting.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 24, gap: 20 },
  title: { fontSize: 34, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
