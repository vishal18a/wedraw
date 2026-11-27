/** Browser-normalized input: never quantize pressure to a device's advertised levels. */
export type TabletSample = Pick<PointerEvent, "clientX" | "clientY" | "pointerType" | "pressure" | "tiltX" | "tiltY">;

export function tabletPressure(sample: TabletSample): number | undefined {
  return sample.pointerType === "pen" && Number.isFinite(sample.pressure)
    ? Math.max(0, Math.min(1, sample.pressure)) : undefined;
}

export function isPenEraser(event: Pick<PointerEvent, "pointerType" | "button" | "buttons">): boolean {
  return event.pointerType === "pen" && (event.button === 5 || (event.buttons & 32) !== 0);
}

export function drawingSamples(event: PointerEvent): TabletSample[] {
  const samples = event.getCoalescedEvents?.() ?? [];
  return samples.length ? samples : [event];
}
