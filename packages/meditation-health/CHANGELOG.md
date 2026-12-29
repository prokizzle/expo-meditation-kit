# @prokizzle/meditation-health

## 0.2.0

### Minor Changes

- 9b6023c: Add an optional `storageKeys` option to `createHealthPrompt` that overrides the asked-flag key (`asked`) and the pending-sessions key (`pendingSessions`). A key left out keeps its default (`HEALTH_PROMPT_KEY`, `HEALTH_PENDING_SESSIONS_KEY`). The `HealthPromptStorageKeys` type is exported.
