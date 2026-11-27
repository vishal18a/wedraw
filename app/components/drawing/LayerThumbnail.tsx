"use client";

import { useEffect, useRef } from "react";

type LayerThumbnailProps = {
  layerId: number;
  getLayerCanvas: (id: number) => HTMLCanvasElement | undefined;
};

const THUMBNAIL_WIDTH = 56;
const THUMBNAIL_HEIGHT = 48;

export default function LayerThumbnail({
  layerId,
  getLayerCanvas,
}: LayerThumbnailProps) {
  const thumbnailRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const thumbnail = thumbnailRef.current;
    const context = thumbnail?.getContext("2d");
    if (!thumbnail || !context) return;

    const updateThumbnail = () => {
      context.clearRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);

      const source = getLayerCanvas(layerId);
      if (!source || source.width === 0 || source.height === 0) return;

      const scale = Math.min(
        THUMBNAIL_WIDTH / source.width,
        THUMBNAIL_HEIGHT / source.height,
      );
      const width = source.width * scale;
      const height = source.height * scale;

      context.drawImage(
        source,
        (THUMBNAIL_WIDTH - width) / 2,
        (THUMBNAIL_HEIGHT - height) / 2,
        width,
        height,
      );
    };

    updateThumbnail();
    const intervalId = window.setInterval(updateThumbnail, 150);

    return () => window.clearInterval(intervalId);
  }, [getLayerCanvas, layerId]);

  return (
    <canvas
      ref={thumbnailRef}
      width={THUMBNAIL_WIDTH}
      height={THUMBNAIL_HEIGHT}
      aria-label="Layer drawing preview"
      className="h-12 w-14 shrink-0 rounded-md border border-white/15"
      style={{
        backgroundColor: "#f3f4f6",
        backgroundImage:
          "linear-gradient(45deg, #d1d5db 25%, transparent 25%), linear-gradient(-45deg, #d1d5db 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d1d5db 75%), linear-gradient(-45deg, transparent 75%, #d1d5db 75%)",
        backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
        backgroundSize: "12px 12px",
      }}
    />
  );
}
