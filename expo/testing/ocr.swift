import Foundation
import Vision
import AppKit

// Prints every line of text found in a PNG (Vision OCR). Used to read the notification banner off a simulator screenshot.
guard CommandLine.arguments.count > 1, let image = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { exit(2) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(cgImage: cg).perform([request])
for case let line as VNRecognizedTextObservation in request.results ?? [] { print(line.topCandidates(1).first?.string ?? "") }
