import { ExerciseLibrary } from "../exercise-library.js";
import { SetNotation } from "../set-notation.js";
import type { WeightUnit } from "../weight.js";
import { Weight } from "../weight.js";
import { WorkoutError } from "../workout-error.js";
import type { Session, SessionChanges, SessionExercise, Template, TemplateItem, WorkoutDocument, WorkSet } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import type { Progression, RecordEvent } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { WorkoutTime } from "../workout-time.js";
import { Dom } from "./dom.js";
import { ExercisePicker } from "./exercise-picker.js";
import { Fields } from "./fields.js";
import { Icons } from "./icons.js";
import { Menu } from "./menu.js";
import { OverviewView } from "./overview-view.js";
import { SessionList } from "./session-list.js";
import { Sheet } from "./sheet.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The open workout, edited in place: its title, day, start and length, and
 * each exercise as a table of sets (weight, reps, reps in reserve) with a
 * line for typing sets short, as 80kg 5x5. Each change is kept as it is
 * made. A new workout, empty or started from a template, opens the same
 * panel as a draft with an Add button.
 */
export class SessionDetail {
    static readonly NEW_SET: WorkSet = { reps: 10, weight_kg: null, rir: null, kind: "work" };

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly on_close: () => void;
    private draft: Session | null = null;
    private shown_id: string | null = null;
    private rendered_key = "";
    private focus_item_id: string | null = null;

    /**
     * @param board - the view's board
     * @param host - where the panel is drawn
     * @param on_close - what closing it does
     */
    constructor(board: WorkoutBoard, host: HTMLElement, on_close: () => void) {
        this.board = board;
        this.host = host;
        this.on_close = on_close;
        this.host.classList.add("detail");
    }

    /** Whether a draft is open. */
    get is_drafting(): boolean {
        return this.draft !== null;
    }

    /**
     * Open a new workout as a draft: empty, or with a template's exercises
     * and its planned sets, each weight taken from the plan or from last time.
     *
     * @param template - the template it follows, or undefined
     * @param list_exercise_ids - exercises to start with instead, set as last time
     */
    open_draft(template?: Template, list_exercise_ids: readonly string[] = []): void {
        const document = this.board.client.document;
        const now = new Date();
        const stamp = now.toISOString();
        this.draft = {
            id: WorkoutModel.new_id("workout"),
            date: WorkoutTime.date_key(now),
            started_at: now.toTimeString().slice(0, 5),
            title: template?.name ?? "",
            duration_min: null,
            note: "",
            template_id: template?.id ?? null,
            list_exercises: template?.list_items.map((item: TemplateItem) => SessionDetail.planned(document, item)) ?? SessionDetail.new_items(document, list_exercise_ids),
            source: "manual",
            created_at: stamp,
            updated_at: stamp,
        };
        this.board.select(null);
        this.rendered_key = "";
        this.render();
        if (template === undefined && list_exercise_ids.length === 0) {
            this.host.querySelector<HTMLInputElement>(".detail-title")?.focus();
        }
    }

    /** Draw the open workout, or close the panel when there is none. */
    render(): void {
        if (this.draft !== null && this.board.selection !== null) {
            this.draft = null;
        }
        const session = this.draft ?? this.board.selected_session;
        this.host.classList.toggle("is-open", session !== undefined);
        if (session === undefined) {
            this.shown_id = null;
            return;
        }
        const key = `${session.id}|${session.updated_at}|${this.board.client.document.revision}|${this.board.weight_unit}|${this.draft === null ? "" : JSON.stringify(this.draft.list_exercises)}`;
        const is_focused = this.host.contains(document.activeElement) && document.activeElement !== document.body;
        if (key === this.rendered_key || (this.shown_id === session.id && is_focused && this.draft === null)) {
            this.rendered_key = key;
            return;
        }
        const is_same = this.shown_id === session.id;
        const scroll_top = this.host.querySelector(".detail-body")?.scrollTop ?? 0;
        this.rendered_key = key;
        this.shown_id = session.id;
        this.host.replaceChildren(this.panel(session));
        const body = this.host.querySelector(".detail-body");
        if (is_same && body !== null) {
            body.scrollTop = scroll_top;
        }
        if (this.focus_item_id !== null) {
            const block = this.host.querySelector<HTMLElement>(`[data-item="${this.focus_item_id}"]`);
            block?.scrollIntoView({ block: "nearest", behavior: Dom.is_reduced_motion() ? "auto" : "smooth" });
            block?.querySelector<HTMLInputElement>(".set-input")?.focus({ preventScroll: true });
            this.focus_item_id = null;
        }
    }

    private close(): void {
        this.draft = null;
        this.on_close();
    }

    private change(session: Session, changes: SessionChanges): void {
        if (this.draft !== null) {
            this.draft = { ...this.draft, ...changes };
            this.rendered_key = "";
            this.render();
            return;
        }
        this.board.send({ kind: "update_session", id: session.id, changes });
    }

    private change_item(session: Session, item_id: string, make: (item: SessionExercise) => SessionExercise | null): void {
        const list_exercises: SessionExercise[] = [];
        for (const item of session.list_exercises) {
            const next = item.id === item_id ? make(item) : item;
            if (next !== null) {
                list_exercises.push(next);
            }
        }
        this.change(session, { list_exercises });
    }

    private panel(session: Session): HTMLElement {
        const document = this.board.client.document;
        const unit = this.board.weight_unit;
        const panel = Dom.element("div", "detail-inner");
        const bar = Dom.element("div", "detail-bar");
        const close = Dom.icon_button(Icons.CLOSE, "Close", "icon-button");
        close.addEventListener("click", () => this.close());
        bar.append(close, Dom.element("span", "rr-grow"));
        if (this.draft === null) {
            const more = Dom.icon_button(Icons.MORE, "More", "icon-button");
            more.addEventListener("click", () => Menu.open({ element: more }, [
                { kind: "item", label: "Save as template", icon: Icons.BOOKMARK_PLUS, action: () => this.save_template(session) },
                { kind: "item", label: "Repeat today", icon: Icons.COPY, action: () => this.repeat(session) },
                { kind: "separator" },
                { kind: "item", label: "Delete workout", icon: Icons.TRASH, is_destructive: true, action: () => this.delete(session) },
            ]));
            bar.append(more);
        }
        const body = Dom.element("div", "detail-body");
        const title = Fields.input(session.title, WorkoutModel.session_title(document, { ...session, title: "" }));
        title.classList.add("detail-title");
        title.setAttribute("aria-label", "Title");
        title.addEventListener("change", () => this.change(session, { title: title.value.trim() }));
        body.append(title, this.figures(document, session, unit), this.fields(session));
        const list = Dom.element("div", "exercise-blocks");
        session.list_exercises.forEach((item: SessionExercise, index: number) => list.append(this.block(document, session, item, index, unit)));
        body.append(list);
        const add = Dom.element("button", "add-exercise");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "add-exercise-icon"), Dom.element("span", "", "Add exercise"));
        add.addEventListener("click", () => ExercisePicker.open(document.list_exercises, (list_ids: string[]) => this.add_exercises(session, list_ids)));
        body.append(add);
        const note = Dom.element("textarea", "detail-note");
        note.placeholder = "Note";
        note.value = session.note;
        note.rows = 2;
        note.addEventListener("input", () => Dom.fit(note));
        note.addEventListener("change", () => this.change(session, { note: note.value.trim() }));
        body.append(note);
        requestAnimationFrame(() => Dom.fit(note));
        panel.append(bar, body);
        if (this.draft !== null) {
            const footer = Dom.element("div", "detail-footer");
            const cancel = Dom.element("button", "", "Cancel");
            cancel.type = "button";
            cancel.addEventListener("click", () => this.close());
            const commit = Dom.element("button", "rr-primary", "Add workout");
            commit.type = "button";
            commit.addEventListener("click", () => this.commit_draft(add));
            footer.append(cancel, commit);
            panel.append(footer);
        }
        return panel;
    }

    private figures(document: WorkoutDocument, session: Session, unit: WeightUnit): HTMLElement {
        const figures = Dom.element("div", "session-figures");
        const set_ids = new Set([session.id]);
        const records = this.draft === null
            ? OverviewView.record_count(WorkoutStats.record_events(document).filter((event: RecordEvent) => set_ids.has(event.session_id)))
            : 0;
        const list_figures: [string, string][] = [
            ["Volume", Weight.volume(WorkoutStats.session_volume(session), unit)],
            ["Sets", String(WorkoutStats.session_sets(session))],
            ["Reps", String(session.list_exercises.reduce((sum: number, item: SessionExercise) => sum + item.list_sets.filter((set: WorkSet) => set.kind === "work").reduce((reps: number, set: WorkSet) => reps + set.reps, 0), 0))],
        ];
        for (const [label, value] of list_figures) {
            const figure = Dom.element("div", "session-figure");
            figure.append(Dom.element("div", "session-figure-value", value), Dom.element("div", "session-figure-label", label));
            figures.append(figure);
        }
        if (records > 0) {
            const figure = Dom.element("div", "session-figure is-record");
            const value = Dom.element("div", "session-figure-value");
            value.append(Dom.icon(Icons.TROPHY, "figure-trophy"), Dom.element("span", "", String(records)));
            figure.append(value, Dom.element("div", "session-figure-label", records === 1 ? "Record" : "Records"));
            figures.append(figure);
        }
        return figures;
    }

    private fields(session: Session): HTMLElement {
        const list = Dom.element("div", "detail-fields");
        const date = Fields.input(session.date, "", "date");
        date.classList.add("detail-when");
        date.addEventListener("change", () => {
            if (date.value !== "") {
                this.change(session, { date: date.value });
            }
        });
        list.append(SessionDetail.field(Icons.CALENDAR, "Day", date));
        const start = Fields.input(session.started_at ?? "", "", "time");
        start.classList.add("detail-when");
        start.addEventListener("change", () => this.change(session, { started_at: start.value === "" ? null : start.value }));
        list.append(SessionDetail.field(Icons.CLOCK, "Started", start));
        const duration_box = Dom.element("span", "field-with-accessory");
        const duration = Fields.number(session.duration_min, "1");
        duration.classList.add("detail-when");
        duration.setAttribute("aria-label", "Minutes");
        duration.addEventListener("change", () => {
            const minutes = Fields.read_number(duration);
            this.change(session, { duration_min: minutes === null ? null : Math.round(minutes) });
        });
        duration_box.append(duration, Dom.element("span", "field-accessory", "min"));
        list.append(SessionDetail.field(Icons.FLAME, "Length", duration_box));
        return list;
    }

    private block(document: WorkoutDocument, session: Session, item: SessionExercise, index: number, unit: WeightUnit): HTMLElement {
        const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
        const block = Dom.element("section", "exercise-block");
        block.dataset["item"] = item.id;
        block.style.setProperty("--tag-color", exercise === undefined ? "#8b7cf6" : ExerciseLibrary.MAP_BODY_PART_COLORS[exercise.body_part]);
        block.style.animationDelay = Dom.is_reduced_motion() ? "0ms" : `${Math.min(index, 8) * 30}ms`;
        const header = Dom.element("div", "block-header");
        const open = Dom.element("button", "block-open");
        open.type = "button";
        open.title = "Show the exercise";
        if (exercise !== undefined) {
            open.append(ExercisePicker.thumb(exercise, "block-thumb"));
        }
        const names = Dom.element("span", "block-names");
        names.append(Dom.element("span", "block-title", SessionList.item_title(document, item)));
        if (exercise !== undefined && exercise.zh !== "") {
            names.append(Dom.element("span", "block-subtitle", ExerciseLibrary.english(exercise)));
        }
        open.append(names);
        open.addEventListener("click", () => {
            if (this.draft === null) {
                this.board.select({ kind: "exercise", id: item.exercise_id });
            }
        });
        header.append(open);
        if (this.draft === null) {
            header.append(SessionDetail.progression_chip(WorkoutStats.progression(document, session, item)));
        }
        const remove = Dom.icon_button(Icons.TRASH, "Remove the exercise", "icon-button small block-remove");
        remove.addEventListener("click", () => this.change_item(session, item.id, () => null));
        header.append(remove);
        block.append(header, this.set_table(session, item, unit));
        const actions = Dom.element("div", "block-actions");
        const add_set = Dom.element("button", "block-add-set");
        add_set.type = "button";
        add_set.append(Dom.icon(Icons.PLUS, "block-add-icon"), Dom.element("span", "", "Set"));
        add_set.addEventListener("click", () => {
            this.focus_item_id = null;
            this.change_item(session, item.id, (current: SessionExercise) => ({
                ...current,
                list_sets: [...current.list_sets, { ...(current.list_sets.at(-1) ?? SessionDetail.NEW_SET), kind: "work", rir: null }],
            }));
        });
        const quick = Fields.input("", "80kg 5x5");
        quick.classList.add("quick-sets");
        quick.setAttribute("aria-label", "Sets, written short");
        quick.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key !== "Enter" || quick.value.trim() === "") {
                return;
            }
            event.preventDefault();
            try {
                const list_sets = SetNotation.parse(quick.value, unit);
                this.change_item(session, item.id, (current: SessionExercise) => ({ ...current, list_sets: [...current.list_sets.filter((set: WorkSet) => set.reps > 0 || set.weight_kg !== null), ...list_sets] }));
            } catch (err: unknown) {
                if (!(err instanceof WorkoutError)) {
                    throw err;
                }
                Fields.shake(quick);
            }
        });
        actions.append(add_set, quick);
        block.append(actions);
        return block;
    }

    private set_table(session: Session, item: SessionExercise, unit: WeightUnit): HTMLElement {
        const table = Dom.element("div", "set-table");
        const head = Dom.element("div", "set-row is-head");
        head.append(
            Dom.element("span", "set-index", "Set"),
            Dom.element("span", "", unit),
            Dom.element("span", "", "Reps"),
            Dom.element("span", "", "RIR"),
            Dom.element("span", ""),
        );
        table.append(head);
        let work_number = 0;
        item.list_sets.forEach((set: WorkSet, set_index: number) => {
            const is_warmup = set.kind === "warmup";
            work_number += is_warmup ? 0 : 1;
            const row = Dom.element("div", is_warmup ? "set-row is-warmup" : "set-row");
            const index = Dom.element("button", "set-index", is_warmup ? "W" : String(work_number));
            index.type = "button";
            index.title = is_warmup ? "Warm-up; make it a working set" : "Make it a warm-up";
            index.addEventListener("click", () => this.update_set(session, item.id, set_index, { kind: is_warmup ? "work" : "warmup" }));
            const weight = SessionDetail.set_input(set.weight_kg === null ? null : Weight.from_kg(set.weight_kg, unit), set.weight_kg === null ? "BW" : "", `Weight in ${unit}`);
            weight.addEventListener("change", () => {
                const value = Fields.read_number(weight);
                if (value !== null && value < 0) {
                    Fields.shake(weight);
                    return;
                }
                this.update_set(session, item.id, set_index, { weight_kg: value === null ? null : Weight.to_kg(value, unit) });
            });
            const reps = SessionDetail.set_input(set.reps, "0", "Reps");
            reps.step = "1";
            reps.addEventListener("change", () => {
                const value = Fields.read_number(reps);
                if (value === null || value < 0 || !Number.isInteger(value)) {
                    Fields.shake(reps);
                    return;
                }
                this.update_set(session, item.id, set_index, { reps: value });
            });
            const rir = SessionDetail.set_input(set.rir, "", "Reps in reserve");
            rir.step = "0.5";
            rir.addEventListener("change", () => {
                const value = Fields.read_number(rir);
                if (value !== null && (value < 0 || value > WorkoutModel.MAX_RIR)) {
                    Fields.shake(rir);
                    return;
                }
                this.update_set(session, item.id, set_index, { rir: value });
            });
            const remove = Dom.icon_button(Icons.MINUS, "Remove the set", "icon-button small set-remove");
            remove.addEventListener("click", () => this.change_item(session, item.id, (current: SessionExercise) => ({
                ...current,
                list_sets: current.list_sets.filter((_set: WorkSet, position: number) => position !== set_index),
            })));
            row.append(index, weight, reps, rir, remove);
            table.append(row);
        });
        return table;
    }

    private update_set(session: Session, item_id: string, set_index: number, changes: Partial<WorkSet>): void {
        this.change_item(session, item_id, (current: SessionExercise) => ({
            ...current,
            list_sets: current.list_sets.map((set: WorkSet, position: number) => position === set_index ? WorkoutModel.check_set({ ...set, ...changes }) : set),
        }));
    }

    private add_exercises(session: Session, list_ids: string[]): void {
        const list_added = SessionDetail.new_items(this.board.client.document, list_ids);
        this.focus_item_id = list_added[0]?.id ?? null;
        this.change(session, { list_exercises: [...session.list_exercises, ...list_added] });
    }

    private commit_draft(add_button: HTMLElement): void {
        const draft = this.draft;
        if (draft === null) {
            return;
        }
        if (draft.list_exercises.length === 0) {
            Fields.shake(add_button);
            return;
        }
        const session: Session = { ...draft, updated_at: new Date().toISOString() };
        if (this.board.send({ kind: "add_session", session })) {
            this.draft = null;
            this.board.select({ kind: "session", id: session.id });
        }
    }

    private save_template(session: Session): void {
        const document = this.board.client.document;
        const name = Fields.input(session.title === "" ? WorkoutModel.session_title(document, session) : session.title, "Name");
        const body = Dom.element("div", "form");
        body.append(Fields.row("Name", name));
        Sheet.open({
            title: "Save as template",
            body,
            confirm_label: "Save",
            width: 360,
            on_confirm: () => {
                const text = name.value.trim();
                if (text === "" || document.list_templates.some((template: Template) => template.name.toLowerCase() === text.toLowerCase())) {
                    Fields.shake(name);
                    return false;
                }
                const stamp = new Date().toISOString();
                return this.board.send({
                    kind: "add_template",
                    template: {
                        id: WorkoutModel.new_id("template"),
                        name: text,
                        note: "",
                        color: WorkoutModel.next_color(document),
                        list_items: session.list_exercises.map((item: SessionExercise) => WorkoutModel.template_item(item)),
                        created_at: stamp,
                        updated_at: stamp,
                    },
                });
            },
        });
    }

    private repeat(session: Session): void {
        const now = new Date();
        const stamp = now.toISOString();
        this.draft = {
            ...structuredClone(session),
            id: WorkoutModel.new_id("workout"),
            date: WorkoutTime.date_key(now),
            started_at: now.toTimeString().slice(0, 5),
            duration_min: null,
            note: "",
            source: "manual",
            list_exercises: session.list_exercises.map((item: SessionExercise) => ({ ...structuredClone(item), id: WorkoutModel.new_id("item") })),
            created_at: stamp,
            updated_at: stamp,
        };
        this.board.select(null);
        this.rendered_key = "";
        this.render();
    }

    private delete(session: Session): void {
        const document = this.board.client.document;
        Sheet.confirm({
            title: "Delete this workout?",
            message: `${WorkoutModel.session_title(document, session)}, ${WorkoutTime.day_title(session.date, new Date())}`,
            confirm_label: "Delete",
            is_destructive: true,
        }).then((is_confirmed: boolean) => {
            if (is_confirmed && this.board.send({ kind: "delete_sessions", list_ids: [session.id], trash_id: WorkoutModel.new_id("trash") })) {
                this.close();
            }
        }).catch((err: unknown) => console.error(err));
    }

    private static progression_chip(progression: Progression): HTMLElement {
        const chip = Dom.element("span", `trend-chip is-${progression.direction}`);
        if (progression.direction === "first") {
            chip.append(Dom.element("span", "", "First"));
            chip.title = "The first time";
            return chip;
        }
        const icon = progression.direction === "up" ? Icons.ARROW_UP : progression.direction === "down" ? Icons.ARROW_DOWN : Icons.EQUAL;
        chip.append(Dom.icon(icon, "trend-icon"));
        if (progression.change !== null && progression.direction !== "same") {
            chip.append(Dom.element("span", "", `${Math.round(Math.abs(progression.change) * 100)}%`));
        }
        const previous = progression.previous;
        chip.title = previous === undefined
            ? ""
            : `${progression.basis === "reps" ? "Reps" : "Volume"} against ${WorkoutTime.short(previous.session.date)}`;
        return chip;
    }

    private static set_input(value: number | null, placeholder: string, label: string): HTMLInputElement {
        const input = Fields.number(value, "0.5");
        input.classList.add("set-input");
        input.placeholder = placeholder;
        input.setAttribute("aria-label", label);
        input.addEventListener("focus", () => input.select());
        return input;
    }

    private static field(icon: string, label: string, control: HTMLElement): HTMLElement {
        const row = Dom.element("div", "detail-field");
        const name = Dom.element("span", "detail-field-label");
        name.append(Dom.icon(icon, "detail-field-icon"), Dom.element("span", "", label));
        row.append(name, control);
        return row;
    }

    private static new_items(document: WorkoutDocument, list_ids: readonly string[]): SessionExercise[] {
        return list_ids.map((exercise_id: string): SessionExercise => {
            const last = WorkoutStats.history(document, exercise_id).at(-1);
            const list_sets = last === undefined
                ? Array.from({ length: 3 }, () => ({ ...SessionDetail.NEW_SET }))
                : last.item.list_sets.filter((set: WorkSet) => set.kind === "work").map((set: WorkSet) => ({ ...set, rir: null }));
            return { id: WorkoutModel.new_id("item"), exercise_id, note: "", list_sets };
        });
    }

    private static planned(document: WorkoutDocument, item: TemplateItem): SessionExercise {
        const last = WorkoutStats.history(document, item.exercise_id).at(-1);
        const weight_kg = item.weight_kg ?? last?.top_weight ?? null;
        return {
            id: WorkoutModel.new_id("item"),
            exercise_id: item.exercise_id,
            note: "",
            list_sets: Array.from({ length: item.sets }, () => ({ reps: item.reps, weight_kg, rir: null, kind: "work" as const })),
        };
    }
}
