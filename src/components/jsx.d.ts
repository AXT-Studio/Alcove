export {};

declare module "preact" {
    interface HTMLAttributes<RefType extends EventTarget = EventTarget> {
        focusgroup?: string;
        focusgroupstart?: string;
    }
}
