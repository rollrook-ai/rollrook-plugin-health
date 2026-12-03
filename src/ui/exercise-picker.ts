import type { BodyPart, CustomExercise, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Dom } from "./dom.js";
import { Fields } from "./fields.js";
import { Icons } from "./icons.js";
import { Sheet } from "./sheet.js";

/**
 * A sheet for picking exercises from the library: a search in English or
 * Chinese, body part chips, and the matches with their pictures; several
 * can be ticked and added at once.
 */
export class ExercisePicker {
    static readonly RESULT_LIMIT = 60;

    /**
     * Open the picker.
     *
     * @param list_custom - the exercises the user added
     * @param on_pick - called with the ids picked, in the order they were ticked
     */
    static open(list_custom: readonly CustomExercise[], on_pick: (list_ids: string[]) => void): void {
        const list_picked: string[] = [];
        let body_part: BodyPart | null = null;
        const body = Dom.element("div", "picker-sheet");
        const search_box = Dom.element("label", "search-box is-wide");
        const search = Dom.element("input", "search-input");
        search.type = "search";
        search.placeholder = "Search exercises";
        search.setAttribute("aria-label", "Search exercises");
        search_box.append(Dom.icon(Icons.SEARCH, "search-icon"), search);
        const chips = Dom.element("div", "part-chips");
        const results = Dom.element("div", "picker-results");
        const render_chips = (): void => {
            chips.replaceChildren(...[null, ...ExerciseLibrary.LIST_BODY_PARTS].map((part: BodyPart | null) => {
                const chip = Dom.element("button", "tag-chip");
                chip.type = "button";
                chip.classList.toggle("is-selected", part === body_part);
                chip.style.setProperty("--tag-color", part === null ? "#6f86f7" : ExerciseLibrary.MAP_BODY_PART_COLORS[part]);
                if (part !== null) {
                    chip.append(Dom.element("span", "color-dot"));
                }
                chip.append(Dom.element("span", "", part === null ? "All" : ExerciseLibrary.MAP_BODY_PART_TITLES[part]));
                chip.addEventListener("click", () => {
                    body_part = part;
                    render_chips();
                    render_results();
                });
                return chip;
            }));
        };
        const render_results = (): void => {
            const options: { body_part?: BodyPart; limit: number } = { limit: ExercisePicker.RESULT_LIMIT };
            if (body_part !== null) {
                options.body_part = body_part;
            }
            const list_found = ExerciseLibrary.search(list_custom, search.value, options);
            results.replaceChildren(...list_found.map((exercise: Exercise) => ExercisePicker.result(exercise, list_picked, () => ExercisePicker.refresh(results, list_picked))));
            ExercisePicker.refresh(results, list_picked);
            if (list_found.length === 0) {
                results.append(Dom.element("div", "legend-empty", "No exercises"));
            }
            results.scrollTop = 0;
        };
        search.addEventListener("input", () => render_results());
        body.append(search_box, chips, results);
        render_chips();
        render_results();
        Sheet.open({
            title: "Add exercises",
            body,
            confirm_label: "Add",
            width: 520,
            on_confirm: () => {
                if (list_picked.length === 0) {
                    Fields.shake(search_box);
                    return false;
                }
                on_pick([...list_picked]);
                return true;
            },
        });
    }

    private static result(exercise: Exercise, list_picked: string[], on_change: () => void): HTMLElement {
        const row = Dom.element("button", "picker-result");
        row.type = "button";
        row.dataset["id"] = exercise.id;
        row.append(ExercisePicker.thumb(exercise, "picker-thumb"));
        const names = Dom.element("span", "picker-names");
        names.append(Dom.element("span", "picker-name", ExerciseLibrary.title(exercise)));
        const detail = Dom.element("span", "picker-detail");
        const dot = Dom.element("span", "color-dot");
        dot.style.background = ExerciseLibrary.MAP_BODY_PART_COLORS[exercise.body_part];
        detail.append(dot, Dom.element("span", "", `${ExerciseLibrary.english(exercise)} · ${exercise.equipment}`));
        names.append(detail);
        const check = Dom.element("span", "picker-check");
        check.append(Dom.icon(Icons.CHECK, "picker-check-icon"));
        row.append(names, check);
        row.addEventListener("click", () => {
            const index = list_picked.indexOf(exercise.id);
            if (index >= 0) {
                list_picked.splice(index, 1);
            } else {
                list_picked.push(exercise.id);
            }
            on_change();
        });
        return row;
    }

    private static refresh(results: HTMLElement, list_picked: readonly string[]): void {
        for (const row of results.querySelectorAll<HTMLElement>(".picker-result")) {
            const order = list_picked.indexOf(row.dataset["id"] ?? "");
            row.classList.toggle("is-picked", order >= 0);
            row.setAttribute("aria-pressed", String(order >= 0));
            const check = row.querySelector<HTMLElement>(".picker-check");
            if (check !== null) {
                check.dataset["order"] = order >= 0 && list_picked.length > 1 ? String(order + 1) : "";
            }
        }
    }

    /**
     * @param exercise - an exercise
     * @param class_name - the picture's classes
     * @returns its still picture, or a dumbbell for one the user added
     */
    static thumb(exercise: Exercise, class_name: string): HTMLElement {
        const media = ExerciseLibrary.media(exercise);
        const holder = Dom.element("span", `${class_name} exercise-thumb`);
        if (media === undefined) {
            holder.classList.add("is-custom");
            holder.append(Dom.icon(Icons.DUMBBELL, "thumb-icon"));
            return holder;
        }
        const image = Dom.element("img");
        image.src = media.thumb;
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("load", () => holder.classList.add("is-loaded"));
        holder.append(image);
        return holder;
    }
}
