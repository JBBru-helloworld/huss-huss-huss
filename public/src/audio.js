// Web Audio player that cycles through the huss clips with no playback lag.

export function createAudio(urls) {
  let ctx = null;
  let out = null;
  let buffers = [];
  let next = 0;

  return {
    /** Must be called from a click: browsers only allow audio after a gesture. */
    unlock() {
      if (!ctx) {
        ctx = new AudioContext({ latencyHint: "interactive" });
        out = ctx.createGain();
        out.gain.value = 0.9;
        out.connect(ctx.destination);
      }
      ctx.resume();
      return ctx;
    },
    async load() {
      if (buffers.length) return;
      buffers = await Promise.all(
        urls.map(async (u) => {
          const res = await fetch(u);
          if (!res.ok) throw new Error(`Couldn't load ${u}`);
          return ctx.decodeAudioData(await res.arrayBuffer());
        }),
      );
    },
    playNext() {
      if (!buffers.length) return;
      if (ctx.state !== "running") ctx.resume();
      const src = ctx.createBufferSource();
      src.buffer = buffers[next % buffers.length];
      src.connect(out);
      src.start();
      next++;
    },
  };
}
