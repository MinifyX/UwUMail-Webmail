import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Button } from "@uwusuite/design";
import { useId, useRef } from "react";
import { backend } from "@/backend/backend";
import type { ContactMailView, ContactRecord, ThreadPage } from "@/backend/types";
import { LoadFailed } from "@/components/LoadFailed";
import { useT } from "@/i18n";
import { keepFocus } from "@/lib/focus";
import { flattenThreads, PAGE_MAX, queryKeys, useAccounts, useThreadActions } from "@/lib/queries";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { ThreadRow } from "../mail/ThreadRow";

const PAGE = 10;

function openMail(threadId: string) {
  const ui = useUi.getState();
  ui.setSection("mail");
  ui.selectThread(threadId);
}

/** The mail from and to a contact's addresses, newest first; a click opens it in Mail. */
export function ContactMails({ contact }: { contact: ContactRecord }) {
  const { t } = useT();
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const density = useSettings((s) => s.listDensity);
  const actions = useThreadActions();
  const { data: accounts = [] } = useAccounts();
  const view: ContactMailView = { kind: "contact", addresses: contact.emails.map((email) => email.address) };
  const { data, isPending, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: [...queryKeys.threads, view],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, client, queryKey }) => {
      // Loading anew asks for as many as the list shows, see joinPages.
      const shown = client.getQueryData<InfiniteData<ThreadPage>>(queryKey)?.pages[0]?.threads.length ?? 0;
      const limit = pageParam === undefined ? Math.min(Math.max(shown, PAGE), PAGE_MAX) : PAGE;
      return backend().listThreads({ view, filter: "all", conversations: false, cursor: pageParam, limit });
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const threads = flattenThreads(data?.pages);

  const loadMore = async () => {
    const giveBack = keepFocus(() => title.current);
    await fetchNextPage();
    giveBack();
  };

  return (
    <section aria-labelledby={titleId} className="mx-auto mt-6 flex max-w-[560px] flex-col gap-2">
      <h2 ref={title} id={titleId} className="px-3 text-body font-bold">
        {t("contacts.mails.title")}
      </h2>
      {isPending ? (
        <p role="status" className="px-3 text-meta text-muted">
          {t("list.loading")}
        </p>
      ) : isError && !data ? (
        <LoadFailed text={t("contacts.mails.failed")} retry={refetch} />
      ) : threads.length === 0 ? (
        <p className="px-3 text-meta text-muted">{t("contacts.mails.empty")}</p>
      ) : (
        <ul aria-labelledby={titleId} className="flex flex-col gap-0.5">
          {threads.map((thread) => (
            <li key={thread.id}>
              <ThreadRow
                thread={thread}
                variant="pro"
                density={density}
                selected={false}
                accounts={accounts}
                showAccount={false}
                actions={actions}
                onSelect={() => openMail(thread.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {hasNextPage && (
        <Button size="sm" busy={isFetchingNextPage} onClick={() => void loadMore()} className="ml-3 self-start">
          {t("list.loadMore")}
        </Button>
      )}
    </section>
  );
}
