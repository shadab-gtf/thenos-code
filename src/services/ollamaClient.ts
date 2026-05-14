import type { OllamaChatMessage, OllamaChatRequest, OllamaChatResult, OllamaClientConfig } from "../types/intelligence";
import { isRecord } from "../utils/object";

const defaultTimeoutMs = 45_000;

export class OllamaClient {
  public constructor(private readonly config: OllamaClientConfig) {}

  public get model(): string {
    return this.config.model;
  }

  public static defaultConfig(): OllamaClientConfig {
    return {
      endpoint: "http://127.0.0.1:11434/v1/chat/completions",
      model: "qwen2.5-coder:14b",
      temperature: 0.1,
      timeoutMs: defaultTimeoutMs
    };
  }

  public async complete(messages: readonly OllamaChatMessage[]): Promise<OllamaChatResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const body: OllamaChatRequest = {
      model: this.config.model,
      messages,
      temperature: this.config.temperature,
      stream: false
    };

    try {
      const response = await fetch(this.config.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        const detail = await this.readResponseText(response);
        throw new Error(`Ollama responded with HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
      }

      const payload: unknown = await response.json();
      return {
        content: this.readCompletionContent(payload),
        model: this.readModel(payload) ?? this.config.model,
        createdAt: new Date().toISOString()
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  public async healthCheck(): Promise<OllamaChatResult> {
    return this.complete([
      {
        role: "system",
        content: "You are a local health check. Reply with OK only."
      },
      {
        role: "user",
        content: "Confirm the local OpenAI-compatible chat endpoint is available."
      }
    ]);
  }

  private async readResponseText(response: Response): Promise<string> {
    try {
      return (await response.text()).slice(0, 600);
    } catch {
      return "";
    }
  }

  private readCompletionContent(payload: unknown): string {
    if (!isRecord(payload)) {
      throw new Error("Ollama returned a non-object response.");
    }

    const choices = payload.choices;
    if (!Array.isArray(choices)) {
      throw new Error("Ollama response did not include choices.");
    }

    const firstChoice: unknown = choices[0];
    if (!isRecord(firstChoice)) {
      throw new Error("Ollama response did not include a first choice.");
    }

    const message = firstChoice.message;
    if (isRecord(message) && typeof message.content === "string") {
      return message.content.trim();
    }

    if (typeof firstChoice.text === "string") {
      return firstChoice.text.trim();
    }

    throw new Error("Ollama response did not include message content.");
  }

  private readModel(payload: unknown): string | undefined {
    if (!isRecord(payload) || typeof payload.model !== "string") {
      return undefined;
    }

    return payload.model;
  }
}
