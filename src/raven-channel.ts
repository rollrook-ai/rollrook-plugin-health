import { Bridge, Wire, raven } from "@rollrook-ai/sdk";
import type { JsonObject } from "@rollrook-ai/sdk";
import type { AssistantChannel, AssistantPicture, AssistantQuestion } from "./meal-estimate.js";

/**
 * RollRook's assistant, asked in a conversation of the plugin's own. A
 * RollRook that can show the assistant a plugin's pictures says so with the
 * `raven.pictures` feature on the page's context, and then takes them with
 * `raven.ask` as `pictures: [{ base64, mediaType }]`; an older one is never
 * sent a picture it would drop without a word.
 */
export class RavenChannel implements AssistantChannel {
    static readonly CONTEXT_GLOBAL = "__rollrook";

    static readonly PICTURES_FEATURE = "raven.pictures";

    static readonly JPEG_TYPE = "image/jpeg";

    /** @inheritdoc */
    can_see_pictures(): boolean {
        const context: unknown = Reflect.get(globalThis, RavenChannel.CONTEXT_GLOBAL);
        if (!Wire.is_record(context)) {
            return false;
        }
        const list_features = context["features"];
        return Array.isArray(list_features) && list_features.includes(RavenChannel.PICTURES_FEATURE);
    }

    /** @inheritdoc */
    async ask(question: AssistantQuestion): Promise<string> {
        const conversation_id = question.list_pictures.length === 0
            ? await raven.ask(question.prompt)
            : await RavenChannel.ask_with_pictures(question.prompt, question.list_pictures);
        const answer = await raven.wait(conversation_id, { signal: question.signal });
        return answer.answer;
    }

    /**
     * Start a conversation with the assistant and show it to the user.
     *
     * @param prompt - what to ask, as the user would
     */
    async discuss(prompt: string): Promise<void> {
        const conversation_id = await raven.ask(prompt);
        await raven.open(conversation_id);
    }

    private static async ask_with_pictures(prompt: string, list_pictures: AssistantPicture[]): Promise<string> {
        const params: JsonObject = {
            prompt,
            pictures: list_pictures.map((picture: AssistantPicture) => ({
                base64: picture.jpeg_base64,
                mediaType: RavenChannel.JPEG_TYPE,
            })),
        };
        const record = Wire.record(await Bridge.call("raven.ask", params), "raven.ask reply");
        return Wire.string(record, "conversationId", "raven.ask reply");
    }
}
