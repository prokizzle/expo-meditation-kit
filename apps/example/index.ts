// The player's bar and full view are separate React roots the native host mounts by name, so
// they are registered before the router starts.
import './src/registerPlayerViews';
import 'expo-router/entry';
