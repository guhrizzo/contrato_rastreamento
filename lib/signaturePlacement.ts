export type SignaturePlacement = {
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export function readSignaturePlacement(value: unknown, pageCount: number): SignaturePlacement | null {
  if (!value || typeof value !== "object") return null;
  const { pageIndex, x, y, width, height } = value as Partial<SignaturePlacement>;
  if (typeof pageIndex !== "number" || !Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pageCount ||
      typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number" ||
      ![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 ||
      x + width > 1 || y + height > 1) return null;
  return { pageIndex, x, y, width, height };
}

export function sameSignaturePlacement(first?: SignaturePlacement, second?: SignaturePlacement): boolean {
  return first?.pageIndex === second?.pageIndex && first?.x === second?.x && first?.y === second?.y &&
    first?.width === second?.width && first?.height === second?.height;
}
