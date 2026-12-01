import CoreGraphics
import Foundation
import ImageIO
import Vision

struct OcrRequest: Decodable {
    let png_path: String?
    let png_b64: String?
}

struct OcrResponse: Encodable {
    let text: String
    let lines: Int
    let table_rows: Int
    let sec: Double
    let error: String?
}

struct LineBox {
    let text: String
    let minX: CGFloat
    let maxX: CGFloat
    let midY: CGFloat   // Vision coords: 0 = bottom, 1 = top
    let height: CGFloat
}

func loadCGImage(req: OcrRequest) -> CGImage? {
    let data: Data
    if let b64 = req.png_b64, let decoded = Data(base64Encoded: b64) {
        data = decoded
    } else if let path = req.png_path, let loaded = try? Data(contentsOf: URL(fileURLWithPath: path)) {
        data = loaded
    } else {
        return nil
    }
    guard let src = CGImageSourceCreateWithData(data as CFData, nil) else {
        return nil
    }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func formatObservations(_ observations: [VNRecognizedTextObservation]) -> (String, Int, Int) {
    var items: [LineBox] = []
    items.reserveCapacity(observations.count)
    for obs in observations {
        guard let cand = obs.topCandidates(1).first else { continue }
        let str = cand.string.trimmingCharacters(in: .whitespacesAndNewlines)
        if str.isEmpty { continue }
        let bb = obs.boundingBox
        items.append(LineBox(
            text: str,
            minX: bb.minX,
            maxX: bb.maxX,
            midY: bb.midY,
            height: max(bb.height, 0.008)
        ))
    }
    guard !items.isEmpty else { return ("", 0, 0) }

    // Sort top-to-bottom (descending midY in Vision coords), then left-to-right
    items.sort { a, b in
        if abs(a.midY - b.midY) > min(a.height, b.height) * 0.55 {
            return a.midY > b.midY
        }
        return a.minX < b.minX
    }

    // Group items that sit on the same horizontal visual row
    var rows: [[LineBox]] = []
    for item in items {
        if var lastRow = rows.last {
            let ref = lastRow[0]
            let tol = max(ref.height, item.height) * 0.55
            if abs(ref.midY - item.midY) <= tol {
                lastRow.append(item)
                rows[rows.count - 1] = lastRow
                continue
            }
        }
        rows.append([item])
    }

    var outLines: [String] = []
    var tableRows = 0
    var prevY: CGFloat? = nil
    var prevH: CGFloat = 0.015

    for row in rows {
        let sortedRow = row.sorted { $0.minX < $1.minX }
        let rowY = sortedRow.map(\.midY).reduce(0, +) / CGFloat(sortedRow.count)
        let rowH = sortedRow.map(\.height).max() ?? 0.015

        if let py = prevY {
            let gap = py - rowY
            if gap > max(prevH, rowH) * 1.9 {
                outLines.append("")
            }
        }

        if sortedRow.count >= 2 {
            var hasColumnGap = false
            for idx in 1..<sortedRow.count {
                if sortedRow[idx].minX - sortedRow[idx - 1].maxX > 0.035 {
                    hasColumnGap = true
                    break
                }
            }
            if hasColumnGap {
                tableRows += 1
                let cells = sortedRow.map { $0.text.replacingOccurrences(of: "|", with: "/") }
                outLines.append("| " + cells.joined(separator: " | ") + " |")
            } else {
                outLines.append(sortedRow.map(\.text).joined(separator: " "))
            }
        } else {
            outLines.append(sortedRow[0].text)
        }
        prevY = rowY
        prevH = rowH
    }

    return (outLines.joined(separator: "\n"), rows.count, tableRows)
}

func recognize(_ req: OcrRequest) -> OcrResponse {
    let t0 = Date()
    guard let cgImg = loadCGImage(req: req) else {
        return OcrResponse(text: "", lines: 0, table_rows: 0, sec: 0, error: "failed_to_load_png")
    }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["ru-RU", "en-US"]
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
    do {
        try handler.perform([request])
    } catch {
        return OcrResponse(
            text: "",
            lines: 0,
            table_rows: 0,
            sec: Date().timeIntervalSince(t0),
            error: "vision_error:\(error.localizedDescription)"
        )
    }

    let (text, lineCount, tableRows) = formatObservations(request.results ?? [])
    let sec = (Date().timeIntervalSince(t0) * 1000).rounded() / 1000
    return OcrResponse(text: text, lines: lineCount, table_rows: tableRows, sec: sec, error: nil)
}

let decoder = JSONDecoder()
let encoder = JSONEncoder()

while let rawLine = readLine() {
    let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { continue }
    autoreleasepool {
        guard let data = trimmed.data(using: .utf8),
              let req = try? decoder.decode(OcrRequest.self, from: data) else {
            let err = OcrResponse(text: "", lines: 0, table_rows: 0, sec: 0, error: "invalid_json_request")
            if let out = try? encoder.encode(err), let s = String(data: out, encoding: .utf8) {
                print(s)
                fflush(stdout)
            }
            return
        }
        let resp = recognize(req)
        if let out = try? encoder.encode(resp), let s = String(data: out, encoding: .utf8) {
            print(s)
            fflush(stdout)
        }
    }
}
