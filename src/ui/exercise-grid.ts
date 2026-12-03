import type { BodyPart, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import type { ExerciseRecords } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { Dom } from "./dom.js";
import { ExercisePicker } from "./exercise-picker.js";
import { Picker } from "./fields.js";
import type { PickerOption } from "./fields.js";
import { Icons } from "./icons.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The exercise library as a grid of cards, each with its picture coming
 * alive on hover, narrowed by a search in English or Chinese, a body part
 * and the equipment. The exercises the user has done carry how often.
 */
export class ExerciseGrid {
    /** The most cards drawn at once; more come as the grid scrolls to its end. */
    static readonly PAGE_SIZE = 60;

    static readonly ENTERING_CARDS = 30;

    static readonly ALL_EQUIPMENT = "all";

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly grid = Dom.element("div", "exercise-grid");
    private readonly count = Dom.element("span", "grid-count");
    private shown_count = ExerciseGrid.PAGE_SIZE;
    private list_key = "";
    private shown_filter: string | null = null;

    /**
     * @param board - the view's board
     * @param host - the scrolling element it fills
     * @param filters - the bar above it, for the search and the filters
     */
    constructor(board: WorkoutBoard, host: HTMLElement, filters: HTMLElement) {
        this.board = board;
        this.host = host;
        this.host.append(this.grid);
        this.host.addEventListener("scroll", () => {
            if (this.host.scrollTop + this.host.clientHeight > this.host.scrollHeight - 400) {
                this.shown_count += ExerciseGrid.PAGE_SIZE;
                this.render();
            }
        });
        this.build_filters(filters);
    }

    /** Draw the cards. */
    render(): void {
        const list_all = this.board.list_exercises;
        const list_exercises = list_all.slice(0, this.shown_count);
        const selected = this.board.selection?.kind === "exercise" ? this.board.selection.id : "";
        const filter_key = `${this.board.search_text}|${this.board.body_part ?? ""}|${this.board.equipment ?? ""}`;
        const key = `${this.board.client.document.revision}|${filter_key}|${list_exercises.length}|${selected}`;
        if (key === this.list_key) {
            return;
        }
        const is_new_list = this.shown_filter !== filter_key;
        const shown_before = is_new_list ? 0 : this.grid.childElementCount;
        this.list_key = key;
        this.shown_filter = filter_key;
        if (is_new_list) {
            this.host.scrollTop = 0;
        }
        this.count.textContent = `${list_all.length.toLocaleString("en-GB")} ${list_all.length === 1 ? "exercise" : "exercises"}`;
        if (list_exercises.length === 0) {
            const empty = Dom.element("div", "list-empty");
            empty.append(Dom.icon(Icons.SEARCH, "empty-icon"), Dom.element("div", "empty-text", "No exercises"));
            this.grid.replaceChildren(empty);
            return;
        }
        const map_records = new Map(WorkoutStats.records(this.board.client.document).map((records: ExerciseRecords) => [records.exercise_id, records]));
        const list_cards = list_exercises.map((exercise: Exercise, index: number) => {
            const card = this.card(exercise, map_records.get(exercise.id), exercise.id === selected);
            const position = index - shown_before;
            if (position >= 0 && position < ExerciseGrid.ENTERING_CARDS && !Dom.is_reduced_motion()) {
                card.classList.add("is-entering");
                card.style.animationDelay = `${position * 18}ms`;
            }
            return card;
        });
        if (is_new_list || shown_before === 0) {
            this.grid.replaceChildren(...list_cards);
        } else {
            for (const [index, card] of list_cards.entries()) {
                const existing = this.grid.children[index];
                if (existing === undefined) {
                    this.grid.append(card);
                } else {
                    existing.classList.toggle("is-selected", list_exercises[index]?.id === selected);
                }
            }
        }
    }

    private card(exercise: Exercise, records: ExerciseRecords | undefined, is_selected: boolean): HTMLElement {
        const card = Dom.element("button", "exercise-card");
        card.type = "button";
        card.classList.toggle("is-selected", is_selected);
        card.style.setProperty("--tag-color", ExerciseLibrary.MAP_BODY_PART_COLORS[exercise.body_part]);
        const thumb = ExercisePicker.thumb(exercise, "card-thumb");
        const media = ExerciseLibrary.media(exercise);
        const image = thumb.querySelector("img");
        if (media !== undefined && image !== null) {
            card.addEventListener("pointerenter", () => {
                image.src = media.animation;
            });
            card.addEventListener("pointerleave", () => {
                image.src = media.thumb;
            });
        }
        if (records !== undefined) {
            const done = Dom.element("span", "card-done");
            done.append(Dom.icon(Icons.CHECK, "card-done-icon"), Dom.element("span", "", `${records.sessions}×`));
            done.title = `Done in ${records.sessions} ${records.sessions === 1 ? "workout" : "workouts"}`;
            thumb.append(done);
        }
        const names = Dom.element("span", "card-names");
        names.append(
            Dom.element("span", "card-title", ExerciseLibrary.title(exercise)),
            Dom.element("span", "card-subtitle", ExerciseLibrary.english(exercise)),
        );
        const meta = Dom.element("span", "card-meta");
        meta.append(Dom.element("span", "color-dot"), Dom.element("span", "", ExerciseLibrary.capitalize(exercise.target === "" ? exercise.equipment : exercise.target)));
        names.append(meta);
        card.append(thumb, names);
        card.addEventListener("click", () => this.board.select({ kind: "exercise", id: exercise.id }));
        return card;
    }

    private build_filters(host: HTMLElement): void {
        const search_box = Dom.element("label", "search-box");
        const search = Dom.element("input", "search-input");
        search.type = "search";
        search.placeholder = "Search";
        search.setAttribute("aria-label", "Search exercises");
        search.addEventListener("input", () => {
            this.board.search_text = search.value;
            this.shown_count = ExerciseGrid.PAGE_SIZE;
            this.board.changed();
        });
        search_box.append(Dom.icon(Icons.SEARCH, "search-icon"), search);
        const chips = Dom.element("div", "part-chips is-scrolling");
        const map_chips = new Map<BodyPart | null, HTMLButtonElement>();
        for (const part of [null, ...ExerciseLibrary.LIST_BODY_PARTS]) {
            const chip = Dom.element("button", "tag-chip");
            chip.type = "button";
            chip.style.setProperty("--tag-color", part === null ? "#6f86f7" : ExerciseLibrary.MAP_BODY_PART_COLORS[part]);
            if (part !== null) {
                chip.append(Dom.element("span", "color-dot"));
            }
            chip.append(Dom.element("span", "", part === null ? "All" : ExerciseLibrary.MAP_BODY_PART_TITLES[part]));
            chip.addEventListener("click", () => {
                this.board.body_part = part;
                this.shown_count = ExerciseGrid.PAGE_SIZE;
                this.board.changed();
            });
            map_chips.set(part, chip);
            chips.append(chip);
        }
        const equipment = new Picker({
            list_options: this.equipment_options(),
            value: ExerciseGrid.ALL_EQUIPMENT,
            label: "Equipment",
            on_change: (value: string) => {
                this.board.equipment = value === ExerciseGrid.ALL_EQUIPMENT ? null : value;
                this.shown_count = ExerciseGrid.PAGE_SIZE;
                this.board.changed();
            },
        });
        equipment.element.classList.add("equipment-picker");
        host.append(search_box, chips, equipment.element, this.count);
        this.board.listen(() => {
            if (search.value !== this.board.search_text) {
                search.value = this.board.search_text;
            }
            for (const [part, chip] of map_chips) {
                chip.classList.toggle("is-selected", part === this.board.body_part);
            }
            equipment.show(this.board.equipment ?? ExerciseGrid.ALL_EQUIPMENT, this.equipment_options());
        });
    }

    private equipment_options(): PickerOption[] {
        return [
            { value: ExerciseGrid.ALL_EQUIPMENT, label: "Any equipment" },
            ...ExerciseLibrary.equipment(this.board.client.document.list_exercises).map((name: string) => ({ value: name, label: ExerciseLibrary.capitalize(name) })),
        ];
    }
}
