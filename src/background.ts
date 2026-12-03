import { assistant } from "@rollrook-ai/sdk";
import type { JsonObject } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthStore } from "./health-store.js";
import { HealthTools } from "./health-tools.js";

let initial: (now: Date) => HealthDocument = () => HealthModel.empty();

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
    const { DemoData } = await import("./demo-data.js");
    initial = (now: Date) => DemoData.document(now);
}

/**
 * The hidden page RollRook keeps loaded: it owns the health log, keeps it
 * in the plugin's data folder, and answers the assistant's tools.
 */
class HealthBackground {
    private readonly store = new HealthStore(initial);
    private readonly tools = new HealthTools(this.store);

    async start(): Promise<void> {
        for (const name of HealthTools.LIST_TOOLS) {
            const run = (input: JsonObject) => this.tools.run(name, input);
            assistant.tool(name, HealthTools.LIST_CONFIRMED_TOOLS.includes(name)
                ? { run, preview: (input: JsonObject) => this.tools.preview(name, input) }
                : { run });
        }
        await this.store.start();
    }
}

new HealthBackground().start().catch((err: unknown) => console.error(err));
