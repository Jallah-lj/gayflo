import { useColorScheme } from 'react-native';

const light = { bg: '#F3EFE6', card: '#E7E1D3', text: '#17181B', muted: '#5E5D56', accent: '#C8381C', onAccent: '#F3EFE6' };
const dark = { bg: '#141517', card: '#1C1D20', text: '#ECE8DD', muted: '#8C897F', accent: '#FF6A4A', onAccent: '#141517' };

export function useTheme() {
  return useColorScheme() === 'dark' ? dark : light;
}
