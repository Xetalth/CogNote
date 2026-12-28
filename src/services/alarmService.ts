import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";

/**
 * Alarmın "çalma" tarafı: ses + pencereyi öne getirme.
 * Zamanlama mantığı hooks/useAlarms.ts içindedir.
 */

let audioCtx: AudioContext | null = null;
let ringTimer: ReturnType<typeof setInterval> | null = null;

/** Tarayıcılar sesi yalnızca kullanıcı etkileşiminden sonra açar; ilk tıklamada hazırlıyoruz. */
export function unlockAudio(): void {
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch (e) {
    console.warn("Ses başlatılamadı:", e);
  }
}

function beep(startOffset: number, freq: number, duration = 0.16): void {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + startOffset;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function playPattern(): void {
  unlockAudio();
  beep(0, 880);
  beep(0.25, 880);
  beep(0.5, 1175);
}

/** Alarm kapatılana kadar 2 saniyede bir tekrarlanan üçlü bip */
export function startRingtone(): void {
  if (ringTimer) return;
  playPattern();
  ringTimer = setInterval(playPattern, 2000);
}

export function stopRingtone(): void {
  if (ringTimer) {
    clearInterval(ringTimer);
    ringTimer = null;
  }
}

export function playTestBeep(): void {
  playPattern();
}

/**
 * Pencere küçültülmüş ya da arkada olsa bile görünür kılar:
 * göster, küçültmeyi kaldır, kısa süreliğine "her zaman üstte" yap, odağı al, görev çubuğunu yanıp söndür.
 * Tarayıcıda (tauri dışında) sessizce hiçbir şey yapmaz.
 */
export async function bringWindowToFront(): Promise<void> {
  try {
    const win = getCurrentWindow();
    await win.show();
    await win.unminimize();
    await win.setAlwaysOnTop(true);
    await win.setFocus();
    await win.requestUserAttention(UserAttentionType.Critical);
    // Windows bazen odağı reddeder; üstte tutmayı kısa süre sonra bırak ki rahatsız etmesin
    setTimeout(() => {
      win.setAlwaysOnTop(false).catch(() => undefined);
    }, 2500);
  } catch (e) {
    console.warn("Pencere öne getirilemedi:", e);
  }
}
