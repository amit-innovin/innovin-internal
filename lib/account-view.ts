import { picOf, toneFor } from "./pictures";
import { store } from "./store";
import { zohoPeople } from "./zoho-people";

// What /api/account returns: your settings, team (Zoho department) and picture.
export async function accountView(email: string, role: "admin" | "member") {
  const [me, zoho] = await Promise.all([store.getEmployee(email), zohoPeople()]);
  // Zoho People's date wins; an admin-entered one is the fallback. Day and month only.
  const person = zoho.get(email.toLowerCase());
  const fromZoho = person?.birthday ?? null;
  const birthday = fromZoho ?? me?.birthday ?? null;
  return {
    email, name: me?.name ?? email, role, team: person?.team ?? null, pic: picOf(me, email), defaultTone: toneFor(email),
    birthday, birthdaySource: fromZoho ? "zoho" as const : birthday ? "admin" as const : null,
    hideBirthday: me?.hideBirthday ?? false,
    officeDays: me?.officeDays ?? [], sayHi: me?.sayHi ?? false,
  };
}
