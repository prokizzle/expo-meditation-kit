// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyHealthConnectDeclarations } = require('./withHealthConnectPermissions');

type Node = { $: Record<string, string>; [child: string]: unknown };

function baseManifest() {
  return {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [
            {
              $: { 'android:name': '.MainActivity' },
              'intent-filter': [
                {
                  action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                  category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

const mainActivity = (m: ReturnType<typeof baseManifest>) =>
  m.manifest.application[0].activity[0] as unknown as { 'intent-filter': { action: Node[] }[] };
const aliases = (m: ReturnType<typeof baseManifest>) =>
  (m.manifest.application[0] as unknown as { 'activity-alias'?: (Node & { 'intent-filter': { action: Node[]; category: Node[] }[] })[] })[
    'activity-alias'
  ] ?? [];

describe('applyHealthConnectDeclarations', () => {
  it('adds the permissions-rationale intent filter to MainActivity, keeping the launcher filter', () => {
    const m = applyHealthConnectDeclarations(baseManifest());
    const actions = mainActivity(m)['intent-filter'].flatMap((f) => f.action.map((a) => a.$['android:name']));
    expect(actions).toEqual(['android.intent.action.MAIN', 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE']);
  });

  it('adds a system-only VIEW_PERMISSION_USAGE alias targeting MainActivity', () => {
    const [alias] = aliases(applyHealthConnectDeclarations(baseManifest()));
    expect(alias.$).toEqual({
      'android:name': 'ViewPermissionUsageActivity',
      'android:exported': 'true',
      'android:targetActivity': '.MainActivity',
      'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
    });
    expect(alias['intent-filter'][0].action[0].$['android:name']).toBe('android.intent.action.VIEW_PERMISSION_USAGE');
    expect(alias['intent-filter'][0].category[0].$['android:name']).toBe('android.intent.category.HEALTH_PERMISSIONS');
  });

  it('is idempotent across repeated prebuilds', () => {
    const once = applyHealthConnectDeclarations(baseManifest());
    const twice = applyHealthConnectDeclarations(once);
    expect(mainActivity(twice)['intent-filter']).toHaveLength(2);
    expect(aliases(twice)).toHaveLength(1);
  });
});
