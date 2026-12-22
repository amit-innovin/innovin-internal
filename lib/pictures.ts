import { parsePic, type Pic } from "./picture-choices";
import type { EmployeeRow } from "./types";

// A person's chosen picture for API responses. Never adds an email: a photo is a random id.
export const picOf = (e: Pick<EmployeeRow, "pic"> | null | undefined): Pic | null => parsePic(e?.pic);

export function picsByEmail(employees: Pick<EmployeeRow, "email" | "pic">[]) {
  const map = new Map<string, Pic | null>(employees.map((e) => [e.email.toLowerCase(), parsePic(e.pic)]));
  return (email: string | null | undefined): Pic | null => (email ? map.get(email.toLowerCase()) ?? null : null);
}
