type Box = {
    left: number;
    right: number;
    top: number;
    bottom: number;
};

type Size = {
    width: number;
    height: number;
};

const GAP = 4;
const MARGIN = 8;

export const anchorPositioningSupported = (): boolean =>
    typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("position-area", "block-end");

// position-area: block-end span-inline-end と同じく、トリガーの下・インライン開始側に置く。収まらなければ反対側へ折り返す。
export const popoverCoordinates = (trigger: Box, size: Size, viewport: Size): { left: number; top: number } => {
    let left = trigger.left;
    if (left + size.width > viewport.width - MARGIN) left = trigger.right - size.width;
    left = Math.max(MARGIN, Math.min(left, viewport.width - size.width - MARGIN));

    let top = trigger.bottom + GAP;
    if (top + size.height > viewport.height - MARGIN) top = trigger.top - size.height - GAP;
    top = Math.max(MARGIN, Math.min(top, viewport.height - size.height - MARGIN));
    return { left, top };
};

export const popoverIsOpen = (element: HTMLElement): boolean => {
    if (element.classList.contains(":popover-open")) return true;
    try {
        return element.matches(":popover-open");
    } catch {
        return false;
    }
};

const focusElement = (element: HTMLElement, visible: boolean): void => {
    element.focus({ focusVisible: visible });
};

export const placePopover = (popover: HTMLElement, trigger: HTMLElement): void => {
    if (anchorPositioningSupported()) {
        popover.style.removeProperty("left");
        popover.style.removeProperty("top");
        return;
    }
    const apply = (): void => {
        const anchor = trigger.getBoundingClientRect();
        const panel = popover.getBoundingClientRect();
        const { left, top } = popoverCoordinates(
            { left: anchor.left, right: anchor.right, top: anchor.top, bottom: anchor.bottom },
            { width: panel.width, height: panel.height },
            { width: window.innerWidth, height: window.innerHeight },
        );
        popover.style.left = `${left}px`;
        popover.style.top = `${top}px`;
    };
    apply();
    requestAnimationFrame(apply);
};

export const closePopover = (popover: HTMLElement, trigger: HTMLElement, fromPointer: boolean): void => {
    focusElement(trigger, !fromPointer);
    if (popoverIsOpen(popover)) popover.hidePopover();
};

type ToggleLike = Event & { newState: string };

const isToggleEvent = (event: Event): event is ToggleLike => "newState" in event && typeof event.newState === "string";

export const bindAnchoredPopover = (trigger: HTMLButtonElement, popover: HTMLElement): (() => void) => {
    const onToggle = (event: Event): void => {
        if (!isToggleEvent(event)) return;
        const open = event.newState === "open";
        trigger.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) {
            placePopover(popover, trigger);
            return;
        }
        const active = document.activeElement;
        if (active instanceof Node && popover.contains(active)) focusElement(trigger, false);
    };
    popover.addEventListener("toggle", onToggle);
    return () => popover.removeEventListener("toggle", onToggle);
};

const enabledMenuItems = (group: HTMLElement): HTMLButtonElement[] =>
    [...group.querySelectorAll("button")].filter((item): item is HTMLButtonElement => {
        if (!(item instanceof HTMLButtonElement)) return false;
        if (item.closest("[focusgroup]") !== group) return false;
        return !item.disabled && item.getAttribute("aria-disabled") !== "true";
    });

export const bindFileMenu = (trigger: HTMLButtonElement, menu: HTMLElement, group: HTMLElement): (() => void) => {
    let enterOnOpen = false;
    const unbindPosition = bindAnchoredPopover(trigger, menu);

    const onPointerDown = (event: PointerEvent): void => {
        if (event.button !== 0) return;
        event.preventDefault();
    };

    const onTriggerKeyDown = (event: KeyboardEvent): void => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        enterOnOpen = true;
        if (!popoverIsOpen(menu)) {
            trigger.click();
            return;
        }
        const items = enabledMenuItems(group);
        const target = event.key === "ArrowUp" ? items.at(-1) : items[0];
        target?.focus();
    };

    const onToggle = (event: Event): void => {
        if (!isToggleEvent(event) || event.newState !== "open") {
            enterOnOpen = false;
            return;
        }
        if (enterOnOpen) enabledMenuItems(group)[0]?.focus();
        else focusElement(trigger, false);
        enterOnOpen = false;
    };

    const onHomeEnd = (event: KeyboardEvent): void => {
        if (!("focusGroup" in HTMLElement.prototype)) return;
        if (event.key !== "Home" && event.key !== "End") return;
        if (event.target instanceof HTMLInputElement) return;
        const items = enabledMenuItems(group);
        if (!(document.activeElement instanceof HTMLButtonElement) || !items.includes(document.activeElement)) return;
        event.preventDefault();
        const target = event.key === "Home" ? items[0] : items.at(-1);
        target?.focus();
    };

    const onPointerMove = (event: PointerEvent): void => {
        if (!(event.target instanceof Element)) return;
        const button = event.target.closest("button");
        if (!(button instanceof HTMLButtonElement) || button.closest("[focusgroup]") !== group) return;
        if (document.activeElement === button) return;
        focusElement(button, false);
    };

    trigger.addEventListener("pointerdown", onPointerDown);
    trigger.addEventListener("keydown", onTriggerKeyDown);
    menu.addEventListener("toggle", onToggle);
    group.addEventListener("keydown", onHomeEnd);
    group.addEventListener("pointermove", onPointerMove);

    return () => {
        unbindPosition();
        trigger.removeEventListener("pointerdown", onPointerDown);
        trigger.removeEventListener("keydown", onTriggerKeyDown);
        menu.removeEventListener("toggle", onToggle);
        group.removeEventListener("keydown", onHomeEnd);
        group.removeEventListener("pointermove", onPointerMove);
    };
};

let overlayFallbacks: Promise<void> | undefined;

export const installOverlayFallbacks = (): Promise<void> => {
    overlayFallbacks ??= (async () => {
        if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
            await import("@oddbird/popover-polyfill");
        }
        if (!("commandForElement" in HTMLButtonElement.prototype)) {
            await import("invokers-polyfill");
        }
        if (!Object.hasOwn(HTMLElement.prototype, "focusGroup")) {
            const { polyfill, polyfillBodyAndObserve } = await import("@microsoft/focusgroup-polyfill");
            polyfill(document.body);
            polyfillBodyAndObserve();
        }
    })();
    return overlayFallbacks;
};
