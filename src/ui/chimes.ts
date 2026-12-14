import { createAudioPlayer } from 'expo-audio';

import type { ChimeTone, ReminderTone } from '@/lib/notify';

const FILES: Record<Exclude<ChimeTone | ReminderTone, 'none'>, number> = {
  classic: require('../../assets/sounds/notify_chime.wav'),
  harp: require('../../assets/sounds/chime_harp.mp3'),
  drop: require('../../assets/sounds/chime_drop.mp3'),
  kalimba: require('../../assets/sounds/chime_kalimba.mp3'),
  bowl: require('../../assets/sounds/chime_bowl.mp3'),
  qanun: require('../../assets/sounds/chime_qanun.mp3'),
  glass: require('../../assets/sounds/chime_glass.mp3'),
  pulse: require('../../assets/sounds/chime_pulse.mp3'),
  ding: require('../../assets/sounds/chime_ding.mp3'),
  breeze: require('../../assets/sounds/chime_breeze.mp3'),
  signal: require('../../assets/sounds/chime_signal.mp3'),
  echo: require('../../assets/sounds/chime_echo.mp3'),
};

/** Lets the user hear the hour's tone as they pick it. */
export function playChime(tone: ChimeTone | ReminderTone) {
  if (tone === 'none') return;
  try {
    const p = createAudioPlayer(FILES[tone]);
    p.play();
    setTimeout(() => p.remove(), 4000);
  } catch {}
}
