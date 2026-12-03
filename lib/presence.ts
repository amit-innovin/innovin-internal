import { locationTag } from "./geo";
import type { AttendanceRow } from "./types";
export function isCheckedOut(row: Pick<AttendanceRow, "checkedOut" | "checkOutAt"> | null | undefined): boolean {
  return Boolean(row && (row.checkedOut || row.checkOutAt));
}
export function attendanceLocation(row: AttendanceRow) { return row.declaredMode ?? locationTag(row.lat, row.lng); }
export function attendanceMode(row: AttendanceRow | null | undefined) {
  if (!row || isCheckedOut(row)) return null;
  const mode = attendanceLocation(row);
  return mode === "office" || mode === "remote" ? mode : null;
}
