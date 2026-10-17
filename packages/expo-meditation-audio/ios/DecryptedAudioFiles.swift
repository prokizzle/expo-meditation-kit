//
//  DecryptedAudioFiles.swift
//  FeelingMindful
//
//  Where decrypted chunks live while they play, and who deletes them (BOI-26).
//

import Foundation

// MARK: - DecryptedAudioFiles

/// The decrypted copies `EncryptedAudioCache` hands to an engine.
///
/// They sit in their own directory under `tmp/`, never loose in it, so the process can delete
/// whatever an earlier run left behind (a crash or a kill skips `stop()` and `deinit`) without
/// touching another library's temp files.
enum DecryptedAudioFiles {
    static let directoryName = "DecryptedAudio"

    /// The directory for decrypted chunks under `temporaryDirectory`.
    static func directory(in temporaryDirectory: URL = FileManager.default.temporaryDirectory) -> URL {
        temporaryDirectory.appendingPathComponent(directoryName, isDirectory: true)
    }

    /// A fresh, unguessable file name in `directory`.
    static func makeURL(in directory: URL) -> URL {
        directory.appendingPathComponent(UUID().uuidString).appendingPathExtension("tmp")
    }

    /// Deletes every file in `directory` and returns how many went. Run once per process, before
    /// the first decrypt, when no engine can be playing one of them. A missing directory is fine.
    @discardableResult
    static func sweep(_ directory: URL, fileManager: FileManager = .default) -> Int {
        guard let names = try? fileManager.contentsOfDirectory(atPath: directory.path) else { return 0 }
        var removed = 0
        for name in names {
            if (try? fileManager.removeItem(at: directory.appendingPathComponent(name))) != nil {
                removed += 1
            }
        }
        return removed
    }
}

// MARK: - TempFileSlot

/// The one decrypted file an engine holds. Taking a new file deletes the old one, so a repeated
/// `load()` cannot orphan the copy it replaces; `release()` deletes the file on stop, on a failed
/// load and in `deinit`.
final class TempFileSlot {
    private(set) var url: URL?

    /// Holds `newURL` (or nothing), deleting the file held before unless it is the same one.
    func replace(with newURL: URL?) {
        if let old = url, old != newURL {
            try? FileManager.default.removeItem(at: old)
        }
        url = newURL
    }

    /// Deletes the held file, if any. Safe to call again.
    func release() {
        replace(with: nil)
    }
}
