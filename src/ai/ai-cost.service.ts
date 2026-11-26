import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OpenAIProvider } from './openai.provider';
import { TrackCostParams, CostSummary, AdminCostReport } from './interfaces';
import { AIOperationType } from '@prisma/client';

@Injectable()
export class AiCostService {
  private readonly logger = new Logger(AiCostService.name);

  constructor(
    private prisma: PrismaService,
    private openAIProvider: OpenAIProvider,
  ) {}

  /**
   * Track cost for an AI operation (fire-and-forget pattern)
   */
  async trackCost(params: TrackCostParams): Promise<void> {
    try {
      const estimatedCost = this.openAIProvider.calculateCost(
        params.model,
        params.promptTokens,
        params.completionTokens,
      );

      await this.prisma.aICostTracking.create({
        data: {
          userId: params.userId,
          operationType: params.operationType as AIOperationType,
          model: params.model,
          promptTokens: params.promptTokens,
          completionTokens: params.completionTokens,
          estimatedCost,
        },
      });

      this.logger.log(
        `Cost tracked: ${params.operationType} for user ${params.userId}, ` +
          `tokens: ${params.promptTokens + params.completionTokens}, ` +
          `cost: $${estimatedCost.toFixed(4)}`,
      );
    } catch (error) {
      // Don't throw - cost tracking should not block operations
      this.logger.error('Failed to track cost:', error);
    }
  }

  /**
   * Get cost summary for a specific user within a date range
   */
  async getUserCosts(
    userId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<CostSummary> {
    const records = await this.prisma.aICostTracking.findMany({
      where: {
        userId,
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      },
    });

    const summary: CostSummary = {
      userId,
      startDate,
      endDate,
      totalCost: 0,
      totalTokens: 0,
      byOperationType: {
        generation: { cost: 0, tokens: 0, count: 0 },
        chat: { cost: 0, tokens: 0, count: 0 },
      },
    };

    for (const record of records) {
      const tokens = record.promptTokens + record.completionTokens;
      summary.totalCost += record.estimatedCost;
      summary.totalTokens += tokens;

      if (record.operationType === 'GENERATION') {
        summary.byOperationType.generation.cost += record.estimatedCost;
        summary.byOperationType.generation.tokens += tokens;
        summary.byOperationType.generation.count += 1;
      } else {
        summary.byOperationType.chat.cost += record.estimatedCost;
        summary.byOperationType.chat.tokens += tokens;
        summary.byOperationType.chat.count += 1;
      }
    }

    return summary;
  }

  /**
   * Get comprehensive cost report for administrators
   */
  async getAdminCostReport(
    startDate: Date,
    endDate: Date,
  ): Promise<AdminCostReport> {
    const records = await this.prisma.aICostTracking.findMany({
      where: {
        createdAt: {
          gte: startDate,
          lte: endDate,
        },
      },
      include: {
        user: {
          select: {
            email: true,
          },
        },
      },
    });

    // Aggregate by user
    const userCosts = new Map<
      string,
      { email: string; cost: number; tokens: number }
    >();

    for (const record of records) {
      const existing = userCosts.get(record.userId) || {
        email: record.user.email,
        cost: 0,
        tokens: 0,
      };

      existing.cost += record.estimatedCost;
      existing.tokens += record.promptTokens + record.completionTokens;
      userCosts.set(record.userId, existing);
    }

    // Top spenders
    const topSpenders = Array.from(userCosts.entries())
      .map(([userId, data]) => ({
        userId,
        userEmail: data.email,
        cost: data.cost,
        tokens: data.tokens,
      }))
      .sort((a, b) => b.cost - a.cost)
      .slice(0, 10);

    // Daily trends
    const dailyCosts = new Map<string, { cost: number; operations: number }>();

    for (const record of records) {
      const date = record.createdAt.toISOString().split('T')[0];
      const existing = dailyCosts.get(date) || { cost: 0, operations: 0 };

      existing.cost += record.estimatedCost;
      existing.operations += 1;
      dailyCosts.set(date, existing);
    }

    const dailyTrends = Array.from(dailyCosts.entries())
      .map(([date, data]) => ({
        date,
        cost: data.cost,
        operations: data.operations,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // By operation type
    const byOperationType = {
      generation: { cost: 0, count: 0 },
      chat: { cost: 0, count: 0 },
    };

    for (const record of records) {
      if (record.operationType === 'GENERATION') {
        byOperationType.generation.cost += record.estimatedCost;
        byOperationType.generation.count += 1;
      } else {
        byOperationType.chat.cost += record.estimatedCost;
        byOperationType.chat.count += 1;
      }
    }

    return {
      startDate,
      endDate,
      totalCost: records.reduce((sum, r) => sum + r.estimatedCost, 0),
      totalUsers: userCosts.size,
      topSpenders,
      dailyTrends,
      byOperationType,
    };
  }
}
