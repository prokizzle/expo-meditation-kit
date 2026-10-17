@testable import MeditationAudioKit
import XCTest

/// BOI-26: a decrypted chunk lives on disk only while an engine plays it.
final class DecryptedAudioFilesTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("DecryptedAudioFilesTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func touch(_ url: URL) throws -> URL {
        try Data("synthetic audio".utf8).write(to: url)
        return url
    }

    private func exists(_ url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path)
    }

    // MARK: - Directory and names

    func testDecryptedFilesLiveInTheirOwnDirectory() {
        let directory = DecryptedAudioFiles.directory(in: root)
        XCTAssertEqual(directory.lastPathComponent, "DecryptedAudio")
        XCTAssertEqual(directory.deletingLastPathComponent().standardizedFileURL, root.standardizedFileURL)
    }

    func testEachNameIsFreshAndInsideTheDirectory() {
        let directory = DecryptedAudioFiles.directory(in: root)
        let first = DecryptedAudioFiles.makeURL(in: directory)
        let second = DecryptedAudioFiles.makeURL(in: directory)
        XCTAssertNotEqual(first, second)
        XCTAssertEqual(first.pathExtension, "tmp")
        XCTAssertEqual(first.deletingLastPathComponent().standardizedFileURL, directory.standardizedFileURL)
    }

    // MARK: - Sweep

    func testSweepRemovesEveryLeftoverFileAndKeepsTheDirectory() throws {
        let directory = DecryptedAudioFiles.directory(in: root)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let leftovers = try (0 ..< 3).map { _ in try touch(DecryptedAudioFiles.makeURL(in: directory)) }

        XCTAssertEqual(DecryptedAudioFiles.sweep(directory), 3)

        XCTAssertTrue(leftovers.allSatisfy { !exists($0) })
        XCTAssertTrue(exists(directory))
    }

    func testSweepLeavesFilesOutsideItsDirectoryAlone() throws {
        let directory = DecryptedAudioFiles.directory(in: root)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let neighbour = try touch(root.appendingPathComponent("\(UUID().uuidString).tmp"))

        DecryptedAudioFiles.sweep(directory)

        XCTAssertTrue(exists(neighbour), "another library's temp file in tmp/ is not ours to delete")
    }

    func testSweepOfAMissingDirectoryIsANoOp() {
        let directory = DecryptedAudioFiles.directory(in: root)
        XCTAssertEqual(DecryptedAudioFiles.sweep(directory), 0)
    }

    // MARK: - Slot

    func testReplacingTheFileDeletesThePreviousOne() throws {
        let slot = TempFileSlot()
        let first = try touch(root.appendingPathComponent("first.tmp"))
        let second = try touch(root.appendingPathComponent("second.tmp"))

        slot.replace(with: first)
        slot.replace(with: second)

        XCTAssertFalse(exists(first), "a repeated load must not leave the earlier decrypted file behind")
        XCTAssertTrue(exists(second))
        XCTAssertEqual(slot.url, second)
    }

    func testReplacingWithTheSameFileKeepsIt() throws {
        let slot = TempFileSlot()
        let file = try touch(root.appendingPathComponent("same.tmp"))
        slot.replace(with: file)
        slot.replace(with: file)
        XCTAssertTrue(exists(file))
    }

    func testReplacingWithNothingDeletesTheHeldFile() throws {
        let slot = TempFileSlot()
        let file = try touch(root.appendingPathComponent("held.tmp"))
        slot.replace(with: file)
        slot.replace(with: nil)
        XCTAssertFalse(exists(file))
        XCTAssertNil(slot.url)
    }

    func testReleaseDeletesTheFileOnceAndIsSafeToRepeat() throws {
        let slot = TempFileSlot()
        let file = try touch(root.appendingPathComponent("release.tmp"))
        slot.replace(with: file)

        slot.release()
        slot.release()

        XCTAssertFalse(exists(file))
        XCTAssertNil(slot.url)
    }

    func testReleaseWhenTheFileIsAlreadyGoneStillEmptiesTheSlot() throws {
        let slot = TempFileSlot()
        let file = try touch(root.appendingPathComponent("gone.tmp"))
        slot.replace(with: file)
        try FileManager.default.removeItem(at: file)

        slot.release()

        XCTAssertNil(slot.url)
    }
}
