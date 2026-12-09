// puppy-dictate: the engine behind Puppy's mic button. It listens (or, for tests, reads an audio file), turns the speech
// into text on this Mac with Apple's own speech engine, and tells Puppy as it goes. Nothing leaves the machine.
//
//   puppy-dictate listen [--file PATH [--hold]]
//
// --file is for tests. --hold keeps it listening after the recording runs out, like a person who has said their piece and
// not yet clicked stop, so a test can see "listening" and then press stop.
//
// One JSON object per line on stdout (the same shapes are read in src/main/dictationHelper.ts):
//   {"event":"preparing"}                   getting Apple's English speech model, which only happens the first time
//   {"event":"ready"}                       listening
//   {"event":"text","text":"..."}           everything said so far; each one replaces the one before
//   {"event":"done"}                        over; the last "text" is the final one
//   {"event":"error","code":"...","detail":"..."}
// A line saying "stop" on stdin ends the listening and finishes the text. So does stdin closing, which means Puppy went away:
// a helper that kept the microphone open with nobody to hear it would be the worst way to fail.

import AVFoundation
import Foundation
import Speech

func emit(_ fields: [String: String]) {
  guard let data = try? JSONSerialization.data(withJSONObject: fields) else { return }
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

func fail(_ code: String, _ detail: String = "") -> Never {
  emit(["event": "error", "code": code, "detail": detail])
  exit(1)
}

/// The words so far: what Apple has settled on, then what it is still working out (that part keeps changing).
final class Transcript: @unchecked Sendable {
  private var settled = ""
  private var tentative = ""

  func add(_ text: String, isFinal: Bool) -> String {
    if isFinal {
      settled += text
      tentative = ""
    } else {
      tentative = text
    }
    return settled + tentative
  }
}

// MARK: stop

let (stopSignals, stopRequested) = AsyncStream<Void>.makeStream()
Thread.detachNewThread {
  while let line = readLine() {
    if line.trimmingCharacters(in: .whitespaces) == "stop" { break }
  }
  stopRequested.yield()
  stopRequested.finish()
}

/// Returns when Puppy says stop, or goes away.
func waitForStop() async {
  for await _ in stopSignals { return }
}

// MARK: setup

func requireMicrophone() async {
  switch AVCaptureDevice.authorizationStatus(for: .audio) {
  case .authorized: return
  case .notDetermined:
    if await AVCaptureDevice.requestAccess(for: .audio) { return }
    fail("mic-denied")
  default: fail("mic-denied")
  }
}

/// English, and the Mac's own flavour of it (en-GB, en-AU ...) when that is what it is set to.
func englishLocale() async -> Locale {
  let current = Locale.current
  if current.language.languageCode?.identifier == "en", let match = await SpeechTranscriber.supportedLocale(equivalentTo: current) {
    return match
  }
  return Locale(identifier: "en-US")
}

func prepareEnglish(for transcriber: SpeechTranscriber) async {
  let status = await AssetInventory.status(forModules: [transcriber])
  if status == .unsupported { fail("unsupported-language") }
  if status == .installed { return }
  emit(["event": "preparing"])
  do {
    if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
      try await request.downloadAndInstall()
    }
  } catch {
    fail("assets", "\(error)")
  }
}

// MARK: listening

/// The format the speech engine wants audio in, and the way to turn what we have into it.
func converter(from format: AVAudioFormat, for transcriber: SpeechTranscriber) async -> (AVAudioFormat, AVAudioConverter) {
  guard let wanted = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: format),
    let converter = AVAudioConverter(from: format, to: wanted)
  else { fail("engine", "no audio format the speech engine can use") }
  return (wanted, converter)
}

func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to format: AVAudioFormat) -> AVAudioPCMBuffer? {
  let capacity = AVAudioFrameCount(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate) + 64
  guard let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
  var handedOver = false
  var failure: NSError?
  converter.convert(to: converted, error: &failure) { _, status in
    if handedOver {
      status.pointee = .noDataNow
      return nil
    }
    handedOver = true
    status.pointee = .haveData
    return buffer
  }
  return failure == nil && converted.frameLength > 0 ? converted : nil
}

/// Where the sound comes from, sending it on until told to stop. The microphone and (for tests) a recording are fed to
/// the speech engine the same way, so stopping, and everything after it, is one code path.
struct Hearing {
  let stop: () -> Void
  /// Done by itself when there is nothing more to hear (a recording runs out). nil for a microphone: it goes on until told.
  let ranOut: Task<Void, Never>?
}

func hearMicrophone(for transcriber: SpeechTranscriber, into send: AsyncStream<AnalyzerInput>.Continuation) async -> Hearing {
  let engine = AVAudioEngine()
  let microphone = engine.inputNode
  let format = microphone.outputFormat(forBus: 0)
  guard format.sampleRate > 0, format.channelCount > 0 else { fail("no-mic") }
  let (wanted, converter) = await converter(from: format, for: transcriber)
  microphone.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
    if let converted = convert(buffer, with: converter, to: wanted) { send.yield(AnalyzerInput(buffer: converted)) }
  }
  engine.prepare()
  do { try engine.start() } catch { fail("no-mic", "\(error)") }
  return Hearing(stop: { engine.stop(); microphone.removeTap(onBus: 0) }, ranOut: nil)
}

func hearFile(_ path: String, hold: Bool, for transcriber: SpeechTranscriber, into send: AsyncStream<AnalyzerInput>.Continuation) async -> Hearing {
  let file: AVAudioFile
  do { file = try AVAudioFile(forReading: URL(fileURLWithPath: path)) } catch { fail("file", "\(error)") }
  let (wanted, converter) = await converter(from: file.processingFormat, for: transcriber)
  let reading = Task.detached {
    let chunk: AVAudioFrameCount = 4096
    while !Task.isCancelled, file.framePosition < file.length {
      guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: chunk) else { break }
      do { try file.read(into: buffer, frameCount: chunk) } catch { break }
      if buffer.frameLength == 0 { break }
      if let converted = convert(buffer, with: converter, to: wanted) { send.yield(AnalyzerInput(buffer: converted)) }
    }
    // A microphone never goes quiet: it keeps sending the silence of the room, and the engine needs it to settle on the last
    // words. So a recording that is being "held" open carries on with silence, a tenth of a second at a time.
    let tenthOfASecond = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
    while hold, !Task.isCancelled {
      try? await Task.sleep(nanoseconds: 100_000_000)
      guard let silence = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: tenthOfASecond), let channels = silence.floatChannelData else { break }
      silence.frameLength = tenthOfASecond
      for channel in 0..<Int(silence.format.channelCount) { channels[channel].update(repeating: 0, count: Int(tenthOfASecond)) }
      if let converted = convert(silence, with: converter, to: wanted) { send.yield(AnalyzerInput(buffer: converted)) }
    }
  }
  return Hearing(stop: { reading.cancel() }, ranOut: hold ? nil : reading)
}

/// Returns when Puppy says stop, or when there is nothing left to hear, whichever comes first.
func untilStoppedOrRanOut(_ ranOut: Task<Void, Never>?) async {
  guard let ranOut else { return await waitForStop() }
  await withTaskGroup(of: Void.self) { group in
    group.addTask { await withTaskCancellationHandler { await ranOut.value } onCancel: { ranOut.cancel() } }
    group.addTask { await waitForStop() }
    await group.next()
    group.cancelAll()
  }
}

// MARK: main

let args = Array(CommandLine.arguments.dropFirst())
guard args.first == "listen" else { fail("usage", "puppy-dictate listen [--file PATH [--hold]]") }
let audioFile: String? = args.firstIndex(of: "--file").flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }

do {
  if audioFile == nil { await requireMicrophone() }
  let transcriber = SpeechTranscriber(locale: await englishLocale(), preset: .progressiveTranscription)
  await prepareEnglish(for: transcriber)
  let analyzer = SpeechAnalyzer(modules: [transcriber])

  let transcript = Transcript()
  let collector = Task {
    for try await result in transcriber.results {
      emit(["event": "text", "text": transcript.add(String(result.text.characters), isFinal: result.isFinal)])
    }
  }
  let (audio, send) = AsyncStream<AnalyzerInput>.makeStream()
  let hearing = if let audioFile {
    await hearFile(audioFile, hold: args.contains("--hold"), for: transcriber, into: send)
  } else {
    await hearMicrophone(for: transcriber, into: send)
  }
  try await analyzer.start(inputSequence: audio)
  emit(["event": "ready"])

  await untilStoppedOrRanOut(hearing.ranOut)
  hearing.stop()
  send.finish()
  try await analyzer.finalizeAndFinishThroughEndOfInput()
  try await collector.value
  emit(["event": "done"])
  exit(0)
} catch {
  fail("engine", "\(error)")
}
