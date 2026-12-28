"use client";
// Say hi on/off (Account and Home's "Turn on"). Starting a chai / lunch / walk invite comes back with
// People's Say hi; until then Home offers one-tap waves only (owner decision, 28 Dec 2026).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { readError, send } from "@/lib/fetcher";

export function useSayHiSetting() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      const res = await send("/api/hi/setting", { method: "POST", json: { on } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ["days"] }), client.invalidateQueries({ queryKey: ["account"] })]),
  });
}
