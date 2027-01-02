import { WallpaperColours } from '@/wallpaper/data';
import { readPalette } from './posterExport';

/** The theme's colours, as the wallpaper uses them. Read from the page, so custom colours count. */
export function readWallpaperColours(): WallpaperColours {
  const palette = readPalette();
  return { paper: palette.paper, future: palette.weekFuture, past: palette.weekPast, current: palette.weekCurrent };
}
