import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Res,
  BadRequestException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AiService } from './ai.service';
import { AiUsageService } from './ai-usage.service';
import { AiChatService } from './ai-chat.service';
import { JwtAuthGuard } from '../common/guards';
import { CurrentUser } from '../common/decorators';
import {
  GenerateContentDto,
  ChatMessageDto,
  GeneralChatDto,
  GenerateLessonDto,
  UpdateProgressDto,
  ContentFilterDto,
  CommunityFilterDto,
} from './dto';

@ApiTags('AI Study Buddy')
@ApiBearerAuth()
@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private aiService: AiService,
    private aiUsageService: AiUsageService,
    private aiChatService: AiChatService,
  ) {}

  // ========== Content Generation ==========

  @Post('generate')
  @ApiOperation({ summary: 'Generate AI learning content' })
  @ApiResponse({ status: 201, description: 'Content generated successfully' })
  @ApiResponse({
    status: 429,
    description: 'Monthly generation limit exceeded',
  })
  async generate(
    @CurrentUser('id') userId: string,
    @Body() dto: GenerateContentDto,
  ) {
    // Normalize field aliases: type → contentType, prompt → topic
    const contentType = (dto.contentType ?? dto.type?.toUpperCase()) as
      'ROADMAP' | 'COURSE' | 'GUIDE' | 'QUIZ';

    const topic = dto.topic ?? dto.prompt;

    if (
      !contentType ||
      !['ROADMAP', 'COURSE', 'GUIDE', 'QUIZ'].includes(contentType)
    ) {
      throw new BadRequestException(
        'contentType must be one of ROADMAP, COURSE, GUIDE, QUIZ',
      );
    }
    if (!topic || topic.length < 3) {
      throw new BadRequestException(
        'topic/prompt is required and must be at least 3 characters',
      );
    }

    const normalizedDto = { ...dto, contentType, topic };

    // Atomic check-and-increment (rate limit + daily limit + monthly limit)
    await this.aiUsageService.checkAndIncrementGeneration(userId);

    // Generate content
    return this.aiService.generateContent(userId, normalizedDto as any);
  }

  // ========== User Content Management ==========

  @Get('my-learning')
  @ApiOperation({ summary: "Get user's generated content" })
  @ApiResponse({
    status: 200,
    description: 'Content list retrieved successfully',
  })
  async getMyLearning(
    @CurrentUser('id') userId: string,
    @Query() filters: ContentFilterDto,
  ) {
    return this.aiService.getUserContent(userId, filters);
  }

  @Get('content/:id')
  @ApiOperation({ summary: 'Get detailed content by ID' })
  @ApiResponse({ status: 200, description: 'Content retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Content not found' })
  async getContentDetail(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
  ) {
    return this.aiService.getContentDetail(userId, contentId);
  }

  @Patch('content/:id/progress')
  @ApiOperation({ summary: 'Update progress on generated content' })
  @ApiResponse({ status: 200, description: 'Progress updated successfully' })
  async updateProgress(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
    @Body() dto: UpdateProgressDto,
  ) {
    return this.aiService.updateProgress(userId, contentId, dto);
  }

  @Post('content/:id/lesson')
  @ApiOperation({
    summary: 'Generate lesson body content on demand (lazy generation)',
  })
  @ApiResponse({
    status: 200,
    description: 'Lesson content generated or returned from cache',
  })
  @ApiResponse({
    status: 403,
    description: 'Free plan lesson limit reached — upgrade required',
  })
  async generateLesson(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
    @Body() dto: GenerateLessonDto,
  ) {
    return this.aiService.generateLessonContent(
      userId,
      contentId,
      dto.moduleId,
      dto.lessonId,
    );
  }

  @Post('content/:id/share')
  @ApiOperation({ summary: 'Toggle public visibility of content' })
  @ApiResponse({ status: 200, description: 'Visibility updated successfully' })
  async toggleShare(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
  ) {
    return this.aiService.togglePublic(userId, contentId);
  }

  @Delete('content/:id')
  @ApiOperation({ summary: 'Delete generated content' })
  @ApiResponse({ status: 200, description: 'Content deleted successfully' })
  async deleteContent(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
  ) {
    await this.aiService.deleteContent(userId, contentId);
    return { message: 'Content deleted successfully' };
  }

  @Post('content/:id/copy')
  @ApiOperation({ summary: 'Copy community content to your collection' })
  @ApiResponse({ status: 201, description: 'Content copied successfully' })
  async copyContent(
    @CurrentUser('id') userId: string,
    @Param('id') contentId: string,
  ) {
    return this.aiService.copyContent(userId, contentId);
  }

  // ========== Community Content ==========

  @Get('community')
  @ApiOperation({ summary: 'Get public community content' })
  @ApiResponse({
    status: 200,
    description: 'Community content retrieved successfully',
  })
  async getCommunity(
    @CurrentUser('id') userId: string,
    @Query() filters: CommunityFilterDto,
  ) {
    return this.aiService.getCommunityContent(filters, userId);
  }

  // ========== Chat / AI Tutor ==========

  @Post('chat/general')
  @ApiOperation({ summary: 'General AI chat without specific content context' })
  @ApiResponse({ status: 200, description: 'Chat stream initiated' })
  @ApiResponse({ status: 429, description: 'Monthly chat limit exceeded' })
  async streamGeneralChat(
    @CurrentUser('id') userId: string,
    @Body() dto: GeneralChatDto,
    @Res() res: Response,
  ): Promise<void> {
    // Atomic check-and-increment (rate limit + daily limit + monthly limit)
    await this.aiUsageService.checkAndIncrementChat(userId);

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    // Get stream
    const stream = await this.aiChatService.streamGeneralChat(
      userId,
      dto.message,
    );

    // Subscribe to stream and write to response
    stream.subscribe({
      next: (event) => {
        res.write(`data: ${event.data}\n\n`);
      },
      error: (error) => {
        res.write(
          `data: ${JSON.stringify({ error: 'Stream error', code: 'STREAM_ERROR' })}\n\n`,
        );
        res.end();
      },
      complete: () => {
        res.end();
      },
    });

    // Handle client disconnect
    res.on('close', () => {
      res.end();
    });
  }

  @Post('chat')
  @ApiOperation({
    summary: 'Stream chat response from AI tutor about specific content',
  })
  @ApiResponse({ status: 200, description: 'Chat stream initiated' })
  @ApiResponse({ status: 429, description: 'Monthly chat limit exceeded' })
  async streamChat(
    @CurrentUser('id') userId: string,
    @Body() dto: ChatMessageDto,
    @Res() res: Response,
  ): Promise<void> {
    // Atomic check-and-increment (rate limit + daily limit + monthly limit)
    await this.aiUsageService.checkAndIncrementChat(userId);

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable buffering for nginx

    // Get stream
    const stream = await this.aiService.getChatStream(
      userId,
      dto.contentId,
      dto.message,
    );

    // Subscribe to stream and write to response
    stream.subscribe({
      next: (event) => {
        res.write(`data: ${event.data}\n\n`);
      },
      error: (error) => {
        res.write(
          `data: ${JSON.stringify({ error: 'Stream error', code: 'STREAM_ERROR' })}\n\n`,
        );
        res.end();
      },
      complete: () => {
        res.end();
      },
    });

    // Handle client disconnect
    res.on('close', () => {
      res.end();
    });
  }

  @Get('chat/:contentId/history')
  @ApiOperation({ summary: 'Get chat history for a content item' })
  @ApiResponse({
    status: 200,
    description: 'Chat history retrieved successfully',
  })
  async getChatHistory(
    @CurrentUser('id') userId: string,
    @Param('contentId') contentId: string,
    @Query('limit') limit?: number,
  ) {
    return this.aiChatService.getChatHistory(contentId, userId, limit);
  }

  // ========== Usage Statistics ==========

  @Get('usage')
  @ApiOperation({ summary: 'Get current usage statistics' })
  @ApiResponse({
    status: 200,
    description: 'Usage statistics retrieved successfully',
  })
  async getUsage(@CurrentUser('id') userId: string) {
    return this.aiService.getUsageStats(userId);
  }
}
