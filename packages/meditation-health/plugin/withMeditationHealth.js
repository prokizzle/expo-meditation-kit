/**
 * withMeditationHealth
 *
 * Expo config plugin for Mindful Minutes: the HealthKit entitlement and usage strings on iOS,
 * and the Health Connect manifest declarations on Android. Safe to apply more than once.
 */
const { withEntitlementsPlist, withInfoPlist } = require(
  require.resolve('@expo/config-plugins', { paths: [process.cwd(), __dirname] }),
);
const withHealthConnectPermissions = require('./withHealthConnectPermissions');

const DEFAULT_UPDATE_DESCRIPTION = 'Logs your meditation time as Mindful Minutes.';
const DEFAULT_SHARE_DESCRIPTION = 'Reads your Mindful Minutes so the app can show your practice.';

/** Pure transform over `{ entitlements, infoPlist }`; returns new objects and is idempotent. */
function applyHealthKitConfig({ entitlements, infoPlist }, options = {}) {
  return {
    entitlements: { ...entitlements, 'com.apple.developer.healthkit': true },
    infoPlist: {
      ...infoPlist,
      NSHealthUpdateUsageDescription: options.healthUpdateUsageDescription ?? DEFAULT_UPDATE_DESCRIPTION,
      NSHealthShareUsageDescription: options.healthShareUsageDescription ?? DEFAULT_SHARE_DESCRIPTION,
    },
  };
}

module.exports = function withMeditationHealth(config, options = {}) {
  let next = withEntitlementsPlist(config, (cfg) => {
    cfg.modResults = applyHealthKitConfig({ entitlements: cfg.modResults, infoPlist: {} }, options).entitlements;
    return cfg;
  });
  next = withInfoPlist(next, (cfg) => {
    cfg.modResults = applyHealthKitConfig({ entitlements: {}, infoPlist: cfg.modResults }, options).infoPlist;
    return cfg;
  });
  return withHealthConnectPermissions(next);
};
module.exports.applyHealthKitConfig = applyHealthKitConfig;
module.exports.DEFAULT_UPDATE_DESCRIPTION = DEFAULT_UPDATE_DESCRIPTION;
module.exports.DEFAULT_SHARE_DESCRIPTION = DEFAULT_SHARE_DESCRIPTION;
