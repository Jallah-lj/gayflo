import { useState } from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from './theme';
import { LINES, type Line } from './data';
import LineList from './screens/LineList';
import LineDetail from './screens/LineDetail';

export default function App() {
  const t = useTheme();
  const [selected, setSelected] = useState<Line | null>(null);
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]}>
      <StatusBar style="auto" />
      {selected ? (
        <LineDetail line={selected} onBack={() => setSelected(null)} />
      ) : (
        <LineList lines={LINES} onSelect={setSelected} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
