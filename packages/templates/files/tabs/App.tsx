import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from './theme';
import Today from './screens/Today';
import History from './screens/History';
import Settings from './screens/Settings';

const TABS = [
  { key: 'today', label: 'Today', Screen: Today },
  { key: 'history', label: 'History', Screen: History },
  { key: 'settings', label: 'Settings', Screen: Settings },
] as const;

export default function App() {
  const t = useTheme();
  const [active, setActive] = useState<(typeof TABS)[number]['key']>('today');
  const Current = TABS.find((x) => x.key === active)!.Screen;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]}>
      <StatusBar style="auto" />
      <View style={styles.body}>
        <Current />
      </View>
      <View style={[styles.bar, { backgroundColor: t.card }]} accessibilityRole="tablist">
        {TABS.map((tab) => (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab.key === active }}
            onPress={() => setActive(tab.key)}
            style={styles.tab}
          >
            <Text style={{ color: tab.key === active ? t.accent : t.muted, fontWeight: tab.key === active ? '700' : '500', fontSize: 14 }}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
  bar: { flexDirection: 'row', paddingVertical: 8 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
});
