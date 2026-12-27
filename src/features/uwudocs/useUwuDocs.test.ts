import { expect, it, vi } from "vitest";
import { JmapMethodError } from "@/backend/jmap/client";
import { useToasts } from "@/state/toasts";
import { fileInUwuDocs } from "./useUwuDocs";

const sendToUwuDocs = vi.hoisted(() => vi.fn());
vi.mock("@/backend/backend", async (original) => ({
  ...(await original<typeof import("@/backend/backend")>()),
  backend: () => ({ sendToUwuDocs }),
}));

it("offers to file something again that was filed before", async () => {
  sendToUwuDocs.mockRejectedValueOnce(new JmapMethodError("internal", "filed", "alreadyFiled"));
  await fileInUwuDocs("papra", { messageId: "e1" });
  const [offer] = useToasts.getState().toasts;
  expect(offer?.tone).toBe("info");
  offer!.action!.run();
  await vi.waitFor(() => expect(useToasts.getState().toasts.at(-1)?.tone).toBe("success"));
  expect(sendToUwuDocs).toHaveBeenLastCalledWith({ messageId: "e1", again: true });
});

it("does not offer it once more when the service itself refuses a second copy", async () => {
  sendToUwuDocs.mockRejectedValueOnce(new JmapMethodError("internal", "filed", "alreadyFiled"));
  await fileInUwuDocs("papra", { messageId: "e1", again: true });
  expect(useToasts.getState().toasts.at(-1)).toMatchObject({ tone: "info", action: undefined });
});
