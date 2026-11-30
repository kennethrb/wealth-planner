// Scorecard for the receipt scanner on real photos.
//
// Runs the whole scan the way the phone does it (clean-up in
// receiptImage.js, Tesseract, the reading rules and the second,
// closer reading in receipt.js) on every photo in
// tests/fixtures/receipts/, straight and tilted, and checks each
// field against expected.json.
//
// A field is either right, or marked Check on the review screen.
// A wrong value that is NOT marked Check is a "silent mistake";
// the scanner should have none.
//
// Not part of `node --test` (it needs two extra packages and takes
// about a minute). To run it:
//
//   npm install --no-save tesseract.js@5.1.1 @tesseract.js-data/eng sharp
//   node tests/tools/receipt-ocr-check.js
//
// Optional: a list of tilts in degrees, e.g. `-- 0,5,-4`.

process.env.TZ = "Asia/Manila";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const sharp = require("sharp");
const { createWorker } = require("tesseract.js");

const ROOT = path.join(__dirname, "..", "..");
const FIXTURES = path.join(ROOT, "tests", "fixtures", "receipts");
const expected = JSON.parse(fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"));

const page = { console, Date, setTimeout, document: { addEventListener() {} } };
vm.createContext(page);
["receiptImage.js", "receipt.js"].forEach(file =>
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), page, { filename: file }));
const READINGS = vm.runInContext("RECEIPT_READINGS", page);

async function loadGray(file, tilt) {
    let image = sharp(file);
    if (tilt) image = image.rotate(tilt, { background: "#3a3a3a" });
    const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let gray = page.rgbaToGray(data, info.width, info.height);
    const scale = Math.min(1, 2400 / Math.max(gray.width, gray.height));
    if (scale < 1) gray = page.resizeGray(gray, gray.width * scale, gray.height * scale);
    return gray;
}

function linesOf(result) {
    return result.data.blocks.flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(line => ({
        text: line.text,
        confidence: line.confidence,
        words: line.words.map(w => ({ text: w.text, confidence: w.confidence }))
    }));
}

(async () => {
    const tilts = (process.argv[2] || "0,4,-3").split(",").map(Number);
    const langPath = path.dirname(require.resolve("@tesseract.js-data/eng/package.json"));
    const worker = await createWorker("eng", 1, { langPath: path.join(langPath, "4.0.0_best_int"), gzip: true, cacheMethod: "none" });
    await worker.setParameters({ tessedit_pageseg_mode: "3", preserve_interword_spaces: "1" });
    const today = new Date(`${expected.today}T12:00:00`);
    const totals = { right: 0, checkedRight: 0, checkedWrong: 0, silent: 0 };

    for (const tilt of tilts) {
        for (const [name, want] of Object.entries(expected.receipts)) {
            const gray = await loadGray(path.join(FIXTURES, name), tilt);
            let parsed = null;
            for (let i = 0; i < READINGS.length; i++) {
                if (i > 0 && !page.receiptNeedsSecondRead(parsed)) break;
                const cleaned = page.cleanReceiptImage(gray, { targetLine: READINGS[i].targetLine });
                const png = await sharp(Buffer.from(cleaned.image.data), {
                    raw: { width: cleaned.image.width, height: cleaned.image.height, channels: 1 }
                }).png().toBuffer();
                const result = await worker.recognize(png, {}, { text: true, blocks: true });
                const read = page.parseReceiptText({ lines: linesOf(result) }, today);
                parsed = parsed ? page.mergeReceiptReads(parsed, read) : read;
            }
            const got = { amount: parsed.amount, date: parsed.date, merchant: parsed.merchant, last4: parsed.card.last4 };
            const doubt = { amount: parsed.doubt.amount, date: parsed.doubt.date, merchant: parsed.doubt.merchant, last4: parsed.doubt.card };
            const notes = [];
            for (const key of Object.keys(got)) {
                const right = key === "merchant"
                    ? String(got[key]).toLowerCase().startsWith(want[key].toLowerCase().slice(0, 8))
                    : got[key] === want[key];
                if (right && !doubt[key]) totals.right++;
                else if (right) { totals.checkedRight++; notes.push(`${key} right, marked Check`); }
                else if (doubt[key]) { totals.checkedWrong++; notes.push(`${key} ${JSON.stringify(got[key])} marked Check`); }
                else { totals.silent++; notes.push(`SILENT MISTAKE ${key}=${JSON.stringify(got[key])}`); }
            }
            console.log(`${String(tilt).padStart(3)}°  ${name.padEnd(24)} ${notes.join("; ") || "all right"}`);
        }
    }
    await worker.terminate();
    console.log(`\nRight: ${totals.right}  Right but marked Check: ${totals.checkedRight}  ` +
        `Wrong and marked Check: ${totals.checkedWrong}  Silent mistakes: ${totals.silent}`);
    process.exitCode = totals.silent ? 1 : 0;
})();
