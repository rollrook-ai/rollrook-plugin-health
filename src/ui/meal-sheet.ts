import type { FoodItem, Meal, MealKind } from "../food-model.js";
import { FoodModel } from "../food-model.js";
import { HealthError } from "../health-error.js";
import { HealthModel } from "../health-model.js";
import { HealthTime } from "../health-time.js";
import type { EstimateRequest, MealEstimate, MealEstimator } from "../meal-estimate.js";
import { EstimateError } from "../meal-estimate.js";
import type { MealPhoto } from "../meal-photos.js";
import { MealPhotos } from "../meal-photos.js";
import { Dom } from "./dom.js";
import { Fields } from "./fields.js";
import type { HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";
import { PhotoInput } from "./photo-input.js";
import { Segmented } from "./segmented.js";
import { Sheet } from "./sheet.js";

/** Where the Estimate button is: ready, waiting for the assistant, or failed with a reason. */
export type EstimateState =
    | { kind: "ready" }
    | { kind: "busy" }
    | { kind: "failed"; message: string };

/**
 * The sheet a meal is logged or changed in: its kind and time, its photo,
 * pasted, dropped or picked, its foods with their numbers, which the
 * assistant can estimate from the photo, and a note. Numbers the assistant
 * filled stay marked until the user changes them.
 */
export class MealSheet {
    static readonly LIST_COLUMNS = ["Food", "Portion", "kcal", "Protein", "Carbs", "Fat", ""];

    static readonly ESTIMATED_CLASS = "is-estimated";

    static readonly PHOTO_TITLE = "Add a photo: choose one, drop it here or paste it with ⌘V";

    static readonly REPLACE_TITLE = "Replace the photo: choose one, drop it here or paste it with ⌘V";

    static readonly ESTIMATE_TITLE = "Fill in the foods and their numbers from the photo, or from the foods named";

    private readonly board: HealthBoard;
    private readonly meal: Meal | undefined;
    private readonly estimator: MealEstimator;
    private kind: MealKind;
    private photo: MealPhoto | undefined = undefined;
    private is_photo_kept = true;
    private is_preparing = false;
    private estimate_state: EstimateState = { kind: "ready" };
    private estimate_abort: AbortController | undefined = undefined;
    private readonly kinds: Segmented;
    private readonly time: HTMLInputElement;
    private readonly rows = Dom.element("div", "food-rows");
    private readonly add_food = Dom.element("button", "add-set");
    private readonly note = Dom.element("textarea", "form-input note-input");
    private readonly tile = Dom.element("div", "photo-tile");
    private readonly pick = Dom.element("button", "photo-pick");
    private readonly remove_photo = Dom.icon_button(Icons.CLOSE, "Remove the photo", "photo-remove");
    private readonly file = Dom.element("input");
    private readonly estimate = Dom.element("button", "estimate-button");
    private readonly body = Dom.element("div", "meal-sheet");
    private photo_input: PhotoInput | undefined = undefined;

    /**
     * Open the sheet for a meal, or for a new one on the board's day.
     *
     * @param board - the page's board
     * @param meal - the meal to change, or undefined for a new one
     * @param estimator - asks the assistant for estimates
     * @returns the sheet's form
     */
    static open(board: HealthBoard, meal: Meal | undefined, estimator: MealEstimator): MealSheet {
        const sheet = new MealSheet(board, meal, estimator);
        sheet.show();
        return sheet;
    }

    private constructor(board: HealthBoard, meal: Meal | undefined, estimator: MealEstimator) {
        this.board = board;
        this.meal = meal;
        this.estimator = estimator;
        const now_clock = HealthTime.clock_of(new Date());
        this.kind = meal?.kind ?? FoodModel.kind_at(board.day === board.today ? now_clock : null);
        this.kinds = new Segmented({
            label: "Meal",
            list_choices: FoodModel.LIST_KINDS.map((candidate: MealKind) => ({ key: candidate, label: FoodModel.MAP_KIND_TITLES[candidate] })),
            class_name: "segmented is-full",
            on_select: (key: string) => {
                this.kind = FoodModel.LIST_KINDS.find((candidate: MealKind) => candidate === key) ?? this.kind;
                this.kinds.show(this.kind);
            },
        });
        this.time = Fields.input(meal?.time ?? (board.day === board.today ? now_clock : FoodModel.MAP_KIND_CLOCKS[this.kind]), "", "time");
        this.build();
    }

    /** The form's body, for tests. */
    get element(): HTMLElement {
        return this.body;
    }

    /**
     * Take a picture as the meal's photo.
     *
     * @param file - the picture
     */
    async attach(file: File): Promise<void> {
        this.is_preparing = true;
        this.tile.classList.remove("is-failed");
        this.tile.classList.add("is-preparing");
        try {
            const photo = await PhotoInput.prepare(file);
            this.photo = photo;
            this.is_photo_kept = false;
            this.reset_estimate();
        } catch (err: unknown) {
            if (!(err instanceof HealthError)) {
                throw err;
            }
            this.refuse_photo(err.message);
        } finally {
            this.is_preparing = false;
            this.tile.classList.remove("is-preparing");
            this.render_photo();
        }
    }

    /**
     * Ask the assistant to fill the foods, and fill them when it answers.
     */
    async run_estimate(): Promise<void> {
        if (this.estimate_state.kind === "busy") {
            return;
        }
        this.estimate_abort = new AbortController();
        const signal = this.estimate_abort.signal;
        this.show_estimate({ kind: "busy" });
        try {
            const estimate = await this.estimator.estimate(this.estimate_request(), signal);
            if (signal.aborted) {
                return;
            }
            this.fill(estimate);
            this.show_estimate({ kind: "ready" });
        } catch (err: unknown) {
            if (signal.aborted && !(signal.reason instanceof EstimateError)) {
                return;
            }
            const message = err instanceof EstimateError ? err.message : MealSheet.failure_message(err);
            this.show_estimate({ kind: "failed", message });
        } finally {
            this.estimate_abort = undefined;
        }
    }

    /**
     * Put the assistant's foods in place of the rows, marked as estimated.
     *
     * @param estimate - the checked estimate
     */
    fill(estimate: MealEstimate): void {
        this.rows.replaceChildren();
        for (const item of estimate.list_items) {
            this.add_row(item, true);
        }
        if (this.note.value.trim() === "" && estimate.description !== "") {
            this.note.value = estimate.description;
            this.note.classList.add(MealSheet.ESTIMATED_CLASS);
        }
        this.update_estimate_enabled();
    }

    private build(): void {
        const meal = this.meal;
        const header = Dom.element("div", "food-row is-header");
        for (const text of MealSheet.LIST_COLUMNS) {
            header.append(Dom.element("span", "", text));
        }
        for (const item of meal?.list_items ?? []) {
            this.add_row(item, false);
        }
        if (meal === undefined) {
            this.add_row(undefined, false);
        }
        this.add_food.type = "button";
        this.add_food.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Food"));
        this.add_food.addEventListener("click", () => {
            this.add_row(undefined, false);
            this.rows.querySelector<HTMLInputElement>(".food-row:last-child input")?.focus();
        });
        this.note.rows = 2;
        this.note.placeholder = "Note";
        this.note.value = meal?.note ?? "";
        this.note.addEventListener("input", () => this.note.classList.remove(MealSheet.ESTIMATED_CLASS));
        this.rows.addEventListener("input", (event: Event) => {
            if (event.target instanceof HTMLElement) {
                event.target.classList.remove(MealSheet.ESTIMATED_CLASS);
            }
            this.reset_estimate();
            this.update_estimate_enabled();
        });
        this.file.type = "file";
        this.file.accept = "image/*";
        this.file.hidden = true;
        this.file.addEventListener("change", () => {
            const chosen = this.file.files?.[0];
            this.file.value = "";
            if (chosen !== undefined) {
                this.attach(chosen).catch((err: unknown) => console.error(err));
            }
        });
        this.pick.type = "button";
        this.pick.addEventListener("click", () => this.file.click());
        this.remove_photo.addEventListener("click", () => {
            this.photo = undefined;
            this.is_photo_kept = true;
            this.reset_estimate();
            this.render_photo();
        });
        this.tile.append(this.pick, this.remove_photo, this.file);
        this.estimate.type = "button";
        this.estimate.title = MealSheet.ESTIMATE_TITLE;
        this.estimate.addEventListener("click", () => {
            this.run_estimate().catch((err: unknown) => console.error(err));
        });
        const fields = Dom.element("div", "meal-top-fields");
        const time_row = Dom.element("div", "meal-top-row");
        time_row.append(Fields.row("Time", this.time, "is-compact"), Dom.element("span", "rr-grow"), this.estimate);
        fields.append(Fields.group("Meal", this.kinds.element), time_row);
        const top = Dom.element("div", "meal-top");
        top.append(this.tile, fields);
        this.body.append(top, header, this.rows, this.add_food, this.note);
        this.render_photo();
        this.show_estimate({ kind: "ready" });
        if (meal?.photo_id !== null && meal?.photo_id !== undefined) {
            this.load_photo(meal.photo_id).catch((err: unknown) => console.error(err));
        }
    }

    private show(): void {
        const meal = this.meal;
        const board = this.board;
        const request = {
            title: meal === undefined ? `Meal, ${HealthTime.day_title(board.day, new Date())}` : FoodModel.MAP_KIND_TITLES[meal.kind],
            body: this.body,
            confirm_label: meal === undefined ? "Log meal" : "Save",
            width: 700,
            on_confirm: () => this.confirm(),
            on_close: () => this.close(),
        };
        Sheet.open(meal === undefined ? request : {
            ...request,
            extra: {
                label: "Delete",
                is_destructive: true,
                action: () => board.send({ kind: "delete_meal", id: meal.id, trash_id: HealthModel.new_id("trash") }),
            },
        });
        this.photo_input = new PhotoInput({
            drop_target: this.body,
            highlight: this.tile,
            paste_scope: document,
            on_file: (file: File) => {
                this.attach(file).catch((err: unknown) => console.error(err));
            },
            on_refused: (message: string) => this.refuse_photo(message),
        });
        this.kinds.show(this.kind);
    }

    private close(): void {
        this.photo_input?.close();
        this.estimate_abort?.abort();
    }

    private confirm(): boolean {
        const board = this.board;
        const meal = this.meal;
        if (this.is_preparing) {
            Fields.shake(this.pick);
            return false;
        }
        const list_items = MealSheet.read_items(this.rows);
        if (list_items.length === 0) {
            const first = this.rows.querySelector<HTMLInputElement>("input");
            Fields.shake(first ?? this.add_food);
            return false;
        }
        const photo = this.photo;
        if (photo !== undefined && !this.is_photo_kept) {
            board.photos.keep(photo).catch((err: unknown) => {
                console.error(err);
                board.toast("The meal's photo could not be kept");
            });
        }
        const time = this.time.value === "" ? null : this.time.value;
        const photo_id = photo?.id ?? null;
        if (meal !== undefined) {
            return board.send({
                kind: "update_meal",
                id: meal.id,
                changes: { kind: this.kind, time, list_items, note: this.note.value, photo_id },
            });
        }
        const stamp = new Date().toISOString();
        return board.send({
            kind: "add_meal",
            meal: {
                id: HealthModel.new_id("meal"),
                date: board.day,
                time,
                kind: this.kind,
                list_items,
                note: this.note.value,
                photo_id,
                source: "manual",
                created_at: stamp,
                updated_at: stamp,
            },
        });
    }

    private async load_photo(photo_id: string): Promise<void> {
        this.tile.classList.add("is-preparing");
        let photo: MealPhoto | undefined = undefined;
        try {
            photo = await this.board.photos.photo(photo_id);
        } finally {
            this.tile.classList.remove("is-preparing");
        }
        if (photo !== undefined && this.photo === undefined && this.is_photo_kept) {
            this.photo = photo;
            this.render_photo();
            this.update_estimate_enabled();
        }
    }

    private add_row(item: FoodItem | undefined, is_estimated: boolean): void {
        const row = Dom.element("div", "food-row");
        const name = Fields.input(item?.name ?? "", "Food");
        const portion = Fields.input(item?.portion ?? "", "Portion");
        const kcal = Fields.number(item?.kcal ?? null, "1");
        const protein = Fields.number(item?.protein_g ?? null, "0.1");
        const carbs = Fields.number(item?.carbs_g ?? null, "0.1");
        const fat = Fields.number(item?.fat_g ?? null, "0.1");
        const list_fields = [[name, "Food"], [portion, "Portion"], [kcal, "Calories"], [protein, "Protein, grams"], [carbs, "Carbs, grams"], [fat, "Fat, grams"]] as const;
        for (const [field, label] of list_fields) {
            field.setAttribute("aria-label", is_estimated ? `${label}, estimated` : label);
            field.classList.toggle(MealSheet.ESTIMATED_CLASS, is_estimated);
        }
        const remove = Dom.icon_button(Icons.MINUS, "Remove the food", "icon-button is-quiet");
        remove.addEventListener("click", () => {
            row.remove();
            this.update_estimate_enabled();
        });
        row.append(name, portion, kcal, protein, carbs, fat, remove);
        this.rows.append(row);
    }

    private estimate_request(): EstimateRequest {
        return {
            kind: this.kind,
            picture: this.photo === undefined ? undefined : { jpeg_base64: this.photo.jpeg_base64 },
            list_items: MealSheet.read_items(this.rows),
        };
    }

    private render_photo(): void {
        const photo = this.photo;
        this.tile.classList.toggle("has-photo", photo !== undefined);
        this.tile.classList.toggle("is-scanning", this.estimate_state.kind === "busy" && photo !== undefined);
        this.remove_photo.hidden = photo === undefined;
        if (photo === undefined) {
            this.pick.replaceChildren(Dom.icon(Icons.IMAGE_PLUS, "photo-pick-icon"), Dom.element("span", "photo-pick-label", "Photo"));
            this.pick.title = MealSheet.PHOTO_TITLE;
            this.pick.setAttribute("aria-label", MealSheet.PHOTO_TITLE);
        } else {
            const image = Dom.element("img", "photo-image");
            image.alt = "The meal's photo";
            image.src = MealPhotos.data_url(photo.jpeg_base64);
            this.pick.replaceChildren(image);
            this.pick.title = MealSheet.REPLACE_TITLE;
            this.pick.setAttribute("aria-label", MealSheet.REPLACE_TITLE);
        }
        this.update_estimate_enabled();
    }

    private refuse_photo(message: string): void {
        this.tile.classList.remove("is-failed");
        void this.tile.offsetWidth;
        this.tile.classList.add("is-failed");
        this.pick.title = message;
    }

    private reset_estimate(): void {
        if (this.estimate_state.kind === "failed") {
            this.show_estimate({ kind: "ready" });
        }
    }

    private show_estimate(state: EstimateState): void {
        this.estimate_state = state;
        const button = this.estimate;
        button.classList.toggle("is-busy", state.kind === "busy");
        button.classList.toggle("is-failed", state.kind === "failed");
        this.tile.classList.toggle("is-scanning", state.kind === "busy" && this.photo !== undefined);
        if (state.kind === "busy") {
            button.replaceChildren(Dom.icon(Icons.LOADER, "button-icon estimate-spinner"), Dom.element("span", "", "Estimating…"));
            button.title = "The assistant is estimating the meal";
        } else if (state.kind === "failed") {
            button.replaceChildren(Dom.icon(Icons.ALERT, "button-icon"), Dom.element("span", "", "Couldn’t estimate"));
            button.title = `${state.message}. Click to try again.`;
        } else {
            button.replaceChildren(Dom.icon(Icons.SPARKLES, "button-icon"), Dom.element("span", "", "Estimate"));
            button.title = MealSheet.ESTIMATE_TITLE;
        }
        button.setAttribute("aria-label", state.kind === "failed" ? `Couldn’t estimate: ${state.message}` : button.textContent ?? "Estimate");
        this.update_estimate_enabled();
    }

    private update_estimate_enabled(): void {
        const has_input = this.photo !== undefined || MealSheet.read_items(this.rows).length > 0;
        this.estimate.disabled = this.estimate_state.kind === "busy" || !has_input;
    }

    private static failure_message(err: unknown): string {
        if (err instanceof Error && err.message !== "") {
            return `The assistant could not be asked: ${err.message.replace(/^[a-z]+:\s*/, "")}`;
        }
        return "The assistant could not be asked";
    }

    /**
     * @param rows - the form's food rows
     * @returns the foods with a name, as typed
     */
    static read_items(rows: HTMLElement): FoodItem[] {
        const list_items: FoodItem[] = [];
        for (const row of rows.querySelectorAll<HTMLElement>(".food-row")) {
            const [name, portion, kcal, protein, carbs, fat] = [...row.querySelectorAll<HTMLInputElement>("input")];
            if (name === undefined || name.value.trim() === "") {
                continue;
            }
            list_items.push({
                name: name.value.trim(),
                portion: portion?.value.trim() ?? "",
                kcal: kcal === undefined ? null : Fields.read_number(kcal),
                protein_g: protein === undefined ? null : Fields.read_number(protein),
                carbs_g: carbs === undefined ? null : Fields.read_number(carbs),
                fat_g: fat === undefined ? null : Fields.read_number(fat),
            });
        }
        return list_items;
    }
}
