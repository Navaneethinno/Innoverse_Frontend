import { useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { createPortal } from "react-dom";
import { X, AlertTriangle, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/Utils/Lib/utils";
import { Button } from "@/Components/Common/Button";

const SIZES = {
  sm: "max-w-md",
  md: "max-w-2xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
  full: "max-w-[95vw]",
};

// The one reusable modal shell — a thin brand-gradient accent bar, a
// circular close button, and a tinted footer bar — so every dialog in the
// app (audit history, confirm-action, add/edit forms, "view all" tables)
// shares the same chrome instead of each hand-rolling a flat white box.
// Open modals, innermost last, so Esc only closes the one on top (e.g. a
// confirm opened over a wizard).
const openModals = [];
// A dialog is busy when a button inside is loading or its footer spins.
const BUSY_SELECTOR = '[aria-busy="true"]:not([role="dialog"]), [data-tour="modal-footer"] button .animate-spin';

// Entrance animation matches the fade+scale already used by
// InstitutionAuditModal/ProfileAuditModal (motion/react's initial/animate).
export function Modal({
  open,
  onClose,
  title,
  icon,
  subtitle,
  size = "md",
  footer,
  children,
  bodyClassName,
  onBodyScroll,
  // Opt-in only — every existing Modal caller keeps auto-sizing to its
  // content (a short confirm dialog shouldn't grow just because one caller
  // elsewhere needs this). The default body (flex-1 + min-h-0 +
  // overflow-y-auto, capped by the modal's own max-h-[85vh]) relies on the
  // browser sizing that inner scroll box to exactly its content — which
  // held up everywhere it was first used, but every multi-step wizard that
  // tried a "keep the same outer size across steps" variant (forcing
  // h-[85vh] regardless of that step's actual content) ran into the same
  // complaint from every angle: a short step (a handful of checkboxes) or
  // one whose content shrinks after an interaction (unchecking a box that
  // was revealing more fields) left a large dead gap between its content
  // and the footer, at some points even a scrollbar over a scroll box
  // whose scrollHeight didn't match what was actually rendered inside it.
  // growWithContent removes the separate scroll region entirely instead of
  // trying to force a size: the modal has no max-height of its own and
  // just grows to fit whatever the current step actually contains, and the
  // BACKDROP scrolls instead if that step ever exceeds the viewport. With
  // no inner box to mismeasure and no forced height to pad out, this class
  // of bug can't happen structurally — the trade-off, accepted deliberately
  // after trying the alternative, is that the dialog's outer size varies
  // step to step rather than staying fixed.
  growWithContent = false,
  // True while the dialog's request runs. Also detected on its own: any
  // loading button inside (aria-busy) or a spinner in the footer.
  busy = false,
  // False: only the dialog's own buttons close it (no Escape, no click
  // outside, no X), for content that can't be shown again.
  dismissible = true,
}) {
  const titleId = useId();
  // No modal in this codebase locked background scroll before — added here
  // once, in the shared shell, rather than each caller (or the Digital
  // Product wizard specifically) rolling its own competing lock.
  useEffect(() => {
    if (!open) return undefined;
    // Locking body.overflow alone still left the page's own scrollbar TRACK
    // rendered (just inert/gray) in Chrome — reads as a broken half-visible
    // scrollbar floating over the dimmed background next to the modal.
    // Locking <html> too removes the track itself instead of just disabling
    // scrolling on it.
    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [open]);

  // Pressing Enter inside a form field should submit that form the SAME
  // way clicking its real submit button would — but the browser's native
  // "implicit submission" rule picks whichever `type="submit"` control is
  // FIRST in the form's `elements` list, which on pages whose footer
  // renders "Save as draft" before "Save changes"/"Add X" silently
  // submitted as a draft on Enter instead of the real save (confirmed
  // across several pages). Intercepting Enter here — the one shared Modal
  // shell nearly every Add/Edit form in the app renders through — fixes
  // every one of those pages at once: it finds the form's own non-draft
  // submit button via `form.elements` (which includes footer buttons
  // associated only via a `form="..."` attribute, not just DOM
  // descendants), asks for confirmation, then clicks that exact button so
  // the page's own onSubmit/submitter-detection logic runs unchanged.
  const { t } = useTranslation("common");
  const [pendingSubmit, setPendingSubmit] = useState(null);
  const confirmButtonRef = useRef(null);

  useEffect(() => {
    if (pendingSubmit) confirmButtonRef.current?.focus();
  }, [pendingSubmit]);

  useEffect(() => {
    if (!open) setPendingSubmit(null);
  }, [open]);

  // Esc closes the top-most modal (or just dismisses its Enter-to-submit
  // confirm when that’s showing). Skipped when something inside already
  // handled the key, such as an open dropdown or date picker.
  // While a request runs the dialog can't be closed or clicked: closing it
  // mid-request let an approval go through after the user had backed out.
  const boxRef = useRef(null);
  const [autoBusy, setAutoBusy] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const box = boxRef.current;
    if (!box) return undefined;
    const check = () => setAutoBusy(Boolean(box.querySelector(BUSY_SELECTOR)));
    check();
    const observer = new MutationObserver(check);
    observer.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy", "class"] });
    return () => observer.disconnect();
  }, [open]);
  const working = busy || autoBusy;
  const guardedClose = () => {
    if (!working && dismissible) onClose?.();
  };

  const onCloseRef = useRef(guardedClose);
  const pendingSubmitRef = useRef(pendingSubmit);
  useEffect(() => {
    onCloseRef.current = guardedClose;
    pendingSubmitRef.current = pendingSubmit;
  });
  useEffect(() => {
    if (!open) return undefined;
    const token = {};
    openModals.push(token);
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || openModals[openModals.length - 1] !== token) return;
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
      e.preventDefault();
      if (pendingSubmitRef.current) setPendingSubmit(null);
      else onCloseRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      openModals.splice(openModals.indexOf(token), 1);
    };
  }, [open]);

  function handleKeyDown(event) {
    // A field that handled Enter itself (a dropdown, a Find box) is left alone.
    if (event.key !== "Enter" || pendingSubmit || event.defaultPrevented) return;
    const target = event.target;
    const tag = target.tagName;
    if (tag === "TEXTAREA" || tag === "BUTTON") return;
    const formEl = target.form ?? (target.closest ? target.closest("form") : null);
    if (!formEl) return;
    // A search changes nothing: Enter runs it at once, with no confirm.
    if (target.type === "search" || formEl.getAttribute("role") === "search") return;
    const submitButtons = Array.from(formEl.elements).filter(
      (el) => el.tagName === "BUTTON" && el.type === "submit" && !el.disabled,
    );
    if (submitButtons.length === 0) return;
    const primary = submitButtons.find((btn) => btn.dataset.mode !== "draft") ?? submitButtons[0];
    event.preventDefault();
    setPendingSubmit(primary);
  }

  if (!open) return null;
  return createPortal(
    (
    <div
      className={cn(
        "fixed inset-0 z-50 flex justify-center bg-slate-900/40 p-4 backdrop-blur-sm",
        growWithContent ? "items-start overflow-y-auto" : "items-center",
      )}
      onClick={guardedClose}
      role="presentation"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.16 }}
        className={cn(
          // overflow-clip, not -hidden: a hidden box can still be scrolled by
          // the browser (focusing a checkbox deep in a long list), which
          // pushed the title off the top and left a blank band under the
          // footer. A clipped box can't be scrolled at all.
          "relative flex w-full flex-col overflow-clip rounded-2xl bg-white shadow-2xl",
          growWithContent ? "my-4" : "max-h-[85vh]",
          SIZES[size] ?? SIZES.md,
        )}
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-busy={working || undefined}
        // Every click inside is held back while the request runs, except on
        // the button doing the work (it is disabled anyway).
        onClickCapture={(event) => {
          if (working) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
        // Belt and braces for browsers without overflow: clip: the box
        // itself never scrolls; only its body does.
        onScroll={(event) => {
          const box = event.currentTarget;
          if (event.target === box && (box.scrollTop || box.scrollLeft)) {
            box.scrollTop = 0;
            box.scrollLeft = 0;
          }
        }}
      >
        <div className="relative h-1 shrink-0 overflow-hidden bg-brand-gradient">
          {working && <span className="modal-busy-bar absolute inset-y-0 w-1/3 bg-white/70" />}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--primary-light)] text-[var(--primary)]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-sm font-bold text-slate-800">{title}</h2>
              {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          </div>
          {dismissible && (
          <button
            type="button"
            onClick={guardedClose}
            disabled={working}
            title={working ? t("modalBusyClose") : undefined}
            aria-label={t("close")}
            className="flex h-7 w-7 disabled:cursor-not-allowed disabled:opacity-40 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={15} />
          </button>
          )}
        </div>

        <div
          data-tour="modal-body"
          className={cn(
            "thin-scrollbar px-5 py-4 transition-opacity",
            working && "pointer-events-none opacity-60",
            growWithContent ? "overflow-visible" : "min-h-0 flex-1 overflow-y-auto",
            bodyClassName,
          )}
          onScroll={onBodyScroll}
        >
          {children}
        </div>

        {footer && (
          <div
            data-tour="modal-footer"
            className={cn(
              "flex shrink-0 items-center justify-end gap-2 border-t border-border bg-muted/80 px-5 py-3",
              !growWithContent && "sticky bottom-0",
              working && "cursor-progress [&_button:not([aria-busy])]:opacity-50",
            )}
          >
            {working && (
              <span role="status" className="mr-auto flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Loader2 size={13} className="animate-spin text-[var(--primary)]" />
                {t("modalBusy")}
              </span>
            )}
            {footer}
          </div>
        )}

        {pendingSubmit && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center bg-white/90 backdrop-blur-sm"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-6 flex max-w-xs flex-col items-center gap-3 rounded-2xl border border-border bg-white p-5 text-center shadow-xl">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                <AlertTriangle size={16} />
              </span>
              <p className="text-sm font-bold text-slate-800">{t("confirmSubmitQuestion")}</p>
              <div className="flex w-full gap-2 pt-1">
                <Button
                  onClick={() => setPendingSubmit(null)}
                  variant="secondary" size="sm" className="flex-1"
                >
                  {t("cancel")}
                </Button>
                <Button
                  ref={confirmButtonRef}
                  onClick={() => {
                    const button = pendingSubmit;
                    setPendingSubmit(null);
                    button.click();
                  }}
                  size="sm" className="flex-1"
                >
                  {t("submit")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
    ),
    document.body,
  );
}
