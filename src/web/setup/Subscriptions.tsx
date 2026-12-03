import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  cancelSignIn,
  completeSignIn,
  getSignInStatus,
  getSubscriptionStatus,
  signOut,
  startSignIn,
  type SignInFlow,
  type SignInMode,
  type SubscriptionStatus,
  type SubscriptionVendor,
} from "../api.js";

const VENDORS = { codex: "Codex (ChatGPT)", claude: "Claude" } as const;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface SubscriptionsProps {
  active: boolean;
  onChanged: () => void;
}

export function Subscriptions({ active, onChanged }: SubscriptionsProps) {
  const [statuses, setStatuses] = useState<{
    result: Awaited<ReturnType<typeof getSubscriptionStatus>>;
    revision: number;
  }>();
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const retryButton = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreRetryFocus = useRef(false);
  const changed = useCallback(() => {
    setRevision((value) => value + 1);
    onChanged();
  }, [onChanged]);

  useLayoutEffect(() => {
    if (!restoreRetryFocus.current || error) return;
    restoreRetryFocus.current = false;
    if (document.activeElement !== document.body) return;
    const action = firstAction.current;
    (action && !action.disabled ? action : heading.current)?.focus();
  }, [error]);

  useEffect(() => {
    // Also refresh when the Setup tab is reopened (e.g. after signing in elsewhere).
    const controller = new AbortController();
    const { signal } = controller;
    void getSubscriptionStatus(signal).then(
      (result) => {
        if (!signal.aborted) {
          restoreRetryFocus.current = document.activeElement === retryButton.current;
          setStatuses({ result, revision });
          setError(undefined);
        }
      },
      (failure: unknown) => {
        if (!signal.aborted) setError(messageOf(failure));
      },
    );
    return () => controller.abort();
  }, [active, revision]);

  return (
    <section aria-labelledby="subscriptions-title" className="setup-section">
      <h2 ref={heading} tabIndex={-1} id="subscriptions-title" className="panel-title">
        Subscriptions
      </h2>
      {error && (
        <>
          <p role="alert" className="notice notice--alert">
            {error}
          </p>
          <button
            ref={retryButton}
            className="button"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Try again
          </button>
        </>
      )}
      <SubscriptionRow
        vendor="codex"
        status={statuses?.result.codex}
        statusCurrent={statuses?.revision === revision}
        primaryActionRef={firstAction}
        statusUnknown={error !== undefined}
        onChanged={changed}
      />
      <SubscriptionRow
        vendor="claude"
        status={statuses?.result.claude}
        statusCurrent={statuses?.revision === revision}
        statusUnknown={error !== undefined}
        onChanged={changed}
      />
      <p className="help">
        Subscription sign-in uses the same mechanism as the official apps. The vendors may limit its
        use outside their own apps.{" "}
        <a href="https://github.com/kirisoraa/llm-money-games/blob/main/docs/PROVIDERS.md">
          Provider details
        </a>
      </p>
    </section>
  );
}

interface SubscriptionRowProps {
  vendor: SubscriptionVendor;
  status: SubscriptionStatus | undefined;
  statusUnknown: boolean;
  statusCurrent: boolean;
  primaryActionRef?: React.RefObject<HTMLButtonElement | null>;
  onChanged: () => void;
}

function SubscriptionRow({
  vendor,
  status,
  statusUnknown,
  statusCurrent,
  primaryActionRef,
  onChanged,
}: SubscriptionRowProps) {
  const [flow, setFlow] = useState<SignInFlow>();
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [operation, setOperation] = useState<"start" | "complete" | "cancel" | "sign-out">();
  const [pollError, setPollError] = useState<string>();
  const pasteField = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const lastFocusInside = useRef(false);
  const localPrimaryAction = useRef<HTMLButtonElement>(null);
  const primaryAction = primaryActionRef ?? localPrimaryAction;
  const focusAfterUpdate = useRef<"immediate" | "signed-in" | undefined>(undefined);
  const busy = operation !== undefined;
  const cancelling = operation === "cancel";
  const titleId = `subscription-${vendor}`;
  const pasteId = `${titleId}-code`;

  useEffect(() => {
    function recordFocus() {
      lastFocusInside.current = row.current?.contains(document.activeElement) ?? false;
    }
    recordFocus();
    document.addEventListener("focusin", recordFocus);
    return () => document.removeEventListener("focusin", recordFocus);
  }, []);

  function ownsFocus() {
    const focused = document.activeElement;
    return row.current?.contains(focused) || (focused === document.body && lastFocusInside.current);
  }

  useLayoutEffect(() => {
    if (!focusAfterUpdate.current || busy) return;
    if (!ownsFocus() || (focusAfterUpdate.current === "signed-in" && statusUnknown)) {
      focusAfterUpdate.current = undefined;
      return;
    }
    const waitForSignOut = focusAfterUpdate.current === "signed-in";
    if (waitForSignOut && !statusCurrent) return;
    focusAfterUpdate.current = undefined;
    if (!waitForSignOut || status?.signedIn) {
      (flow ? pasteField.current : primaryAction.current)?.focus();
    }
  });

  useEffect(() => {
    if (!flow || cancelling) return;
    const { flowId } = flow;
    const controller = new AbortController();
    const { signal } = controller;
    let timer = setTimeout(poll, 2000);
    async function poll() {
      try {
        const result = await getSignInStatus(flowId, signal);
        if (signal.aborted) return;
        setPollError(undefined);
        if (result.state === "pending") {
          setNotice(result.notice ?? undefined);
          timer = setTimeout(poll, 2000);
        } else {
          clearFlow(result.state === "done" ? "signed-in" : "immediate");
          if (result.state === "done") {
            setError(undefined);
            onChanged();
          } else {
            setError(result.error);
          }
        }
      } catch (failure) {
        if (!signal.aborted) {
          setPollError(messageOf(failure));
          timer = setTimeout(poll, 2000);
        }
      }
    }
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [flow, cancelling, onChanged]);

  function clearFlow(focus: "immediate" | "signed-in" = "immediate") {
    focusAfterUpdate.current = ownsFocus() ? focus : undefined;
    setPollError(undefined);
    setFlow(undefined);
    setInput("");
    setNotice(undefined);
  }

  async function act(kind: NonNullable<typeof operation>, action: () => Promise<void>) {
    setOperation(kind);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      focusAfterUpdate.current = "immediate";
      setError(messageOf(failure));
    } finally {
      setOperation(undefined);
    }
  }

  function start(mode: SignInMode) {
    void act("start", async () => {
      const started = await startSignIn(vendor, mode);
      focusAfterUpdate.current = "immediate";
      setFlow(started);
      window.open(started.url, "_blank", "noopener");
    });
  }

  return (
    <div ref={row} className="subscription-row" role="group" aria-labelledby={titleId}>
      <h3 id={titleId} className="field-label">
        {VENDORS[vendor]}
      </h3>
      <div role="status" className="help">
        <p>
          {statusUnknown
            ? "Status unknown"
            : !status
              ? "Checking sign-in status…"
              : status.signedIn
                ? "Signed in"
                : "Not signed in"}
        </p>
        {flow && (
          <p>
            {flow.mode === "browser"
              ? "Waiting for the sign-in in the other tab"
              : vendor === "claude"
                ? "Enter the code that Anthropic shows."
                : (notice ?? "Paste the final address here to continue signing in.")}
          </p>
        )}
        {notice && !(vendor === "codex" && flow?.mode === "paste") && <p>{notice}</p>}
      </div>
      {!statusUnknown && status?.error && (
        <p role="alert" className="notice notice--alert">
          {status.error}
        </p>
      )}
      {(error ?? pollError) && (
        <p role="alert" className="notice notice--alert">
          {error ?? pollError}
        </p>
      )}
      {flow ? (
        <>
          <div className="subscription-actions">
            <a href={flow.url} target="_blank" rel="noopener">
              Open sign-in in a new tab
            </a>
            <button
              className="button"
              type="button"
              disabled={busy}
              onClick={() =>
                void act("cancel", async () => {
                  await cancelSignIn(vendor, flow.flowId);
                  clearFlow();
                  onChanged();
                })
              }
            >
              Cancel
            </button>
          </div>
          <form
            className="field"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy && input.trim())
                void act("complete", async () => {
                  await completeSignIn(vendor, flow.flowId, input.trim());
                  setInput("");
                });
            }}
          >
            <label className="field-label" htmlFor={pasteId}>
              {vendor === "claude" && flow.mode === "paste"
                ? "Authorization code"
                : flow.mode === "paste"
                  ? "Paste the final address from the browser here"
                  : "If the browser runs on another machine, paste the final address or code here"}
            </label>
            <input
              ref={pasteField}
              id={pasteId}
              className="input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
            <div>
              <button className="button" disabled={busy || !input.trim()} type="submit">
                Complete sign-in
              </button>
            </div>
          </form>
        </>
      ) : (
        <div className="subscription-actions">
          <button
            ref={primaryAction}
            className="button"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!status?.signedIn) {
                start("browser");
                return;
              }
              void act("sign-out", async () => {
                await signOut(vendor);
                focusAfterUpdate.current = "immediate";
                onChanged();
              });
            }}
          >
            {status?.signedIn ? "Sign out" : "Sign in"}
          </button>
          {!status?.signedIn && vendor === "claude" && (
            <button className="button" type="button" disabled={busy} onClick={() => start("paste")}>
              Sign in with a code
            </button>
          )}
        </div>
      )}
    </div>
  );
}
