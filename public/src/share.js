// Share a shot: the current frame + boxes + rep count as a PNG. Nothing is uploaded.

export async function shareShot({ video, overlay, reps }) {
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
  g.drawImage(overlay, 0, 0, overlay.width, overlay.height, ox / s, oy / s, r.width / s, r.height / s);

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
  const file = new File([blob], "huss.png", { type: "image/png" });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Huss Huss Huss", text: `${label} while the town partied. huss.jbbru.com` });
      return "shared";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "huss.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return "downloaded";
}
