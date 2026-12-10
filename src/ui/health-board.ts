import { ui } from "@rollrook-ai/sdk";
import type { BodyProfile, BodyScoreReport } from "../body-scores.js";
import { BodyScores } from "../body-scores.js";
import type { BodyPart, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import type { FoodSummary } from "../food-stats.js";
import { FoodStats } from "../food-stats.js";
import { HealthClient } from "../health-client.js";
import type { HealthDocument, HealthOp } from "../health-model.js";
import type { TodayGlance } from "../health-stats.js";
import { HealthStats } from "../health-stats.js";
import type { HealthGoals } from "../health-sync.js";
import { MealPhotos } from "../meal-photos.js";
import type { Period, PeriodUnit } from "../health-time.js";
import { HealthTime } from "../health-time.js";
import type { SleepSummary } from "../sleep-stats.js";
import { SleepStats } from "../sleep-stats.js";
import type { WeightUnit } from "../weight.js";
import type { PeriodSummary } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";

/** Which page shows. */
export type BoardTab = "overview" | "workout" | "sleep" | "food";

/** What the Workout page shows: the day's log or the library. */
export type WorkoutPane = "log" | "library";

/** The lengths of period the pages step through. */
export type BoardUnit = Extract<PeriodUnit, "week" | "month">;

/**
 * What the page shows and what the user picked in it: the page, the
 * period, the day being logged and the library's filters, over the
 * client's copy of the document. Every part of the page draws from one board.
 */
export class HealthBoard {
    static readonly LIST_TABS: readonly BoardTab[] = ["overview", "workout", "sleep", "food"];

    static readonly LIST_UNITS: readonly BoardUnit[] = ["week", "month"];

    /** The document and the changes sent to the background view. */
    readonly client: HealthClient;

    /** The meals' photos, read once and kept while the page is open. */
    readonly photos = new MealPhotos();

    tab: BoardTab = "overview";
    workout_pane: WorkoutPane = "log";
    unit: BoardUnit = "week";
    anchor: Date = new Date();
    /** YYYY-MM-DD: the day the Workout, Sleep and Food pages log. */
    day: string = HealthTime.date_key(new Date());
    search_text = "";
    body_part: BodyPart | null = null;

    private readonly set_listeners = new Set<() => void>();
    private cache_key = "";
    private workout_cache: PeriodSummary | undefined = undefined;
    private sleep_cache: SleepSummary | undefined = undefined;
    private food_cache: FoodSummary | undefined = undefined;
    private glance_cache: TodayGlance | undefined = undefined;
    private list_library_cache: Exercise[] | undefined = undefined;
    private body_key = "";
    private body_cache: BodyScoreReport | undefined = undefined;

    constructor() {
        this.client = new HealthClient((message: string) => this.toast(message));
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
    send(op: HealthOp): boolean {
        try {
            this.client.send(op);
            return true;
        } catch (err: unknown) {
            if (!(err instanceof Error)) {
                throw err;
            }
            this.toast(err.message);
            return false;
        }
    }

    /** The document. */
    get document(): HealthDocument {
        return this.client.document;
    }

    /** The unit weights are shown in. */
    get weight_unit(): WeightUnit {
        return this.client.weight_unit;
    }

    /** The targets the user set in Settings. */
    get goals(): HealthGoals {
        return this.client.goals;
    }

    /** Today, YYYY-MM-DD. */
    get today(): string {
        return HealthTime.date_key(new Date());
    }

    /** The body measures the user set. */
    get profile(): BodyProfile {
        return this.client.profile;
    }

    /** The body scores of the day picked, rescored each minute while that day is today. */
    get body_scores(): BodyScoreReport {
        const now = new Date();
        const document = this.document;
        const key = [
            document.revision,
            document.list_sessions.length,
            document.list_sleep.length,
            document.list_meals.length,
            this.day,
            this.day === this.today ? HealthTime.clock_of(now) : "",
            JSON.stringify(this.goals),
            JSON.stringify(this.profile),
        ].join("|");
        if (key !== this.body_key || this.body_cache === undefined) {
            this.body_key = key;
            this.body_cache = BodyScores.score({ document, date: this.day, now, profile: this.profile, goals: this.goals });
        }
        return this.body_cache;
    }

    /** The period the charts show. */
    get period(): Period {
        return HealthTime.period(this.unit, this.anchor);
    }

    /** Whether the period holds today. */
    get is_current_period(): boolean {
        return HealthTime.contains(this.period, this.today);
    }

    /** The period's training. */
    get workout_summary(): PeriodSummary {
        this.refresh();
        this.workout_cache ??= WorkoutStats.summary(this.document, this.period);
        return this.workout_cache;
    }

    /** The period's sleep. */
    get sleep_summary(): SleepSummary {
        this.refresh();
        this.sleep_cache ??= SleepStats.summary(this.document, this.period, this.goals.sleep_min);
        return this.sleep_cache;
    }

    /** The period's eating. */
    get food_summary(): FoodSummary {
        this.refresh();
        this.food_cache ??= FoodStats.summary(this.document, this.period, this.goals);
        return this.food_cache;
    }

    /** This week's training, last night and today's food. */
    get glance(): TodayGlance {
        this.refresh();
        this.glance_cache ??= HealthStats.glance(this.document, new Date());
        return this.glance_cache;
    }

    /** The library narrowed by the search and the body part, common lifts first. */
    get list_exercises(): Exercise[] {
        this.refresh();
        this.list_library_cache ??= ExerciseLibrary.search(
            this.document.list_exercises,
            this.search_text,
            this.body_part === null ? {} : { body_part: this.body_part },
        );
        return this.list_library_cache;
    }

    /**
     * @param tab - the page to show
     */
    select_tab(tab: BoardTab): void {
        this.tab = tab;
        this.changed();
    }

    /**
     * @param pane - the day's log or the library
     */
    select_pane(pane: WorkoutPane): void {
        this.workout_pane = pane;
        this.changed();
    }

    /**
     * @param unit - week or month
     */
    select_unit(unit: BoardUnit): void {
        this.anchor = this.is_current_period ? new Date() : this.anchor;
        this.unit = unit;
        this.changed();
    }

    /**
     * @param count - periods to move, negative for earlier
     */
    shift(count: number): void {
        this.anchor = HealthTime.shift(this.period, count).start;
        this.changed();
    }

    /** Show the period holding today. */
    go_to_today(): void {
        this.anchor = new Date();
        this.changed();
    }

    /**
     * Pick the day to log, never after today.
     *
     * @param day - YYYY-MM-DD
     */
    select_day(day: string): void {
        this.day = day > this.today ? this.today : day;
        this.changed();
    }

    /**
     * @param text - what to search the library for
     */
    search(text: string): void {
        this.search_text = text;
        this.changed();
    }

    /**
     * @param body_part - the body part to narrow the library to, or null for all
     */
    select_body_part(body_part: BodyPart | null): void {
        this.body_part = body_part;
        this.changed();
    }

    private refresh(): void {
        const document = this.document;
        const key = [
            document.revision,
            document.list_sessions.length,
            document.list_sleep.length,
            document.list_meals.length,
            this.unit,
            this.period.start.getTime(),
            this.today,
            this.search_text,
            this.body_part ?? "",
            JSON.stringify(this.goals),
        ].join("|");
        if (key !== this.cache_key) {
            this.cache_key = key;
            this.workout_cache = undefined;
            this.sleep_cache = undefined;
            this.food_cache = undefined;
            this.glance_cache = undefined;
            this.list_library_cache = undefined;
        }
    }

    /**
     * Tell the user something in a toast.
     *
     * @param message - what to say
     */
    toast(message: string): void {
        ui.toast(message).catch((err: unknown) => console.error(err));
    }
}
