const MARKERS = ['TODO', 'FIXME', 'XXX', 'HACK'];

export function countMarkers(lines: string[]): number {
  // Count each marker word so the report can show the total.
  return lines.filter((line) => MARKERS.some((marker) => line.includes(marker))).length;
}
