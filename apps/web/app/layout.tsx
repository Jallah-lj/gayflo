import type { Metadata, Viewport } from 'next';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './globals.css';

export const metadata: Metadata = { title: 'Gayflo', description: 'Build, preview and test iOS and Android apps from one codebase.', robots: { index: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'light dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Browser extensions (password managers, translators, form fillers) add attributes to <body> before React loads.
          That is not an app bug, so React is told not to warn about attributes on this one element. It does not
          silence mismatches anywhere else in the tree. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
