import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProjectStatus,
  ProjectSubmissionStatus,
  VoteType,
  Prisma,
} from '@prisma/client';
import {
  CreateProjectDto,
  UpdateProjectDto,
  SubmitProjectDto,
  ProjectFilterDto,
  AdminFilterDto,
} from './dto';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ============ Private Helpers ============

  private async resolveRoadmap(identifier: string) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: UUID_REGEX.test(identifier)
        ? { id: identifier }
        : { slug: identifier },
    });
    if (!roadmap)
      throw new NotFoundException(`Roadmap '${identifier}' not found`);
    return roadmap;
  }

  private paginate(page: number, limit: number) {
    return { skip: (page - 1) * limit, take: limit };
  }

  private paginatedResponse<T>(
    data: T[],
    total: number,
    page: number,
    limit: number,
  ) {
    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // ============ Admin Methods ============

  async createProject(dto: CreateProjectDto) {
    const roadmap = await this.resolveRoadmap(dto.roadmapId);

    return this.prisma.roadmapProject.create({
      data: {
        roadmapId: roadmap.id,
        title: dto.title,
        description: dto.description,
        requirements: dto.requirements,
        submissionSteps: dto.submissionSteps,
        projectType: dto.projectType,
        difficulty: dto.difficulty,
        status: 'DRAFT',
      },
    });
  }

  async updateProject(id: string, dto: UpdateProjectDto) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id },
    });
    if (!project) throw new NotFoundException('Project not found');

    let roadmapId = project.roadmapId;
    if (dto.roadmapId) {
      const roadmap = await this.resolveRoadmap(dto.roadmapId);
      roadmapId = roadmap.id;
    }

    return this.prisma.roadmapProject.update({
      where: { id },
      data: {
        ...(dto.title && { title: dto.title }),
        ...(dto.description && { description: dto.description }),
        ...(dto.requirements && { requirements: dto.requirements }),
        ...(dto.submissionSteps && { submissionSteps: dto.submissionSteps }),
        ...(dto.projectType && { projectType: dto.projectType }),
        ...(dto.difficulty && { difficulty: dto.difficulty }),
        roadmapId,
      },
    });
  }

  async publishProject(id: string) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id },
    });
    if (!project) throw new NotFoundException('Project not found');
    return this.prisma.roadmapProject.update({
      where: { id },
      data: { status: ProjectStatus.PUBLISHED },
    });
  }

  async archiveProject(id: string) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id },
    });
    if (!project) throw new NotFoundException('Project not found');
    return this.prisma.roadmapProject.update({
      where: { id },
      data: { status: ProjectStatus.ARCHIVED },
    });
  }

  async deleteProject(id: string) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id },
    });
    if (!project) throw new NotFoundException('Project not found');
    await this.prisma.roadmapProject.delete({ where: { id } });
  }

  async listAllProjects(filters: AdminFilterDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;

    const where: Prisma.RoadmapProjectWhereInput = {};
    if (filters.roadmapId) where.roadmapId = filters.roadmapId;
    if (filters.status) where.status = filters.status;
    if (filters.difficulty) where.difficulty = filters.difficulty;
    if (filters.projectType) where.projectType = filters.projectType;

    const [data, total] = await Promise.all([
      this.prisma.roadmapProject.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          roadmap: { select: { slug: true, title: true } },
          _count: { select: { userProjects: true } },
        },
        ...this.paginate(page, limit),
      }),
      this.prisma.roadmapProject.count({ where }),
    ]);

    return this.paginatedResponse(data, total, page, limit);
  }

  // ============ Student Methods ============

  async listPublishedProjects(userId: string, filters: ProjectFilterDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;

    const where: Prisma.RoadmapProjectWhereInput = {
      status: ProjectStatus.PUBLISHED,
    };
    if (filters.roadmapId) where.roadmapId = filters.roadmapId;
    if (filters.difficulty) where.difficulty = filters.difficulty;
    if (filters.projectType) where.projectType = filters.projectType;

    const [projects, total] = await Promise.all([
      this.prisma.roadmapProject.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: { roadmap: { select: { slug: true, title: true } } },
        ...this.paginate(page, limit),
      }),
      this.prisma.roadmapProject.count({ where }),
    ]);

    // Attach each user's own attempt
    const userProjects = await this.prisma.userProject.findMany({
      where: {
        userId,
        projectId: { in: projects.map((p) => p.id) },
      },
    });
    const attemptMap = new Map(userProjects.map((up) => [up.projectId, up]));

    const data = projects.map((p) => ({
      ...p,
      userProject: attemptMap.get(p.id) ?? null,
    }));

    return this.paginatedResponse(data, total, page, limit);
  }

  async getProjectDetail(id: string, userId: string) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id },
      include: { roadmap: { select: { slug: true, title: true } } },
    });
    if (!project || project.status !== ProjectStatus.PUBLISHED) {
      throw new NotFoundException('Project not found');
    }

    const userProject = await this.prisma.userProject.findUnique({
      where: { userId_projectId: { userId, projectId: id } },
    });

    return { ...project, userProject: userProject ?? null };
  }

  async startProject(projectId: string, userId: string) {
    const project = await this.prisma.roadmapProject.findUnique({
      where: { id: projectId },
    });
    if (!project) throw new NotFoundException('Project not found');
    if (project.status !== ProjectStatus.PUBLISHED)
      throw new NotFoundException('Project not found');

    // Idempotent — return existing if already started
    return this.prisma.userProject.upsert({
      where: { userId_projectId: { userId, projectId } },
      update: {},
      create: {
        userId,
        projectId,
        status: ProjectSubmissionStatus.STARTED,
        startedAt: new Date(),
      },
    });
  }

  async submitProject(
    projectId: string,
    userId: string,
    dto: SubmitProjectDto,
  ) {
    const userProject = await this.prisma.userProject.findUnique({
      where: { userId_projectId: { userId, projectId } },
    });
    if (!userProject)
      throw new NotFoundException('You have not started this project');

    return this.prisma.userProject.update({
      where: { userId_projectId: { userId, projectId } },
      data: {
        status: ProjectSubmissionStatus.SUBMITTED,
        solutionUrl: dto.solutionUrl,
        submittedAt: new Date(),
      },
    });
  }

  async getCommunitySubmissions(
    projectId: string,
    userId: string,
    page: number,
    limit: number,
  ) {
    const where: Prisma.UserProjectWhereInput = {
      projectId,
      status: ProjectSubmissionStatus.SUBMITTED,
    };

    const [submissions, total] = await Promise.all([
      this.prisma.userProject.findMany({
        where,
        orderBy: { upvotes: 'desc' },
        include: {
          user: { select: { firstName: true, lastName: true, avatar: true } },
          votes: {
            where: { userId },
            take: 1,
          },
        },
        ...this.paginate(page, limit),
      }),
      this.prisma.userProject.count({ where }),
    ]);

    const data = submissions.map(({ votes, ...sub }) => ({
      ...sub,
      submitter: sub.user,
      myVote: votes[0] ?? null,
    }));

    return this.paginatedResponse(data, total, page, limit);
  }

  // ============ Voting ============

  async vote(userProjectId: string, userId: string, voteType: VoteType) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Check submission exists (before ownership check)
      const userProject = await tx.userProject.findUnique({
        where: { id: userProjectId },
      });
      if (!userProject) throw new NotFoundException('Submission not found');
      if (userProject.status !== ProjectSubmissionStatus.SUBMITTED) {
        throw new BadRequestException('Can only vote on submitted solutions');
      }
      if (userProject.userId === userId) {
        throw new ForbiddenException('Cannot vote on your own submission');
      }

      // 2. Find existing vote
      const existing = await tx.projectVote.findUnique({
        where: { userId_userProjectId: { userId, userProjectId } },
      });

      let updated: { upvotes: number; downvotes: number };

      if (!existing) {
        // Case A: New vote
        await tx.projectVote.create({
          data: { userId, userProjectId, voteType },
        });
        updated = await tx.userProject.update({
          where: { id: userProjectId },
          data: {
            [voteType === VoteType.UPVOTE ? 'upvotes' : 'downvotes']: {
              increment: 1,
            },
          },
          select: { upvotes: true, downvotes: true },
        });
        return { ...updated, myVote: voteType };
      }

      if (existing.voteType === voteType) {
        // Case B: Toggle off
        await tx.projectVote.delete({
          where: { userId_userProjectId: { userId, userProjectId } },
        });
        updated = await tx.userProject.update({
          where: { id: userProjectId },
          data: {
            [voteType === VoteType.UPVOTE ? 'upvotes' : 'downvotes']: {
              decrement: 1,
            },
          },
          select: { upvotes: true, downvotes: true },
        });
        return { ...updated, myVote: null };
      }

      // Case C: Switch vote
      await tx.projectVote.update({
        where: { userId_userProjectId: { userId, userProjectId } },
        data: { voteType },
      });
      const oldField =
        existing.voteType === VoteType.UPVOTE ? 'upvotes' : 'downvotes';
      const newField = voteType === VoteType.UPVOTE ? 'upvotes' : 'downvotes';
      updated = await tx.userProject.update({
        where: { id: userProjectId },
        data: { [oldField]: { decrement: 1 }, [newField]: { increment: 1 } },
        select: { upvotes: true, downvotes: true },
      });
      return { ...updated, myVote: voteType };
    });
  }
}
