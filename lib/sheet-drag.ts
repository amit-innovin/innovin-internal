// Where a sheet goes when the handle is let go. dy is px dragged down, velocity is px/ms, height is the panel's height.
export function sheetDragEnd(dy: number, velocity: number, height: number): "close" | "settle" {
  return dy > 0.3 * height || (velocity > 0.5 && dy > 24) ? "close" : "settle";
}
