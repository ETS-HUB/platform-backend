import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { AiGeneratorService } from './ai-generator.service';
import { AiChatService, MessageEvent } from './ai-chat.service';
import { AiUsageService, UsageStatsDto } from './ai-usage.service';
import { AIContentType, Prisma } from '@prisma/client';

export interface GenerateContentDto {
  contentType: 'ROADMAP' | 'COURSE' | 'GUIDE' | 'QUIZ';
  topic: string;
  questionCount?: number;
}

export interface ContentFilterDto {
  page?: number;
  limit?: number;
  contentType?: 'ROADMAP' | 'COURSE' | 'GUIDE' | 'QUIZ';
  search?: string;
}

export interface CommunityFilterDto extends ContentFilterDto {
  excludeOwn?: boolean;
}

export interface UpdateProgressDto {
  completionPercentage: number;
  completedSections?: string[];
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private prisma: PrismaService,
    private generatorService: AiGeneratorService,
    private chatService: AiChatService,
    private usageService: AiUsageService,
  ) {}

  /**
   * Generate content based on type
   */
  async generateContent(userId: string, dto: GenerateContentDto) {
    const { contentType, topic, questionCount } = dto;

    this.logger.log(`User ${userId} generating ${contentType} for "${topic}"`);

    switch (contentType) {
      case 'ROADMAP':
        return this.generatorService.generateRoadmap(userId, topic);
      case 'COURSE':
        return this.generatorService.generateCourse(userId, topic);
      case 'GUIDE':
        return this.generatorService.generateGuide(userId, topic);
      case 'QUIZ':
        return this.generatorService.generateQuiz(
          userId,
          topic,
          questionCount || 10,
        );
      default:
        throw new Error(`Unknown content type: ${contentType}`);
    }
  }

  /**
   * Generate lesson body content on demand.
   */
  async generateLessonContent(
    userId: string,
    contentId: string,
    moduleId: string,
    lessonId: string,
  ) {
    return this.generatorService.generateLessonContent(
      userId,
      contentId,
      moduleId,
      lessonId,
    );
  }

  /**
   * Get chat stream for a content item
   */
  async getChatStream(
    userId: string,
    contentId: string,
    message: string,
  ): Promise<Observable<MessageEvent>> {
    return this.chatService.streamChat(userId, contentId, message);
  }

  /**
   * Get user's generated content with filters and pagination
   */
  async getUserContent(
    userId: string,
    filters: ContentFilterDto,
  ): Promise<PaginatedResponse<any>> {
    const page = filters.page || 1;
    const limit = Math.min(filters.limit || 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.AIGeneratedContentWhereInput = {
      userId,
    };

    if (filters.contentType) {
      where.contentType = filters.contentType as AIContentType;
    }

    if (filters.search) {
      where.OR = [
        { title: { contains: filters.search, mode: 'insensitive' } },
        { description: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.aIGeneratedContent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          progress: {
            where: { userId },
          },
          _count: {
            select: { chatMessages: true },
          },
        },
      }),
      this.prisma.aIGeneratedContent.count({ where }),
    ]);

    return {
      data: data.map((item) => ({
        ...item,
        progress: item.progress[0] || null,
        chatMessageCount: item._count.chatMessages,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Get community content (public content from all users)
   */
  async getCommunityContent(
    filters: CommunityFilterDto,
    currentUserId?: string,
  ): Promise<PaginatedResponse<any>> {
    const page = filters.page || 1;
    const limit = Math.min(filters.limit || 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.AIGeneratedContentWhereInput = {
      isPublic: true,
    };

    if (filters.excludeOwn && currentUserId) {
      where.userId = { not: currentUserId };
    }

    if (filters.contentType) {
      where.contentType = filters.contentType as AIContentType;
    }

    if (filters.search) {
      where.OR = [
        { title: { contains: filters.search, mode: 'insensitive' } },
        { description: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.aIGeneratedContent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          contentType: true,
          title: true,
          description: true,
          viewCount: true,
          copyCount: true,
          createdAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              avatar: true,
            },
          },
        },
      }),
      this.prisma.aIGeneratedContent.count({ where }),
    ]);

    return {
      data: data.map((item) => ({
        ...item,
        author: {
          name: `${item.user.firstName} ${item.user.lastName.charAt(0)}.`,
          avatar: item.user.avatar,
        },
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Get detailed content by ID
   */
  async getContentDetail(userId: string, contentId: string) {
    const content = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
      include: {
        progress: {
          where: { userId },
        },
        _count: {
          select: { chatMessages: true },
        },
      },
    });

    if (!content) {
      throw new NotFoundException('Content not found');
    }

    // Verify access
    if (content.userId !== userId && !content.isPublic) {
      throw new NotFoundException('Content not found');
    }

    return {
      ...content,
      progress: content.progress[0] || null,
      chatMessageCount: content._count.chatMessages,
    };
  }

  /**
   * Update progress on generated content
   */
  async updateProgress(
    userId: string,
    contentId: string,
    dto: UpdateProgressDto,
  ) {
    // Verify content exists and user has access
    const content = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
    });

    if (!content) {
      throw new NotFoundException('Content not found');
    }

    if (content.userId !== userId && !content.isPublic) {
      throw new ForbiddenException('Access denied');
    }

    return this.prisma.aIContentProgress.upsert({
      where: {
        userId_contentId: {
          userId,
          contentId,
        },
      },
      update: {
        completionPercentage: dto.completionPercentage,
        completedSections: dto.completedSections || [],
      },
      create: {
        userId,
        contentId,
        completionPercentage: dto.completionPercentage,
        completedSections: dto.completedSections || [],
      },
    });
  }

  /**
   * Toggle public visibility of content
   */
  async togglePublic(userId: string, contentId: string) {
    const content = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
    });

    if (!content) {
      throw new NotFoundException('Content not found');
    }

    if (content.userId !== userId) {
      throw new ForbiddenException('You can only modify your own content');
    }

    return this.prisma.aIGeneratedContent.update({
      where: { id: contentId },
      data: {
        isPublic: !content.isPublic,
      },
    });
  }

  /**
   * Delete generated content
   */
  async deleteContent(userId: string, contentId: string): Promise<void> {
    const content = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
    });

    if (!content) {
      throw new NotFoundException('Content not found');
    }

    if (content.userId !== userId) {
      throw new ForbiddenException('You can only delete your own content');
    }

    await this.prisma.aIGeneratedContent.delete({
      where: { id: contentId },
    });

    this.logger.log(`User ${userId} deleted content ${contentId}`);
  }

  /**
   * Copy community content to user's collection
   */
  async copyContent(userId: string, sourceContentId: string) {
    const sourceContent = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: sourceContentId },
    });

    if (!sourceContent) {
      throw new NotFoundException('Content not found');
    }

    if (!sourceContent.isPublic) {
      throw new ForbiddenException('Content is not public');
    }

    // Create new content for current user
    const newContent = await this.prisma.aIGeneratedContent.create({
      data: {
        userId,
        contentType: sourceContent.contentType,
        title: sourceContent.title,
        description: sourceContent.description,
        content: sourceContent.content as any, // Prisma JsonValue compatibility
        isPublic: false, // New copy is private by default
      },
    });

    // Increment copy count on source
    await this.prisma.aIGeneratedContent.update({
      where: { id: sourceContentId },
      data: {
        copyCount: { increment: 1 },
      },
    });

    this.logger.log(
      `User ${userId} copied content ${sourceContentId} to ${newContent.id}`,
    );

    return newContent;
  }

  /**
   * Get usage statistics for user
   */
  async getUsageStats(userId: string): Promise<UsageStatsDto> {
    return this.usageService.getUsageStats(userId);
  }
}
