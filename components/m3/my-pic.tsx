"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchJSON } from "@/lib/fetcher";
import type { Pic } from "@/lib/picture-choices";
import type { Account } from "@/lib/queries";

// Your own picture for the top bar. The server puts it in the shell's props (no flash on load);
// once Account has loaded or you change it there, the cached account wins, so it updates at once.
const MyPicContext = createContext<Pic | null>(null);

export function MyPicProvider({ pic, children }: { pic: Pic | null; children: ReactNode }) {
  return <MyPicContext.Provider value={pic}>{children}</MyPicContext.Provider>;
}

export function useMyPic(): Pic | null {
  const initial = useContext(MyPicContext);
  // Never fetches by itself: it only reads what Account (or a picture change) put in the cache.
  const account = useQuery({ queryKey: ["account"], queryFn: () => fetchJSON<Account>("/api/account"), enabled: false });
  return account.data ? account.data.pic : initial;
}
