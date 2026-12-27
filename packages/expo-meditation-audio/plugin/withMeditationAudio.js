/**
 * withMeditationAudio
 *
 * Expo config plugin for background playback: adds `audio` to the iOS UIBackgroundModes so a
 * session keeps playing with the screen locked. Safe to apply more than once.
 */
const { withInfoPlist } = require(
  require.resolve('@expo/config-plugins', { paths: [process.cwd(), __dirname] }),
);

const BACKGROUND_AUDIO_MODE = 'audio';

/** Pure transform over an Info.plist object; returns a new object and is idempotent. */
function applyBackgroundAudio(infoPlist) {
  const modes = Array.isArray(infoPlist.UIBackgroundModes) ? infoPlist.UIBackgroundModes : [];
  if (modes.includes(BACKGROUND_AUDIO_MODE)) return { ...infoPlist, UIBackgroundModes: [...modes] };
  return { ...infoPlist, UIBackgroundModes: [...modes, BACKGROUND_AUDIO_MODE] };
}

module.exports = function withMeditationAudio(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults = applyBackgroundAudio(cfg.modResults);
    return cfg;
  });
};
module.exports.applyBackgroundAudio = applyBackgroundAudio;
