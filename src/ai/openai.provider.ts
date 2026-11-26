import {
  Injectable,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { Stream } from 'openai/streaming';

export interface CompletionParams {
  model?: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
}

export interface CompletionResponse {
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CompletionChunk {
  choices: Array<{
    delta?: {
      content?: string;
    };
  }>;
}

export interface ModerationResponse {
  flagged: boolean;
  categories: {
    hate: boolean;
    harassment: boolean;
    sexual: boolean;
    violence: boolean;
    'self-harm': boolean;
  };
  categoryScores: Record<string, number>;
}

// Pricing per 1K tokens (as of design time)
export const PRICING_PER_1K_TOKENS = {
  'gpt-4o-mini': {
    prompt: 0.00015, // $0.15 per 1M input tokens
    completion: 0.0006, // $0.60 per 1M output tokens
  },
  'gpt-4o': {
    prompt: 0.0025, // $2.50 per 1M input tokens
    completion: 0.01, // $10.00 per 1M output tokens
  },
  'deepseek-flash': {
    // DeepSeek V4.1 Flash (recommended for production)
    prompt: 0.00015, // $0.15 per 1M (cache miss, off-peak avg)
    completion: 0.0006, // $0.60 per 1M (off-peak avg)
    // Note: With prompt caching, input drops to $0.003 per 1M (98% savings!)
  },
  'tencent/hy4-flash': {
    // Tencent HY4 Flash via Vercel Gateway — $0.04/M input, $0.14/M output
    prompt: 0.00004,
    completion: 0.00014,
  },
  'nvidia/nemotron-3.5-lightning-free': {
    // NVIDIA Nemotron 3.5 via Vercel Gateway — free tier
    prompt: 0,
    completion: 0,
  },
  'reflection/beam-free': {
    // Reflection Beam via Vercel Gateway — free tier
    prompt: 0,
    completion: 0,
  },
  'parallel/parallel-decisions-fast': {
    // Parallel AI decisions model (not for chat/generation)
    prompt: 0,
    completion: 0,
  },
  'deepseek-chat': {
    // Legacy DeepSeek model name (older pricing)
    prompt: 0.00014, // $0.14 per 1M input tokens
    completion: 0.00028, // $0.28 per 1M output tokens
  },
  // Vercel AI Gateway model slugs
  'deepseek/deepseek-v4.1-flash': {
    prompt: 0.00015, // $0.15 per 1M (cache miss, off-peak)
    completion: 0.0006, // $0.60 per 1M (off-peak)
  },
  'deepseek/deepseek-v4.1-flash-1017': {
    prompt: 0.00015,
    completion: 0.0006,
  },
  'deepseek/deepseek-v4-pro': {
    prompt: 0.00066, // $0.66 per 1M
    completion: 0.00198, // $1.98 per 1M
  },
  'deepseek-v4-pro': {
    // DeepSeek V4 Pro (higher quality, more expensive)
    prompt: 0.00066, // $0.66 per 1M (cache miss, off-peak)
    completion: 0.00198, // $1.98 per 1M (off-peak)
  },
};

@Injectable()
export class OpenAIProvider {
  private readonly logger = new Logger(OpenAIProvider.name);
  private readonly client: OpenAI;
  private readonly defaultModel: string;
  private readonly maxRetries = 3;

  constructor(private configService: ConfigService) {
    const apiKey = this.configService.get<string>('OPENAI_API_KEY');
    const organization = this.configService.get<string>('OPENAI_ORGANIZATION');
    const baseURL = this.configService.get<string>('OPENAI_BASE_URL');

    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    this.client = new OpenAI({
      apiKey,
      organization,
      baseURL, // Support custom base URL (e.g., for DeepSeek)
      maxRetries: 0, // We handle retries manually
    });

    this.defaultModel = this.configService.get<string>(
      'OPENAI_DEFAULT_MODEL',
      'gpt-4o-mini',
    );
  }

  /**
   * Standard completion request (non-streaming)
   */
  async completion(params: CompletionParams): Promise<CompletionResponse> {
    const startTime = Date.now();
    const model = params.model || this.defaultModel;

    this.logger.log(`Initiating completion request with model: ${model}`);

    try {
      const response = await this.retry(async () => {
        return await this.client.chat.completions.create(
          {
            model,
            messages: params.messages,
            temperature: params.temperature ?? 0.7,
            max_tokens: params.maxTokens,
            stream: false,
          },
          {
            timeout: 60000, // 60 seconds for generation
          },
        );
      });

      const latency = Date.now() - startTime;
      const usage = response.usage || {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
      };

      this.logger.log(
        `Completion success: ${usage.total_tokens} tokens in ${latency}ms (prompt: ${usage.prompt_tokens}, completion: ${usage.completion_tokens})`,
      );

      return {
        content: response.choices[0]?.message?.content || '',
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
      };
    } catch (error) {
      const latency = Date.now() - startTime;
      this.logger.error(
        `Completion failed after ${latency}ms:`,
        JSON.stringify(error?.message || error, null, 2),
      );
      throw new InternalServerErrorException(
        `Failed to generate AI completion: ${error?.message || error}`,
      );
    }
  }

  /**
   * Streaming completion request
   */
  async streamCompletion(
    params: CompletionParams,
  ): Promise<Stream<OpenAI.Chat.Completions.ChatCompletionChunk>> {
    const model = params.model || this.defaultModel;

    this.logger.log(`Initiating streaming completion with model: ${model}`);

    try {
      const stream = await this.retry(async () => {
        return await this.client.chat.completions.create(
          {
            model,
            messages: params.messages,
            temperature: params.temperature ?? 0.7,
            max_tokens: params.maxTokens,
            stream: true,
          },
          {
            timeout: 30000, // 30 seconds for chat
          },
        );
      });

      return stream;
    } catch (error) {
      this.logger.error('Streaming completion failed:', error);
      throw new InternalServerErrorException(
        'Failed to initiate AI chat stream',
      );
    }
  }

  /**
   * Content moderation using OpenAI Moderation API
   * Note: Not all providers support this endpoint (e.g., DeepSeek)
   */
  async moderate(text: string): Promise<ModerationResponse> {
    const response = await this.client.moderations.create({
      input: text,
    });

    const result = response.results[0];

    return {
      flagged: result.flagged,
      categories: {
        hate: result.categories.hate,
        harassment: result.categories.harassment,
        sexual: result.categories.sexual,
        violence: result.categories.violence,
        'self-harm': result.categories['self-harm'],
      },
      categoryScores: result.category_scores as unknown as Record<
        string,
        number
      >,
    };
  }

  /**
   * Calculate estimated cost based on token usage
   */
  calculateCost(
    model: string,
    promptTokens: number,
    completionTokens: number,
  ): number {
    const pricing =
      PRICING_PER_1K_TOKENS[model as keyof typeof PRICING_PER_1K_TOKENS];

    if (!pricing) {
      this.logger.warn(
        `Unknown model pricing: ${model}, using gpt-4o-mini pricing`,
      );
      const fallbackPricing = PRICING_PER_1K_TOKENS['gpt-4o-mini'];
      return (
        (promptTokens / 1000) * fallbackPricing.prompt +
        (completionTokens / 1000) * fallbackPricing.completion
      );
    }

    return (
      (promptTokens / 1000) * pricing.prompt +
      (completionTokens / 1000) * pricing.completion
    );
  }

  /**
   * Retry logic with exponential backoff
   */
  private async retry<T>(fn: () => Promise<T>, attempt = 1): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      // Check if error is retriable
      const isRateLimitError =
        error?.status === 429 || error?.code === 'rate_limit_exceeded';
      const isTimeoutError =
        error?.code === 'ETIMEDOUT' || error?.code === 'ECONNABORTED';
      const shouldRetry =
        (isRateLimitError || isTimeoutError) && attempt < this.maxRetries;

      if (shouldRetry) {
        const delay = Math.pow(2, attempt - 1) * 1000; // 1s, 2s, 4s
        this.logger.warn(
          `Retry attempt ${attempt}/${this.maxRetries} after ${delay}ms`,
        );

        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.retry(fn, attempt + 1);
      }

      // Not retriable or max retries reached
      throw error;
    }
  }
}
