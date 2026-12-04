import { Dom } from "./dom.js";

/** What a sheet shows: its title, its body, and its buttons. */
export interface SheetRequest {
    title: string;
    body: HTMLElement;
    confirm_label: string;
    /** A button at the leading edge, as Delete; undefined for none. */
    extra?: { label: string; is_destructive: boolean; action: () => void };
    /** Called on confirm; returns false to keep the sheet open, as when a field is wrong. */
    on_confirm: () => boolean;
    /** Called once as the sheet closes, however it closes. */
    on_close?: () => void;
    width?: number;
}

/** What a confirmation asks. */
export interface ConfirmRequest {
    title: string;
    message: string;
    confirm_label: string;
    is_destructive: boolean;
}

/** A card over the dimmed page holding a form, closed by its buttons, Escape or a click outside. */
export class Sheet {
    static readonly CLOSE_MS = 180;

    private readonly backdrop = Dom.element("div", "sheet-backdrop");
    private readonly on_key = (event: KeyboardEvent): void => {
        const list_open = document.querySelectorAll(".sheet-backdrop.is-open");
        if (event.key === "Escape" && list_open[list_open.length - 1] === this.backdrop) {
            event.preventDefault();
            event.stopPropagation();
            this.close();
        }
    };

    /**
     * Open a sheet.
     *
     * @param request - its title, body and buttons
     * @returns the sheet, to close it from outside
     */
    static open(request: SheetRequest): Sheet {
        const sheet = new Sheet();
        sheet.show(request);
        return sheet;
    }

    /**
     * Ask the user to confirm.
     *
     * @param request - the question and the button
     * @returns whether they confirmed
     */
    static confirm(request: ConfirmRequest): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            let is_confirmed = false;
            const body = Dom.element("p", "sheet-message", request.message);
            const sheet = Sheet.open({
                title: request.title,
                body,
                confirm_label: request.confirm_label,
                on_confirm: () => {
                    is_confirmed = true;
                    return true;
                },
                width: 320,
            });
            sheet.backdrop.classList.toggle("is-destructive", request.is_destructive);
            sheet.on_closed = () => resolve(is_confirmed);
        });
    }

    private on_closed: () => void = () => undefined;
    private is_closed = false;

    /** Close the sheet. */
    close(): void {
        if (this.is_closed) {
            return;
        }
        this.is_closed = true;
        document.removeEventListener("keydown", this.on_key, true);
        this.backdrop.classList.remove("is-open");
        this.backdrop.style.pointerEvents = "none";
        setTimeout(() => this.backdrop.remove(), Dom.is_reduced_motion() ? 0 : Sheet.CLOSE_MS);
        this.on_closed();
    }

    private show(request: SheetRequest): void {
        if (request.on_close !== undefined) {
            const on_close = request.on_close;
            const on_closed = this.on_closed;
            this.on_closed = () => {
                on_closed();
                on_close();
            };
        }
        const card = Dom.element("form", "sheet");
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        card.style.width = `min(${request.width ?? 440}px, 100%)`;
        const title = Dom.element("h2", "sheet-title", request.title);
        const buttons = Dom.element("div", "sheet-buttons");
        if (request.extra !== undefined) {
            const extra = request.extra;
            const button = Dom.element("button", extra.is_destructive ? "sheet-extra is-destructive" : "sheet-extra", extra.label);
            button.type = "button";
            button.addEventListener("click", () => {
                this.close();
                extra.action();
            });
            buttons.append(button);
        }
        buttons.append(Dom.element("span", "rr-grow"));
        const cancel = Dom.element("button", "", "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", () => this.close());
        const confirm = Dom.element("button", "rr-primary", request.confirm_label);
        confirm.type = "submit";
        buttons.append(cancel, confirm);
        card.append(title, request.body, buttons);
        card.addEventListener("submit", (event: SubmitEvent) => {
            event.preventDefault();
            if (request.on_confirm()) {
                this.close();
            }
        });
        this.backdrop.append(card);
        this.backdrop.addEventListener("pointerdown", (event: PointerEvent) => {
            if (event.target === this.backdrop) {
                this.close();
            }
        });
        document.body.append(this.backdrop);
        document.addEventListener("keydown", this.on_key, true);
        requestAnimationFrame(() => this.backdrop.classList.add("is-open"));
        const first = card.querySelector<HTMLElement>("input:not([type=hidden]):not([hidden]), textarea, select");
        (first ?? confirm).focus({ preventScroll: true });
    }
}
