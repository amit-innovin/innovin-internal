// The HR committee, shown at the bottom of Speak up for things that shouldn't wait for an
// anonymous message (harassment, safety). Kept here until admins can edit it in the app.
// Leave email or phone null when we don't have it; the row then shows the name and role only.
export type HrContact = { name: string; role: string; email: string | null; phone: string | null };

export const HR_COMMITTEE: HrContact[] = [
  { name: "Vinitha", role: "HR committee", email: null, phone: null },
];
