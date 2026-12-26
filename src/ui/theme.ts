import { useSyncExternalStore } from 'react';
import { Appearance, Dimensions } from 'react-native';

const light = {
  background: '#FAF7F0', surface: '#FFFFFF', line: '#DDD6C8', text: '#1C2621', muted: '#5A655E',
  accent: '#1F4D3A', onAccent: '#FFFFFF', warn: '#7A4B00', warnSurface: '#FFF1D6',
};
const dark: typeof light = {
  background: '#131A16', surface: '#1C2520', line: '#38463E', text: '#F1EEE6', muted: '#A9B5AD',
  accent: '#8CCBAA', onAccent: '#10261B', warn: '#FFCF7A', warnSurface: '#3A2C10',
};

export type Theme = typeof light;

const subscribe = (notify: () => void) => {
  const listener = Appearance.addChangeListener(notify);
  return () => listener.remove();
};

/** Pages are pre-rendered in light mode, then switch once the device's setting is known. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => Appearance.getColorScheme() === 'dark', () => false) ? dark : light;
}

const subscribeToSize = (notify: () => void) => {
  const listener = Dimensions.addEventListener('change', notify);
  return () => listener.remove();
};

/** True when there is room for two panes. Pages are pre-rendered narrow. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribeToSize, () => Dimensions.get('window').width >= 900, () => false);
}
