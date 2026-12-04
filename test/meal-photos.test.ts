import { afterEach, describe, expect, it } from "vitest";
import { FoodModel } from "../src/food-model.js";
import { HealthCodec } from "../src/health-codec.js";
import { HealthModel } from "../src/health-model.js";
import type { AssistantChannel, AssistantQuestion } from "../src/meal-estimate.js";
import { MealEstimator } from "../src/meal-estimate.js";
import { MealPhotos } from "../src/meal-photos.js";
import { HealthBoard } from "../src/ui/health-board.js";
import { MealSheet } from "../src/ui/meal-sheet.js";
import { meal } from "./fixtures.js";

const RICE = { name: "Rice", portion: "1 bowl", kcal: 200, protein_g: 4, carbs_g: 44, fat_g: 0.4 };

class AnsweringChannel implements AssistantChannel {
    list_questions: AssistantQuestion[] = [];

    constructor(private readonly answer: string) {}

    can_see_pictures(): boolean {
        return true;
    }

    ask(question: AssistantQuestion): Promise<string> {
        this.list_questions.push(question);
        return Promise.resolve(this.answer);
    }
}

describe("MealPhotos", () => {
    it("names the photos the meals and the trash still hold", () => {
        const document = HealthModel.empty();
        document.list_meals.push({ ...meal("meal-1", "2026-12-01", [RICE]), photo_id: "photo-kept" });
        document.list_meals.push(meal("meal-2", "2026-12-01", [RICE]));
        document.list_trash.push({ id: "trash-1", deleted_at: "", list_sessions: [], list_sleep: [], list_meals: [{ ...meal("meal-3", "2026-12-01", [RICE]), photo_id: "photo-deleted" }] });
        expect([...MealPhotos.used_ids(document)].sort()).toEqual(["photo-deleted", "photo-kept"]);
    });

    it("knows a photo's files by their names", () => {
        expect(MealPhotos.id_of_file("photo-abc.jpg.b64")).toBe("photo-abc");
        expect(MealPhotos.id_of_file("photo-abc.thumb.jpg.b64")).toBe("photo-abc");
        expect(MealPhotos.id_of_file("notes.txt")).toBeUndefined();
        expect(MealPhotos.id_of_file("../x.jpg.b64")).toBeUndefined();
        expect(MealPhotos.photo_path("photo-abc")).toBe("meal-photos/photo-abc.jpg.b64");
    });

    it("keeps a meal's photo through the file and refuses an id that is not a photo's", () => {
        const kept = HealthCodec.meal(JSON.parse(JSON.stringify({ ...meal("meal-1", "2026-12-01", [RICE]), photo_id: "photo-abc" })));
        expect(kept.photo_id).toBe("photo-abc");
        const { photo_id: _, ...older } = meal("meal-2", "2026-12-01", [RICE]);
        expect(HealthCodec.meal(older).photo_id).toBeNull();
        expect(() => FoodModel.check({ ...meal("meal-3", "2026-12-01", [RICE]), photo_id: "../health.json" })).toThrow(/not a photo's id/);
    });
});

describe("MealSheet's estimate", () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it("fills the foods, marks them estimated until edited, and leaves the description in the note", async () => {
        const reply = JSON.stringify({ description: "Chicken rice", items: [{ name: "Chicken rice", portion: "1 plate", kcal: 610, protein_g: 32, carbs_g: 78, fat_g: 18 }] });
        const channel = new AnsweringChannel(reply);
        const sheet = MealSheet.open(new HealthBoard(), undefined, new MealEstimator(channel));
        const button = sheet.element.querySelector<HTMLButtonElement>("button.estimate-button");
        expect(button?.disabled).toBe(true);
        const name = sheet.element.querySelector<HTMLInputElement>(".food-row:not(.is-header) input");
        if (name === null || button === null) {
            throw new Error("the sheet has no food row or Estimate button");
        }
        name.value = "鸡饭";
        name.dispatchEvent(new Event("input", { bubbles: true }));
        expect(button.disabled).toBe(false);
        await sheet.run_estimate();
        expect(channel.list_questions[0]?.prompt).toContain("- 鸡饭");
        const list_values = [...sheet.element.querySelectorAll<HTMLInputElement>(".food-row:not(.is-header) input")].map((input) => input.value);
        expect(list_values).toEqual(["Chicken rice", "1 plate", "610", "32", "78", "18"]);
        const list_estimated = sheet.element.querySelectorAll(".food-row input.is-estimated");
        expect(list_estimated).toHaveLength(6);
        expect(sheet.element.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Chicken rice");
        const kcal = list_estimated[2];
        if (!(kcal instanceof HTMLInputElement)) {
            throw new Error("no kcal field");
        }
        kcal.value = "650";
        kcal.dispatchEvent(new Event("input", { bubbles: true }));
        expect(kcal.classList.contains("is-estimated")).toBe(false);
        expect(sheet.element.querySelectorAll(".food-row input.is-estimated")).toHaveLength(5);
    });

    it("shows a failed estimate on the button with the reason", async () => {
        const sheet = MealSheet.open(new HealthBoard(), meal("meal-1", "2026-12-01", [RICE]), new MealEstimator(new AnsweringChannel("about 600 kcal")));
        await sheet.run_estimate();
        const button = sheet.element.querySelector<HTMLButtonElement>("button.estimate-button");
        expect(button?.classList.contains("is-failed")).toBe(true);
        expect(button?.title).toContain(MealEstimator.MESSAGE_NOT_JSON);
        expect(sheet.element.querySelectorAll(".food-row input.is-estimated")).toHaveLength(0);
    });
});
