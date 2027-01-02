'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useLifeData } from '@/contexts/LifeDataContext';
import LoadingScreen from '@/components/LoadingScreen';
import WallpaperStudio from '@/components/WallpaperStudio';

export default function Wallpaper() {
  const { state } = useLifeData();
  const router = useRouter();

  // No calendar yet: a wallpaper needs one.
  useEffect(() => {
    if (!state.isLoading && !state.userData) router.replace('/');
  }, [state.isLoading, state.userData, router]);

  if (state.isLoading || !state.userData) return <LoadingScreen />;
  return <WallpaperStudio userData={state.userData} />;
}
