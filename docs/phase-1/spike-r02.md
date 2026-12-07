# Spike R-02 — does react-native-web cover what the templates need?

Run: 2026-12-07, Node 22.22.3, 2 vCPU / 3 GB, `react-native-web@0.21.4`, `react@19`, `esbuild@0.28.2`.

| Check | Result |
|---|---|
| 28 `react-native` named imports (`View, Text, StyleSheet, Pressable, FlatList, SectionList, ScrollView, TextInput, Switch, Image, ActivityIndicator, SafeAreaView, Platform, useColorScheme, useWindowDimensions, Dimensions, Appearance, Alert, Linking, Modal, KeyboardAvoidingView, StatusBar, TouchableOpacity, Animated, PixelRatio`) resolve against `react-native-web` | **Pass**, no missing export errors |
| Full bundle (app + react + react-dom + RNW), unminified | 115–150 ms, 1.6 MB |
| App-only bundle with react/RNW external (vendor split) | 2–3 ms, 2.3 KB |
| Runtime in headless Chromium 158: renders, `Platform.OS === 'web'`, `useColorScheme` returns `light`, `Pressable` click updates state | **Pass**, no console or page errors |

Conclusion: R-02 is retired **for this API subset**. It is not a claim about all of React Native: `react-native@0.88.1` itself was not installed (types are deferred; the editor has no TypeScript language service in Phase 1), and native-only modules are out of scope for web preview. The vendor split (ADR-003) is confirmed worthwhile: 40× faster per-edit builds.

Limits of this evidence: one app, one browser engine (Chromium), no real device.
