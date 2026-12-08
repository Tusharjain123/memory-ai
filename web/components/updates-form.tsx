"use client";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, LoaderCircle } from "lucide-react";
import { buttonPrimary } from "@/lib/ui";
import { cn } from "@/lib/utils";

type State = "idle" | "pending" | "success" | "error";
type Result = { ok: boolean; message: string };
type ModelContext = {
  registerTool: (
    tool: {
      name: string;
      description: string;
      inputSchema: object;
      annotations: object;
      execute: (input: unknown) => Promise<Result>;
    },
    options: { signal: AbortSignal },
  ) => void | Promise<void>;
};

/* "Let’s talk": visitors who are interested but not ready to install
   (or not on Android) leave an email so the founder can reach out. Stored
   through /api/waitlist. Rendered once per page, beside the early-access
   steps, and registers the agent tool. Also used as the "coming soon" signup
   on iPhone and Windows, with its own note and button text. */
export function UpdatesForm({
  className,
  note = "Curious, want a walkthrough, or not on Android yet? Drop your email and I’ll reach out personally. — Tushar, founder",
  submitLabel = "Let’s talk",
  idPrefix = "updates",
  agentTool = true,
}: {
  className?: string;
  note?: ReactNode;
  submitLabel?: string;
  /** Element id prefix; give each copy on a page its own. */
  idPrefix?: string;
  /** Register the contact_founder agent tool (once per page). */
  agentTool?: boolean;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [state, setState] = useState<State>("idle");
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  const submit = useCallback(
    async (value: string, trap = ""): Promise<Result> => {
      if (busy.current)
        return { ok: false, message: "A signup is already in progress." };
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ||
        value.trim().length > 254
      ) {
        const result = {
          ok: false,
          message: "Please enter a valid email address.",
        };
        setState("error");
        setMessage(result.message);
        return result;
      }
      busy.current = true;
      setState("pending");
      setMessage("");
      try {
        const response = await fetch("/api/waitlist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: value, company: trap }),
          signal: AbortSignal.timeout(12000),
        });
        const result = (await response
          .json()
          .catch(() => null)) as Result | null;
        if (!result || typeof result.message !== "string")
          throw new Error("We could not save your email. Please try again.");
        if (!response.ok || result.ok !== true)
          throw new Error(
            result.message || "We could not save your email. Please try again.",
          );
        setState("success");
        setMessage(result.message);
        return result;
      } catch (error) {
        const result = {
          ok: false,
          message:
            error instanceof Error &&
            error.name !== "TimeoutError" &&
            error.name !== "TypeError"
              ? error.message
              : "We could not save your email. Please try again.",
        };
        setState("error");
        setMessage(result.message);
        return result;
      } finally {
        busy.current = false;
      }
    },
    [],
  );
  useEffect(() => {
    if (!agentTool) return;
    const context = (document as Document & { modelContext?: ModelContext })
      .modelContext;
    if (!context?.registerTool) return;
    const controller = new AbortController();
    try {
      void Promise.resolve(
        context.registerTool(
          {
            name: "contact_founder",
            description:
              "Save an email address so the Reweave founder can reach out personally. This submits contact information; it does not create an account or send an email now.",
            inputSchema: {
              type: "object",
              properties: {
                email: { type: "string", format: "email", maxLength: 254 },
              },
              required: ["email"],
              additionalProperties: false,
            },
            annotations: { readOnlyHint: false, untrustedContentHint: false },
            execute: async (input: unknown) => {
              if (
                !input ||
                typeof input !== "object" ||
                !("email" in input) ||
                typeof input.email !== "string"
              )
                return { ok: false, message: "An email address is required." };
              setEmail(input.email);
              return submit(input.email);
            },
          },
          { signal: controller.signal },
        ),
      ).catch(() => {});
    } catch {
      /* Progressive enhancement only. */
    }
    return () => controller.abort();
  }, [submit, agentTool]);
  return (
    <div id={id("form")} className={cn("w-full max-w-[520px] scroll-mt-28", className)}>
      <p id={id("signup-note")} className="mb-3 text-sm text-muted">
        {note}
      </p>
      {state === "success" ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-3xl border border-line bg-surface px-5 py-4 text-left shadow-card"
        >
          <CheckCircle2 size={24} className="shrink-0 text-accent-ink" />
          <div>
            <strong className="block text-ink">Thanks! I’ll write to you soon.</strong>
            <p className="text-sm text-muted">
              Tell me what you’d use Reweave for when you reply.
            </p>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(email, company);
          }}
          aria-label="Talk to the founder"
        >
          <label htmlFor={id("waitlist-email")} className="sr-only">
            Email address
          </label>
          <div
            aria-hidden="true"
            className="absolute -left-[9999px] h-px w-px overflow-hidden"
          >
            <label htmlFor={id("company")}>Company website</label>
            <input
              id={id("company")}
              name="company"
              tabIndex={-1}
              autoComplete="off"
              value={company}
              onChange={(event) => setCompany(event.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 rounded-full border border-line bg-surface p-1.5 pl-5 shadow-float transition focus-within:border-accent-ink has-[input[aria-invalid=true]]:border-red-500/70">
            <input
              id={id("waitlist-email")}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="Enter email"
              maxLength={254}
              required
              disabled={state === "pending"}
              aria-describedby={`${id("signup-note")} ${id("signup-message")}`}
              aria-invalid={state === "error"}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (state === "error") {
                  setState("idle");
                  setMessage("");
                }
              }}
              className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink outline-none placeholder:text-faint focus-visible:outline-none disabled:cursor-not-allowed"
            />
            <button
              type="submit"
              disabled={state === "pending"}
              className={cn(buttonPrimary, "px-5 py-3 max-[420px]:px-4")}
            >
              {state === "pending" ? (
                <>
                  Sending… <LoaderCircle className="animate-spin" size={17} />
                </>
              ) : (
                <>
                  {submitLabel}
                  <ArrowUpRight size={17} className="max-[420px]:hidden" />
                </>
              )}
            </button>
          </div>
          <p
            id={id("signup-message")}
            role={state === "error" ? "alert" : "status"}
            className="mt-2 min-h-5 text-sm font-medium text-red-700 dark:text-red-300"
          >
            {message}
          </p>
        </form>
      )}
    </div>
  );
}
