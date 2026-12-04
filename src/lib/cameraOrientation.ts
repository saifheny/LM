/**
 * Shared camera framing & physical browser orientation utilities:
 * 1) Keeps front/rear phone cameras at their widest non-zoomed focal setting (prevents close face crop).
 * 2) Requests browser fullscreen confirmation + hardware screen orientation lock on Landscape/Portrait toggle.
 */
export async function applyWideMinimumCameraZoom(stream: MediaStream | null | undefined): Promise<void> {
  if (!stream) return;
  try {
    const track = stream.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as { zoom?: { min?: number; max?: number } } | undefined;
    if (track && caps?.zoom && typeof caps.zoom.min === 'number') {
      await track.applyConstraints({
        advanced: [{ zoom: caps.zoom.min } as MediaTrackConstraintSet],
      });
    }
  } catch {
    // Device does not expose zoom constraints — CSS object-contain handles framing cleanly
  }
}

export async function confirmAndToggleScreenOrientation(
  nextOrientation: 'portrait' | 'landscape',
  lang: 'ar' | 'en' = 'ar'
): Promise<boolean> {
  try {
    const orientApi = screen.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void>; unlock?: () => void })
      | undefined;

    if (nextOrientation === 'landscape') {
      const msg =
        lang === 'en'
          ? 'Switch the website & camera into wide landscape mode?'
          : 'هل تريد تدوير عرض الموقع والكاميرا للوضع العريض الآن؟';
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        const agreed = window.confirm(msg);
        if (!agreed) return false;
      }
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Ignore if fullscreen denied on iOS / desktop
      }
      try {
        if (orientApi?.lock) {
          await orientApi.lock('landscape');
        }
      } catch {
        // Browsers without lock support gracefully use our responsive 16:9 wide stage
      }
      return true;
    }

    try {
      orientApi?.unlock?.();
    } catch {
      // ignore
    }
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    return true;
  } catch {
    return true;
  }
}

export function restoreScreenOrientation(): void {
  try {
    const orientApi = screen.orientation as (ScreenOrientation & { unlock?: () => void }) | undefined;
    orientApi?.unlock?.();
  } catch {
    // ignore
  }
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen();
    }
  } catch {
    // ignore
  }
}
