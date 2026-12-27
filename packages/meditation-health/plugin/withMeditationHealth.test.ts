// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyHealthKitConfig, DEFAULT_SHARE_DESCRIPTION, DEFAULT_UPDATE_DESCRIPTION } = require('./withMeditationHealth');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyHealthConnectDeclarations } = require('./withHealthConnectPermissions');

function baseManifest() {
  return {
    manifest: {
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [
            {
              $: { 'android:name': '.MainActivity' },
              'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }] }],
            },
          ],
        },
      ],
    },
  };
}

describe('withMeditationHealth', () => {
  test('adds the HealthKit entitlement and usage strings once, even when applied twice', () => {
    const once = applyHealthKitConfig({ entitlements: {}, infoPlist: {} }, {});
    const twice = applyHealthKitConfig(once, {});
    expect(twice.entitlements['com.apple.developer.healthkit']).toBe(true);
    expect(twice.infoPlist.NSHealthUpdateUsageDescription).toBe('Logs your meditation time as Mindful Minutes.');
    expect(twice.infoPlist.NSHealthShareUsageDescription).toBe(
      'Reads your Mindful Minutes so the app can show your practice.',
    );
    expect(twice).toEqual(once);
    expect(DEFAULT_SHARE_DESCRIPTION).toBe(twice.infoPlist.NSHealthShareUsageDescription);
    expect(DEFAULT_UPDATE_DESCRIPTION).toBe(twice.infoPlist.NSHealthUpdateUsageDescription);
  });

  test('options override the usage strings', () => {
    const out = applyHealthKitConfig(
      { entitlements: {}, infoPlist: {} },
      { healthShareUsageDescription: 'share', healthUpdateUsageDescription: 'update' },
    );
    expect(out.infoPlist.NSHealthShareUsageDescription).toBe('share');
    expect(out.infoPlist.NSHealthUpdateUsageDescription).toBe('update');
  });

  test('keeps existing entitlements and plist keys', () => {
    const out = applyHealthKitConfig({ entitlements: { other: 1 }, infoPlist: { Other: 'x' } }, {});
    expect(out.entitlements.other).toBe(1);
    expect(out.infoPlist.Other).toBe('x');
  });

  test('the Android Health Connect declarations appear once when applied twice', () => {
    const m = applyHealthConnectDeclarations(applyHealthConnectDeclarations(baseManifest()));
    const app = m.manifest.application[0];
    expect(app.activity[0]['intent-filter']).toHaveLength(2);
    expect(app['activity-alias']).toHaveLength(1);
  });
});
