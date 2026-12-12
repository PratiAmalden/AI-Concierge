import { z } from "zod";

/** The one place the default Gemini model is written down. */
export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

/** How many recent chat messages are sent to the model with each question. */
export const HISTORY_MAX_MESSAGES = 8;

/** Each history message is cut to this many characters before it reaches the model. */
export const HISTORY_MAX_MESSAGE_CHARS = 2000;

/** Turns "" or "   " into undefined, so an empty line in .env counts as "not set". */
const optionalText = z.preprocess(
	(value) => (typeof value === "string" && value.trim().length === 0 ? undefined : value),
	z.string().trim().optional(),
);

const envSchema = z.object({
	PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
	GEMINI_API_KEY: optionalText,
	GEMINI_MODEL: optionalText.transform((value) => value ?? DEFAULT_GEMINI_MODEL),
	LIVE_WEBSITE_URLS: optionalText.transform((value) =>
		value?.split(",").map((url) => url.trim()).filter(Boolean) ?? [],
	),
	// Planned settings get added here when their feature lands, e.g.
	// NOTION_TOKEN (#42), RATE_LIMIT_PER_MIN and DAILY_SPEND_CAP_USD (#44).
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

/** Reads and checks environment variables. Throws one clear error listing every bad value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
	const result = envSchema.safeParse(env);
	if (!result.success) {
		const problems = result.error.issues
			.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
			.join("\n");
		throw new Error(`Invalid environment configuration:\n${problems}`);
	}
	return Object.freeze(result.data);
}