// MediaPipe Hand Landmarker, self-hosted under /vendor so no CDN is involved.
import { FilesetResolver, HandLandmarker } from "/vendor/mediapipe/vision_bundle.mjs";

const BASE = "/vendor/mediapipe";

export async function createTracker() {
  const fileset = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: `${BASE}/hand_landmarker.task`, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });

  let landmarker;
  try {
    landmarker = await HandLandmarker.createFromOptions(fileset, options("GPU"));
  } catch {
    landmarker = await HandLandmarker.createFromOptions(fileset, options("CPU"));
  }

  return {
    /**
     * Hands in mirrored, normalized coordinates (what the user sees).
     * MediaPipe labels handedness as if the frame were already mirrored; webcam frames are not,
     * so its "Left" is the user's right hand.
     */
    detect(video, tMs) {
      const r = landmarker.detectForVideo(video, tMs);
      return r.landmarks.map((points, i) => ({
        side: r.handedness[i]?.[0]?.categoryName === "Left" ? "right" : "left",
        // z is depth on roughly the same scale as x; used by the chop-pose check
        points: points.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })),
      }));
    },
  };
}
