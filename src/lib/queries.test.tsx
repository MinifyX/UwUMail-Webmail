import { QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadPage, ThreadQuery, ThreadSummary } from "@/backend/types";
import { attachmentQuery, queryKeys, refreshAll, refreshLists, releaseAttachments, useThreads } from "./queries";

const fake = vi.hoisted(() => ({ listThreads: vi.fn(), getAttachment: vi.fn(), listAccounts: vi.fn() }));
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => fake,
}));

const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `t${from + i}` }) as ThreadSummary);

afterEach(() => vi.clearAllMocks());

describe("loading the lists anew", () => {
  it("asks once for all the rows shown, and pages on from there", async () => {
    fake.listAccounts.mockResolvedValue([]);
    fake.listThreads.mockImplementation(async ({ cursor, limit }: ThreadQuery): Promise<ThreadPage> => {
      const at = Number(cursor ?? 0);
      return { threads: rows(at, limit), nextCursor: String(at + limit) };
    });
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useThreads({ kind: "all" } as never, "all", ""), { wrapper });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));
    await result.current.fetchNextPage();
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    fake.listThreads.mockClear();

    await refreshLists(client);
    expect(fake.listThreads).toHaveBeenCalledTimes(1);
    expect(fake.listThreads.mock.calls[0]![0]).toMatchObject({ cursor: undefined, limit: 100 });
    await waitFor(() => expect(result.current.data?.pages[0]?.threads).toHaveLength(100));
    await result.current.fetchNextPage();
    expect(fake.listThreads.mock.lastCall![0]).toMatchObject({ cursor: "100", limit: 50 });
  });

  it("leaves other data under the same key alone", async () => {
    const client = new QueryClient();
    const single: InfiniteData<ThreadPage> = { pages: [{ threads: rows(0, 2) }], pageParams: [undefined] };
    client.setQueryData([...queryKeys.threads, "one"], single);
    client.setQueryData([...queryKeys.threads, "snoozedHeaders"], { a: "b" });
    await refreshLists(client);
    expect(client.getQueryData([...queryKeys.threads, "one"])).toBe(single);
    expect(client.getQueryData([...queryKeys.threads, "snoozedHeaders"])).toEqual({ a: "b" });
  });
});

describe("attachments", () => {
  it("download once and free their memory when they leave the cache", async () => {
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    const client = new QueryClient();
    const stop = releaseAttachments(client);
    fake.getAttachment.mockResolvedValue({ url: "blob:a" });
    await client.fetchQuery(attachmentQuery("a"));
    await refreshAll(client);
    await client.refetchQueries({ type: "all" });
    expect(fake.getAttachment).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
    client.clear();
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:a");
    stop();
  });
});
