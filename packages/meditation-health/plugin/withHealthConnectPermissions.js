/**
 * withHealthConnectPermissions
 *
 * Expo config plugin that adds the HOST-APP manifest declarations Health Connect needs
 * before its permission request can be granted. The meditation-audio module declares
 * the mindfulness permissions itself, but these two must live on the app's activity,
 * which a library manifest cannot target (see
 * docs/plans/2026-06-19-android-native-modules-design.md):
 *
 *   1. MainActivity handles androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE, the intent
 *      Health Connect sends to show the app's privacy rationale.
 *   2. On Android 14+, an <activity-alias> targeting MainActivity handles
 *      VIEW_PERMISSION_USAGE with the HEALTH_PERMISSIONS category, guarded by
 *      START_VIEW_PERMISSION_USAGE so only the system can launch it.
 *
 * Both open MainActivity; a dedicated privacy-rationale screen is not built yet.
 */
// Resolve from the invoking app so shared plugins work with independent installs.
const { AndroidConfig, withAndroidManifest } = require(require.resolve('@expo/config-plugins', { paths: [process.cwd(), __dirname] }));

const RATIONALE_ACTION = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const USAGE_ACTION = 'android.intent.action.VIEW_PERMISSION_USAGE';
const HEALTH_CATEGORY = 'android.intent.category.HEALTH_PERMISSIONS';
const ALIAS_NAME = 'ViewPermissionUsageActivity';

function hasAction(filters, action) {
  return (filters || []).some((f) => (f.action || []).some((a) => a.$['android:name'] === action));
}

/** Pure transform over the parsed AndroidManifest; idempotent across repeated prebuilds. */
function applyHealthConnectDeclarations(manifest) {
  const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);

  if (!hasAction(mainActivity['intent-filter'], RATIONALE_ACTION)) {
    mainActivity['intent-filter'] = [
      ...(mainActivity['intent-filter'] || []),
      { action: [{ $: { 'android:name': RATIONALE_ACTION } }] },
    ];
  }

  const aliases = application['activity-alias'] || [];
  if (!aliases.some((a) => a.$['android:name'] === ALIAS_NAME)) {
    application['activity-alias'] = [
      ...aliases,
      {
        $: {
          'android:name': ALIAS_NAME,
          'android:exported': 'true',
          'android:targetActivity': mainActivity.$['android:name'],
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': USAGE_ACTION } }],
            category: [{ $: { 'android:name': HEALTH_CATEGORY } }],
          },
        ],
      },
    ];
  }
  return manifest;
}

module.exports = function withHealthConnectPermissions(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyHealthConnectDeclarations(cfg.modResults);
    return cfg;
  });
};
module.exports.applyHealthConnectDeclarations = applyHealthConnectDeclarations;
