import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RoleName } from '@prisma/client';
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthenticatedUser, CurrentUser, Public, RequireMfa, Roles } from '../../common/decorators/auth.decorators';
import { PaginationDto, paginateMeta } from '../../common/dto/pagination.dto';
import { generateReference } from '../../common/utils/crypto.util';
import { withMessage } from '../../common/interceptors/response-envelope.interceptor';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';

class CreateSupportTicketDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(3) @MaxLength(120) subject!: string;
  @IsString() @MinLength(10) @MaxLength(2000) message!: string;
}

class UpdateSupportTicketDto {
  @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) status!: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async createTicket(dto: CreateSupportTicketDto, userId?: string) {
    const ticket = await this.prisma.supportTicket.create({
      data: {
        reference: generateReference('SUP'),
        userId: userId ?? null,
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
        status: 'OPEN',
      },
      select: {
        id: true,
        reference: true,
        email: true,
        subject: true,
        status: true,
        createdAt: true,
      },
    });
    await this.audit.log({
      actorId: userId ?? null,
      action: 'SUPPORT_TICKET_CREATED',
      resource: 'SupportTicket',
      resourceId: ticket.id,
      metadata: { reference: ticket.reference },
    });
    return ticket;
  }

  async listForUser(userId: string) {
    return this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        reference: true,
        subject: true,
        message: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listAll(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.prisma.supportTicket.findMany({
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, email: true } } },
      }),
      this.prisma.supportTicket.count(),
    ]);
    return { items, meta: paginateMeta(total, page, limit) };
  }

  async updateStatus(adminId: string, id: string, dto: UpdateSupportTicketDto) {
    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data: { status: dto.status, notes: dto.notes ?? null },
    });
    await this.audit.logAdminAction(adminId, 'UPDATE_SUPPORT_TICKET', 'SupportTicket', id, dto.notes, {
      status: dto.status,
    });
    return updated;
  }
}

@ApiTags('support')
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Public()
  @Post('tickets')
  async createTicket(@Body() dto: CreateSupportTicketDto) {
    return withMessage(
      await this.support.createTicket(dto),
      'Support request submitted. Our team will respond shortly.',
    );
  }

  @ApiBearerAuth()
  @Get('tickets/me')
  myTickets(@CurrentUser() user: AuthenticatedUser) {
    return this.support.listForUser(user.id);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles(RoleName.ADMIN)
@RequireMfa()
@Controller('admin/support-tickets')
export class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  list(@Query() query: PaginationDto) {
    return this.support.listAll(query.page, query.limit);
  }

  @Patch(':id')
  async update(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    return withMessage(
      await this.support.updateStatus(admin.id, id, dto),
      'Support ticket updated.',
    );
  }
}

@Module({
  controllers: [SupportController, AdminSupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
