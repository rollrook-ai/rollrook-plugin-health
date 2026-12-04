import { Dom } from "./dom.js";

/** Small builders for the forms' fields. */
export class Fields {
    /**
     * @param label - the field's name
     * @param control - the field
     * @param class_name - extra classes for the row
     * @returns a labelled row of a form
     */
    static row(label: string, control: HTMLElement, class_name = ""): HTMLElement {
        const row = Dom.element("label", `form-row ${class_name}`.trim());
        row.append(Dom.element("span", "form-label", label), control);
        return row;
    }

    /**
     * A named row for a control made of several buttons, which a label
     * would hand its clicks to the first of.
     *
     * @param label - the row's name
     * @param control - the buttons
     * @param class_name - extra classes for the row
     * @returns a named row of a form
     */
    static group(label: string, control: HTMLElement, class_name = ""): HTMLElement {
        const row = Dom.element("div", `form-row ${class_name}`.trim());
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", label);
        row.append(Dom.element("span", "form-label", label), control);
        return row;
    }

    /**
     * @param value - its text
     * @param placeholder - its placeholder
     * @param type - text, number, date or datetime-local
     * @returns a text field
     */
    static input(value: string, placeholder = "", type = "text"): HTMLInputElement {
        const input = Dom.element("input", "form-input");
        input.type = type;
        input.value = value;
        input.placeholder = placeholder;
        input.spellcheck = false;
        input.autocomplete = "off";
        return input;
    }

    /**
     * @param value - a number, or null for an empty field
     * @param step - its step
     * @returns a number field
     */
    static number(value: number | null, step = "0.01"): HTMLInputElement {
        const input = Fields.input(value === null ? "" : String(value), "", "number");
        input.step = step;
        input.inputMode = "decimal";
        return input;
    }

    /**
     * @param input - a number field
     * @returns its number, or null when empty or not a number
     */
    static read_number(input: HTMLInputElement): number | null {
        if (input.value.trim() === "") {
            return null;
        }
        const number = Number(input.value);
        return Number.isFinite(number) ? number : null;
    }

    /**
     * Mark a field wrong for a moment.
     *
     * @param input - the field
     */
    static shake(input: HTMLElement): void {
        input.classList.remove("is-wrong");
        void input.offsetWidth;
        input.classList.add("is-wrong");
        input.focus();
    }
}
