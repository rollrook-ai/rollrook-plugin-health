import type { Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { SetNotation } from "../set-notation.js";
import type { WeightUnit } from "../weight.js";
import { Weight } from "../weight.js";
import type { ExerciseEntry, ExerciseRecords } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { WorkoutTime } from "../workout-time.js";
import { BodyMap } from "./body-map.js";
import { LineChart } from "./charts.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The open exercise of the library: its animation, names, the muscles it
 * works on the body map, the user's history with it as a line of the best
 * estimated one-rep max (or reps, for bodyweight moves) with its bests and
 * recent workouts, and how it is done, step by step.
 */
export class ExerciseDetail {
    static readonly HISTORY_COLORS: [string, string] = ["#5aa9f0", "#8b7cf6"];

    static readonly RECENT_SHOWN = 5;

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly on_close: () => void;
    private readonly on_start: (exercise_id: string) => void;
    private rendered_key = "";

    /**
     * @param board - the view's board
     * @param host - where the panel is drawn
     * @param options - what closing it does, and what starting a workout with the exercise does
     */
    constructor(board: WorkoutBoard, host: HTMLElement, options: { on_close: () => void; on_start: (exercise_id: string) => void }) {
        this.board = board;
        this.host = host;
        this.on_close = options.on_close;
        this.on_start = options.on_start;
        this.host.classList.add("detail");
    }

    /** Draw the open exercise, or close the panel when there is none. */
    render(): void {
        const exercise = this.board.selected_exercise;
        this.host.classList.toggle("is-open", exercise !== undefined);
        if (exercise === undefined) {
            return;
        }
        const key = `${exercise.id}|${this.board.client.document.revision}|${this.board.weight_unit}`;
        if (key === this.rendered_key) {
            return;
        }
        this.rendered_key = key;
        this.host.replaceChildren(this.panel(exercise));
    }

    private panel(exercise: Exercise): HTMLElement {
        const document = this.board.client.document;
        const unit = this.board.weight_unit;
        const panel = Dom.element("div", "detail-inner");
        const bar = Dom.element("div", "detail-bar");
        const close = Dom.icon_button(Icons.CLOSE, "Close", "icon-button");
        close.addEventListener("click", () => this.on_close());
        bar.append(close, Dom.element("span", "rr-grow"));
        const body = Dom.element("div", "detail-body exercise-detail");
        body.append(ExerciseDetail.hero(exercise));
        const muscles = ExerciseLibrary.muscles(exercise);
        const map_section = ExerciseDetail.section(Icons.BODY, "Muscles");
        const map = new BodyMap("detail-body-map");
        map.highlight(muscles.list_primary, muscles.list_secondary);
        const list_names = [exercise.target, ...exercise.list_secondary].filter((name: string) => name !== "");
        const chips = Dom.element("div", "muscle-chips");
        list_names.forEach((name: string, index: number) => chips.append(Dom.element("span", index === 0 ? "muscle-chip is-primary" : "muscle-chip", ExerciseLibrary.capitalize(name))));
        map_section.append(map.element, chips);
        body.append(map_section);
        const list_history = WorkoutStats.history(document, exercise.id);
        const records = WorkoutStats.records(document).find((candidate: ExerciseRecords) => candidate.exercise_id === exercise.id);
        if (list_history.length > 0 && records !== undefined) {
            body.append(this.history(list_history, records, unit));
        }
        if (exercise.list_steps.length > 0) {
            const steps_section = ExerciseDetail.section(Icons.LIST, "How to");
            const steps = Dom.element("ol", "exercise-steps");
            for (const step of exercise.list_steps) {
                steps.append(Dom.element("li", "", step));
            }
            steps_section.append(steps);
            body.append(steps_section);
        }
        const footer = Dom.element("div", "detail-footer");
        const start = Dom.element("button", "rr-primary start-button");
        start.type = "button";
        start.append(Dom.icon(Icons.PLAY, "toolbar-icon"), Dom.element("span", "", "Start a workout with it"));
        start.addEventListener("click", () => this.on_start(exercise.id));
        footer.append(start);
        panel.append(bar, body, footer);
        return panel;
    }

    private history(list_history: ExerciseEntry[], records: ExerciseRecords, unit: WeightUnit): HTMLElement {
        const section = ExerciseDetail.section(Icons.TREND_UP, "Your history");
        const is_bodyweight = records.e1rm === null;
        const bests = Dom.element("div", "session-figures is-small");
        const list_figures: [string, string][] = is_bodyweight
            ? [["Most reps", records.reps === null ? "–" : String(records.reps.value)], ["Workouts", String(records.sessions)]]
            : [
                ["Est. 1RM", records.e1rm === null ? "–" : Weight.format(records.e1rm.value, unit)],
                ["Heaviest", records.weight === null ? "–" : Weight.format(records.weight.value, unit)],
                ["Workouts", String(records.sessions)],
            ];
        for (const [label, value] of list_figures) {
            const figure = Dom.element("div", "session-figure");
            figure.append(Dom.element("div", "session-figure-value", value), Dom.element("div", "session-figure-label", label));
            bests.append(figure);
        }
        section.append(bests);
        if (list_history.length > 1) {
            const chart = new LineChart({ is_compact: false });
            chart.element.classList.add("history-chart");
            section.append(chart.element);
            const list_values = list_history.map((entry: ExerciseEntry) => is_bodyweight ? Math.max(0, ...entry.item.list_sets.map((set) => set.reps)) : entry.best_e1rm ?? entry.top_weight ?? 0);
            const count = list_values.length;
            const step = Math.max(1, Math.round((count - 1) / 3));
            const list_ticks: { index: number; label: string }[] = [];
            for (let index = 0; index < count; index += step) {
                list_ticks.push({ index, label: WorkoutTime.short(list_history[index]?.session.date ?? "") });
            }
            requestAnimationFrame(() => chart.render({
                list_values,
                list_compare: [],
                list_labels: list_history.map((entry: ExerciseEntry) => `${WorkoutTime.short(entry.session.date)} · ${SetNotation.format(entry.item.list_sets, unit)}`),
                list_ticks,
                last_index: null,
                format_value: (value: number) => is_bodyweight ? `${value} reps` : Weight.format(value, unit),
                format_axis: (value: number) => is_bodyweight ? String(Math.round(value)) : Weight.number(Weight.from_kg(value, unit)),
                value_label: is_bodyweight ? "Most reps" : "Est. 1RM",
                compare_label: "",
                list_colors: ExerciseDetail.HISTORY_COLORS,
                is_fitted: true,
            }));
        }
        const recent = Dom.element("div", "history-list");
        for (const entry of [...list_history].reverse().slice(0, ExerciseDetail.RECENT_SHOWN)) {
            const row = Dom.element("button", "history-row");
            row.type = "button";
            row.append(
                Dom.element("span", "history-date", WorkoutTime.short(entry.session.date)),
                Dom.element("span", "history-sets", SetNotation.format(entry.item.list_sets, unit)),
                Dom.element("span", "history-volume", entry.volume > 0 ? Weight.volume(entry.volume, unit) : ""),
            );
            row.addEventListener("click", () => this.board.select({ kind: "session", id: entry.session.id }));
            recent.append(row);
        }
        section.append(recent);
        return section;
    }

    private static hero(exercise: Exercise): HTMLElement {
        const hero = Dom.element("div", "exercise-hero");
        hero.style.setProperty("--tag-color", ExerciseLibrary.MAP_BODY_PART_COLORS[exercise.body_part]);
        const media = ExerciseLibrary.media(exercise);
        const frame = Dom.element("div", "exercise-animation");
        if (media === undefined) {
            frame.classList.add("is-custom");
            frame.append(Dom.icon(Icons.DUMBBELL, "thumb-icon"));
        } else {
            const image = Dom.element("img");
            image.src = media.animation;
            image.alt = ExerciseLibrary.english(exercise);
            image.width = 180;
            image.height = 180;
            image.addEventListener("load", () => frame.classList.add("is-loaded"));
            frame.append(image);
        }
        const names = Dom.element("div", "exercise-names");
        names.append(Dom.element("h2", "exercise-title", ExerciseLibrary.title(exercise)));
        if (exercise.zh !== "") {
            names.append(Dom.element("div", "exercise-subtitle", ExerciseLibrary.english(exercise)));
        }
        const tags = Dom.element("div", "exercise-tags");
        const part = Dom.element("span", "exercise-tag is-part");
        part.append(Dom.element("span", "color-dot"), Dom.element("span", "", ExerciseLibrary.MAP_BODY_PART_TITLES[exercise.body_part]));
        tags.append(part, Dom.element("span", "exercise-tag", ExerciseLibrary.capitalize(exercise.equipment)));
        names.append(tags);
        hero.append(frame, names);
        return hero;
    }

    private static section(icon: string, title: string): HTMLElement {
        const section = Dom.element("div", "detail-section");
        const heading = Dom.element("div", "detail-heading");
        heading.append(Dom.icon(icon, "detail-heading-icon"), Dom.element("span", "", title));
        section.append(heading);
        return section;
    }
}
