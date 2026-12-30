import { useRef, type ReactNode } from "react";
import { Button, Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { X } from "lucide-react";

type PressProps = {
  onPress?: () => void;
  label?: string;
  className?: string;
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
};

// Adapted from Trizum's usePressed. The action still fires immediately on release.
export function Press({ children, onPress, label, disabled, pressed, className = "" }: PressProps) {
  const button = useRef<HTMLButtonElement>(null);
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
      onPressStart={dip}
      onPress={onPress}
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
            <Heading slot="title">{title}</Heading>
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
