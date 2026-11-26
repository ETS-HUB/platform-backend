import {
  Injectable,
  Logger,
  InternalServerErrorException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { OpenAIProvider } from './openai.provider';
import { AiContentFilterService } from './ai-content-filter.service';
import { AiCostService } from './ai-cost.service';
import { AiUsageService } from './ai-usage.service';
import {
  RoadmapLayoutTransformer,
  RoadmapAIContent,
} from './roadmap-layout-transformer.service';
import { RoadmapLinker } from './roadmap-linker.service';
import { AIContentType } from '@prisma/client';

// ============ Prompt Templates ============

const CONTENT_PROMPTS = {
  ROADMAP: (topic: string) =>
    `Create a comprehensive, strictly topic-specific learning roadmap. Use clear, accurate technical terminology.

Cover all directly relevant concepts, components, principles, structures, processes, methods, variations, and applications. Organize them into logical hierarchies with SHORT, CONCISE node labels (2-4 words max — single concept names, not descriptions).

Good subtopic labels: "Scrum Framework", "Sprint Planning", "Kanban Boards", "Backlog Grooming"
Bad subtopic labels: "Interview methodology & best practices", "Assumption mapping & testing strategies"

Strict scope: every topic and subtopic must relate directly and specifically to the entered topic. Exclude broad associations, general IT concepts, unrelated technologies, and repetitive content. A smaller, focused roadmap is preferable to an extensive but loosely related one.

Assign "personal" to the most recommended/standard path; "alternative" to optional or alternative choices. Distribute subtopics across both left and right sides.

Topic: ${topic}

Return ONLY a JSON object (no markdown, no code blocks) matching this EXACT schema:
{
  "title": "Concise roadmap title",
  "description": "One sentence overview",
  "keywords": ["keyword1", "keyword2", "keyword3", "keyword4"],
  "relatedTopics": ["Adjacent Topic 1", "Adjacent Topic 2", "Adjacent Topic 3", "Adjacent Topic 4"],
  "topics": [
    {
      "id": "topic-1",
      "title": "Topic Title (2-5 words)",
      "section": "Section group name (omit if not needed)",
      "subtopics": [
        { "id": "subtopic-1-1", "label": "Short Label", "legend": "personal", "side": "right" },
        { "id": "subtopic-1-2", "label": "Short Label", "legend": "alternative", "side": "left" }
      ]
    }
  ]
}

Rules:
- Include 12-18 topics covering all major milestones in sequential order
- Each topic must have 4-7 subtopics — SHORT labels only (2-4 words)
- legend: "personal" = recommended/standard, "alternative" = optional choice
- side: "left" or "right" — distribute evenly across both sides
- relatedTopics: 3-5 adjacent topics a learner should explore after this one
- Do NOT include any explanation outside the JSON`,

  COURSE: (topic: string) =>
    `Generate a course curriculum outline for "${topic}".

Return ONLY a JSON object (no markdown, no code blocks) matching this schema:
{
  "keyword": "single lowercase keyword",
  "title": "Course Title",
  "about": "2-3 sentence description of what this course covers and who it is for",
  "description": "One sentence overview",
  "coversList": ["Topic 1", "Topic 2", "Topic 3", "Topic 4", "Topic 5"],
  "difficulty": "Beginner",
  "prerequisites": "Comma-separated prerequisite skills, or empty string",
  "category": "one of: web, mobile, backend, security, data, devops, design, product, business, marketing, finance, leadership, fundamentals, other",
  "learningOutcomes": ["Outcome 1", "Outcome 2", "Outcome 3"],
  "modules": [
    {
      "id": "module-1",
      "title": "Module Title",
      "description": "One sentence module overview",
      "lessons": [
        {
          "id": "lesson-1-1",
          "title": "Lesson Title",
          "description": "One sentence — what this lesson teaches",
          "concepts": ["concept 1", "concept 2", "concept 3"],
          "duration": "20 minutes"
        }
      ],
      "project": "Brief module project description"
    }
  ]
}

Rules:
- difficulty must be exactly: Beginner, Intermediate, or Advanced
- Include 5-8 modules with clear progression
- Each module must have 3-6 lessons
- Lessons contain only title, description, concepts and duration — NOT full lesson body content (that is generated separately on demand)
- coversList must have 5-7 items
- Do NOT include any explanation outside the JSON`,

  GUIDE: (topic: string) =>
    `Generate a comprehensive reference guide for "${topic}".

Return ONLY a JSON object (no markdown, no code blocks) matching this schema:
{
  "keyword": "single lowercase keyword",
  "title": "Guide Title",
  "about": "2-3 sentence description of what this guide covers and who it is for",
  "introduction": "One paragraph introduction to the topic",
  "difficulty": "Beginner",
  "prerequisites": "Comma-separated prerequisite knowledge, or empty string if none",
  "category": "one of: web, mobile, backend, security, data, devops, design, product, business, marketing, finance, leadership, fundamentals, other",
  "sections": [
    {
      "id": "section-1",
      "title": "Section Title",
      "content": "Detailed markdown explanation of this section",
      "examples": [
        {
          "title": "Example Title",
          "description": "What this demonstrates",
          "code": "code snippet if applicable, empty string if not"
        }
      ],
      "bestPractices": ["Best practice tip 1", "tip 2"],
      "commonPitfalls": ["Common mistake 1", "Common mistake 2"]
    }
  ],
  "resources": ["Resource title and URL or description 1", "resource 2"]
}

Rules:
- Include 4-8 sections covering the topic comprehensively
- difficulty must be exactly one of: Beginner, Intermediate, Advanced
- Each section must have at least one example
- bestPractices and commonPitfalls should have 2-4 items each
- Do NOT include any explanation outside the JSON`,

  QUIZ: (topic: string, questionCount: number) =>
    `Generate ${questionCount} quiz questions for "${topic}".

Return ONLY a JSON object (no markdown, no code blocks) matching this schema:
{
  "questions": [
    {
      "id": "q1",
      "text": "Question text?",
      "codeBlock": {
        "language": "javascript",
        "code": "// code to analyze (only include when the question requires reading code)"
      },
      "options": [
        { "id": "a", "text": "Option A" },
        { "id": "b", "text": "Option B" },
        { "id": "c", "text": "Option C" },
        { "id": "d", "text": "Option D" }
      ],
      "correctAnswer": "a",
      "explanation": "Detailed explanation",
      "difficulty": "MEDIUM"
    }
  ]
}

Rules:
- difficulty must be EASY, MEDIUM, or HARD
- Include at least 30% code-based questions where codeBlock is relevant
- codeBlock is optional — omit it for conceptual questions
- Do NOT include any explanation outside the JSON`,
};

// ============ Service ============

@Injectable()
export class AiGeneratorService {
  private readonly logger = new Logger(AiGeneratorService.name);

  constructor(
    private prisma: PrismaService,
    private openAIProvider: OpenAIProvider,
    private contentFilterService: AiContentFilterService,
    private costService: AiCostService,
    private usageService: AiUsageService,
    private roadmapLayoutTransformer: RoadmapLayoutTransformer,
    private roadmapLinker: RoadmapLinker,
    private configService: ConfigService,
  ) {}

  async generateRoadmap(userId: string, topic: string) {
    return this.generateContent(userId, 'ROADMAP', topic);
  }

  async generateCourse(userId: string, topic: string) {
    return this.generateContent(userId, 'COURSE', topic);
  }

  async generateGuide(userId: string, topic: string) {
    return this.generateContent(userId, 'GUIDE', topic);
  }

  async generateQuiz(
    userId: string,
    topic: string,
    questionCount: number = 10,
  ) {
    return this.generateContent(userId, 'QUIZ', topic, questionCount);
  }

  /**
   * Generate full lesson body content on demand (lazy generation).
   * FREE users: 3 lessons per course. PREMIUM: unlimited.
   * Result is cached back into the content JSON to avoid regeneration.
   */
  async generateLessonContent(
    userId: string,
    contentId: string,
    moduleId: string,
    lessonId: string,
  ) {
    // 1. Load the content
    const aiContent = await this.prisma.aIGeneratedContent.findUnique({
      where: { id: contentId },
    });
    if (!aiContent) throw new NotFoundException('Content not found');
    if (aiContent.userId !== userId && !aiContent.isPublic) {
      throw new NotFoundException('Content not found');
    }
    if (aiContent.contentType !== 'COURSE') {
      throw new BadRequestException(
        'Lesson generation is only available for courses',
      );
    }

    const courseContent = aiContent.content as any;

    // 2. Find the module and lesson
    const module = courseContent.modules?.find((m: any) => m.id === moduleId);
    if (!module) throw new NotFoundException(`Module '${moduleId}' not found`);

    const lesson = module.lessons?.find((l: any) => l.id === lessonId);
    if (!lesson) throw new NotFoundException(`Lesson '${lessonId}' not found`);

    // 3. If already generated (cached), return immediately
    if (lesson.body) {
      return { lesson, cached: true };
    }

    // 4. Check lesson limit for FREE users
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { accountTier: true },
    });
    const tier =
      profile?.accountTier?.toUpperCase() === 'PREMIUM' ? 'PREMIUM' : 'FREE';

    if (tier === 'FREE') {
      const FREE_LESSON_LIMIT = 3;
      const generatedCount =
        courseContent.modules?.reduce(
          (total: number, m: any) =>
            total + (m.lessons?.filter((l: any) => l.body)?.length || 0),
          0,
        ) || 0;

      if (generatedCount >= FREE_LESSON_LIMIT) {
        throw new ForbiddenException({
          message:
            'Free plan includes 3 lesson previews. Upgrade to PREMIUM for unlimited access.',
          code: 'LESSON_LIMIT_REACHED',
          generatedCount,
          limit: FREE_LESSON_LIMIT,
          upgradePath: '/settings/upgrade',
        });
      }
    }

    // 5. Generate lesson body content
    const model = this.getConfiguredModel();
    this.logger.log(
      `Generating lesson body: "${module.title}" > "${lesson.title}"`,
    );

    const prompt = `Generate detailed lesson content for this course lesson.

Course: "${courseContent.title}"
Module: "${module.title}" — ${module.description}
Lesson: "${lesson.title}"
Description: ${lesson.description}
Key concepts: ${lesson.concepts?.join(', ') || 'as appropriate'}

Return ONLY a JSON object matching this schema:
{
  "objectives": ["Objective 1", "Objective 2"],
  "explanation": "Markdown explanation — 150 to 250 words. Use ## headings and **bold** for key terms.",
  "keyPoints": ["Key takeaway 1", "Key takeaway 2", "Key takeaway 3"],
  "codeExample": {
    "language": "javascript",
    "code": "// Short runnable example (10-20 lines max)",
    "explanation": "What this code demonstrates in 1-2 sentences"
  },
  "summary": "1-2 sentence recap of what was covered",
  "nextSteps": "One sentence on what to focus on next"
}

Rules:
- explanation must be 150-250 words maximum — concise, no repetition
- Include codeExample only for lessons involving programming or scripting
- Do NOT include codeExercise — keep the response small
- Do NOT include any explanation outside the JSON`;

    const response = await this.openAIProvider.completion({
      messages: [
        {
          role: 'system',
          content:
            'You are an expert course instructor. Generate concise, accurate lesson content in JSON format. Return only valid JSON.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.7,
      maxTokens: 2000,
    });

    // 6. Parse the response
    let lessonBody: any;
    try {
      let json = response.content.trim();
      if (json.startsWith('```json'))
        json = json.replace(/```json\n?/g, '').replace(/```\n?$/g, '');
      else if (json.startsWith('```'))
        json = json.replace(/```\n?/g, '').replace(/```\n?$/g, '');
      lessonBody = JSON.parse(json);
    } catch {
      throw new InternalServerErrorException(
        'Generated lesson content was not in valid format',
      );
    }

    // 7. Cache back into the course content JSON
    lesson.body = lessonBody;
    await this.prisma.aIGeneratedContent.update({
      where: { id: contentId },
      data: { content: courseContent },
    });

    // 8. Track cost asynchronously
    this.costService
      .trackCost({
        userId,
        operationType: 'GENERATION',
        model,
        promptTokens: response.promptTokens,
        completionTokens: response.completionTokens,
      })
      .catch((err) => this.logger.error('Failed to track lesson cost:', err));

    this.logger.log(
      `Lesson body generated and cached for ${contentId}/${moduleId}/${lessonId}`,
    );
    return { lesson, cached: false };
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
   * Core content generation logic.
   */
  private async generateContent(
    userId: string,
    contentType: keyof typeof CONTENT_PROMPTS,
    topic: string,
    questionCount?: number,
  ) {
    const startTime = Date.now();

    // 1. Filter content
    await this.contentFilterService.filterGenerationRequest(userId, topic);

    // 2. Build prompt
    const prompt = this.buildPrompt(contentType, topic, questionCount);

    // 3. Determine token limit for this user/operation
    const maxTokens = await this.getMaxTokensForGeneration(userId, contentType);

    this.logger.log(
      `Generating ${contentType} for topic: "${topic}" (maxTokens: ${maxTokens})`,
    );

    try {
      const response = await this.openAIProvider.completion({
        messages: [
          {
            role: 'system',
            content:
              contentType === 'ROADMAP'
                ? 'You are an expert curriculum designer. Generate precise, well-scoped roadmaps with SHORT, ATOMIC subtopic labels (2-4 words max — like "Sprint Planning", "Kanban Boards", not "Interview methodology & best practices"). Return ONLY valid JSON — no markdown, no code blocks, no explanations outside the JSON.'
                : 'You are an expert educational content creator. Generate high-quality, accurate learning materials in JSON format. Return ONLY valid JSON — no markdown, no code blocks, no explanations outside the JSON.',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.7,
        maxTokens,
      });

      // 4. Parse JSON
      let parsedContent: any;
      try {
        let jsonString = response.content.trim();
        if (jsonString.startsWith('```json')) {
          jsonString = jsonString
            .replace(/```json\n?/g, '')
            .replace(/```\n?$/g, '');
        } else if (jsonString.startsWith('```')) {
          jsonString = jsonString
            .replace(/```\n?/g, '')
            .replace(/```\n?$/g, '');
        }
        parsedContent = JSON.parse(jsonString);
      } catch (parseError) {
        this.logger.error(
          'Failed to parse generated content as JSON:',
          parseError,
        );
        throw new InternalServerErrorException(
          'Generated content was not in valid format',
        );
      }

      // 5. Validate
      this.validateGeneratedContent(parsedContent, contentType);

      // 6. For ROADMAP: two-phase transformation
      let finalContent = parsedContent;
      if (contentType === 'ROADMAP') {
        finalContent = await this.transformRoadmap(
          parsedContent as RoadmapAIContent,
        );
      }

      // 7. Extract metadata
      const { title, description } = this.extractMetadata(
        parsedContent,
        contentType,
        topic,
      );

      // 8. Store in database
      const content = await this.prisma.aIGeneratedContent.create({
        data: {
          userId,
          contentType: contentType as AIContentType,
          title,
          description,
          content: finalContent,
          isPublic: false,
        },
      });

      // 9. Track cost (async, non-blocking)
      this.costService
        .trackCost({
          userId,
          operationType: 'GENERATION',
          model: this.getConfiguredModel(),
          promptTokens: response.promptTokens,
          completionTokens: response.completionTokens,
        })
        .catch((err) => this.logger.error('Failed to track cost:', err));

      const duration = Date.now() - startTime;
      this.logger.log(
        `Successfully generated ${contentType} (${content.id}) in ${duration}ms, tokens: ${response.totalTokens}`,
      );

      return content;
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(
        `Failed to generate ${contentType} after ${duration}ms:`,
        error,
      );
      throw error;
    }
  }

  /**
   * Two-phase roadmap: transform AI content to React Flow format, then append related roadmaps.
   */
  private async transformRoadmap(aiContent: RoadmapAIContent): Promise<any> {
    // Phase 1: layout transform
    const reactFlowRoadmap = this.roadmapLayoutTransformer.transform(aiContent);

    // Compute bottom Y for placing related nodes
    const topicNodes = reactFlowRoadmap.nodes.filter((n) => n.type === 'topic');
    const lastTopicY =
      topicNodes.length > 0
        ? Math.max(...topicNodes.map((n) => n.position.y))
        : 500;
    const startY = lastTopicY + 300;

    // Phase 2: related roadmap linking — merge DB results with AI suggestions
    const related = await this.roadmapLinker.findRelatedRoadmaps(
      aiContent.keywords,
      undefined,
      aiContent.relatedTopics,
    );
    const relatedNodes = this.roadmapLinker.createRelatedNodes(related, startY);

    return {
      // Store both the AI content (for chat context) and the React Flow layout
      aiContent,
      nodes: [...reactFlowRoadmap.nodes, ...relatedNodes.nodes],
      edges: [...reactFlowRoadmap.edges, ...relatedNodes.edges],
    };
  }

  private buildPrompt(
    contentType: keyof typeof CONTENT_PROMPTS,
    topic: string,
    questionCount?: number,
  ): string {
    if (contentType === 'QUIZ') {
      return CONTENT_PROMPTS.QUIZ(topic, questionCount || 10);
    }
    const promptFn = CONTENT_PROMPTS[contentType] as (topic: string) => string;
    return promptFn(topic);
  }

  private async getMaxTokensForGeneration(
    userId: string,
    contentType: keyof typeof CONTENT_PROMPTS,
  ): Promise<number> {
    // Roadmap and course have higher token needs
    if (contentType === 'ROADMAP') {
      return parseInt(
        this.configService.get<string>('AI_ROADMAP_MAX_TOKENS', '8000'),
        10,
      );
    }
    if (contentType === 'COURSE') {
      return parseInt(
        this.configService.get<string>('AI_COURSE_MAX_TOKENS', '8000'),
        10,
      );
    }
    if (contentType === 'GUIDE') {
      return parseInt(
        this.configService.get<string>('AI_GUIDE_MAX_TOKENS', '3000'),
        10,
      );
    }
    if (contentType === 'QUIZ') {
      return parseInt(
        this.configService.get<string>('AI_QUIZ_MAX_TOKENS', '3000'),
        10,
      );
    }
    // Fallback to tier-based cap
    return this.usageService.getTokenCap(userId, 'GENERATION');
  }

  private validateGeneratedContent(content: any, contentType: string): void {
    if (!content || typeof content !== 'object') {
      throw new InternalServerErrorException(
        'Generated content is not a valid object',
      );
    }

    switch (contentType) {
      case 'ROADMAP':
        if (!Array.isArray(content.topics) || content.topics.length === 0) {
          throw new InternalServerErrorException(
            'Roadmap must have topics array',
          );
        }
        break;

      case 'COURSE':
        if (!Array.isArray(content.modules) || content.modules.length === 0) {
          throw new InternalServerErrorException(
            'Course must have modules array',
          );
        }
        // Validate code samples if present
        for (const mod of content.modules) {
          for (const lesson of mod.lessons || []) {
            if (lesson.codeExample) {
              if (
                !lesson.codeExample.language ||
                !lesson.codeExample.code ||
                !lesson.codeExample.explanation
              ) {
                throw new InternalServerErrorException(
                  'Course codeExample must have language, code, and explanation',
                );
              }
            }
            if (lesson.codeExercise) {
              if (
                !lesson.codeExercise.starterCode ||
                !lesson.codeExercise.solution ||
                !lesson.codeExercise.instructions
              ) {
                throw new InternalServerErrorException(
                  'Course codeExercise must have starterCode, solution, and instructions',
                );
              }
            }
          }
        }
        break;

      case 'GUIDE':
        if (!Array.isArray(content.sections) || content.sections.length === 0) {
          throw new InternalServerErrorException(
            'Guide must have sections array',
          );
        }
        break;

      case 'QUIZ':
        if (
          !Array.isArray(content.questions) ||
          content.questions.length === 0
        ) {
          throw new InternalServerErrorException(
            'Quiz must have questions array',
          );
        }
        // Validate code blocks if present
        for (const q of content.questions) {
          if (q.codeBlock) {
            if (!q.codeBlock.language || !q.codeBlock.code) {
              throw new InternalServerErrorException(
                'Quiz codeBlock must have language and code',
              );
            }
          }
        }
        break;
    }
  }

  private extractMetadata(
    content: any,
    contentType: string,
    topic: string,
  ): { title: string; description: string } {
    const title = content.title || `${contentType}: ${topic}`;
    let description = '';

    switch (contentType) {
      case 'ROADMAP':
        description = content.description || `A learning roadmap for ${topic}`;
        break;
      case 'COURSE':
        // Use 'about' (new) with fallback to 'description' (legacy)
        description =
          content.about ||
          content.description ||
          `A comprehensive course with ${content.modules?.length || 0} modules`;
        // Inject computed counts into the content object so they're stored
        if (content.modules) {
          content.modulesCount = content.modules.length;
          content.lessonsCount = content.modules.reduce(
            (sum: number, m: any) => sum + (m.lessons?.length || 0),
            0,
          );
          // Add empty tracking arrays if not present
          if (!content.done) content.done = [];
          if (!content.forkCount) content.forkCount = 0;
          if (!content.forkedFromSlug) content.forkedFromSlug = '';
          if (!content.isFeatured) content.isFeatured = false;
          if (!content.viewCount) content.viewCount = 0;
        }
        break;
      case 'GUIDE':
        description =
          content.about ||
          content.introduction ||
          `A reference guide with ${content.sections?.length || 0} sections`;
        break;
      case 'QUIZ':
        description = `A quiz with ${content.questions?.length || 0} questions`;
        break;
    }

    return { title, description };
  }
}
