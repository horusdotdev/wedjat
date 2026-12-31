import { useEffect, useRef, type ReactNode } from "react";
import { Button, Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { X } from "lucide-react";
import { ReedTile } from "./Reed";

type PressProps = {
  onPressStart?: () => void;
  onPress?: () => void;
  onLongPress?: () => void;
  dialog?: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
};

// Adapted from Trizum's usePressed. The action still fires immediately on release.
export function Press({
  children,
  onPressStart,
  onPress,
  onLongPress,
  dialog,
  label,
  disabled,
  pressed,
  className = "",
}: PressProps) {
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), [disabled]);
  function openOptions() {
    clearTimeout(timer.current);
    held.current = true;
    onLongPress?.();
  }
  function dip() {
    const node = button.current;
    if (!node || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    node.getAnimations().forEach((animation) => animation.cancel());
    node.animate([{ scale: "1" }, { scale: ".95", offset: 0.38 }, { scale: "1" }], {
      duration: 240,
      easing: "ease-out",
    });
  }
  return (
    <Button
      ref={button}
      className={"press " + className}
      aria-label={label}
      aria-pressed={pressed}
      aria-haspopup={dialog ? "dialog" : undefined}
      onPressStart={({ pointerType }) => {
        onPressStart?.();
        dip();
        held.current = false;
        if (onLongPress && pointerType !== "keyboard" && pointerType !== "virtual")
          timer.current = setTimeout(openOptions, 500);
      }}
      onPressEnd={() => clearTimeout(timer.current)}
      onContextMenu={(event) => {
        if (!onLongPress || disabled) return;
        event.preventDefault();
        openOptions();
      }}
      onPress={() => {
        if (!held.current) onPress?.();
      }}
      isDisabled={disabled}
    >
      {children}
    </Button>
  );
}

export function Sheet({
  title,
  close,
  children,
  drawer = false,
  wide = false,
  locked = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
  wide?: boolean;
  locked?: boolean;
}) {
  return (
    <ModalOverlay
      className={"veil" + (drawer ? " drawer" : "")}
      isOpen
      isDismissable={!locked}
      isKeyboardDismissDisabled={locked}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal className={"sheet" + (wide ? " wide" : "")}>
        <Dialog aria-label={title}>
          <div className="sheet-head">
            <Heading slot="title">
              {drawer && <ReedTile />}
              {title}
            </Heading>
            <Press className="icon" label="Close" disabled={locked} onPress={close}>
              <X />
            </Press>
          </div>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
