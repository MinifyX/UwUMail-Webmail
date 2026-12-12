import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { McpApproval } from "@/backend/types";
import { backend } from "@/backend/backend";
import { queryKeys } from "@/lib/queries";

/** What the server says about AI assistants; null hides approvals, AI draft notes and "Not for AI". */
export function useMcpOptions() {
  return useQuery({ queryKey: queryKeys.mcpOptions, queryFn: () => backend().mcpOptions(), staleTime: Infinity });
}

/** The pending approvals, for the banner; only asked where the server has assistants. */
export function usePendingApprovals() {
  const { data: options } = useMcpOptions();
  return useQuery({
    queryKey: queryKeys.pendingApprovals,
    queryFn: () => backend().pendingApprovals(),
    // With AI access off nothing can be pending.
    enabled: options?.enabled === true,
    // A StateChange of McpApproval reloads it; once a minute catches approvals that ran out.
    refetchInterval: 60_000,
  });
}

/** The pending approvals and those of the last 7 days, for the list. */
export function useApprovals(enabled = true) {
  const { data: options } = useMcpOptions();
  return useQuery({
    queryKey: queryKeys.approvals,
    queryFn: () => backend().approvals(),
    enabled: enabled && Boolean(options),
  });
}

/** One approval, also an older one the list no longer has (a notification clicked late). */
export function useApproval(id: string | null) {
  const { data: options } = useMcpOptions();
  const client = useQueryClient();
  return useQuery({
    queryKey: [...queryKeys.approvals, "one", id],
    queryFn: async () => (await backend().approvals([id!]))[0] ?? null,
    enabled: Boolean(options) && id !== null,
    // Opened from the list: shown at once from there while it is asked for anew.
    placeholderData: () => client.getQueryData<McpApproval[]>(queryKeys.approvals)?.find((entry) => entry.id === id),
  });
}
