import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Observable } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { OpenAIProvider } from './openai.provider';
import { AiContentFilterService } from './ai-content-filter.service';
import { AiCostService } from './ai-cost.service';
import { AIChatRole } from '@prisma/client';

export interface MessageEvent {
  data: string;
}

@Injectable()
export class AiChatService {
  private readonly logger = new Logger(AiChatService.name);

  constructor(
    private prisma: PrismaService,
    private openAIProvider: OpenAIProvider,
    private contentFilterService: AiContentFilterService,
    private costService: AiCostService,
    private configService: ConfigService,
  ) {}

  /**
   * Get chat history for a content item
   */
  async getChatHistory(contentId: string, userId: string, limit: number = 20) {
    return this.prisma.aIChatMessage.findMany({
      where: {
        contentId,
        userId, // Only return user's own chat history
      },
      orderBy: {
        createdAt: 'asc',
      },
      take: limit,
    });
  }

  /**
   * Stream general chat response (no specific content context)
   */
  async streamGeneralChat(
    userId: string,
    message: string,
  ): Promise<Observable<MessageEvent>> {
    // Step 1: Moderate user message
    await this.contentFilterService.filterChatMessage(userId, message);

    // Step 2: Build context for general learning assistant
    const contextMessages = [
      {
        role: 'system' as const,
        content: `You are a helpful AI learning assistant specializing in technology, programming, and career guidance. Help students with their questions about tech careers, learning paths, and skill development. Be encouraging, clear, and concise.`,
      },
      {
        role: 'user' as const,
        content: message,
      },
    ];

    // Step 3: Return observable for streaming
    return new Observable<MessageEvent>((subscriber) => {
      let fullResponse = '';
      let tokenCount = 0;

      this.logger.log(`Starting general chat stream`);

      this.openAIProvider
        .streamCompletion({
          messages: contextMessages,
          temperature: 0.7,
          maxTokens: 1000,
        })
        .then(async (stream) => {
          try {
            for await (const chunk of stream) {
              const token = chunk.choices[0]?.delta?.content || '';

              if (token) {
                fullResponse += token;
                tokenCount += 1;

                // Send token to client
                subscriber.next({
                  data: JSON.stringify({ token }),
                });
              }
            }

            // Stream complete
            this.logger.log(
              `General chat stream complete: ${tokenCount} tokens`,
            );

            subscriber.next({
              data: '[DONE]',
            });

            subscriber.complete();

            // Track cost asynchronously (no message saving for general chat)
            this.costService
              .trackCost({
                userId,
                operationType: 'CHAT',
                model: this.getConfiguredModel(),
                promptTokens: Math.ceil(message.length / 4),
                completionTokens: tokenCount,
              })
              .catch((err) =>
                this.logger.error('Failed to track general chat cost:', err),
              );
          } catch (streamError) {
            this.logger.error('Stream processing error:', streamError);
            subscriber.next({
              data: JSON.stringify({
                error: 'An error occurred while generating response',
                code: 'STREAM_ERROR',
              }),
            });
            subscriber.complete();
          }
        })
        .catch((error) => {
          this.logger.error('Failed to initiate stream:', error);
          subscriber.error(error);
        });

      // Cleanup on unsubscribe (client disconnect)
      return () => {
        this.logger.log('Client disconnected from general chat stream');
      };
    });
  }

  /**
   * Stream chat response using SSE
   */
  async streamChat(
    userId: string,
    contentId: string,
    message: string,
  ): Promise<Observable<MessageEvent>> {
    // Step 1: Retrieve content
    const content = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
    });

    if (!content) {
      throw new NotFoundException('Content not found');
    }

    // Verify access (user owns content or it's public)
    if (content.userId !== userId && !content.isPublic) {
      throw new NotFoundException('Content not found');
    }

    // Step 2: Moderate user message
    await this.contentFilterService.filterChatMessage(userId, message);

    // Step 3: Get chat history
    const history = await this.getChatHistory(contentId, userId, 20);

    // Step 4: Build context
    const contextMessages = this.buildChatContext(content, history);
    contextMessages.push({ role: 'user', content: message });

    // Step 5: Return observable for streaming
    return new Observable<MessageEvent>((subscriber) => {
      let fullResponse = '';
      let tokenCount = 0;

      this.logger.log(`Starting chat stream for content ${contentId}`);

      this.openAIProvider
        .streamCompletion({
          messages: contextMessages,
          temperature: 0.7,
          maxTokens: 1000,
        })
        .then(async (stream) => {
          try {
            for await (const chunk of stream) {
              const token = chunk.choices[0]?.delta?.content || '';

              if (token) {
                fullResponse += token;
                tokenCount += 1;

                // Send token to client
                subscriber.next({
                  data: JSON.stringify({ token }),
                });
              }
            }

            // Stream complete
            this.logger.log(`Chat stream complete: ${tokenCount} tokens`);

            subscriber.next({
              data: '[DONE]',
            });

            subscriber.complete();

            // Save messages asynchronously (non-blocking)
            this.saveStreamResult(
              userId,
              contentId,
              message,
              fullResponse,
              tokenCount,
            ).catch((err) =>
              this.logger.error('Failed to save chat messages:', err),
            );
          } catch (streamError) {
            this.logger.error('Stream processing error:', streamError);
            subscriber.next({
              data: JSON.stringify({
                error: 'An error occurred while generating response',
                code: 'STREAM_ERROR',
              }),
            });
            subscriber.complete();
          }
        })
        .catch((error) => {
          this.logger.error('Failed to initiate stream:', error);
          subscriber.error(error);
        });

      // Cleanup on unsubscribe (client disconnect)
      return () => {
        this.logger.log('Client disconnected from chat stream');
      };
    });
  }

  /**
   * Build chat context with content summary and history
   */
  private buildChatContext(
    content: any,
    history: any[],
  ): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
    // System message with content context
    const systemMessage = {
      role: 'system' as const,
      content: `You are a helpful AI tutor. A student is studying the following content:

**${content.title}**
${content.description}

Content Type: ${content.contentType}

Answer their questions clearly and provide explanations that help them understand the material better. Be encouraging and supportive.`,
    };

    // Map chat history to OpenAI format
    const historyMessages = history.map((msg) => ({
      role: msg.role === 'USER' ? ('user' as const) : ('assistant' as const),
      content: msg.message,
    }));

    return [systemMessage, ...historyMessages];
  }

  /**
   * Get the configured model name for cost tracking.
   */
  private getConfiguredModel(): string {
    return this.configService.get<string>(
      'OPENAI_DEFAULT_MODEL',
      'gpt-4o-mini',
    );
  }

  /**
   * Save chat messages and track costs after streaming completes
   */
  private async saveStreamResult(
    userId: string,
    contentId: string,
    userMessage: string,
    assistantMessage: string,
    tokens: number,
  ): Promise<void> {
    try {
      // Save user message
      await this.prisma.aIChatMessage.create({
        data: {
          userId,
          contentId,
          role: AIChatRole.USER,
          message: userMessage,
          tokens: Math.ceil(userMessage.length / 4), // Rough estimate
        },
      });

      // Save assistant response
      await this.prisma.aIChatMessage.create({
        data: {
          userId,
          contentId,
          role: AIChatRole.ASSISTANT,
          message: assistantMessage,
          tokens,
        },
      });

      // Track cost
      await this.costService.trackCost({
        userId,
        operationType: 'CHAT',
        model: this.getConfiguredModel(),
        promptTokens: Math.ceil(userMessage.length / 4), // Rough estimate
        completionTokens: tokens,
      });

      this.logger.log(`Saved chat messages for content ${contentId}`);
    } catch (error) {
      this.logger.error('Failed to save chat result:', error);
      // Don't throw - this is async cleanup
    }
  }
}
