import type { AgentProviderPreset } from "./provider-types";

export const AGENT_SETTINGS_ID = "default";
export const DEFAULT_CLOUDFLARE_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const PROVIDER_BASE_URLS: Record<
	Exclude<AgentProviderPreset, "custom">,
	string
> = {
	groq: "https://api.groq.com/openai/v1",
	openai: "https://api.openai.com/v1",
	openrouter: "https://openrouter.ai/api/v1",
};
