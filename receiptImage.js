/**
 * ============================================================
 * RECEIPT PHOTO CLEAN-UP
 * ============================================================
 *
 * Before a receipt is read, the photo is cleaned up on the
 * phone, the way a scanner app would:
 *
 *   1. Crop:      the paper is found (it is brighter than the
 *                 table it lies on) and the rest is cut away.
 *   2. Straighten: a slightly tilted photo is turned until the
 *                 printed lines run level.
 *   3. Even out:  shadows and uneven light are removed, so the
 *                 paper is white and the print is dark.
 *   4. Size:      the text is scaled to the size the reader
 *                 reads best.
 *   5. Sharpen:   blurry edges are crisped up.
 *
 * Everything works on plain arrays of grey pixels (0 = black,
 * 255 = white), so it runs the same in the browser and in the
 * tests. Nothing here sends the photo anywhere.
 *
 * ============================================================
 */

// A grey image: { width, height, data: Uint8ClampedArray }.
function makeGrayImage(width, height, data) {
    return { width, height, data: data || new Uint8ClampedArray(width * height) };
}

// Colour pixels (RGBA, as a canvas gives them) to grey.
function rgbaToGray(rgba, width, height) {
    const out = makeGrayImage(width, height);
    for (let i = 0, j = 0; j < out.data.length; i += 4, j++) {
        out.data[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
    }
    return out;
}

// Grey pixels back to RGBA for a canvas.
function grayToRgba(img) {
    const rgba = new Uint8ClampedArray(img.width * img.height * 4);
    for (let j = 0, i = 0; j < img.data.length; j++, i += 4) {
        rgba[i] = rgba[i + 1] = rgba[i + 2] = img.data[j];
        rgba[i + 3] = 255;
    }
    return rgba;
}

// Area-average resize (good for shrinking), bilinear for growing.
function resizeGray(img, width, height) {
    width = Math.max(1, Math.round(width));
    height = Math.max(1, Math.round(height));
    const out = makeGrayImage(width, height);
    const sx = img.width / width;
    const sy = img.height / height;
    if (sx >= 1 && sy >= 1) {
        for (let y = 0; y < height; y++) {
            const y0 = Math.floor(y * sy);
            const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
            for (let x = 0; x < width; x++) {
                const x0 = Math.floor(x * sx);
                const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
                let sum = 0;
                for (let yy = y0; yy < y1; yy++) {
                    const row = yy * img.width;
                    for (let xx = x0; xx < x1; xx++) sum += img.data[row + xx];
                }
                out.data[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
            }
        }
        return out;
    }
    for (let y = 0; y < height; y++) {
        const fy = Math.min(img.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
        const y0 = Math.floor(fy);
        const y1 = Math.min(img.height - 1, y0 + 1);
        const wy = fy - y0;
        for (let x = 0; x < width; x++) {
            const fx = Math.min(img.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
            const x0 = Math.floor(fx);
            const x1 = Math.min(img.width - 1, x0 + 1);
            const wx = fx - x0;
            const a = img.data[y0 * img.width + x0];
            const b = img.data[y0 * img.width + x1];
            const c = img.data[y1 * img.width + x0];
            const d = img.data[y1 * img.width + x1];
            out.data[y * width + x] =
                (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
        }
    }
    return out;
}

function cropGray(img, box) {
    const x0 = Math.max(0, Math.round(box.x));
    const y0 = Math.max(0, Math.round(box.y));
    const x1 = Math.min(img.width, Math.round(box.x + box.width));
    const y1 = Math.min(img.height, Math.round(box.y + box.height));
    const out = makeGrayImage(Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    for (let y = 0; y < out.height; y++) {
        out.data.set(img.data.subarray((y0 + y) * img.width + x0, (y0 + y) * img.width + x0 + out.width), y * out.width);
    }
    return out;
}

// Rotates by `degrees` around the centre (bilinear). Corners
// that come in from outside are white, like paper.
function rotateGray(img, degrees) {
    if (!degrees) return img;
    const rad = degrees * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const { width, height, data } = img;
    const out = makeGrayImage(width, height);
    const cx = width / 2;
    const cy = height / 2;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const dx = x - cx;
            const dy = y - cy;
            const sx = cos * dx + sin * dy + cx;
            const sy = -sin * dx + cos * dy + cy;
            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);
            if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) {
                out.data[y * width + x] = 255;
                continue;
            }
            const wx = sx - x0;
            const wy = sy - y0;
            const i = y0 * width + x0;
            out.data[y * width + x] =
                (data[i] * (1 - wx) + data[i + 1] * wx) * (1 - wy) +
                (data[i + width] * (1 - wx) + data[i + width + 1] * wx) * wy;
        }
    }
    return out;
}

// Otsu's threshold: the grey level that best splits dark from
// light.
function otsuThreshold(img) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < img.data.length; i++) hist[img.data[i]]++;
    const total = img.data.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, best = 0, threshold = 128;
    for (let t = 0; t < 256; t++) {
        wB += hist[t];
        if (!wB) continue;
        const wF = total - wB;
        if (!wF) break;
        sumB += t * hist[t];
        const mB = sumB / wB;
        const mF = (sum - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) {
            best = between;
            threshold = t;
        }
    }
    return threshold;
}

// Sum of every pixel above and to the left, so the average of any
// box is four lookups.
function integralImage(img) {
    const w = img.width + 1;
    const sums = new Uint32Array(w * (img.height + 1));
    for (let y = 0; y < img.height; y++) {
        let row = 0;
        for (let x = 0; x < img.width; x++) {
            row += img.data[y * img.width + x];
            sums[(y + 1) * w + x + 1] = sums[y * w + x + 1] + row;
        }
    }
    return sums;
}

function boxBlurGray(img, radius) {
    const sums = integralImage(img);
    const w = img.width + 1;
    const out = makeGrayImage(img.width, img.height);
    for (let y = 0; y < img.height; y++) {
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(img.height, y + radius + 1);
        for (let x = 0; x < img.width; x++) {
            const x0 = Math.max(0, x - radius);
            const x1 = Math.min(img.width, x + radius + 1);
            const s = sums[y1 * w + x1] - sums[y0 * w + x1] - sums[y1 * w + x0] + sums[y0 * w + x0];
            out.data[y * img.width + x] = s / ((y1 - y0) * (x1 - x0));
        }
    }
    return out;
}

// Grey-level dilation: each pixel becomes the lightest pixel in a
// square around it. On a receipt that erases the print and leaves
// the paper, shadows included.
function maxFilterGray(img, radius) {
    const { width, height } = img;
    const tmp = new Uint8ClampedArray(width * height);
    const out = makeGrayImage(width, height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let m = 0;
            const x0 = Math.max(0, x - radius);
            const x1 = Math.min(width - 1, x + radius);
            for (let xx = x0; xx <= x1; xx++) {
                const v = img.data[y * width + xx];
                if (v > m) m = v;
            }
            tmp[y * width + x] = m;
        }
    }
    for (let y = 0; y < height; y++) {
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(height - 1, y + radius);
        for (let x = 0; x < width; x++) {
            let m = 0;
            for (let yy = y0; yy <= y1; yy++) {
                const v = tmp[yy * width + x];
                if (v > m) m = v;
            }
            out.data[y * width + x] = m;
        }
    }
    return out;
}

// Grey-level erosion: each pixel becomes the darkest nearby. Joins
// the dots of a dot-matrix printer into solid letters.
function minFilterGray(img, radius) {
    const inverted = makeGrayImage(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) inverted.data[i] = 255 - img.data[i];
    const grown = maxFilterGray(inverted, radius);
    for (let i = 0; i < grown.data.length; i++) grown.data[i] = 255 - grown.data[i];
    return grown;
}

// ---------- 1. Finding the paper ----------

// The receipt's box in a small copy of the photo: the rows and
// columns that are mostly bright paper. Returns null when the
// paper can't be told apart (a close-up that is all paper).
function findReceiptPaper(small) {
    const t = otsuThreshold(small);
    const { width, height, data } = small;
    // The paper is the light side of the split; it must be clearly
    // lighter than the table, or there is nothing to crop.
    let light = 0, lightSum = 0, darkSum = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] > t) { light++; lightSum += data[i]; } else darkSum += data[i];
    }
    const dark = data.length - light;
    if (!light || dark < data.length * 0.04) return null;
    if (lightSum / light - darkSum / Math.max(1, dark) < 40) return null;

    const rowFill = new Array(height).fill(0);
    const colFill = new Array(width).fill(0);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[y * width + x] > t) {
                rowFill[y]++;
                colFill[x]++;
            }
        }
    }
    // The paper's columns: the longest run of columns that are
    // mostly light. Print makes some rows dark-ish, so the bar for
    // a row is lower.
    // Short breaks (a dark band of print, a fold) are bridged.
    const run = (fill, size, min) => {
        const gap = Math.max(2, Math.round(fill.length * 0.04));
        let best = null, start = -1, lastOn = -1;
        for (let i = 0; i <= fill.length; i++) {
            const on = i < fill.length && fill[i] >= size * min;
            if (on) {
                if (start < 0 || i - lastOn > gap) start = i;
                lastOn = i;
                if (!best || i + 1 - start > best.end - best.start) best = { start, end: i + 1 };
            }
        }
        return best;
    };
    const cols = run(colFill, height, 0.45);
    if (!cols) return null;
    // Rows are judged only inside the paper's columns.
    const rowFill2 = new Array(height).fill(0);
    for (let y = 0; y < height; y++) {
        for (let x = cols.start; x < cols.end; x++) if (data[y * width + x] > t) rowFill2[y]++;
    }
    const rows = run(rowFill2, cols.end - cols.start, 0.6);
    if (!rows) return null;
    const box = { x: cols.start, y: rows.start, width: cols.end - cols.start, height: rows.end - rows.start };
    // Too small to be the receipt: keep the whole photo.
    if (box.width < width * 0.25 || box.height < height * 0.25) return null;
    return box;
}

// ---------- 2. Straightening ----------

// The tilt (degrees) that makes the print fall into the sharpest
// rows: when lines are level, rows are either full of ink or
// empty, so the row totals vary the most.
function estimateReceiptSkew(binary, maxAngle = 8) {
    const { width, height, data } = binary;
    // Big dark patches (a shadow, the table, a logo) say nothing
    // about the lines; only thin print counts: ink with paper
    // close by above and below.
    const ink = [];
    const reach = Math.max(2, Math.round(height / 120));
    for (let y = reach; y < height - reach; y++) {
        for (let x = 0; x < width; x++) {
            if (data[y * width + x] !== 0) continue;
            let paperAbove = false, paperBelow = false;
            for (let k = 1; k <= reach * 3 && y - k >= 0; k++) if (data[(y - k) * width + x]) { paperAbove = true; break; }
            for (let k = 1; k <= reach * 3 && y + k < height; k++) if (data[(y + k) * width + x]) { paperBelow = true; break; }
            if (paperAbove && paperBelow) ink.push(x - width / 2, y);
        }
    }
    if (ink.length < 40) return 0;
    const score = degrees => {
        const tan = Math.tan(degrees * Math.PI / 180);
        const rows = new Float64Array(height * 2 + 1);
        const offset = Math.round(height / 2);
        for (let i = 0; i < ink.length; i += 2) {
            const y = Math.round(ink[i + 1] - ink[i] * tan) + offset;
            if (y >= 0 && y < rows.length) rows[y]++;
        }
        let s = 0;
        for (let i = 1; i < rows.length; i++) {
            const d = rows[i] - rows[i - 1];
            s += d * d;
        }
        return s;
    };
    let best = 0, bestScore = -1;
    for (let a = -maxAngle; a <= maxAngle; a += 0.5) {
        const s = score(a);
        if (s > bestScore) { bestScore = s; best = a; }
    }
    const coarse = best;
    for (let a = coarse - 0.5; a <= coarse + 0.5; a += 0.1) {
        const s = score(a);
        if (s > bestScore) { bestScore = s; best = a; }
    }
    return Math.round(best * 10) / 10;
}

function binarize(img, threshold) {
    const out = makeGrayImage(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) out.data[i] = img.data[i] > threshold ? 255 : 0;
    return out;
}

// ---------- 3. Evening out the light ----------

// Divides each pixel by the paper's own brightness around it, so a
// shadow across the receipt disappears; then stretches the result
// so the paper is white and the print black.
function flattenReceiptLight(img, radius) {
    const small = Math.max(1, Math.round(radius / 4));
    // Work out the paper's brightness on a quarter-size copy: the
    // lightest pixel nearby (print erased), then smoothed.
    const qw = Math.max(1, Math.round(img.width / 4));
    const qh = Math.max(1, Math.round(img.height / 4));
    const quarter = resizeGray(img, qw, qh);
    const paper = boxBlurGray(maxFilterGray(quarter, small), small);
    const bg = resizeGray(paper, img.width, img.height);
    const out = makeGrayImage(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) {
        const b = Math.max(24, bg.data[i]);
        out.data[i] = Math.min(255, (img.data[i] / b) * 255);
    }
    return stretchContrast(out, 0.01, 0.6);
}

// Maps the darkest `lowShare` of pixels to black and everything at
// or above the `highShare` point to white.
function stretchContrast(img, lowShare, highShare) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < img.data.length; i++) hist[img.data[i]]++;
    const at = share => {
        let count = 0;
        const target = img.data.length * share;
        for (let v = 0; v < 256; v++) {
            count += hist[v];
            if (count >= target) return v;
        }
        return 255;
    };
    const lo = at(lowShare);
    const hi = Math.max(lo + 30, at(highShare));
    const out = makeGrayImage(img.width, img.height);
    const scale = 255 / (hi - lo);
    for (let i = 0; i < img.data.length; i++) out.data[i] = (img.data[i] - lo) * scale;
    return out;
}

// ---------- 5. Sharpening ----------

function unsharpGray(img, radius, amount) {
    const blur = boxBlurGray(img, radius);
    const out = makeGrayImage(img.width, img.height);
    for (let i = 0; i < img.data.length; i++) {
        out.data[i] = img.data[i] + (img.data[i] - blur.data[i]) * amount;
    }
    return out;
}

// The box around the print on a cleaned-up page, so the margins
// (and any table showing past the paper) are cut away.
function findInkBox(binary) {
    const { width, height, data } = binary;
    const rowInk = new Array(height).fill(0);
    const colInk = new Array(width).fill(0);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[y * width + x] === 0) { rowInk[y]++; colInk[x]++; }
        }
    }
    // Rows or columns that are nearly all ink are photo edges, not
    // print; ignore them.
    const isInk = (count, size) => count >= 2 && count < size * 0.5;
    let x0 = 0, x1 = width - 1, y0 = 0, y1 = height - 1;
    while (x0 < x1 && !isInk(colInk[x0], height)) x0++;
    while (x1 > x0 && !isInk(colInk[x1], height)) x1--;
    while (y0 < y1 && !isInk(rowInk[y0], width)) y0++;
    while (y1 > y0 && !isInk(rowInk[y1], width)) y1--;
    if (x1 - x0 < width * 0.2 || y1 - y0 < height * 0.2) return null;
    return { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

// The typical height of a letter, in pixels: the middle height of
// the letter-sized blobs of ink. Works on a tilted or curled page,
// where rows of print run into each other.
function estimateLineHeight(binary) {
    const { width, height, data } = binary;
    const seen = new Uint8Array(width * height);
    const heights = [];
    const stack = [];
    const maxBlob = height * 0.06;
    for (let start = 0; start < data.length; start++) {
        if (data[start] !== 0 || seen[start]) continue;
        let minY = height, maxY = 0, minX = width, maxX = 0, count = 0;
        stack.push(start);
        seen[start] = 1;
        while (stack.length) {
            const i = stack.pop();
            const x = i % width;
            const y = (i - x) / width;
            count++;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (x > 0 && data[i - 1] === 0 && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
            if (x < width - 1 && data[i + 1] === 0 && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
            if (y > 0 && data[i - width] === 0 && !seen[i - width]) { seen[i - width] = 1; stack.push(i - width); }
            if (y < height - 1 && data[i + width] === 0 && !seen[i + width]) { seen[i + width] = 1; stack.push(i + width); }
        }
        const h = maxY - minY + 1;
        const w = maxX - minX + 1;
        // Letter-shaped: taller than a dot, not a long rule or a
        // big logo, and not much wider than tall.
        if (h >= 6 && h <= maxBlob && w <= h * 1.6 && count >= h) heights.push(h);
    }
    if (heights.length < 10) return 0;
    heights.sort((a, b) => a - b);
    // The upper middle: capitals and digits, not dots and commas.
    return heights[Math.floor(heights.length * 0.6)];
}

// ---------- Flattening a curled receipt ----------

// Thermal paper curls, so one end of a printed line can sit lower
// than the other ("TOTAL:" level, the amount sagging to the right).
// The page is cut into side-by-side strips; each strip is slid up
// or down, a little at a time down the page, until its lines meet
// the lines of the strip next to it.
function straightenReceiptLines(img, lineHeight) {
    if (!lineHeight || lineHeight < 6) return { image: img, moved: 0 };
    const { width, height } = img;
    const columns = 6;
    const colWidth = width / columns;
    const bin = binarize(img, Math.min(170, otsuThreshold(img)));
    // Ink per row in each strip, lightly smoothed.
    const profiles = [];
    for (let c = 0; c < columns; c++) {
        const x0 = Math.round(c * colWidth);
        const x1 = Math.round((c + 1) * colWidth);
        const raw = new Float64Array(height);
        for (let y = 0; y < height; y++) {
            let n = 0;
            for (let x = x0; x < x1; x++) if (bin.data[y * width + x] === 0) n++;
            raw[y] = n;
        }
        const smooth = new Float64Array(height);
        for (let y = 0; y < height; y++) {
            let sum = 0, count = 0;
            for (let k = -1; k <= 1; k++) {
                if (y + k >= 0 && y + k < height) { sum += raw[y + k]; count++; }
            }
            smooth[y] = sum / count;
        }
        profiles.push({ data: smooth, width: x1 - x0 });
    }

    const window = Math.round(lineHeight * 5);
    const stepY = Math.max(4, Math.round(lineHeight * 1.5));
    const maxStep = Math.max(2, Math.round(lineHeight * 0.4));
    const centres = [];
    for (let y = Math.round(window / 2); y < height - window / 2; y += stepY) centres.push(y);
    if (!centres.length) return { image: img, moved: 0 };

    // How far strip b must move to line up with strip a around row yc.
    const relativeShift = (a, b, yc, base) => {
        const y0 = Math.max(0, Math.round(yc - window / 2));
        const y1 = Math.min(height, Math.round(yc + window / 2));
        const pa = profiles[a].data;
        const pb = profiles[b].data;
        let inkA = 0, inkB = 0;
        for (let y = y0; y < y1; y++) { inkA += pa[y]; inkB += pb[y]; }
        const minInk = (y1 - y0) * 0.02;
        if (inkA / profiles[a].width < minInk || inkB / profiles[b].width < minInk) return null;
        let best = 0, bestScore = -Infinity, zeroScore = 0;
        for (let s = -maxStep; s <= maxStep; s++) {
            let score = 0;
            for (let y = y0; y < y1; y++) {
                const ya = y + base.a;
                const yb = y + base.b + s;
                if (ya < 0 || yb < 0 || ya >= height || yb >= height) continue;
                score += pa[ya] * pb[yb];
            }
            if (s === 0) zeroScore = score;
            if (score > bestScore) { bestScore = score; best = s; }
        }
        // Only move for a clear improvement.
        return bestScore > zeroScore * 1.05 ? best : 0;
    };

    // shifts[i][c]: rows to look down (positive) in strip c at
    // centre i. The middle strip stays put; the others are chained
    // outwards from it.
    const middle = Math.floor(columns / 2);
    const shifts = centres.map(yc => {
        const row = new Array(columns).fill(0);
        for (let c = middle + 1; c < columns; c++) {
            const s = relativeShift(c - 1, c, yc, { a: row[c - 1], b: row[c - 1] });
            row[c] = row[c - 1] + (s || 0);
        }
        for (let c = middle - 1; c >= 0; c--) {
            const s = relativeShift(c + 1, c, yc, { a: row[c + 1], b: row[c + 1] });
            row[c] = row[c + 1] + (s || 0);
        }
        return row;
    });
    // Smooth down the page: a lone jump is noise.
    const smoothed = shifts.map((row, i) => row.map((_, c) => {
        const vals = [shifts[i - 1]?.[c], row[c], shifts[i + 1]?.[c]].filter(v => v !== undefined).sort((a, b) => a - b);
        return vals[Math.floor(vals.length / 2)];
    }));
    let moved = 0;
    smoothed.forEach(row => row.forEach(v => { moved = Math.max(moved, Math.abs(v)); }));
    if (moved < 2) return { image: img, moved: 0 };

    // Shift at any (x, y), blended between strip centres and rows.
    const out = makeGrayImage(width, height);
    const shiftAtRow = new Float64Array(columns);
    for (let y = 0; y < height; y++) {
        let i = 0;
        while (i < centres.length - 1 && centres[i + 1] <= y) i++;
        const j = Math.min(centres.length - 1, i + 1);
        const t = j === i ? 0 : Math.max(0, Math.min(1, (y - centres[i]) / (centres[j] - centres[i])));
        for (let c = 0; c < columns; c++) shiftAtRow[c] = smoothed[i][c] * (1 - t) + smoothed[j][c] * t;
        for (let x = 0; x < width; x++) {
            const fc = Math.max(0, Math.min(columns - 1, x / colWidth - 0.5));
            const c0 = Math.floor(fc);
            const c1 = Math.min(columns - 1, c0 + 1);
            const w = fc - c0;
            const sy = y + shiftAtRow[c0] * (1 - w) + shiftAtRow[c1] * w;
            const y0 = Math.floor(sy);
            if (y0 < 0 || y0 >= height - 1) {
                out.data[y * width + x] = 255;
                continue;
            }
            const wy = sy - y0;
            out.data[y * width + x] = img.data[y0 * width + x] * (1 - wy) + img.data[(y0 + 1) * width + x] * wy;
        }
    }
    return { image: out, moved };
}

// Text this tall (cap height, in pixels) reads best.
const RECEIPT_TARGET_LINE = 34;
// The cleaned-up image never gets bigger than this on its long
// side, so phones don't run out of memory.
const RECEIPT_MAX_OUTPUT = 2600;

// The whole clean-up. `options.thicken` joins dot-matrix print
// (used on a second try when the first reading misses things).
// Returns { image, steps } where steps says what was done.
function cleanReceiptImage(gray, options = {}) {
    const steps = { cropped: false, angle: 0, scale: 1, lineHeight: 0 };

    // 1. Crop to the paper, judged on a small copy.
    const analysisScale = Math.min(1, 500 / Math.max(gray.width, gray.height));
    const small = resizeGray(gray, gray.width * analysisScale, gray.height * analysisScale);
    let work = gray;
    const paper = findReceiptPaper(small);
    if (paper) {
        const pad = 0.01;
        work = cropGray(gray, {
            x: (paper.x / analysisScale) - gray.width * pad,
            y: (paper.y / analysisScale) - gray.height * pad,
            width: (paper.width / analysisScale) + gray.width * pad * 2,
            height: (paper.height / analysisScale) + gray.height * pad * 2
        });
        steps.cropped = true;
    }

    // Keep the work a sensible size: big phone photos are shrunk
    // first (the reader doesn't need 12 megapixels).
    const firstScale = Math.min(1, 2400 / Math.max(work.width, work.height));
    if (firstScale < 1) work = resizeGray(work, work.width * firstScale, work.height * firstScale);

    // 3. Even out the light (before straightening, so the corners
    //    that turn in stay white).
    work = flattenReceiptLight(work, Math.max(8, Math.round(Math.min(work.width, work.height) / 30)));

    // 2. Straighten, judged on a small copy of the print.
    const s2 = Math.min(1, 700 / Math.max(work.width, work.height));
    const smallFlat = resizeGray(work, work.width * s2, work.height * s2);
    // Judged on the middle of the page, away from the table or
    // fingers that may show at the edges.
    const middle = cropGray(smallFlat, {
        x: smallFlat.width * 0.08, y: smallFlat.height * 0.08,
        width: smallFlat.width * 0.84, height: smallFlat.height * 0.84
    });
    const angle = estimateReceiptSkew(binarize(middle, Math.min(170, otsuThreshold(middle))));
    if (Math.abs(angle) >= 0.3) {
        work = rotateGray(work, -angle);
        steps.angle = angle;
    }

    // Trim to the print with a margin.
    const t = Math.min(170, otsuThreshold(work));
    const bin = binarize(work, t);
    const ink = findInkBox(bin);
    if (ink) {
        const m = Math.round(Math.min(work.width, work.height) * 0.03);
        work = cropGray(work, { x: ink.x - m, y: ink.y - m, width: ink.width + 2 * m, height: ink.height + 2 * m });
    }

    // 4. Size the print to what the reader likes best.
    const lineHeight = estimateLineHeight(binarize(work, t));
    steps.lineHeight = lineHeight;
    let scale = lineHeight ? (options.targetLine || RECEIPT_TARGET_LINE) / lineHeight : 1;
    scale = Math.max(0.5, Math.min(3, scale));
    scale = Math.min(scale, RECEIPT_MAX_OUTPUT / Math.max(work.width, work.height));
    if (Math.abs(scale - 1) > 0.05) {
        work = resizeGray(work, work.width * scale, work.height * scale);
        steps.scale = Math.round(scale * 100) / 100;
    }

    // Line up the ends of curled lines.
    if (options.flatten !== false) {
        const lh = estimateLineHeight(binarize(work, Math.min(170, otsuThreshold(work))));
        const flat = straightenReceiptLines(work, lh);
        work = flat.image;
        steps.curl = flat.moved;
    }

    // Dot-matrix print: darken towards the nearest ink so the dots
    // join up into strokes.
    if (options.thicken) {
        work = minFilterGray(work, 1);
        work = boxBlurGray(work, 1);
    }

    // 5. Sharpen.
    work = unsharpGray(work, 2, options.thicken ? 0.4 : 0.8);
    return { image: work, steps };
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        makeGrayImage, rgbaToGray, grayToRgba, resizeGray, cropGray, rotateGray,
        otsuThreshold, boxBlurGray, findReceiptPaper, estimateReceiptSkew,
        flattenReceiptLight, findInkBox, estimateLineHeight, cleanReceiptImage, binarize
    };
}
