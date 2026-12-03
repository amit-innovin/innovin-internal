import { store } from "./store";

// First names for the device screens (the sign-out log names people; it's a team tool).
export async function deviceNames(): Promise<(email: string) => string> {
  const employees = await store.listEmployees();
  const byEmail = new Map(employees.map((e) => [e.email.toLowerCase(), e.name]));
  return (email: string) => {
    const name = byEmail.get(email.toLowerCase())?.trim();
    return (name || email.split("@")[0]).split(/\s+/)[0];
  };
}
