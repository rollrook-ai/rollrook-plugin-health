import type { BodyPart, CustomExercise, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Dom } from "./dom.js";
import { ExerciseFilter } from "./exercise-filter.js";
import { ExerciseMedia } from "./exercise-media.js";
import { Fields } from "./fields.js";
import { Icons } from "./icons.js";
import { Sheet } from "./sheet.js";

/**
 * A sheet for picking exercises from the library: the search and body-part
 * chips over the matches, each moving while on screen; several can be
 * ticked and added at once.
 */
export class ExercisePicker {
    static readonly RESULT_LIMIT = 60;

    /**
     * Open the picker.
     *
     * @param list_custom - the exercises the user added
     * @param title - the sheet's title
     * @param on_pick - called with the ids picked, in the order they were ticked
     */
    static open(list_custom: readonly CustomExercise[], title: string, on_pick: (list_ids: string[]) => void): void {
        const list_picked: string[] = [];
        const body = Dom.element("div", "picker");
        const results = Dom.element("div", "picker-grid");
        const render = (text: string, body_part: BodyPart | null): void => {
            const options: { body_part?: BodyPart; limit: number } = { limit: ExercisePicker.RESULT_LIMIT };
            if (body_part !== null) {
                options.body_part = body_part;
            }
            const list_found = ExerciseLibrary.search(list_custom, text, options);
            results.replaceChildren(...list_found.map((exercise: Exercise) => ExercisePicker.result(exercise, list_picked, results)));
            if (list_found.length === 0) {
                results.append(Dom.element("div", "empty", "No exercises"));
            }
            ExercisePicker.refresh(results, list_picked);
            results.scrollTop = 0;
            ExerciseMedia.prune();
        };
        const filter = new ExerciseFilter({ text: "", body_part: null, on_change: render });
        body.append(filter.element, results);
        render("", null);
        Sheet.open({
            title,
            body,
            confirm_label: "Add",
            width: 620,
            on_confirm: () => {
                if (list_picked.length === 0) {
                    Fields.shake(filter.search);
                    return false;
                }
                on_pick([...list_picked]);
                return true;
            },
        });
    }

    private static result(exercise: Exercise, list_picked: string[], results: HTMLElement): HTMLElement {
        const card = ExerciseFilter.card(exercise);
        const check = Dom.element("span", "picker-check");
        check.append(Dom.icon(Icons.CHECK, "picker-check-icon"));
        card.append(check);
        card.addEventListener("click", () => {
            const index = list_picked.indexOf(exercise.id);
            if (index >= 0) {
                list_picked.splice(index, 1);
            } else {
                list_picked.push(exercise.id);
            }
            ExercisePicker.refresh(results, list_picked);
        });
        return card;
    }

    private static refresh(results: HTMLElement, list_picked: readonly string[]): void {
        for (const card of results.querySelectorAll<HTMLElement>(".exercise-card")) {
            const order = list_picked.indexOf(card.dataset["id"] ?? "");
            card.classList.toggle("is-picked", order >= 0);
            card.setAttribute("aria-pressed", String(order >= 0));
            const check = card.querySelector<HTMLElement>(".picker-check");
            if (check !== null) {
                check.dataset["order"] = order >= 0 && list_picked.length > 1 ? String(order + 1) : "";
            }
        }
    }
}
