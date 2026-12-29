---
"@prokizzle/expo-meditation-audio": minor
---

iOS: a cached chunk that no longer decrypts (truncated, corrupt, or written under another key) is now deleted and downloaded again on the next load, as Android already does. Before, such an entry failed every later load. A chunk that is unreadable only because the phone is locked keeps its existing handling.
