// Time a window from the start of the program until the finished picture is on
// the screen. The timer is the same for each program.
//
// window LIMIT PICTURE PROGRAM [ARGUMENT...]
//
// The recording leaves out each program that is already open. The picture is
// finished at its last change of more than 0.1% of the pixels. The recording
// stops 4 seconds after that change. While a spinner turns, it waits 20 seconds,
// because the program can still draw its result. A spinner draws hundreds of
// frames in 4 seconds, and a cursor that blinks only a few. The menu bar does not
// count.
// `stolen` names another program whose window came to the front. Repeat that run.
import AppKit
import CoreMedia
import ScreenCaptureKit

let args = CommandLine.arguments
let limit = Double(args[1])!
var base = mach_timebase_info_data_t()
mach_timebase_info(&base)
func ms(_ t: UInt64) -> Double { Double(t) * Double(base.numer) / Double(base.denom) / 1e6 }

final class Watch: NSObject, SCStreamOutput, @unchecked Sendable {
    var start = 0.0, changed = 0.0
    var before: [UInt8] = []
    var times: [Double] = []
    var ref: [UInt8] = []
    var last: CVPixelBuffer?
    let lock = NSLock()
    func stream(_ s: SCStream, didOutputSampleBuffer b: CMSampleBuffer, of type: SCStreamOutputType) {
        guard let info = (CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first,
              info[.status] as? Int == SCFrameStatus.complete.rawValue,
              let time = info[.displayTime] as? UInt64, let pixels = b.imageBuffer else { return }
        lock.lock(); defer { lock.unlock() }
        CVPixelBufferLockBaseAddress(pixels, .readOnly)
        let w = CVPixelBufferGetWidth(pixels), h = CVPixelBufferGetHeight(pixels), row = CVPixelBufferGetBytesPerRow(pixels)
        let p = CVPixelBufferGetBaseAddress(pixels)!.assumingMemoryBound(to: UInt8.self)
        var now = [UInt8](repeating: 0, count: w * h)
        // Green has most of the brightness.
        for y in 40..<h { for x in 0..<w { now[y * w + x] = p[y * row + x * 4 + 1] } }
        CVPixelBufferUnlockBaseAddress(pixels, .readOnly)
        let t = ms(time)
        defer { before = now }
        guard start > 0, t >= start else { ref = now; return }
        var moved = 0
        for i in 0..<min(before.count, now.count) where abs(Int(now[i]) - Int(before[i])) > 16 { moved += 1 }
        if moved > 0 { times.append(t) }
        var different = 0
        if ref.count == now.count { for i in 0..<now.count where abs(Int(now[i]) - Int(ref[i])) > 16 { different += 1 } } else { different = now.count }
        if different * 1000 > now.count {
            changed = t
            ref = now
        }
        last = pixels
    }
}

let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
let display = content.displays.first { $0.displayID == CGMainDisplayID() }!
let filter = SCContentFilter(display: display, excludingApplications: content.applications, exceptingWindows: [])
let config = SCStreamConfiguration()
config.width = display.width
config.height = display.height
config.minimumFrameInterval = CMTime(value: 1, timescale: 120)
config.pixelFormat = kCVPixelFormatType_32BGRA
config.showsCursor = false
config.backgroundColor = .clear
config.queueDepth = 8
let watch = Watch()
let stream = SCStream(filter: filter, configuration: config, delegate: nil)
try stream.addStreamOutput(watch, type: .screen, sampleHandlerQueue: DispatchQueue(label: "frames", qos: .userInteractive))
try await stream.startCapture()
try await Task.sleep(for: .milliseconds(700))

let process = Process()
process.executableURL = URL(fileURLWithPath: args[3])
process.arguments = Array(args[4...])
process.standardOutput = FileHandle.nullDevice
process.standardError = FileHandle.nullDevice
let begin = ms(mach_absolute_time())
watch.lock.withLock { watch.start = begin }
try process.run()
var done = false
var front = false
var stolen = ""
func top() -> (pid_t, String) {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
    let w = list.first { $0[kCGWindowLayer as String] as? Int == 0 }
    return (w?[kCGWindowOwnerPID as String] as? pid_t ?? 0, w?[kCGWindowOwnerName as String] as? String ?? "")
}
while !done {
    try await Task.sleep(for: .milliseconds(100))
    let now = ms(mach_absolute_time())
    let (pid, name) = top()
    if pid == process.processIdentifier { front = true } else if front && stolen.isEmpty { stolen = name }
    done = watch.lock.withLock { watch.changed > 0 && now - watch.changed > 4000 && (watch.times.filter { $0 > now - 4000 }.count < 40 || now - watch.changed > 20000) } || now - begin > limit * 1000 || !stolen.isEmpty
}
try await stream.stopCapture()
if let p = watch.last {
    let image = CIContext().createCGImage(CIImage(cvPixelBuffer: p), from: CIImage(cvPixelBuffer: p).extent)!
    try NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
}
process.terminate()
process.waitUntilExit()
print(String(format: "{\"done\": %.1f, \"stolen\": \"%@\"}", watch.changed - begin, stolen))
