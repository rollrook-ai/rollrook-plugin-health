import { afterEach, describe, expect, it, vi } from "vitest";
import type { AssistantChannel, AssistantQuestion, EstimateRequest } from "../src/meal-estimate.js";
import { EstimateError, MealEstimator } from "../src/meal-estimate.js";

const REPLY = JSON.stringify({
    description: "Chicken rice with cucumber",
    items: [
        { name: "Chicken rice", portion: "1 plate", kcal: 612.4, protein_g: 32.26, carbs_g: 78, fat_g: 18 },
        { name: "Cucumber", portion: "4 slices", kcal: 8, protein_g: 0.3, carbs_g: 1.5, fat_g: null },
    ],
});

class FakeChannel implements AssistantChannel {
    list_questions: AssistantQuestion[] = [];

    constructor(
        private readonly is_seeing_pictures: boolean,
        private readonly answer: (question: AssistantQuestion) => Promise<string>,
    ) {}

    can_see_pictures(): boolean {
        return this.is_seeing_pictures;
    }

    ask(question: AssistantQuestion): Promise<string> {
        this.list_questions.push(question);
        return this.answer(question);
    }
}

function request(changes: Partial<EstimateRequest> = {}): EstimateRequest {
    return {
        kind: "lunch",
        picture: { jpeg_base64: "/9j/4AAQ" },
        list_items: [],
        ...changes,
    };
}

function parse_error(answer: string): string {
    try {
        MealEstimator.parse(answer);
    } catch (err: unknown) {
        if (err instanceof EstimateError) {
            return err.message;
        }
        throw err;
    }
    throw new Error("the reply was taken");
}

describe("MealEstimator.parse", () => {
    it("reads the foods and rounds them as the form keeps them", () => {
        const estimate = MealEstimator.parse(REPLY);
        expect(estimate.description).toBe("Chicken rice with cucumber");
        expect(estimate.list_items).toEqual([
            { name: "Chicken rice", portion: "1 plate", kcal: 612, protein_g: 32.3, carbs_g: 78, fat_g: 18 },
            { name: "Cucumber", portion: "4 slices", kcal: 8, protein_g: 0.3, carbs_g: 1.5, fat_g: null },
        ]);
    });

    it("takes the object out of a code fence or words around it", () => {
        expect(MealEstimator.parse("```json\n" + REPLY + "\n```").list_items).toHaveLength(2);
        expect(MealEstimator.parse(`Here it is:\n${REPLY}\nEnjoy.`).list_items).toHaveLength(2);
    });

    it("takes numbers written as text", () => {
        const estimate = MealEstimator.parse(JSON.stringify({ items: [{ name: "鸡饭", portion: "一份", kcal: "600", protein_g: "35.5" }] }));
        expect(estimate.list_items[0]).toEqual({ name: "鸡饭", portion: "一份", kcal: 600, protein_g: 35.5, carbs_g: null, fat_g: null });
        expect(estimate.description).toBe("");
    });

    it("passes on the assistant's reason when it cannot estimate", () => {
        expect(parse_error(`{"error": "The photo shows a cat, not food."}`)).toBe("The photo shows a cat, not food.");
    });

    it("refuses a reply that is not the JSON asked for", () => {
        expect(parse_error("I think it is about 600 kcal.")).toBe(MealEstimator.MESSAGE_NOT_JSON);
        expect(parse_error("{ items: [ }")).toBe(MealEstimator.MESSAGE_NOT_JSON);
        expect(parse_error("[1, 2]")).toBe(MealEstimator.MESSAGE_NOT_JSON);
    });

    it("refuses foods that are missing, unnamed or too many", () => {
        expect(parse_error(`{"items": []}`)).toMatch(/no foods/);
        expect(parse_error(`{"description": "rice"}`)).toMatch(/no foods/);
        expect(parse_error(`{"items": [{"portion": "1 bowl", "kcal": 300}]}`)).toMatch(/no name/);
        expect(parse_error(`{"items": ["rice"]}`)).toMatch(/not an object/);
        const list_many = Array.from({ length: MealEstimator.MAX_ITEMS + 1 }, (_, index) => ({ name: `Food ${index}`, kcal: 10 }));
        expect(parse_error(JSON.stringify({ items: list_many }))).toMatch(/more than a meal/);
    });

    it("refuses numbers out of range or not numbers", () => {
        expect(parse_error(`{"items": [{"name": "Rice", "kcal": -5}]}`)).toMatch(/kcal of -5/);
        expect(parse_error(`{"items": [{"name": "Rice", "kcal": 90000}]}`)).toMatch(/kcal of 90000/);
        expect(parse_error(`{"items": [{"name": "Rice", "protein_g": "35 g"}]}`)).toMatch(/protein_g of 35 g/);
        expect(parse_error(`{"items": [{"name": "Rice", "fat_g": true}]}`)).toMatch(/fat_g/);
    });

    it("refuses a reply with no numbers at all", () => {
        expect(parse_error(`{"items": [{"name": "Rice", "portion": "1 bowl"}]}`)).toMatch(/no numbers/);
    });

    it("counts calories from the macronutrients when kcal is left out", () => {
        const estimate = MealEstimator.parse(`{"items": [{"name": "Egg", "protein_g": 6, "fat_g": 5}]}`);
        expect(estimate.list_items[0]?.kcal).toBeNull();
    });
});

describe("MealEstimator.prompt", () => {
    it("asks for strict JSON in the form's units, naming the typed foods", () => {
        const prompt = MealEstimator.prompt(request({ list_items: [{ name: "鸡饭", portion: "一份", kcal: 999, protein_g: null, carbs_g: null, fat_g: null }] }), true);
        expect(prompt).toContain("attached photo");
        expect(prompt).toContain("- 鸡饭, 一份");
        expect(prompt).not.toContain("999");
        expect(prompt).toContain("kcal: kilocalories, a whole number");
        expect(prompt).toContain("protein_g, carbs_g, fat_g: grams");
        expect(prompt).toContain(`{"error"`);
        expect(prompt).toContain("Do not use the Health plugin's tools");
        expect(() => JSON.parse(prompt.split("\n").find((line) => line.startsWith(`{"description"`)) ?? "")).not.toThrow();
    });

    it("leaves the photo out when it is not sent", () => {
        const prompt = MealEstimator.prompt(request({ picture: undefined, list_items: [{ name: "Toast", portion: "", kcal: null, protein_g: null, carbs_g: null, fat_g: null }] }), false);
        expect(prompt).not.toContain("photo");
        expect(prompt).toContain("- Toast");
    });
});

describe("MealEstimator.estimate", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("sends the photo when the assistant can see it", async () => {
        const channel = new FakeChannel(true, () => Promise.resolve(REPLY));
        const estimate = await new MealEstimator(channel).estimate(request(), new AbortController().signal);
        expect(estimate.list_items).toHaveLength(2);
        expect(channel.list_questions[0]?.list_pictures).toEqual([{ jpeg_base64: "/9j/4AAQ" }]);
        expect(channel.list_questions[0]?.prompt).toContain("attached photo");
    });

    it("estimates from the typed foods alone when the assistant cannot see the photo", async () => {
        const channel = new FakeChannel(false, () => Promise.resolve(REPLY));
        const typed = { name: "Chicken rice", portion: "1 plate", kcal: null, protein_g: null, carbs_g: null, fat_g: null };
        await new MealEstimator(channel).estimate(request({ list_items: [typed] }), new AbortController().signal);
        expect(channel.list_questions[0]?.list_pictures).toEqual([]);
        expect(channel.list_questions[0]?.prompt).not.toContain("photo");
    });

    it("says why when there is nothing it can estimate from", async () => {
        const channel = new FakeChannel(false, () => Promise.resolve(REPLY));
        const estimator = new MealEstimator(channel);
        await expect(estimator.estimate(request(), new AbortController().signal)).rejects.toThrow(MealEstimator.MESSAGE_NO_PICTURES);
        await expect(estimator.estimate(request({ picture: undefined }), new AbortController().signal)).rejects.toThrow(MealEstimator.MESSAGE_NO_INPUT);
        expect(channel.list_questions).toHaveLength(0);
    });

    it("gives up when the assistant takes too long", async () => {
        vi.useFakeTimers();
        const channel = new FakeChannel(true, (question: AssistantQuestion) => new Promise<string>((_, reject) => {
            question.signal.addEventListener("abort", () => reject(question.signal.reason));
        }));
        const pending = new MealEstimator(channel).estimate(request(), new AbortController().signal);
        const settled = expect(pending).rejects.toThrow(MealEstimator.MESSAGE_TIMED_OUT);
        await vi.advanceTimersByTimeAsync(MealEstimator.TIMEOUT_MS);
        await settled;
    });

    it("stops waiting when the form closes", async () => {
        const controller = new AbortController();
        const channel = new FakeChannel(true, (question: AssistantQuestion) => new Promise<string>((_, reject) => {
            question.signal.addEventListener("abort", () => reject(question.signal.reason));
        }));
        const pending = new MealEstimator(channel).estimate(request(), controller.signal);
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    });
});
