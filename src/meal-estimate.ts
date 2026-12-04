import { Wire } from "@rollrook-ai/sdk";
import type { FoodItem, MealKind } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import { HealthError } from "./health-error.js";

/** The assistant could not estimate a meal; the message says why, in words for the user. */
export class EstimateError extends HealthError {
    /**
     * @param message - why, in a short sentence
     */
    constructor(message: string) {
        super(message);
        this.name = "EstimateError";
    }
}

/** A picture sent to the assistant with a question. */
export interface AssistantPicture {
    jpeg_base64: string;
}

/** One question for the assistant. */
export interface AssistantQuestion {
    prompt: string;
    list_pictures: AssistantPicture[];
    /** Stops the wait for the answer. */
    signal: AbortSignal;
}

/**
 * The way to the assistant: one question, an answer back. It is RollRook's
 * assistant in the plugin, and a stand-in in the tests.
 */
export interface AssistantChannel {
    /**
     * @returns whether the assistant can be shown pictures from here
     */
    can_see_pictures(): boolean;

    /**
     * Ask, and wait for the whole answer.
     *
     * @param question - the prompt, the pictures, and a signal that stops the wait
     * @returns the answer's text
     */
    ask(question: AssistantQuestion): Promise<string>;
}

/** What the form knows of the meal when the user asks for an estimate. */
export interface EstimateRequest {
    kind: MealKind;
    /** The meal's photo, or undefined for none. */
    picture: AssistantPicture | undefined;
    /** The foods typed so far; their numbers are ignored. */
    list_items: FoodItem[];
}

/** The assistant's estimate: the foods with their numbers, and the dish in a sentence. */
export interface MealEstimate {
    description: string;
    list_items: FoodItem[];
}

/**
 * Asks the assistant to fill a meal's foods and numbers from its photo, or
 * from the foods typed when there is no photo it can see, and checks the
 * reply before the form takes it: strict JSON in the form's own units.
 */
export class MealEstimator {
    static readonly MAX_ITEMS = 12;

    static readonly MAX_NAME_LENGTH = 80;

    static readonly MAX_PORTION_LENGTH = 40;

    static readonly MAX_DESCRIPTION_LENGTH = 200;

    static readonly MAX_ITEM_KCAL = 5000;

    static readonly MAX_ITEM_GRAMS = 1000;

    /** How long the assistant may take before the estimate is given up. */
    static readonly TIMEOUT_MS = 180_000;

    static readonly MESSAGE_NO_INPUT = "Add a photo or name a food to estimate";

    static readonly MESSAGE_NO_PICTURES = "This RollRook cannot show photos to the assistant yet; name the foods and estimate again";

    static readonly MESSAGE_NOT_JSON = "The assistant's reply was not the numbers asked for";

    static readonly MESSAGE_TIMED_OUT = "The assistant took too long to answer";

    private readonly channel: AssistantChannel;

    /**
     * @param channel - the way to the assistant
     */
    constructor(channel: AssistantChannel) {
        this.channel = channel;
    }

    /**
     * @param request - the meal so far
     * @returns whether there is anything to estimate from here
     */
    can_estimate(request: EstimateRequest): boolean {
        return MealEstimator.named_items(request).length > 0 || (request.picture !== undefined && this.channel.can_see_pictures());
    }

    /**
     * Ask the assistant for the meal's foods and numbers.
     *
     * @param request - the meal so far
     * @param signal - stops the wait, as when the form closes
     * @returns the checked estimate
     * @throws EstimateError when there is nothing to estimate from, the assistant answers with something else, or it takes too long
     */
    async estimate(request: EstimateRequest, signal: AbortSignal): Promise<MealEstimate> {
        const is_picture_sent = request.picture !== undefined && this.channel.can_see_pictures();
        if (!is_picture_sent && MealEstimator.named_items(request).length === 0) {
            throw new EstimateError(request.picture === undefined ? MealEstimator.MESSAGE_NO_INPUT : MealEstimator.MESSAGE_NO_PICTURES);
        }
        const controller = new AbortController();
        const on_abort = (): void => controller.abort(signal.reason);
        signal.addEventListener("abort", on_abort);
        const timer = setTimeout(() => controller.abort(new EstimateError(MealEstimator.MESSAGE_TIMED_OUT)), MealEstimator.TIMEOUT_MS);
        try {
            const answer = await this.channel.ask({
                prompt: MealEstimator.prompt(request, is_picture_sent),
                list_pictures: is_picture_sent && request.picture !== undefined ? [request.picture] : [],
                signal: controller.signal,
            });
            return MealEstimator.parse(answer);
        } finally {
            clearTimeout(timer);
            signal.removeEventListener("abort", on_abort);
        }
    }

    /**
     * @param request - the meal so far
     * @param is_picture_sent - whether the meal's photo goes with the prompt
     * @returns the prompt asking for the estimate as strict JSON
     */
    static prompt(request: EstimateRequest, is_picture_sent: boolean): string {
        const list_named = MealEstimator.named_items(request);
        const list_lines = [
            is_picture_sent
                ? `Estimate the nutrition of the meal in the attached photo, a ${request.kind}, for the meal form in the Health plugin.`
                : `Estimate the nutrition of this ${request.kind} for the meal form in the Health plugin.`,
        ];
        if (list_named.length > 0) {
            list_lines.push(
                "The user has typed these foods:",
                ...list_named.map((item: FoodItem) => `- ${item.name}${item.portion === "" ? "" : `, ${item.portion}`}`),
            );
        }
        list_lines.push(
            "",
            "Reply with one JSON object and nothing else, no code fence and no words around it, in this form:",
            `{"description": "Chicken rice with cucumber", "items": [{"name": "Chicken rice", "portion": "1 plate", "kcal": 610, "protein_g": 32, "carbs_g": 78, "fat_g": 18}]}`,
            "",
            "- description: the dish in one short sentence.",
            `- items: each food ${is_picture_sent ? "you can see or the user typed" : "the user typed"}, one entry each, at most ${MealEstimator.MAX_ITEMS}. Keep the user's names for the foods they typed.`,
            "- name: a short name, in the language of the typed foods, or else the language you speak with the user.",
            "- portion: the amount as a person says it, with a unit: 1 bowl, 150 g, 2 eggs.",
            "- kcal: kilocalories, a whole number. protein_g, carbs_g, fat_g: grams, at most one decimal.",
            "- Use null for a number you cannot estimate at all; otherwise give your best estimate for a typical portion"
                + (is_picture_sent ? ", judging the amount by the plate, the bowl and what is beside them." : "."),
            is_picture_sent
                ? `- If the photo shows no food, or you cannot see it, reply {"error": "<why, in one short sentence>"}.`
                : `- If these are not foods, reply {"error": "<why, in one short sentence>"}.`,
            "- Do not use the Health plugin's tools: the user checks these numbers in the form and saves the meal themselves.",
        );
        return list_lines.join("\n");
    }

    /**
     * Read and check the assistant's reply.
     *
     * @param answer - the reply's text
     * @returns the estimate, numbers rounded as the form keeps them
     * @throws EstimateError when the reply is not the JSON asked for, says why it could not estimate, or holds numbers out of range
     */
    static parse(answer: string): MealEstimate {
        const record = MealEstimator.json_object(answer);
        const refusal = record["error"];
        if (typeof refusal === "string" && refusal.trim() !== "") {
            throw new EstimateError(refusal.trim().slice(0, MealEstimator.MAX_DESCRIPTION_LENGTH));
        }
        const raw_items = record["items"];
        if (!Array.isArray(raw_items) || raw_items.length === 0) {
            throw new EstimateError("The assistant's reply named no foods");
        }
        if (raw_items.length > MealEstimator.MAX_ITEMS) {
            throw new EstimateError(`The assistant named ${raw_items.length} foods, more than a meal's ${MealEstimator.MAX_ITEMS}`);
        }
        const list_items = raw_items.map((raw: unknown) => MealEstimator.item(raw));
        if (list_items.every((item: FoodItem) => FoodModel.item_kcal(item) === null)) {
            throw new EstimateError("The assistant gave no numbers for the meal");
        }
        const description = record["description"];
        return {
            description: typeof description === "string" ? description.trim().slice(0, MealEstimator.MAX_DESCRIPTION_LENGTH) : "",
            list_items,
        };
    }

    private static named_items(request: EstimateRequest): FoodItem[] {
        return request.list_items.filter((item: FoodItem) => item.name.trim() !== "");
    }

    private static json_object(answer: string): Record<string, unknown> {
        const text = answer.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start === -1 || end < start) {
            throw new EstimateError(MealEstimator.MESSAGE_NOT_JSON);
        }
        let parsed: unknown;
        try {
            parsed = JSON.parse(text.slice(start, end + 1));
        } catch (err: unknown) {
            if (err instanceof SyntaxError) {
                throw new EstimateError(MealEstimator.MESSAGE_NOT_JSON);
            }
            throw err;
        }
        if (!Wire.is_record(parsed)) {
            throw new EstimateError(MealEstimator.MESSAGE_NOT_JSON);
        }
        return parsed;
    }

    private static item(raw: unknown): FoodItem {
        if (!Wire.is_record(raw)) {
            throw new EstimateError("A food in the assistant's reply is not an object");
        }
        const name = raw["name"];
        if (typeof name !== "string" || name.trim() === "") {
            throw new EstimateError("A food in the assistant's reply has no name");
        }
        const portion = raw["portion"];
        return {
            name: name.trim().slice(0, MealEstimator.MAX_NAME_LENGTH),
            portion: typeof portion === "string" ? portion.trim().slice(0, MealEstimator.MAX_PORTION_LENGTH) : "",
            kcal: MealEstimator.amount(raw, "kcal", MealEstimator.MAX_ITEM_KCAL, 0),
            protein_g: MealEstimator.amount(raw, "protein_g", MealEstimator.MAX_ITEM_GRAMS, 1),
            carbs_g: MealEstimator.amount(raw, "carbs_g", MealEstimator.MAX_ITEM_GRAMS, 1),
            fat_g: MealEstimator.amount(raw, "fat_g", MealEstimator.MAX_ITEM_GRAMS, 1),
        };
    }

    private static amount(record: Record<string, unknown>, key: string, maximum: number, decimals: number): number | null {
        const raw = record[key];
        if (raw === null || raw === undefined) {
            return null;
        }
        const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > maximum) {
            throw new EstimateError(`The assistant's ${key} of ${String(raw)} is not a sensible number`);
        }
        const scale = 10 ** decimals;
        return Math.round(value * scale) / scale;
    }
}
