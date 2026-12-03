import { ExerciseLibrary } from "../exercise-library.js";
import type { WeightUnit } from "../weight.js";
import { Weight } from "../weight.js";
import type { Session, Template, TemplateItem, WorkoutDocument } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import { WorkoutTime } from "../workout-time.js";
import { Dom } from "./dom.js";
import { ExercisePicker } from "./exercise-picker.js";
import { Fields } from "./fields.js";
import { Icons } from "./icons.js";
import { Menu } from "./menu.js";
import { Sheet } from "./sheet.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The templates as cards: each a routine with its exercises and planned
 * sets, how often it was done and when last, a button that starts a workout
 * from it, and a menu to edit or delete it. A last card makes a new one.
 */
export class TemplateView {
    static readonly ITEMS_SHOWN = 6;

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly on_start: (template: Template) => void;
    private readonly grid = Dom.element("div", "template-grid");
    private rendered_key = "";

    /**
     * @param board - the view's board
     * @param host - the scrolling element it fills
     * @param on_start - what starting a workout from a template does
     */
    constructor(board: WorkoutBoard, host: HTMLElement, on_start: (template: Template) => void) {
        this.board = board;
        this.host = host;
        this.on_start = on_start;
        this.host.append(this.grid);
    }

    /** Draw the cards. */
    render(): void {
        const document = this.board.client.document;
        const key = `${document.revision}|${this.board.weight_unit}`;
        if (key === this.rendered_key) {
            return;
        }
        const is_first = this.rendered_key === "";
        this.rendered_key = key;
        const list_cards = document.list_templates.map((template: Template, index: number) => {
            const card = this.card(document, template);
            if (is_first && !Dom.is_reduced_motion()) {
                card.style.animationDelay = `${index * 40}ms`;
            } else {
                card.style.animation = "none";
            }
            return card;
        });
        const add = Dom.element("button", "template-card is-new");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "template-new-icon"), Dom.element("span", "", "New template"));
        add.addEventListener("click", () => TemplateView.edit(this.board, undefined));
        if (!is_first) {
            add.style.animation = "none";
        }
        this.grid.replaceChildren(...list_cards, add);
    }

    private card(document: WorkoutDocument, template: Template): HTMLElement {
        const unit = this.board.weight_unit;
        const card = Dom.element("section", "template-card");
        card.style.setProperty("--tag-color", template.color);
        const list_done = document.list_sessions.filter((session: Session) => session.template_id === template.id);
        const last = list_done.reduce((latest: string, session: Session) => session.date > latest ? session.date : latest, "");
        const header = Dom.element("div", "template-header");
        const names = Dom.element("div", "template-names");
        names.append(Dom.element("h2", "template-name", template.name));
        const sets = template.list_items.reduce((sum: number, item: TemplateItem) => sum + item.sets, 0);
        const parts = [`${template.list_items.length} ${template.list_items.length === 1 ? "exercise" : "exercises"}`, `${sets} sets`];
        if (last !== "") {
            parts.push(`last ${WorkoutTime.short(last)}`);
        }
        names.append(Dom.element("div", "template-meta", parts.join(" · ")));
        const more = Dom.icon_button(Icons.MORE, "More", "icon-button small");
        more.addEventListener("click", () => Menu.open({ element: more }, [
            { kind: "item", label: "Edit", icon: Icons.PENCIL, action: () => TemplateView.edit(this.board, template) },
            { kind: "separator" },
            { kind: "item", label: "Delete template", icon: Icons.TRASH, is_destructive: true, action: () => this.delete(template) },
        ]));
        header.append(names, more);
        const list = Dom.element("div", "template-items");
        for (const item of template.list_items.slice(0, TemplateView.ITEMS_SHOWN)) {
            const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
            const row = Dom.element("div", "template-item");
            if (exercise !== undefined) {
                row.append(ExercisePicker.thumb(exercise, "item-thumb"));
            }
            row.append(
                Dom.element("span", "template-item-name", exercise === undefined ? item.exercise_id : ExerciseLibrary.title(exercise)),
                Dom.element("span", "template-item-plan", TemplateView.plan(item, unit)),
            );
            list.append(row);
        }
        if (template.list_items.length > TemplateView.ITEMS_SHOWN) {
            list.append(Dom.element("div", "template-more", `${template.list_items.length - TemplateView.ITEMS_SHOWN} more`));
        }
        const footer = Dom.element("div", "template-footer");
        footer.append(Dom.element("span", "template-count", list_done.length === 0 ? "" : `Done ${list_done.length}×`));
        footer.append(Dom.element("span", "rr-grow"));
        const start = Dom.element("button", "rr-primary template-start");
        start.type = "button";
        start.append(Dom.icon(Icons.PLAY, "toolbar-icon"), Dom.element("span", "", "Start"));
        start.addEventListener("click", () => this.on_start(template));
        footer.append(start);
        card.append(header, list, footer);
        return card;
    }

    private delete(template: Template): void {
        Sheet.confirm({
            title: `Delete ${template.name}?`,
            message: "Workouts done from it stay.",
            confirm_label: "Delete",
            is_destructive: true,
        }).then((is_confirmed: boolean) => {
            if (is_confirmed) {
                this.board.send({ kind: "delete_template", id: template.id, trash_id: WorkoutModel.new_id("trash") });
            }
        }).catch((err: unknown) => console.error(err));
    }

    /**
     * @param item - a template's exercise
     * @param unit - kg or lb
     * @returns its plan, short: 4 × 6 @ 80 kg
     */
    static plan(item: TemplateItem, unit: WeightUnit): string {
        return `${item.sets} × ${item.reps}${item.weight_kg === null ? "" : ` @ ${Weight.format(item.weight_kg, unit)}`}`;
    }

    /**
     * Open the editor of a template, or of a new one.
     *
     * @param board - the view's board
     * @param template - the template, or undefined for a new one
     */
    static edit(board: WorkoutBoard, template: Template | undefined): void {
        const document = board.client.document;
        const unit = board.weight_unit;
        let list_items: TemplateItem[] = template === undefined ? [] : structuredClone(template.list_items);
        let color = template?.color ?? WorkoutModel.next_color(document);
        const body = Dom.element("div", "form template-editor");
        const name = Fields.input(template?.name ?? "", "Name");
        const swatches = Dom.element("div", "color-swatches");
        const render_swatches = (): void => {
            swatches.replaceChildren(...WorkoutModel.LIST_PALETTE.map((candidate: string) => {
                const swatch = Dom.element("button", candidate === color ? "color-swatch is-selected" : "color-swatch");
                swatch.type = "button";
                swatch.style.setProperty("--tag-color", candidate);
                swatch.setAttribute("aria-label", candidate);
                swatch.addEventListener("click", () => {
                    color = candidate;
                    render_swatches();
                });
                return swatch;
            }));
        };
        render_swatches();
        const items = Dom.element("div", "editor-items");
        const render_items = (): void => {
            items.replaceChildren(...list_items.map((item: TemplateItem, index: number) => {
                const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
                const row = Dom.element("div", "editor-item");
                if (exercise !== undefined) {
                    row.append(ExercisePicker.thumb(exercise, "item-thumb"));
                }
                row.append(Dom.element("span", "editor-item-name", exercise === undefined ? item.exercise_id : ExerciseLibrary.title(exercise)));
                const sets = TemplateView.number_field(item.sets, "Sets", (value: number | null) => {
                    list_items[index] = { ...(list_items[index] ?? item), sets: Math.max(1, Math.round(value ?? 1)) };
                });
                const reps = TemplateView.number_field(item.reps, "Reps", (value: number | null) => {
                    list_items[index] = { ...(list_items[index] ?? item), reps: Math.max(1, Math.round(value ?? 1)) };
                });
                const weight = TemplateView.number_field(item.weight_kg === null ? null : Weight.from_kg(item.weight_kg, unit), unit, (value: number | null) => {
                    list_items[index] = { ...(list_items[index] ?? item), weight_kg: value === null ? null : Weight.to_kg(value, unit) };
                });
                weight.querySelector("input")?.setAttribute("placeholder", "–");
                const remove = Dom.icon_button(Icons.MINUS, "Remove", "icon-button small");
                remove.addEventListener("click", () => {
                    list_items = list_items.filter((_item: TemplateItem, position: number) => position !== index);
                    render_items();
                });
                row.append(sets, Dom.element("span", "editor-times", "×"), reps, Dom.element("span", "editor-times", "@"), weight, remove);
                return row;
            }));
        };
        render_items();
        const add = Dom.element("button", "add-exercise is-small");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "add-exercise-icon"), Dom.element("span", "", "Add exercise"));
        add.addEventListener("click", () => ExercisePicker.open(document.list_exercises, (list_ids: string[]) => {
            list_items = [...list_items, ...list_ids.map((exercise_id: string) => ({ exercise_id, sets: 3, reps: 10, weight_kg: null, rest_s: null }))];
            render_items();
        }));
        body.append(Fields.row("Name", name), Fields.row("Color", swatches), items, add);
        Sheet.open({
            title: template === undefined ? "New template" : "Edit template",
            body,
            confirm_label: template === undefined ? "Create" : "Save",
            width: 560,
            on_confirm: () => {
                const text = name.value.trim();
                const is_taken = document.list_templates.some((candidate: Template) => candidate.id !== template?.id && candidate.name.toLowerCase() === text.toLowerCase());
                if (text === "" || is_taken) {
                    Fields.shake(name);
                    return false;
                }
                if (list_items.length === 0) {
                    Fields.shake(add);
                    return false;
                }
                if (template !== undefined) {
                    return board.send({ kind: "update_template", id: template.id, changes: { name: text, color, list_items } });
                }
                const stamp = new Date().toISOString();
                return board.send({
                    kind: "add_template",
                    template: { id: WorkoutModel.new_id("template"), name: text, note: "", color, list_items, created_at: stamp, updated_at: stamp },
                });
            },
        });
    }

    private static number_field(value: number | null, label: string, on_change: (value: number | null) => void): HTMLElement {
        const holder = Dom.element("label", "editor-number");
        const input = Fields.number(value, "0.5");
        input.setAttribute("aria-label", label);
        input.addEventListener("change", () => on_change(Fields.read_number(input)));
        holder.append(input, Dom.element("span", "editor-number-label", label));
        return holder;
    }
}
