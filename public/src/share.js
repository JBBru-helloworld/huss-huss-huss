// Photos: the current frame + hand boxes + rep count as a PNG. Nothing is uploaded.

export const hussLabel = (n) => `${n} ${n === 1 ? "huss" : "husses"}`;

/** The part of the camera frame (in video pixels) that the window shows with object-fit: cover. */
export function visibleCrop(vw, vh, ew, eh) {
  const scale = Math.max(ew / vw, eh / vh);
  const sw = Math.round(ew / scale);
  const sh = Math.round(eh / scale);
  return { sx: Math.round((vw - sw) / 2), sy: Math.round((vh - sh) / 2), sw, sh };
}

/**
 * Composes the photo from exactly what the window shows: the visible crop of the (mirrored) camera,
 * the hand boxes, any HUSS! stamps on screen, and a caption with the count.
 * @param {{video: HTMLVideoElement, overlay: HTMLCanvasElement, reps: number,
 *   stamps?: {fx:number, fy:number, text:string, rot:number, size?:number}[]}} o
 *   stamps: centre and font size as fractions of the window, so they land where the user saw them
 */
export async function composeShot({ video, overlay, reps, stamps = [] }) {
  const r = overlay.getBoundingClientRect();
  const { sx, sy, sw, sh } = visibleCrop(video.videoWidth, video.videoHeight, r.width, r.height);
  const band = Math.round(Math.max(sh * 0.13, sw * 0.16));
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh + band;
  const g = c.getContext("2d");

  // mirrored frame, as the user sees it (the crop is centred, so mirroring keeps the same window)
  g.save();
  g.translate(sw, 0);
  g.scale(-1, 1);
  g.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
  g.restore();

  // the overlay canvas covers exactly the window, so it maps 1:1 onto the crop
  g.drawImage(overlay, 0, 0, overlay.width, overlay.height, 0, 0, sw, sh);

  for (const st of stamps) {
    g.save();
    g.translate(st.fx * sw, st.fy * sh);
    g.rotate((st.rot * Math.PI) / 180);
    const size = Math.round(st.size ? st.size * sw : Math.min(sw * 0.24, sh * 0.2));
    g.font = `${size}px "Bowlby One", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = size * 0.1;
    g.strokeStyle = "#0D0C22";
    g.fillStyle = "#0D0C22";
    g.fillText(st.text, size * 0.06, size * 0.06);
    g.strokeText(st.text, 0, 0);
    g.fillStyle = "#FFA62B";
    g.fillText(st.text, 0, 0);
    g.restore();
  }

  // caption band, sized to the photo's width so it fits portrait crops too
  const label = hussLabel(reps);
  g.fillStyle = "#0D0C22";
  g.fillRect(0, sh, sw, band);
  const pad = band * 0.35;
  g.textBaseline = "middle";
  g.fillStyle = "#FFA62B";
  g.font = `${Math.round(Math.min(band * 0.5, sw * 0.085))}px "Bowlby One", sans-serif`;
  g.fillText(label, pad, sh + band / 2);
  g.fillStyle = "#FFF3D9";
  g.font = `600 ${Math.round(Math.min(band * 0.24, sw * 0.04))}px "Instrument Sans", sans-serif`;
  g.textAlign = "right";
  g.fillText("huss.jbbru.com", sw - pad, sh + band / 2);

  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return { blob, url: URL.createObjectURL(blob), label };
}

export function canShareFiles() {
  try {
    return !!navigator.canShare?.({ files: [new File([""], "huss.png", { type: "image/png" })] });
  } catch {
    return false;
  }
}

export async function sharePhoto({ blob, label }) {
  const file = new File([blob], "huss.png", { type: "image/png" });
  try {
    await navigator.share({ files: [file], title: "Huss Huss Huss", text: `${label} while the town partied. huss.jbbru.com` });
    return "shared";
  } catch (e) {
    return e.name === "AbortError" ? "cancelled" : "failed";
  }
}

export function savePhoto({ url }) {
  const a = document.createElement("a");
  a.href = url;
  a.download = `huss-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
  a.click();
}
