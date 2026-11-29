import * as Dialog from "@radix-ui/react-dialog";
import { X, LoaderCircle } from "lucide-react";
import { useRef } from "react";
import type { ReactNode, ButtonHTMLAttributes } from "react";
export { SelectField } from "./SelectField";
export function Button({
  children,
  busy = false,
  variant = "",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  variant?: string;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={`button ${variant} ${className}`}
    >
      {busy && <LoaderCircle size={16} className="spin" />}
      {children}
    </button>
  );
}
export function Modal({
  open,
  onClose,
  title,
  children,
  description,
  icon,
  busy = false,
  tone = "normal",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  description?: string;
  icon?: ReactNode;
  busy?: boolean;
  tone?: "normal" | "warning";
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop" />
        <Dialog.Content
          className={`modal modal-${tone}`}
          {...(!description ? { "aria-describedby": undefined } : {})}
          onOpenAutoFocus={() => {
            returnFocus.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = returnFocus.current;
            requestAnimationFrame(() => {
              if (trigger?.isConnected) trigger.focus({ preventScroll: true });
              else {
                const heading = document.querySelector<HTMLElement>("main h1");
                if (heading) {
                  heading.tabIndex = -1;
                  heading.focus({ preventScroll: true });
                }
              }
            });
          }}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <div className="modal-head">
            <div className="modal-heading">
              {icon && (
                <span className="modal-symbol" aria-hidden="true">
                  {icon}
                </span>
              )}
              <Dialog.Title>{title}</Dialog.Title>
            </div>
            <Dialog.Close
              className="icon-button modal-close"
              aria-label="Close"
              disabled={busy}
            >
              <X size={18} />
            </Dialog.Close>
          </div>
          {description && (
            <Dialog.Description className="modal-description">
              {description}
            </Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <span className={`pill ${tone}`}>
      <i />
      {children}
    </span>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
