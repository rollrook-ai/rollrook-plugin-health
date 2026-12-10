import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import { BodyScores } from "./body-scores.js";
import type { BodyProfile } from "./body-scores.js";
import { FoodTools } from "./food-tools.js";
import type { HealthDocument, HealthOp, TrashEntry } from "./health-model.js";
import { HealthStats } from "./health-stats.js";
import type { HealthGoals } from "./health-sync.js";
import { HealthTime } from "./health-time.js";
import { SleepTools } from "./sleep-tools.js";
import { ToolInput } from "./tool-input.js";
import type { WeightUnit } from "./weight.js";
import { WorkoutTools } from "./workout-tools.js";

/** What the tools read and change: the background view's store. */
export interface HealthRepository {
    /** The current document. */
    document(): HealthDocument;
    /** Apply a change, keep it and tell the views. */
    apply(op: HealthOp): Promise<HealthDocument>;
    /** The current moment. */
    now(): Date;
    /** The unit the user reads weights in. */
    weight_unit(): WeightUnit;
    /** The targets the user set. */
    goals(): HealthGoals;
    /** The body measures the user set. */
    profile(): BodyProfile;
    /** Keep new targets in the plugin's settings. */
    save_goals(goals: HealthGoals): Promise<HealthGoals>;
}

/**
 * The tools RollRook's assistant uses on the user's health, as the manifest
 * declares them under `contributes.raven.tools`: each domain's own (workout,
 * sleep, food), and those across them: the recent weeks for advice, the
 * goals, and restoring what was deleted.
 */
export class HealthTools {
    /** The tools across domains. */
    static readonly LIST_HEALTH_TOOLS = ["overview", "body_scores", "set_goals", "restore_deleted"];

    /** Every tool, as the manifest names them. */
    static readonly LIST_TOOLS = [...WorkoutTools.LIST_TOOLS, ...SleepTools.LIST_TOOLS, ...FoodTools.LIST_TOOLS, ...HealthTools.LIST_HEALTH_TOOLS];

    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = [...WorkoutTools.LIST_CONFIRMED_TOOLS, ...SleepTools.LIST_CONFIRMED_TOOLS, ...FoodTools.LIST_CONFIRMED_TOOLS];

    static readonly MAX_SLEEP_HOURS = 14;

    static readonly MAX_WORKOUTS_PER_WEEK = 14;

    private readonly repository: HealthRepository;
    private readonly workout: WorkoutTools;
    private readonly sleep: SleepTools;
    private readonly food: FoodTools;

    /**
     * @param repository - the store the tools act on
     */
    constructor(repository: HealthRepository) {
        this.repository = repository;
        this.workout = new WorkoutTools(repository);
        this.sleep = new SleepTools(repository);
        this.food = new FoodTools(repository);
    }

    /**
     * Run a tool.
     *
     * @param name - the tool's name
     * @param input - its input
     * @returns what the assistant reads, with `undo` for a change
     * @throws InvalidParamsError for bad input, HealthError when the change cannot be made
     */
    async run(name: string, input: JsonObject): Promise<ToolResult> {
        if (WorkoutTools.LIST_TOOLS.includes(name)) {
            return this.workout.run(name, input);
        }
        if (SleepTools.LIST_TOOLS.includes(name)) {
            return this.sleep.run(name, input);
        }
        if (FoodTools.LIST_TOOLS.includes(name)) {
            return this.food.run(name, input);
        }
        switch (name) {
            case "overview":
                return this.overview();
            case "body_scores":
                return this.body_scores(input);
            case "set_goals":
                return this.set_goals(input);
            case "restore_deleted":
                return this.restore_deleted(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what a deletion would remove, for the approval card.
     *
     * @param name - one of the confirmed tools
     * @param input - its input
     * @returns one line naming what goes
     */
    preview(name: string, input: JsonObject): ToolPreview {
        switch (name) {
            case "delete_workout":
                return this.workout.preview(input);
            case "delete_sleep":
                return this.sleep.preview(input);
            case "delete_meal":
                return this.food.preview(input);
            default:
                throw new InvalidParamsError(`${name} runs without a preview`);
        }
    }

    private overview(): ToolResult {
        const goals = this.repository.goals();
        const recent = HealthStats.recent(this.repository.document(), this.repository.now(), goals.sleep_min);
        return {
            summary: `Looked at the last ${HealthStats.HISTORY_DAYS} days`,
            display_unit: this.repository.weight_unit(),
            goals: {
                sleep_min: goals.sleep_min,
                workouts_per_week: goals.workouts_per_week,
                kcal: goals.kcal,
                protein_g: goals.protein_g,
            },
            ...recent,
        };
    }

    private body_scores(input: JsonObject): ToolResult {
        const now = this.repository.now();
        const today = HealthTime.date_key(now);
        const date = ToolInput.optional_date(input, "date") ?? today;
        if (date > today) {
            throw new InvalidParamsError(`${date} has not happened yet`);
        }
        const report = BodyScores.score({
            document: this.repository.document(),
            date,
            now,
            profile: this.repository.profile(),
            goals: this.repository.goals(),
        });
        return {
            summary: report.overall === null ? `No body scores for ${date}` : `Body scores for ${date}: ${report.overall} overall`,
            date: report.date,
            is_in_progress: report.is_in_progress,
            overall: report.overall,
            profile: { ...this.repository.profile() },
            regions: report.list_regions.map((region) => ({
                region: region.region,
                title: region.title,
                score: region.score,
                is_estimated: region.is_estimated,
                is_in_progress: region.is_in_progress,
                suggestion: region.suggestion,
                contributors: region.list_contributors.map((contributor) => ({ ...contributor })),
            })),
        };
    }

    private async set_goals(input: JsonObject): Promise<ToolResult> {
        const before = this.repository.goals();
        const goals: HealthGoals = { ...before };
        const sleep_hours = ToolInput.optional_number(input, "sleep_hours");
        if (sleep_hours !== null) {
            if (sleep_hours <= 0 || sleep_hours > HealthTools.MAX_SLEEP_HOURS) {
                throw new InvalidParamsError(`${sleep_hours} is not hours of sleep a night`);
            }
            goals.sleep_min = Math.round(sleep_hours * HealthTime.MINUTES_PER_HOUR);
        }
        const workouts = ToolInput.optional_number(input, "workouts_per_week");
        if (workouts !== null) {
            if (!Number.isInteger(workouts) || workouts < 1 || workouts > HealthTools.MAX_WORKOUTS_PER_WEEK) {
                throw new InvalidParamsError(`${workouts} is not a number of workouts a week`);
            }
            goals.workouts_per_week = workouts;
        }
        for (const key of ["kcal", "protein_g"] as const) {
            if (input[key] !== undefined) {
                const value = ToolInput.optional_number(input, key);
                if (value !== null && value < 0) {
                    throw new InvalidParamsError(`${key} is a positive number, or 0 for no goal`);
                }
                goals[key] = value === null || value === 0 ? null : Math.round(value);
            }
        }
        const saved = await this.repository.save_goals(goals);
        return {
            summary: "Updated the goals",
            goals: { ...saved },
            undo: {
                tool: "set_goals",
                input: {
                    sleep_hours: before.sleep_min / HealthTime.MINUTES_PER_HOUR,
                    workouts_per_week: before.workouts_per_week,
                    kcal: before.kcal ?? 0,
                    protein_g: before.protein_g ?? 0,
                },
            },
        };
    }

    private async restore_deleted(input: JsonObject): Promise<ToolResult> {
        const trash_id = ToolInput.string(input, "trash_id");
        const entry = this.repository.document().list_trash.find((kept: TrashEntry) => kept.id === trash_id);
        await this.repository.apply({ kind: "restore", trash_id });
        const count = (entry?.list_sessions.length ?? 0) + (entry?.list_sleep.length ?? 0) + (entry?.list_meals.length ?? 0);
        return { summary: `Restored ${ToolInput.count_text(count, "item")}` };
    }
}
