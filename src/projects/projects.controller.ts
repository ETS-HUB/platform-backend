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
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiResponse,
} from '@nestjs/swagger';
import { Role, VoteType } from '@prisma/client';
import { ProjectsService } from './projects.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CreateProjectDto,
  UpdateProjectDto,
  SubmitProjectDto,
  ProjectFilterDto,
  AdminFilterDto,
  VoteDto,
} from './dto';

@ApiTags('Projects')
@ApiBearerAuth()
@Controller('projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  // ============ Admin Endpoints ============

  @Get('admin')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Admin: list all projects across all statuses' })
  listAll(@Query() filters: AdminFilterDto) {
    return this.projectsService.listAllProjects(filters);
  }

  @Post()
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Admin: create a new project' })
  @ApiResponse({ status: 201, description: 'Project created in DRAFT status' })
  create(@Body() dto: CreateProjectDto) {
    return this.projectsService.createProject(dto);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Admin: update a project' })
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projectsService.updateProject(id, dto);
  }

  @Post(':id/publish')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: publish a project' })
  publish(@Param('id') id: string) {
    return this.projectsService.publishProject(id);
  }

  @Post(':id/archive')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: archive a project' })
  archive(@Param('id') id: string) {
    return this.projectsService.archiveProject(id);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: delete a project' })
  delete(@Param('id') id: string) {
    return this.projectsService.deleteProject(id);
  }

  // ============ Student Endpoints ============

  @Get()
  @ApiOperation({ summary: 'List published projects' })
  listPublished(
    @CurrentUser('id') userId: string,
    @Query() filters: ProjectFilterDto,
  ) {
    return this.projectsService.listPublishedProjects(userId, filters);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get project detail' })
  getDetail(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.projectsService.getProjectDetail(id, userId);
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Start a project' })
  @ApiResponse({
    status: 200,
    description: 'UserProject record (new or existing)',
  })
  start(@Param('id') projectId: string, @CurrentUser('id') userId: string) {
    return this.projectsService.startProject(projectId, userId);
  }

  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit a solution URL for a project' })
  submit(
    @Param('id') projectId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: SubmitProjectDto,
  ) {
    return this.projectsService.submitProject(projectId, userId, dto);
  }

  @Get(':id/submissions')
  @ApiOperation({ summary: 'Get community submissions for a project' })
  submissions(
    @Param('id') projectId: string,
    @CurrentUser('id') userId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.projectsService.getCommunitySubmissions(
      projectId,
      userId,
      Number(page),
      Number(limit),
    );
  }

  @Post('submissions/:userProjectId/vote')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Upvote or downvote a submitted solution' })
  vote(
    @Param('userProjectId') userProjectId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: VoteDto,
  ) {
    return this.projectsService.vote(userProjectId, userId, dto.voteType);
  }
}
