import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

export interface UsageStatsDto {
  userId: string;
  accountTier: 'FREE' | 'PREMIUM';
  currentMonth: string;
  generations: {
    used: number;
    limit: number;
    remaining: number;
  };
  chatMessages: {
    used: number;
    limit: number;
    remaining: number;
  };
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  // Monthly limits
  private readonly monthlyLimits: {
    FREE: { generations: number; chatMessages: number };
    PREMIUM: { generations: number; chatMessages: number };
  };

  // Daily limits
  private readonly dailyLimits: {
    FREE: { generations: number; chatMessages: number };
    PREMIUM: { generations: number; chatMessages: number };
  };

  // Rate limit windows (ms)
  private readonly generationRateLimitMs: number;
  private readonly chatRateLimitMs: number;

  // Token caps per operation
  private readonly tokenCaps: {
    FREE: { generation: number; chat: number };
    PREMIUM: { generation: number; chat: number };
  };

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    const n = (key: string, def: number): number =>
      parseInt(this.configService.get<string>(key, String(def)), 10);

    this.monthlyLimits = {
      FREE: {
        generations: n('AI_FREE_GENERATION_LIMIT', 10),
        chatMessages: n('AI_FREE_CHAT_LIMIT', 50),
      },
      PREMIUM: {
        generations: n('AI_PREMIUM_GENERATION_LIMIT', 100),
        chatMessages: n('AI_PREMIUM_CHAT_LIMIT', 500),
      },
    };

    this.dailyLimits = {
      FREE: {
        generations: n('AI_FREE_DAILY_GENERATION_LIMIT', 5),
        chatMessages: n('AI_FREE_DAILY_CHAT_LIMIT', 10),
      },
      PREMIUM: {
        generations: n('AI_PREMIUM_DAILY_GENERATION_LIMIT', 20),
        chatMessages: n('AI_PREMIUM_DAILY_CHAT_LIMIT', 50),
      },
    };

    this.generationRateLimitMs = n('AI_GENERATION_RATE_LIMIT_MS', 30000);
    this.chatRateLimitMs = n('AI_CHAT_RATE_LIMIT_MS', 5000);

    this.tokenCaps = {
      FREE: {
        generation: n('AI_FREE_GENERATION_TOKEN_CAP', 2000),
        chat: n('AI_FREE_CHAT_TOKEN_CAP', 500),
      },
      PREMIUM: {
        generation: n('AI_PREMIUM_GENERATION_TOKEN_CAP', 4000),
        chat: n('AI_PREMIUM_CHAT_TOKEN_CAP', 1000),
      },
    };
  }

  /**
   * ATOMIC check-and-increment for generation limit.
   * Checks rate limit, daily limit, then atomically increments monthly counter.
   * Throws 429 if any limit is exceeded.
   */
  async checkAndIncrementGeneration(userId: string): Promise<void> {
    const month = this.getCurrentMonth();
    const tier = await this.getUserTier(userId);
    const monthlyLimit = this.monthlyLimits[tier].generations;

    // 1. Rate limit check
    await this.checkRateLimit(userId, 'GENERATION');

    // 2. Daily limit check
    await this.checkDailyLimit(userId, 'GENERATION');

    // 3. ATOMIC monthly increment: only increments if still under limit
    const result = await this.prisma.aIUsageTracking.updateMany({
      where: {
        userId,
        month,
        generationsUsed: { lt: monthlyLimit },
      },
      data: { generationsUsed: { increment: 1 } },
    });

    if (result.count === 0) {
      // Either record doesn't exist (first use this month) or limit reached
      const existing = await this.prisma.aIUsageTracking.findUnique({
        where: { userId_month: { userId, month } },
      });

      if (!existing) {
        // First use this month — create with count 1
        await this.prisma.aIUsageTracking.create({
          data: { userId, month, generationsUsed: 1, chatMessagesUsed: 0 },
        });
      } else {
        // Record exists but updateMany got 0 — limit reached
        throw new HttpException(
          {
            message: 'Monthly generation limit exceeded',
            limit: monthlyLimit,
            used: existing.generationsUsed,
            tier,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 4. Increment daily counter
    await this.incrementDailyCounter(userId, 'GENERATION');

    this.logger.log(`Generation increment OK for user ${userId} (${tier})`);
  }

  /**
   * ATOMIC check-and-increment for chat limit.
   */
  async checkAndIncrementChat(userId: string): Promise<void> {
    const month = this.getCurrentMonth();
    const tier = await this.getUserTier(userId);
    const monthlyLimit = this.monthlyLimits[tier].chatMessages;

    // 1. Rate limit check
    await this.checkRateLimit(userId, 'CHAT');

    // 2. Daily limit check
    await this.checkDailyLimit(userId, 'CHAT');

    // 3. ATOMIC monthly increment
    const result = await this.prisma.aIUsageTracking.updateMany({
      where: {
        userId,
        month,
        chatMessagesUsed: { lt: monthlyLimit },
      },
      data: { chatMessagesUsed: { increment: 1 } },
    });

    if (result.count === 0) {
      const existing = await this.prisma.aIUsageTracking.findUnique({
        where: { userId_month: { userId, month } },
      });

      if (!existing) {
        await this.prisma.aIUsageTracking.create({
          data: { userId, month, generationsUsed: 0, chatMessagesUsed: 1 },
        });
      } else {
        throw new HttpException(
          {
            message: 'Monthly chat limit exceeded',
            limit: monthlyLimit,
            used: existing.chatMessagesUsed,
            tier,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 4. Increment daily counter
    await this.incrementDailyCounter(userId, 'CHAT');

    this.logger.log(`Chat increment OK for user ${userId} (${tier})`);
  }

  /**
   * Get tier-based token cap for the user.
   */
  async getTokenCap(
    userId: string,
    operationType: 'GENERATION' | 'CHAT',
  ): Promise<number> {
    const tier = await this.getUserTier(userId);
    return operationType === 'GENERATION'
      ? this.tokenCaps[tier].generation
      : this.tokenCaps[tier].chat;
  }

  /**
   * Get usage statistics for a user.
   */
  async getUsageStats(userId: string): Promise<UsageStatsDto> {
    const month = this.getCurrentMonth();
    const tier = await this.getUserTier(userId);
    const limits = this.monthlyLimits[tier];

    const usage = await this.prisma.aIUsageTracking.findUnique({
      where: { userId_month: { userId, month } },
    });

    const generationsUsed = usage?.generationsUsed || 0;
    const chatMessagesUsed = usage?.chatMessagesUsed || 0;

    return {
      userId,
      accountTier: tier,
      currentMonth: month,
      generations: {
        used: generationsUsed,
        limit: limits.generations,
        remaining: Math.max(0, limits.generations - generationsUsed),
      },
      chatMessages: {
        used: chatMessagesUsed,
        limit: limits.chatMessages,
        remaining: Math.max(0, limits.chatMessages - chatMessagesUsed),
      },
    };
  }

  // ============ Private Helpers ============

  private async checkRateLimit(
    userId: string,
    operationType: 'GENERATION' | 'CHAT',
  ): Promise<void> {
    const windowMs =
      operationType === 'GENERATION'
        ? this.generationRateLimitMs
        : this.chatRateLimitMs;

    let lastCreatedAt: Date | null = null;

    if (operationType === 'GENERATION') {
      const last = await this.prisma.aIGeneratedContent.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      lastCreatedAt = last?.createdAt ?? null;
    } else {
      const last = await this.prisma.aIChatMessage.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      lastCreatedAt = last?.createdAt ?? null;
    }

    if (lastCreatedAt) {
      const elapsed = Date.now() - lastCreatedAt.getTime();
      if (elapsed < windowMs) {
        const waitSec = Math.ceil((windowMs - elapsed) / 1000);
        throw new HttpException(
          {
            message: `Rate limit: please wait ${waitSec}s before ${operationType === 'GENERATION' ? 'generating' : 'chatting'} again`,
            waitSeconds: waitSec,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  private async checkDailyLimit(
    userId: string,
    operationType: 'GENERATION' | 'CHAT',
  ): Promise<void> {
    const tier = await this.getUserTier(userId);
    const today = this.getCurrentDate();

    const dailyLimit =
      operationType === 'GENERATION'
        ? this.dailyLimits[tier].generations
        : this.dailyLimits[tier].chatMessages;

    const dailyUsage = await this.prisma.aIDailyUsageTracking.findUnique({
      where: { userId_date: { userId, date: today } },
    });

    if (dailyUsage) {
      const usedToday =
        operationType === 'GENERATION'
          ? dailyUsage.generationsUsed
          : dailyUsage.chatMessagesUsed;

      if (usedToday >= dailyLimit) {
        throw new HttpException(
          {
            message: `Daily ${operationType === 'GENERATION' ? 'generation' : 'chat'} limit exceeded`,
            limit: dailyLimit,
            used: usedToday,
            tier,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  private async incrementDailyCounter(
    userId: string,
    operationType: 'GENERATION' | 'CHAT',
  ): Promise<void> {
    const today = this.getCurrentDate();
    try {
      await this.prisma.aIDailyUsageTracking.upsert({
        where: { userId_date: { userId, date: today } },
        update:
          operationType === 'GENERATION'
            ? { generationsUsed: { increment: 1 } }
            : { chatMessagesUsed: { increment: 1 } },
        create: {
          userId,
          date: today,
          generationsUsed: operationType === 'GENERATION' ? 1 : 0,
          chatMessagesUsed: operationType === 'CHAT' ? 1 : 0,
        },
      });
    } catch (error) {
      this.logger.error('Failed to increment daily counter:', error);
      // Non-fatal — don't block the operation
    }
  }

  private getCurrentMonth(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }

  private getCurrentDate(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private async getUserTier(userId: string): Promise<'FREE' | 'PREMIUM'> {
    try {
      const profile = await this.prisma.studentProfile.findUnique({
        where: { userId },
        select: { accountTier: true },
      });
      const tier = profile?.accountTier?.toUpperCase();
      return tier === 'PREMIUM' ? 'PREMIUM' : 'FREE';
    } catch (error) {
      this.logger.warn(
        `Could not fetch tier for user ${userId}, defaulting to FREE`,
      );
      return 'FREE';
    }
  }
}
