// Client-side Plant Vision & Per-Bay Map Snapshot Utilities
// 1. Auto-crops per-bay screenshots from the Greenhouse Layout Map image
// 2. Estimates leaf count and plant height (cm) calibrated for a fixed camera distance (default: 45 cm)

export const RECOMMENDED_DISTANCE_CM = 45;

/**
 * Automatically capture a cropped screenshot around each bay's (x%, y%) pin
 * from the Greenhouse Layout Map image.
 */
export function captureBayThumbnails(mapImageSrc, sections = [], containerAspect = 16 / 11) {
  return new Promise((resolve) => {
    if (!mapImageSrc || !Array.isArray(sections) || sections.length === 0) {
      resolve({});
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      if (!iw || !ih) {
        resolve({});
        return;
      }

      // Compute the exact visible rectangle produced by CSS `object-fit: cover; object-position: center;`
      const imgAspect = iw / ih;
      let visW = iw;
      let visH = ih;
      let visX = 0;
      let visY = 0;
      if (imgAspect > containerAspect) {
        visW = ih * containerAspect;
        visX = (iw - visW) / 2;
      } else if (imgAspect < containerAspect) {
        visH = iw / containerAspect;
        visY = (ih - visH) / 2;
      }

      const cropW = Math.max(80, Math.round(visW * 0.22));
      const cropH = Math.max(60, Math.round(visH * 0.26));
      const outW = 240;
      const outH = 168;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({});
        return;
      }

      const snapshots = {};
      for (const bay of sections) {
        const xPct = Math.max(3, Math.min(97, Number(bay.x) || 50)) / 100;
        const yPct = Math.max(3, Math.min(97, Number(bay.y) || 50)) / 100;

        // Map bay (x%, y%) inside the visible object-fit: cover rectangle
        const centerX = visX + xPct * visW;
        const centerY = visY + yPct * visH;

        let sx = Math.round(centerX - cropW / 2);
        let sy = Math.round(centerY - cropH / 2);
        sx = Math.max(0, Math.min(iw - cropW, sx));
        sy = Math.max(0, Math.min(ih - cropH, sy));

        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

        // Subtle circle marker at the exact bay pin location inside the crop
        const pinX = ((centerX - sx) / cropW) * outW;
        const pinY = ((centerY - sy) / cropH) * outH;
        ctx.save();
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pinX, pinY, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        try {
          snapshots[bay.id] = canvas.toDataURL('image/jpeg', 0.8);
        } catch (e) {
          // Canvas tainted by cross-origin image; skip
        }
      }

      resolve(snapshots);
    };
    img.onerror = () => resolve({});
    img.src = mapImageSrc;
  });
}

function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

/**
 * Simple client-side vision model for estimating leaf count & plant height (cm).
 * Assumes a fixed camera distance (default 45 cm) where full vertical frame ≈ 36 cm
 * (typical smartphone 26mm-eq vertical FOV ~44° at 45 cm).
 */
export function analyzePlantImage(imageSrc, { distanceCm = RECOMMENDED_DISTANCE_CM } = {}) {
  return new Promise((resolve, reject) => {
    if (!imageSrc) {
      reject(new Error('No image provided'));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const rawW = img.naturalWidth || img.width;
      const rawH = img.naturalHeight || img.height;
      if (!rawW || !rawH) {
        reject(new Error('Invalid image dimensions'));
        return;
      }

      // Normalize to max 320px height for fast, consistent morphological filtering
      const scale = Math.min(1, 320 / Math.max(rawW, rawH));
      const w = Math.max(64, Math.round(rawW * scale));
      const h = Math.max(64, Math.round(rawH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const mask = new Uint8Array(w * h);
      const orangeRows = new Int32Array(h);

      // 1. Segment warm/olive-green plant leaves (excluding teal greenhouse mesh & orange PVC pipe)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const { h: hue, s, v } = rgbToHsv(r, g, b);

          // Detect orange PVC pipe baseline in lower half of image
          if (y > h * 0.5 && hue >= 12 && hue <= 42 && s > 0.35 && v > 0.35 && r > g && g > b) {
            orangeRows[y]++;
          }

          // Plant foliage: warm green (hue 62°–132°), solid green dominance over blue & red
          const isWarmFoliage =
            hue >= 62 &&
            hue <= 132 &&
            s >= 0.24 &&
            v >= 0.16 &&
            v <= 0.92 &&
            (g - b) >= 18 &&
            (g - r) >= 4;

          if (isWarmFoliage) {
            mask[y * w + x] = 1;
          }
        }
      }

      // 2. Morphological denoise (3x3 neighbor count >= 5 removes thin 1-2px background mesh lines)
      const clean = new Uint8Array(w * h);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          if (!mask[y * w + x]) continue;
          let neighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              neighbors += mask[(y + dy) * w + (x + dx)];
            }
          }
          if (neighbors >= 5) {
            clean[y * w + x] = 1;
          }
        }
      }

      // Keep main plant zone (ignore tiny isolated fragments at extreme edges)
      let minX = w, maxX = 0, minY = h, maxY = 0;
      let foliagePixels = 0;
      for (let y = Math.round(h * 0.04); y < Math.round(h * 0.94); y++) {
        for (let x = Math.round(w * 0.04); x < Math.round(w * 0.96); x++) {
          if (clean[y * w + x]) {
            foliagePixels++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      // Detect orange PVC pipe top edge as a physical plant-base reference if clearly visible
      let pipeTopY = null;
      const pipeThreshold = Math.round(w * 0.28);
      for (let y = Math.round(h * 0.55); y < h; y++) {
        if (orangeRows[y] >= pipeThreshold) {
          pipeTopY = y;
          break;
        }
      }

      // If pipe is visible below foliage, use pipeTopY - small cup offset as reference base when close
      const effectiveBaseY = pipeTopY && pipeTopY >= maxY - Math.round(h * 0.08)
        ? Math.min(maxY, pipeTopY)
        : maxY;

      const pixelHeight = foliagePixels > 20 ? Math.max(1, effectiveBaseY - minY) : 0;
      const pixelWidth = foliagePixels > 20 ? Math.max(1, maxX - minX) : 0;

      // Fixed-distance pinhole calibration: at 45 cm, vertical frame ≈ 36 cm (0.80 * distanceCm)
      const frameHeightCm = Math.max(10, Number(distanceCm) || RECOMMENDED_DISTANCE_CM) * 0.8;
      const cmPerPx = frameHeightCm / h;
      const heightCm = +(pixelHeight * cmPerPx).toFixed(1);
      const canopyWidthCm = +(pixelWidth * cmPerPx).toFixed(1);

      // 3. Connected-component leaf counting + area-based cluster splitting for overlapping leaves
      const visited = new Uint8Array(w * h);
      const minLeafArea = Math.max(18, Math.round((w * h) * 0.00055));
      const avgSingleLeafArea = Math.max(90, Math.round((w * h) * 0.0022));
      const leafMarkers = [];
      let totalLeaves = 0;

      const stackX = new Int32Array(w * h);
      const stackY = new Int32Array(w * h);

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const idx = y * w + x;
          if (!clean[idx] || visited[idx]) continue;

          let top = 0;
          stackX[top] = x;
          stackY[top] = y;
          top++;
          visited[idx] = 1;

          let area = 0;
          let sumX = 0;
          let sumY = 0;

          while (top > 0) {
            top--;
            const cx = stackX[top];
            const cy = stackY[top];
            area++;
            sumX += cx;
            sumY += cy;

            const dirs = [
              [1, 0], [-1, 0], [0, 1], [0, -1],
              [1, 1], [-1, -1], [1, -1], [-1, 1]
            ];
            for (let d = 0; d < 8; d++) {
              const nx = cx + dirs[d][0];
              const ny = cy + dirs[d][1];
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                const nIdx = ny * w + nx;
                if (clean[nIdx] && !visited[nIdx]) {
                  visited[nIdx] = 1;
                  stackX[top] = nx;
                  stackY[top] = ny;
                  top++;
                }
              }
            }
          }

          if (area >= minLeafArea) {
            const estimatedInCluster = Math.max(1, Math.min(18, Math.round(area / avgSingleLeafArea)));
            totalLeaves += estimatedInCluster;
            leafMarkers.push({
              x: sumX / area,
              y: sumY / area,
              count: estimatedInCluster
            });
          }
        }
      }

      // 4. Render annotated preview image with height ruler + leaf markers
      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const outCtx = outCanvas.getContext('2d');
      outCtx.drawImage(img, 0, 0, w, h);

      if (foliagePixels > 20) {
        // Bounding box
        outCtx.strokeStyle = '#10b981';
        outCtx.lineWidth = 2;
        outCtx.strokeRect(minX, minY, pixelWidth, pixelHeight);

        // Top & base horizontal ruler lines
        outCtx.strokeStyle = '#f59e0b';
        outCtx.setLineDash([4, 3]);
        outCtx.beginPath();
        outCtx.moveTo(Math.max(4, minX - 10), minY);
        outCtx.lineTo(Math.min(w - 4, maxX + 10), minY);
        outCtx.moveTo(Math.max(4, minX - 10), effectiveBaseY);
        outCtx.lineTo(Math.min(w - 4, maxX + 10), effectiveBaseY);
        outCtx.stroke();
        outCtx.setLineDash([]);

        // Height badge
        const badgeText = `${heightCm} cm`;
        outCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        outCtx.fillRect(Math.max(4, minX), Math.max(4, minY - 18), 58, 16);
        outCtx.fillStyle = '#34d399';
        outCtx.font = 'bold 10px sans-serif';
        outCtx.fillText(badgeText, Math.max(8, minX + 4), Math.max(15, minY - 6));

        // Leaf cluster markers
        leafMarkers.forEach((m) => {
          outCtx.fillStyle = 'rgba(16, 185, 129, 0.9)';
          outCtx.beginPath();
          outCtx.arc(m.x, m.y, 4, 0, Math.PI * 2);
          outCtx.fill();
          outCtx.strokeStyle = '#ffffff';
          outCtx.lineWidth = 1.2;
          outCtx.stroke();
        });
      }

      const confidence = foliagePixels > 20
        ? Math.min(96, Math.max(72, Math.round(74 + (foliagePixels / (w * h)) * 90)))
        : 0;

      resolve({
        leafCount: totalLeaves,
        heightCm,
        canopyWidthCm,
        confidence,
        distanceCm: Number(distanceCm) || RECOMMENDED_DISTANCE_CM,
        pipeDetected: pipeTopY !== null,
        annotatedImageUrl: outCanvas.toDataURL('image/jpeg', 0.88)
      });
    };

    img.onerror = () => reject(new Error('Could not load image for analysis'));
    img.src = imageSrc;
  });
}
