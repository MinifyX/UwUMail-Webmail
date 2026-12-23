import { Button, Icon, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { toast } from "@/state/toasts";
import { useSpaceActions, useSpaceSupport } from "./useSpace";

/** One line height of the field; taller means it wrapped. */
const ONE_LINE_PX = 40;
const fieldSizing = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");

/**
 * Space's capture bar: one line that grows while typing, Enter stores the raw text in the inbox
 * (the AI sorts it from there), Shift+Enter starts a new line.
 */
export function CaptureBar({
  autoFocus,
  onDone,
  className,
}: {
  autoFocus?: boolean;
  onDone?: () => void;
  className?: string;
}) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [tall, setTall] = useState(false);

  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    // WebKitGTK and older WKWebViews lack field-sizing: grow by hand, up to the CSS max height.
    if (!fieldSizing) {
      element.style.height = "auto";
      element.style.height = `${element.scrollHeight}px`;
    }
    setTall(element.scrollHeight > ONE_LINE_PX);
  }, [text]);

  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const saved = await actions.capture(text);
    setBusy(false);
    if (saved === undefined) return;
    setText("");
    toast(t("space.captured"), "success");
    field.current?.focus();
    onDone?.();
  };

  return (
    <form
      className={clsx(
        "flex items-end gap-2 border border-hairline bg-surface py-1.5 pr-1.5 pl-4 focus-within:shadow-focus",
        tall ? "rounded-[22px]" : "rounded-full",
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Icon icon={ICONS.edit} className="mb-2.5 shrink-0 text-accent-ink" />
      <label htmlFor={id} className="sr-only">
        {t("space.capture")}
      </label>
      <textarea
        ref={field}
        id={id}
        rows={1}
        autoFocus={autoFocus}
        value={text}
        readOnly={busy}
        maxLength={support?.maxTextChars}
        enterKeyHint="send"
        placeholder={t("space.capturePlaceholder")}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          // An IME confirming its text (Safari reports that as keyCode 229).
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          void save();
        }}
        className="[field-sizing:content] max-h-[6lh] min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-body leading-5 shadow-none outline-none placeholder:text-muted focus:shadow-none focus-visible:shadow-none focus-visible:outline-none"
      />
      {text.trim() && (
        <Button
          type="submit"
          variant="primary"
          size="sm"
          icon={ICONS.send}
          busy={busy}
          aria-label={t("space.captureSend")}
          title={t("space.captureSendHint")}
          className="size-9 shrink-0 rounded-full px-0"
        />
      )}
    </form>
  );
}
