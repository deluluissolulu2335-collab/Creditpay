import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface AuditLogInput {
  actorId?: string | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditLogInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: input.action,
          resource: input.resource,
          resourceId: input.resourceId ?? null,
          ipAddress: input.ipAddress ?? null,
          requestId: input.requestId ?? null,
          metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
    } catch (err) {
      // Never swallow audit failures silently — emit structured error log.
      this.logger.error(
        `Failed to persist audit log for ${input.action} on ${input.resource}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async logAdminAction(
    adminId: string,
    action: string,
    targetType: string,
    targetId: string,
    reason?: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.prisma.adminAction.create({
      data: {
        adminId,
        action,
        targetType,
        targetId,
        reason: reason ?? null,
        metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
    await this.log({
      actorId: adminId,
      action: `ADMIN_${action}`,
      resource: targetType,
      resourceId: targetId,
      metadata: { reason, ...metadata },
    });
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
