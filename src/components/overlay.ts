const reflowCleanups = new WeakMap<HTMLElement, () => void>();

export function popoverSupported(): boolean {
    return Object.hasOwn(HTMLElement.prototype, "popover");
}

function anchorSupported(): boolean {
    return CSS.supports("position-area", "block-end");
}

function anchorSizeSupported(): boolean {
    return CSS.supports("inline-size", "anchor-size(inline)");
}

function isOpen(popover: HTMLElement): boolean {
    if (!popoverSupported()) return popover.classList.contains("is-open");
    return popover.matches(":popover-open");
}

export function positionNear(
    popover: HTMLElement,
    trigger: HTMLElement,
    align: "start" | "end",
    matchWidth = false,
): void {
    const rect = trigger.getBoundingClientRect();
    if (matchWidth) popover.style.inlineSize = `${Math.round(rect.width)}px`;
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    let top = rect.bottom + 4;
    let left = align === "end" ? rect.right - width : rect.left;
    left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - width - 8));
    if (top + height > window.innerHeight - 8) {
        const above = rect.top - height - 4;
        if (above >= 8) top = above;
    }
    popover.style.position = "fixed";
    popover.style.margin = "0";
    popover.style.inset = "auto";
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
}

function hide(popover: HTMLElement, trigger: HTMLElement): void {
    if (popoverSupported() && typeof popover.hidePopover === "function" && isOpen(popover)) {
        popover.hidePopover();
        return;
    }
    popover.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
}

export function bindPopover(
    popover: HTMLElement,
    trigger: HTMLElement,
    align: "start" | "end",
    options?: { matchWidth?: boolean },
): () => void {
    const manual = popover.getAttribute("popover") === "manual" || !popoverSupported();
    const matchWidth = options?.matchWidth ?? false;
    const syncWidth = () => {
        if (!matchWidth || anchorSizeSupported()) return;
        popover.style.inlineSize = `${Math.round(trigger.getBoundingClientRect().width)}px`;
    };
    const place = () => {
        if (!isOpen(popover)) return;
        if (anchorSupported()) {
            syncWidth();
            return;
        }
        positionNear(popover, trigger, align, matchWidth);
    };
    const onToggle = (event: Event) => {
        const open = event instanceof ToggleEvent ? event.newState === "open" : isOpen(popover);
        trigger.setAttribute("aria-expanded", open ? "true" : "false");
        reflowCleanups.get(popover)?.();
        reflowCleanups.delete(popover);
        if (!open) return;
        place();
        const current = popover.querySelector("[aria-current='true']");
        if (current instanceof HTMLElement) current.scrollIntoView({ block: "nearest" });
        if (anchorSupported() && (!matchWidth || anchorSizeSupported())) return;
        const onReflow = () => place();
        window.addEventListener("resize", onReflow);
        window.addEventListener("scroll", onReflow, true);
        reflowCleanups.set(popover, () => {
            window.removeEventListener("resize", onReflow);
            window.removeEventListener("scroll", onReflow, true);
        });
    };
    const onPointerDown = (event: PointerEvent) => {
        if (!manual || !isOpen(popover) || document.querySelector("dialog:modal")) return;
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (popover.contains(target) || trigger.contains(target)) return;
        if (target instanceof Element && target.closest("#axt-alcove-delete")) return;
        hide(popover, trigger);
    };
    const onWindowBlur = () => {
        if (!isOpen(popover) || document.querySelector("dialog:modal")) return;
        if (document.activeElement instanceof HTMLIFrameElement) hide(popover, trigger);
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (!manual || event.key !== "Escape" || !isOpen(popover) || document.querySelector("dialog:modal")) return;
        hide(popover, trigger);
        trigger.focus();
    };
    popover.addEventListener("toggle", onToggle);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("keydown", onKeyDown);
    return () => {
        popover.removeEventListener("toggle", onToggle);
        document.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("blur", onWindowBlur);
        document.removeEventListener("keydown", onKeyDown);
        reflowCleanups.get(popover)?.();
        reflowCleanups.delete(popover);
    };
}

export function toggleFallbackPopover(
    popover: HTMLElement,
    trigger: HTMLElement,
    align: "start" | "end",
    options?: { matchWidth?: boolean },
): void {
    if (popoverSupported()) return;
    const open = !popover.classList.contains("is-open");
    popover.classList.toggle("is-open", open);
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) positionNear(popover, trigger, align, options?.matchWidth ?? false);
}

export function closePopover(id: string): void {
    const popover = document.getElementById(id);
    const trigger = document.querySelector(`[popovertarget="${id}"]`);
    if (!(popover instanceof HTMLElement)) return;
    hide(popover, trigger instanceof HTMLElement ? trigger : popover);
}

/** `closedby` が無いブラウザでも、ダイアログの外側を押して離したときだけ閉じる。 */
export function bindDialogLightDismiss(dialog: HTMLDialogElement): () => void {
    if ("closedBy" in HTMLDialogElement.prototype) return () => {};
    let pressedOutside = false;
    const outside = (event: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
        );
    };
    const onPointerDown = (event: PointerEvent) => {
        pressedOutside = outside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
        if (pressedOutside && outside(event)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
    };
}
