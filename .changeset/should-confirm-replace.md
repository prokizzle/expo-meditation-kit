---
"@prokizzle/meditation-playback": minor
---

Add `shouldConfirmReplace(state, nextId)`. It returns true only when a different session is loading, ready, playing or paused, so an app can ask before starting `nextId` stops audio in progress. Reopening the session in progress, or starting one with nothing in progress, needs no confirmation.
