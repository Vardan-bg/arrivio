import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

const SOUND_FILES: Record<string, any> = {
  chime: require('../../assets/sounds/chime.mp3'),
  'bong-chime-1': require('../../assets/sounds/bong-chime-1.mp3'),
  'complete-notification': require('../../assets/sounds/complete-notification.mp3'),
  'email-clear-note': require('../../assets/sounds/email-clear-note.wav'),
  'email-fresh-mail': require('../../assets/sounds/email-fresh-mail.wav'),
  'email-gentle-note': require('../../assets/sounds/email-gentle-note.wav'),
  'email-light-signal': require('../../assets/sounds/email-light-signal.wav'),
  'email-message-cue': require('../../assets/sounds/email-message-cue.wav'),
  'email-message-ring': require('../../assets/sounds/email-message-ring.wav'),
  'email-quick-note': require('../../assets/sounds/email-quick-note.wav'),
  'gentle-gong': require('../../assets/sounds/gentle-gong.mp3'),
  'new-notification-7': require('../../assets/sounds/new-notification-7.mp3'),
  'notification-inspiration': require('../../assets/sounds/notification-inspiration.wav'),
  'notification-announcement': require('../../assets/sounds/notification-announcement.mp3'),
};

export const SOUND_NAMES = Object.keys(SOUND_FILES);

let _player: AudioPlayer | null = null;
let _currentName: string | null = null;
let _init = false;

async function ensureInit() {
  if (_init) return;
  _init = true;
  try {
    await setAudioModeAsync({ playsInSilentMode: true });
  } catch {
    // silent
  }
}

function releasePlayer() {
  if (!_player) return;
  try {
    _player.release();
  } catch {
    // silent
  }
  _player = null;
  _currentName = null;
}

export async function playCallSound(name: string = 'notification-announcement') {
  try {
    await ensureInit();
    const source = SOUND_FILES[name] ?? SOUND_FILES.chime;
    if (!source) return;
    if (_player && _currentName === name) {
      await _player.seekTo(0);
      _player.play();
      return;
    }
    releasePlayer();
    const player = createAudioPlayer(source);
    _player = player;
    _currentName = name;
    player.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) releasePlayer();
    });
    player.play();
  } catch {
    // silent
  }
}
