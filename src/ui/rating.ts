import { Dom } from "./dom.js";

/**
 * A rating from 1 to a top value, as a row of numbered dots: one radio
 * group, the dots kept in place as the value changes. A click picks a
 * value or, on the one picked, clears it; the arrow keys, Home, End and
 * the digits pick one from the keyboard, and Delete clears it.
 */
export class Rating {
    /** The row of dots. */
    readonly element: HTMLElement;

    private readonly list_dots: HTMLButtonElement[] = [];
    private current: number | null;

    /**
     * @param options - its name for assistive technology, each value's title from 1 up, and the value it starts at or null for none
     */
    constructor(options: { label: string; list_titles: readonly string[]; value: number | null }) {
        this.current = options.value;
        this.element = Dom.element("div", "quality-row");
        this.element.setAttribute("role", "radiogroup");
        this.element.setAttribute("aria-label", options.label);
        options.list_titles.forEach((title: string, index: number) => {
            const value = index + 1;
            const dot = Dom.element("button", "quality-dot", String(value));
            dot.type = "button";
            dot.title = title;
            dot.setAttribute("role", "radio");
            dot.setAttribute("aria-label", `${value}, ${title}`);
            dot.addEventListener("click", () => this.pick(Rating.after_click(this.current, value), false));
            dot.addEventListener("keydown", (event: KeyboardEvent) => this.press(event));
            this.list_dots.push(dot);
        });
        this.element.append(...this.list_dots);
        this.show();
    }

    /** The value picked, or null for none. */
    get value(): number | null {
        return this.current;
    }

    /**
     * @param current - the value picked, or null
     * @param clicked - the value clicked
     * @returns the value after the click: the one clicked, or none when it was already picked
     */
    static after_click(current: number | null, clicked: number): number | null {
        return current === clicked ? null : clicked;
    }

    /**
     * @param current - the value picked, or null
     * @param key - the `KeyboardEvent.key` pressed
     * @param top - the highest value
     * @returns the value after the key, null to clear it, or undefined when the key does not change it
     */
    static after_key(current: number | null, key: string, top: number): number | null | undefined {
        switch (key) {
            case "ArrowRight":
            case "ArrowUp":
                return Math.min(top, (current ?? 0) + 1);
            case "ArrowLeft":
            case "ArrowDown":
                return Math.max(1, (current ?? 2) - 1);
            case "Home":
                return 1;
            case "End":
                return top;
            case "Delete":
            case "Backspace":
                return null;
            default: {
                const digit = Number(key);
                return /^[0-9]$/.test(key) && digit >= 1 && digit <= top ? digit : undefined;
            }
        }
    }

    private press(event: KeyboardEvent): void {
        const next = Rating.after_key(this.current, event.key, this.list_dots.length);
        if (next === undefined) {
            return;
        }
        event.preventDefault();
        this.pick(next, true);
    }

    private pick(value: number | null, do_focus: boolean): void {
        this.current = value;
        this.show();
        if (do_focus) {
            this.list_dots[(value ?? 1) - 1]?.focus();
        }
    }

    private show(): void {
        const focus_index = (this.current ?? 1) - 1;
        this.list_dots.forEach((dot: HTMLButtonElement, index: number) => {
            const is_picked = this.current === index + 1;
            dot.classList.toggle("is-selected", is_picked);
            dot.setAttribute("aria-checked", String(is_picked));
            dot.tabIndex = index === focus_index ? 0 : -1;
        });
    }
}
