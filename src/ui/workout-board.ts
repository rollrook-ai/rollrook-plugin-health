import { ui } from "@rollrook-ai/sdk";
import type { BodyPart, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import type { WeightUnit } from "../weight.js";
import { WorkoutClient } from "../workout-client.js";
import type { Session, WorkoutOp } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import type { PeriodSummary } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import type { Period, PeriodUnit } from "../workout-time.js";
import { WorkoutTime } from "../workout-time.js";

/** Which part of the page shows. */
export type BoardTab = "overview" | "sessions" | "exercises" | "templates";

/** What the overview's line chart follows. */
export type ChartMode = "volume" | "bodyweight";

/** What the side panel shows: a workout, an exercise of the library, or nothing. */
export type Selection =
    | { kind: "session"; id: string }
    | { kind: "exercise"; id: string }
    | null;

/**
 * What a view shows and what the user picked in it: the tab, the period,
 * the library's filters and the open workout or exercise, over the client's
 * copy of the document. Every view of the plugin draws from one board.
 */
export class WorkoutBoard {
    /** The document and the changes sent to the background view. */
    readonly client: WorkoutClient;

    tab: BoardTab = "overview";
    unit: PeriodUnit = "month";
    anchor: Date = new Date();
    chart_mode: ChartMode = "volume";
    selection: Selection = null;
    search_text = "";
    body_part: BodyPart | null = null;
    equipment: string | null = null;

    private readonly set_listeners = new Set<() => void>();
    private summary_key = "";
    private summary_cache: PeriodSummary | undefined = undefined;

    constructor() {
        this.client = new WorkoutClient((message: string) => {
            ui.toast(message).catch((err: unknown) => console.error(err));
        });
        this.client.listen(() => this.changed());
    }

    /** Read the document and follow the background view. */
    async start(): Promise<void> {
        await this.client.start();
    }

    /**
     * @param listener - called after every change of the document or of what is picked
     * @returns a function that removes it
     */
    listen(listener: () => void): () => void {
        this.set_listeners.add(listener);
        return () => this.set_listeners.delete(listener);
    }

    /** Tell the listeners something changed. */
    changed(): void {
        for (const listener of [...this.set_listeners]) {
            listener();
        }
    }

    /**
     * Send a change to the background view, reporting a refusal as a toast.
     *
     * @param op - the change
     * @returns whether it could be made
     */
    send(op: WorkoutOp): boolean {
        try {
            this.client.send(op);
            return true;
        } catch (err: unknown) {
            ui.toast(err instanceof Error ? err.message : String(err)).catch((toast_err: unknown) => console.error(toast_err));
            return false;
        }
    }

    /** The unit weights are shown in. */
    get weight_unit(): WeightUnit {
        return this.client.weight_unit;
    }

    /** The period the statistics show. */
    get period(): Period {
        return WorkoutTime.period(this.unit, this.anchor);
    }

    /** Whether the period holds today. */
    get is_current_period(): boolean {
        return WorkoutTime.contains(this.period, WorkoutTime.date_key(new Date()));
    }

    /** The period's statistics. */
    get summary(): PeriodSummary {
        const key = `${this.client.document.revision}|${this.client.document.list_sessions.length}|${this.unit}|${this.period.start.getTime()}`;
        if (this.summary_cache === undefined || key !== this.summary_key) {
            this.summary_cache = WorkoutStats.summary(this.client.document, this.period);
            this.summary_key = key;
        }
        return this.summary_cache;
    }

    /** Every workout, newest first. */
    get list_sessions(): Session[] {
        return WorkoutModel.chronological(this.client.document.list_sessions).reverse();
    }

    /** The open workout, if it still exists. */
    get selected_session(): Session | undefined {
        return this.selection?.kind === "session" ? WorkoutModel.session(this.client.document, this.selection.id) : undefined;
    }

    /** The open exercise, if it exists. */
    get selected_exercise(): Exercise | undefined {
        return this.selection?.kind === "exercise" ? ExerciseLibrary.find(this.client.document.list_exercises, this.selection.id) : undefined;
    }

    /** The library narrowed by the search and the filters, common lifts first. */
    get list_exercises(): Exercise[] {
        const options: { body_part?: BodyPart; equipment?: string } = {};
        if (this.body_part !== null) {
            options.body_part = this.body_part;
        }
        if (this.equipment !== null) {
            options.equipment = this.equipment;
        }
        return ExerciseLibrary.search(this.client.document.list_exercises, this.search_text, options);
    }

    /**
     * @param selection - what to open in the side panel, or null to close it
     */
    select(selection: Selection): void {
        this.selection = selection;
        this.changed();
    }

    /**
     * @param tab - the part of the page to show
     */
    select_tab(tab: BoardTab): void {
        this.tab = tab;
        this.changed();
    }

    /**
     * @param unit - week, month or year
     */
    select_unit(unit: PeriodUnit): void {
        this.anchor = this.is_current_period ? new Date() : this.anchor;
        this.unit = unit;
        this.changed();
    }

    /**
     * @param count - periods to move, negative for earlier
     */
    shift(count: number): void {
        this.anchor = WorkoutTime.shift(this.period, count).start;
        this.changed();
    }

    /** Show the period holding today. */
    go_to_today(): void {
        this.anchor = new Date();
        this.changed();
    }
}
