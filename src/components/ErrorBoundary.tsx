import { Component, type ErrorInfo, type ReactNode } from "react";
import { translate } from "@/i18n";

interface State {
  error: Error | null;
}

/**
 * The last line when a part of the interface throws while rendering. Without it React unmounts the
 * whole tree and leaves an empty window that only a restart brings back; this keeps a way out.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("UwUMail hit an error while drawing its window", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink">
        <div className="flex max-w-md flex-col gap-3 rounded-3xl border border-line bg-surface p-6 shadow-lg">
          <h1 className="text-section font-bold">{text("crash.title", "Something went wrong")}</h1>
          <p className="text-body text-muted">
            {text("crash.body", "Part of the page crashed while drawing. Reloading brings you back.")}
          </p>
          <pre className="max-h-32 overflow-auto rounded-xl bg-canvas px-3 py-2 text-caption whitespace-pre-wrap text-muted">
            {error.message}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="self-start rounded-full bg-accent-solid px-4 py-2 text-body font-semibold text-on-accent hover:bg-accent-solid-hover"
          >
            {text("crash.reload", "Reload")}
          </button>
        </div>
      </div>
    );
  }
}

/** Translation with a fallback, because the crash may have come from the translations themselves. */
function text(key: string, fallback: string): string {
  try {
    const value = translate(key);
    return value && value !== key ? value : fallback;
  } catch {
    return fallback;
  }
}
