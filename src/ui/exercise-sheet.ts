import type { Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { HealthTime } from "../health-time.js";
import { SetNotation } from "../set-notation.js";
import { Weight } from "../weight.js";
import type { ExerciseRecords } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { Dom } from "./dom.js";
import { ExerciseMedia } from "./exercise-media.js";
import type { HealthBoard } from "./health-board.js";
import { Sheet } from "./sheet.js";
import { WorkoutLog } from "./workout-log.js";

/**
 * An exercise of the library opened in a sheet: its moving picture, names,
 * the muscles it works and how to do it, the user's bests at it, and a
 * button that adds it to the day's log.
 */
export class ExerciseSheet {
    /**
     * Open an exercise.
     *
     * @param board - the page's board
     * @param exercise - the exercise
     */
    static open(board: HealthBoard, exercise: Exercise): void {
        const body = Dom.element("div", "exercise-sheet");
        const top = Dom.element("div", "exercise-sheet-top");
        const words = Dom.element("div", "exercise-sheet-words");
        words.append(Dom.element("div", "exercise-sheet-name", ExerciseLibrary.title(exercise)));
        if (exercise.zh !== "") {
            words.append(Dom.element("div", "exercise-sheet-english", ExerciseLibrary.english(exercise)));
        }
        const tags = Dom.element("div", "tag-row");
        tags.append(Dom.element("span", "tag", ExerciseLibrary.MAP_BODY_PART_TITLES[exercise.body_part]));
        for (const muscle of [exercise.target, ...exercise.list_secondary].filter((name: string) => name !== "")) {
            tags.append(Dom.element("span", "tag", ExerciseLibrary.capitalize(muscle)));
        }
        tags.append(Dom.element("span", "tag", ExerciseLibrary.capitalize(exercise.equipment)));
        words.append(tags);
        const records = WorkoutStats.records(board.document).find((candidate: ExerciseRecords) => candidate.exercise_id === exercise.id);
        if (records !== undefined) {
            words.append(ExerciseSheet.bests(records, board));
        }
        top.append(ExerciseMedia.moving_picture(exercise, "exercise-sheet-media"), words);
        body.append(top);
        if (exercise.list_steps.length > 0) {
            const steps = Dom.element("ol", "steps");
            for (const step of exercise.list_steps) {
                steps.append(Dom.element("li", "", step));
            }
            body.append(steps);
        }
        Sheet.open({
            title: ExerciseLibrary.title(exercise),
            body,
            confirm_label: board.day === board.today ? "Add to today" : `Add to ${HealthTime.short(board.day)}`,
            width: 560,
            on_confirm: () => {
                WorkoutLog.add(board, [exercise.id]);
                board.select_pane("log");
                return true;
            },
        });
    }

    private static bests(records: ExerciseRecords, board: HealthBoard): HTMLElement {
        const bests = Dom.element("div", "bests");
        const list_cells: { value: string; label: string }[] = [];
        if (records.weight !== null) {
            list_cells.push({ value: Weight.format(records.weight.value, board.weight_unit), label: "Heaviest" });
        }
        if (records.e1rm !== null) {
            list_cells.push({ value: Weight.format(records.e1rm.value, board.weight_unit), label: "Best 1RM" });
        }
        if (records.reps !== null && records.weight === null) {
            list_cells.push({ value: String(records.reps.value), label: "Most reps" });
        }
        if (records.distance !== null) {
            list_cells.push({ value: SetNotation.distance_text(records.distance.value), label: "Farthest" });
        }
        if (records.duration !== null) {
            list_cells.push({ value: SetNotation.duration_text(records.duration.value), label: "Longest" });
        }
        list_cells.push({ value: String(records.sessions), label: records.sessions === 1 ? "Workout" : "Workouts" });
        for (const cell of list_cells) {
            const holder = Dom.element("div", "best");
            holder.append(Dom.element("span", "best-value", cell.value), Dom.element("span", "best-label", cell.label));
            bests.append(holder);
        }
        return bests;
    }
}
