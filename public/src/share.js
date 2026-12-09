// Photos: the current frame + hand boxes + rep count as a PNG. Nothing is uploaded.

/**
 * Composes the photo.
 * @param {{video: HTMLVideoElement, overlay: HTMLCanvasElement, reps: number, stamp?: {x:number,y:number}|null}} o
 *   stamp: where to bake in a "HUSS!" (normalized, mirrored coords) if the user chopped on the shutter.
 * @returns {Promise<{blob: Blob, url: string, label: string}>}
 */
export async function composeShot({ video, overlay, reps, stamp = null }) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const band = Math.round(vh * 0.16);
  const c = document.createElement("canvas");
  c.width = vw;
  c.height = vh + band;
  const g = c.getContext("2d");

  // mirrored frame, as the user sees it
  g.save();
  g.translate(vw, 0);
  g.scale(-1, 1);
  g.drawImage(video, 0, 0, vw, vh);
  g.restore();

  // overlay is drawn for the element's cover-crop; map it back onto the full frame
  const r = overlay.getBoundingClientRect();
  const s = Math.max(r.width / vw, r.height / vh);
  const ox = (r.width - vw * s) / 2;
  const oy = (r.height - vh * s) / 2;
  g.drawImage(overlay, 0, 0, overlay.width, overlay.height, -ox / s, -oy / s, r.width / s, r.height / s);

  if (stamp) {
    g.save();
    g.translate(stamp.x * vw, Math.max(vh * 0.2, stamp.y * vh - vh * 0.08));
    g.rotate((-5 * Math.PI) / 180);
    g.font = `${Math.round(vh * 0.2)}px "Bowlby One", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = vh * 0.02;
    g.strokeStyle = "#0D0C22";
    g.fillStyle = "#0D0C22";
    g.fillText("HUSS!", vh * 0.012, vh * 0.012);
    g.strokeText("HUSS!", 0, 0);
    g.fillStyle = "#FFA62B";
    g.fillText("HUSS!", 0, 0);
    g.restore();
  }

  // caption band
  g.fillStyle = "#0D0C22";
  g.fillRect(0, vh, vw, band);
  g.fillStyle = "#FFA62B";
  g.font = `${Math.round(band * 0.5)}px "Bowlby One", sans-serif`;
  g.textBaseline = "middle";
  const label = `${reps} ${reps === 1 ? "huss" : "hisses"}`;
  g.fillText(label, band * 0.4, vh + band / 2);
  g.fillStyle = "#FFF3D9";
  g.font = `600 ${Math.round(band * 0.24)}px "Instrument Sans", sans-serif`;
  g.textAlign = "right";
  g.fillText("huss.jbbru.com", vw - band * 0.4, vh + band / 2);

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
