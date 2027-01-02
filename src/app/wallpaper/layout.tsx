import type { Metadata } from 'next';

// A page about the visitor's own calendar, read from their browser: nothing to index.
export const metadata: Metadata = {
  title: 'Wallpaper',
  robots: { index: false },
};

export default function WallpaperLayout({ children }: { children: React.ReactNode }) {
  return children;
}
