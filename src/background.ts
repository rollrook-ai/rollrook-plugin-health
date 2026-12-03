import { assistant } from "@rollrook-ai/sdk";
import type { JsonObject } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import type { WorkoutDocument } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import { WorkoutStore } from "./workout-store.js";
import { WorkoutTools } from "./workout-tools.js";

let initial: (now: Date) => WorkoutDocument = (now: Date) => WorkoutModel.initial(now);

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
    const { DemoData } = await import("./demo-data.js");
    initial = (now: Date) => DemoData.document(now);
}

/**
 * The hidden page RollRook keeps loaded: it owns the training log, keeps it
 * in the plugin's data folder, and answers the assistant's tools.
 */
class WorkoutBackground {
    private readonly store = new WorkoutStore(initial);
    private readonly tools = new WorkoutTools(this.store);

    async start(): Promise<void> {
        for (const name of WorkoutTools.LIST_TOOLS) {
            const run = (input: JsonObject) => this.tools.run(name, input);
            assistant.tool(name, WorkoutTools.LIST_CONFIRMED_TOOLS.includes(name)
                ? { run, preview: (input: JsonObject) => this.tools.preview(name, input) }
                : { run });
        }
        await this.store.start();
    }
}

new WorkoutBackground().start().catch((err: unknown) => console.error(err));
