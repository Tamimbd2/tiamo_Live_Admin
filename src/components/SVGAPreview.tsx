import { useEffect, useRef } from "react";
import { Parser, Player } from "svga.lite";

interface Matrix { a: number; b: number; c: number; d: number; tx: number; ty: number }
interface PreviewItem {
  images: Record<string, unknown>;
  sprites: { imageKey: string; frames: { alpha: number; layout: { width: number; height: number }; transform: Matrix }[] }[];
}

/**
 * svga.lite only turns PNG/JPEG base64 frames into images, and draws each bitmap at
 * its own pixel size (it ignores the frame layout size that the official players and
 * flutter_svga scale to). Our compressed video gifts use small WebP frames, so:
 * decode WebP frames into <img> elements (svga.lite uses those as-is) and fold the
 * bitmap-to-layout scale into each frame's transform.
 */
async function prepareWebpFrames(item: PreviewItem) {
  const sizes: Record<string, { w: number; h: number }> = {};
  await Promise.all(
    Object.entries(item.images).map(async ([key, value]) => {
      if (typeof value !== "string" || !value.startsWith("UklGR")) return;
      const img = new Image();
      img.src = `data:image/webp;base64,${value}`;
      await img.decode();
      item.images[key] = img;
      sizes[key] = { w: img.naturalWidth, h: img.naturalHeight };
    })
  );
  for (const sprite of item.sprites) {
    const size = sizes[sprite.imageKey];
    if (!size) continue;
    for (const frame of sprite.frames) {
      if (!(frame.alpha > 0) || !frame.layout.width || !frame.layout.height) continue;
      const sx = frame.layout.width / size.w;
      const sy = frame.layout.height / size.h;
      const t = frame.transform;
      frame.transform = { a: t.a * sx, b: t.b * sx, c: t.c * sy, d: t.d * sy, tx: t.tx, ty: t.ty };
    }
  }
}

export const SVGAPreview = ({ url }: { url: string }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let player: Player | null = null;
    let isMounted = true;

    const loadSVGA = async () => {
      if (!canvasRef.current) return;
      try {
        const parser = new Parser();
        player = new Player(canvasRef.current);
        const response = await fetch(url);
        const buffer = await response.arrayBuffer();
        const videoItem = await parser.do(buffer);
        const item = videoItem as unknown as PreviewItem;
        await prepareWebpFrames(item);
        // svga.lite's mount() only resolves after its own PNG/JPEG frames load, so a
        // file with no such frames would never resolve; the WebP <img>s are ready now.
        const hasLegacyFrames = Object.values(item.images).some(
          (v) => typeof v === "string" && (v.startsWith("iVBO") || v.startsWith("/9j/2w"))
        );

        if (isMounted && player) {
          const mounted = player.mount(videoItem);
          if (hasLegacyFrames) await mounted;
          player.start();
        }
      } catch (e) {
        console.error("SVGA Load Error:", e);
      }
    };

    loadSVGA();

    return () => {
      isMounted = false;
      if (player) {
        player.destroy();
      }
    };
  }, [url]);

  return <canvas ref={canvasRef} className="w-full h-full object-contain" />;
};
