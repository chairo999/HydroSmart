// Client-side Plant Vision & Per-Bay Map Snapshot Utilities
// 1. Auto-crops per-bay screenshots from the Greenhouse Layout Map image
// 2. Isolates ONLY the foreground target plant above its net cup / PVC pipe
// 3. Calibrates real-world cm using detected PVC NFT pipe diameter (~9.5 cm) or camera distance

export const RECOMMENDED_DISTANCE_CM = 45;
const PVC_PIPE_DIAMETER_CM = 9.5; // Standard ~3.5"-4" hydroponic NFT PVC pipe height in frame

/**
 * Automatically capture a cropped screenshot around each bay's (x%, y%) pin
 * from the Greenhouse Layout Map image (using the same 16:11 object-fit:cover framing).
 * Returns { [bayId]: { displayUrl, cleanUrl, pinXNorm, pinYNorm } }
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
      const outW = 280;
      const outH = 196;

      const cleanCanvas = document.createElement('canvas');
      cleanCanvas.width = outW;
      cleanCanvas.height = outH;
      const cleanCtx = cleanCanvas.getContext('2d');

      const dispCanvas = document.createElement('canvas');
      dispCanvas.width = outW;
      dispCanvas.height = outH;
      const dispCtx = dispCanvas.getContext('2d');

      if (!cleanCtx || !dispCtx) {
        resolve({});
        return;
      }

      const snapshots = {};
      for (const bay of sections) {
        const xPct = Math.max(3, Math.min(97, Number(bay.x) || 50)) / 100;
        const yPct = Math.max(3, Math.min(97, Number(bay.y) || 50)) / 100;

        const centerX = visX + xPct * visW;
        const centerY = visY + yPct * visH;

        let sx = Math.round(centerX - cropW / 2);
        let sy = Math.round(centerY - cropH / 2);
        sx = Math.max(0, Math.min(iw - cropW, sx));
        sy = Math.max(0, Math.min(ih - cropH, sy));

        cleanCtx.clearRect(0, 0, outW, outH);
        cleanCtx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

        dispCtx.clearRect(0, 0, outW, outH);
        dispCtx.drawImage(cleanCanvas, 0, 0);

        const pinXNorm = Math.max(0.1, Math.min(0.9, (centerX - sx) / cropW));
        const pinYNorm = Math.max(0.1, Math.min(0.9, (centerY - sy) / cropH));
        const pinX = pinXNorm * outW;
        const pinY = pinYNorm * outH;

        dispCtx.save();
        dispCtx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
        dispCtx.lineWidth = 2;
        dispCtx.beginPath();
        dispCtx.arc(pinX, pinY, 12, 0, Math.PI * 2);
        dispCtx.stroke();
        dispCtx.restore();

        try {
          snapshots[bay.id] = {
            displayUrl: dispCanvas.toDataURL('image/jpeg', 0.84),
            cleanUrl: cleanCanvas.toDataURL('image/jpeg', 0.86),
            pinXNorm,
            pinYNorm
          };
        } catch (e) {
          // Canvas tainted by cross-origin image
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
 * Simple client-side vision model for estimating leaf count & plant height (cm)
 * for a SINGLE target plant.
 * - Filters out teal/cyan shade-net mesh & distant low-saturation trees
 * - Detects the orange PVC pipe & white net cup near the center anchor to isolate ONLY the target plant
 * - Calibrates physical cm/px from the detected PVC pipe diameter (~9.5 cm) or fixed camera distance
 */
export function analyzePlantImage(
  imageSrc,
  { distanceCm = RECOMMENDED_DISTANCE_CM, anchorXNorm = 0.5, anchorYNorm = 0.55 } = {}
) {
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
      const orangeMask = new Uint8Array(w * h);
      const whiteMask = new Uint8Array(w * h);

      // 1. Classify foreground foliage, orange PVC pipe, and white net cup
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const { h: hue, s, v } = rgbToHsv(r, g, b);

          // Orange PVC NFT pipe
          if (hue >= 10 && hue <= 42 && s >= 0.34 && v >= 0.32 && r > g && g > b) {
            orangeMask[y * w + x] = 1;
          }

          // White net cup
          if (s <= 0.22 && v >= 0.72 && r >= 165 && g >= 165 && b >= 165) {
            whiteMask[y * w + x] = 1;
          }

          // Foreground plant foliage: warm/olive leaf green (58°–118°), strong green-vs-blue contrast
          // Excludes cyan/teal shade-net mesh (hue > 125°) and washed-out distant trees
          const isLeaf =
            hue >= 58 &&
            hue <= 118 &&
            s >= 0.28 &&
            v >= 0.14 &&
            v <= 0.88 &&
            (g - b) >= 24 &&
            (g - r) >= 3 &&
            b <= g * 0.76;

          if (isLeaf) {
            mask[y * w + x] = 1;
          }
        }
      }

      // 2. Morphological cleanup (denoise thin 1-2px mesh lines)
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

      // 3. Locate the PVC pipe band near or below the target anchor
      const anchorX = Math.round(anchorXNorm * w);
      const anchorY = Math.round(anchorYNorm * h);
      const searchLeft = Math.max(0, anchorX - Math.round(w * 0.35));
      const searchRight = Math.min(w - 1, anchorX + Math.round(w * 0.35));
      const bandWidth = Math.max(1, searchRight - searchLeft + 1);

      const orangeRowCounts = new Int32Array(h);
      for (let y = 0; y < h; y++) {
        let cnt = 0;
        for (let x = searchLeft; x <= searchRight; x++) {
          cnt += orangeMask[y * w + x];
        }
        orangeRowCounts[y] = cnt;
      }

      // Find strongest contiguous horizontal orange band (the PVC pipe holding this bay)
      let pipeTopY = null;
      let pipeBottomY = null;
      const pipeRowThresh = Math.round(bandWidth * 0.28);
      let bestPipeScore = 0;
      let curStart = -1;
      let curScore = 0;
      for (let y = Math.round(h * 0.32); y < h; y++) {
        if (orangeRowCounts[y] >= pipeRowThresh) {
          if (curStart === -1) {
            curStart = y;
            curScore = 0;
          }
          curScore += orangeRowCounts[y];
        } else if (curStart !== -1) {
          if (curScore > bestPipeScore && (y - curStart) >= Math.max(6, Math.round(h * 0.04))) {
            bestPipeScore = curScore;
            pipeTopY = curStart;
            pipeBottomY = y - 1;
          }
          curStart = -1;
          curScore = 0;
        }
      }
      if (curStart !== -1 && curScore > bestPipeScore && (h - curStart) >= Math.max(6, Math.round(h * 0.04))) {
        pipeTopY = curStart;
        pipeBottomY = h - 1;
      }

      // 4. Find the white net cup near (anchorX, pipeTopY) to anchor the exact plant stem base
      let cupCenterX = anchorX;
      let cupTopY = pipeTopY !== null ? pipeTopY : Math.round(h * 0.85);
      if (pipeTopY !== null) {
        const cupMinY = Math.max(0, pipeTopY - Math.round(h * 0.12));
        const cupMaxY = Math.min(h - 1, pipeTopY + Math.round(h * 0.12));
        const cupMinX = Math.max(0, anchorX - Math.round(w * 0.22));
        const cupMaxX = Math.min(w - 1, anchorX + Math.round(w * 0.22));
        let sumX = 0;
        let minWhiteY = cupMaxY;
        let whiteCnt = 0;
        for (let y = cupMinY; y <= cupMaxY; y++) {
          for (let x = cupMinX; x <= cupMaxX; x++) {
            if (whiteMask[y * w + x]) {
              sumX += x;
              if (y < minWhiteY) minWhiteY = y;
              whiteCnt++;
            }
          }
        }
        if (whiteCnt >= 18) {
          cupCenterX = Math.round(sumX / whiteCnt);
          cupTopY = Math.min(pipeTopY, minWhiteY + 2);
        }
      }

      // 5. Connected-component segmentation — keep ONLY components belonging to the target plant!
      const maxValidY = pipeTopY !== null ? Math.min(h - 2, pipeTopY + Math.round(h * 0.03)) : Math.round(h * 0.94);
      const minValidY = Math.round(h * 0.05);
      const maxHorizRadius = Math.round(w * 0.28);

      const visited = new Uint8Array(w * h);
      const minCompArea = Math.max(18, Math.round((w * h) * 0.0006));
      const components = [];
      const stackX = new Int32Array(w * h);
      const stackY = new Int32Array(w * h);

      for (let y = minValidY; y <= maxValidY; y++) {
        for (let x = 2; x < w - 2; x++) {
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
          let cMinX = w, cMaxX = 0, cMinY = h, cMaxY = 0;
          const pixels = [];

          while (top > 0) {
            top--;
            const cx = stackX[top];
            const cy = stackY[top];
            area++;
            sumX += cx;
            sumY += cy;
            if (cx < cMinX) cMinX = cx;
            if (cx > cMaxX) cMaxX = cx;
            if (cy < cMinY) cMinY = cy;
            if (cy > cMaxY) cMaxY = cy;
            pixels.push(cy * w + cx);

            const dirs = [
              [1, 0], [-1, 0], [0, 1], [0, -1],
              [1, 1], [-1, -1], [1, -1], [-1, 1]
            ];
            for (let d = 0; d < 8; d++) {
              const nx = cx + dirs[d][0];
              const ny = cy + dirs[d][1];
              if (nx >= 0 && nx < w && ny >= minValidY && ny <= maxValidY) {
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

          if (area >= minCompArea) {
            const centroidX = sumX / area;
            const centroidY = sumY / area;
            components.push({
              area,
              centroidX,
              centroidY,
              minX: cMinX,
              maxX: cMaxX,
              minY: cMinY,
              maxY: cMaxY,
              pixels
            });
          }
        }
      }

      // Pick the primary plant component closest to (cupCenterX, refY)
      const refY = pipeTopY !== null ? Math.max(minValidY, cupTopY - Math.round(h * 0.16)) : anchorY;
      let primaryComp = null;
      let bestDist = Infinity;
      for (const comp of components) {
        if (Math.abs(comp.centroidX - cupCenterX) > maxHorizRadius) continue;
        const dx = comp.centroidX - cupCenterX;
        const dy = comp.centroidY - refY;
        const dist = Math.hypot(dx, dy) - Math.sqrt(comp.area) * 0.6;
        if (dist < bestDist) {
          bestDist = dist;
          primaryComp = comp;
        }
      }

      // Keep the primary component + nearby leaf fragments belonging to the SAME plant
      const targetComponents = [];
      if (primaryComp) {
        targetComponents.push(primaryComp);
        const padX = Math.max(18, Math.round((primaryComp.maxX - primaryComp.minX) * 0.28));
        const padY = Math.max(16, Math.round((primaryComp.maxY - primaryComp.minY) * 0.25));
        for (const comp of components) {
          if (comp === primaryComp) continue;
          const overlapsX = comp.maxX >= primaryComp.minX - padX && comp.minX <= primaryComp.maxX + padX;
          const overlapsY = comp.maxY >= primaryComp.minY - padY && comp.minY <= primaryComp.maxY + padY;
          const nearCup = Math.abs(comp.centroidX - cupCenterX) <= Math.round(w * 0.22);
          if (overlapsX && overlapsY && nearCup) {
            targetComponents.push(comp);
          }
        }
      }

      let minX = w, maxX = 0, minY = h, maxY = 0;
      let foliagePixels = 0;
      const targetMask = new Uint8Array(w * h);
      for (const comp of targetComponents) {
        foliagePixels += comp.area;
        if (comp.minX < minX) minX = comp.minX;
        if (comp.maxX > maxX) maxX = comp.maxX;
        if (comp.minY < minY) minY = comp.minY;
        if (comp.maxY > maxY) maxY = comp.maxY;
        for (const pIdx of comp.pixels) {
          targetMask[pIdx] = 1;
        }
      }

      // 6. Physical scale calibration (cm/px)
      const pipePxHeight = (pipeTopY !== null && pipeBottomY !== null)
        ? Math.max(0, pipeBottomY - pipeTopY + 1)
        : 0;
      const usePipeCalibration = pipePxHeight >= Math.max(10, Math.round(h * 0.06)) && pipePxHeight <= Math.round(h * 0.45);

      const frameHeightCm = Math.max(10, Number(distanceCm) || RECOMMENDED_DISTANCE_CM) * 0.8;
      const cmPerPx = usePipeCalibration
        ? (PVC_PIPE_DIAMETER_CM / pipePxHeight)
        : (frameHeightCm / h);

      const effectiveBaseY = pipeTopY !== null
        ? Math.min(cupTopY, Math.max(maxY, cupTopY - 2))
        : maxY;

      const pixelHeight = foliagePixels > 20 ? Math.max(1, effectiveBaseY - minY) : 0;
      const pixelWidth = foliagePixels > 20 ? Math.max(1, maxX - minX) : 0;

      const heightCm = +(pixelHeight * cmPerPx).toFixed(1);
      const canopyWidthCm = +(pixelWidth * cmPerPx).toFixed(1);

      // 7. Leaf Counting INSIDE the isolated target plant ONLY
      let totalLeaves = 0;
      const leafMarkers = [];
      if (foliagePixels > 20) {
        const foliageAreaCm2 = foliagePixels * cmPerPx * cmPerPx;
        const avgLeafAreaCm2 = 8.5;
        totalLeaves = Math.max(1, Math.round(foliageAreaCm2 / avgLeafAreaCm2));

        const step = Math.max(10, Math.round(Math.max(pixelWidth, pixelHeight) / 5));
        for (let gy = minY; gy <= maxY; gy += step) {
          for (let gx = minX; gx <= maxX; gx += step) {
            let cnt = 0, sx = 0, sy = 0;
            for (let dy = 0; dy < step && gy + dy <= maxY; dy++) {
              for (let dx = 0; dx < step && gx + dx <= maxX; dx++) {
                if (targetMask[(gy + dy) * w + (gx + dx)]) {
                  cnt++;
                  sx += gx + dx;
                  sy += gy + dy;
                }
              }
            }
            if (cnt >= Math.max(8, Math.round(step * step * 0.22))) {
              leafMarkers.push({ x: sx / cnt, y: sy / cnt });
            }
          }
        }
      }

      // 8. Render annotated output image
      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const outCtx = outCanvas.getContext('2d');
      outCtx.drawImage(img, 0, 0, w, h);

      if (foliagePixels > 20) {
        outCtx.strokeStyle = '#10b981';
        outCtx.lineWidth = 2;
        outCtx.strokeRect(minX, minY, pixelWidth, pixelHeight);

        outCtx.strokeStyle = '#f59e0b';
        outCtx.setLineDash([4, 3]);
        outCtx.beginPath();
        outCtx.moveTo(Math.max(4, minX - 10), minY);
        outCtx.lineTo(Math.min(w - 4, maxX + 10), minY);
        outCtx.moveTo(Math.max(4, minX - 10), effectiveBaseY);
        outCtx.lineTo(Math.min(w - 4, maxX + 10), effectiveBaseY);
        outCtx.stroke();
        outCtx.setLineDash([]);

        const badgeText = `${heightCm} cm`;
        outCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        outCtx.fillRect(Math.max(4, minX), Math.max(4, minY - 18), 58, 16);
        outCtx.fillStyle = '#34d399';
        outCtx.font = 'bold 10px sans-serif';
        outCtx.fillText(badgeText, Math.max(8, minX + 4), Math.max(15, minY - 6));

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
        ? Math.min(96, Math.max(76, Math.round(78 + (usePipeCalibration ? 12 : 4) + (foliagePixels / (w * h)) * 30)))
        : 0;

      resolve({
        leafCount: totalLeaves,
        heightCm,
        canopyWidthCm,
        confidence,
        distanceCm: Number(distanceCm) || RECOMMENDED_DISTANCE_CM,
        pipeDetected: usePipeCalibration,
        calibrationSource: usePipeCalibration ? 'PVC Pipe (9.5 cm ref)' : `${Number(distanceCm) || RECOMMENDED_DISTANCE_CM} cm Distance`,
        annotatedImageUrl: outCanvas.toDataURL('image/jpeg', 0.88)
      });
    };

    img.onerror = () => reject(new Error('Could not load image for analysis'));
    img.src = imageSrc;
  });
}
